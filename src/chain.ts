import { Address, Keypair, Operation, xdr } from '@stellar/stellar-sdk/base'
import type { Basket, Notify, Order, Receipt, Session } from './types.ts'
import { destination, encodeTerms, orderId, randomId } from './chain/codec.ts'
import {
  airdrop,
  confirm,
  confirmedOrder,
  CutoffPending,
  getOrder,
  invoke,
  source,
  submit,
  Unconfirmed,
  type Submission,
} from './chain/testnet.ts'

export { destination }

export async function read(contract: string, id: string): Promise<Order> {
  return getOrder(contract, id)
}

type Kind = 'refund' | 'settle'
type Action = { kind: Kind; index: number }

// A failing view callback must never interrupt confirmation after submission.
function progress(notify?: Notify): Notify {
  return (message) => {
    try {
      notify?.(message)
    } catch {
      /* display only */
    }
  }
}

function session(receipt: Receipt, seller: Keypair | undefined, keeper: Keypair, notify?: Notify): Session {
  const { contract, id } = receipt
  let pending: (Action & { submission: Submission }) | undefined
  let running: (Action & { promise: Promise<Receipt> }) | undefined

  async function refresh() {
    if (!pending) return
    const { kind, index, submission } = pending
    try {
      const tx = await confirm(submission)
      const order = await confirmedOrder(contract, id, tx)
      if (order.lines[index]?.status !== (kind === 'refund' ? 1 : 2)) {
        throw new Unconfirmed('Testnet has not returned the confirmed line status yet. Retry to refresh.')
      }
      receipt = { ...receipt, order, actions: [...receipt.actions, { ...tx, kind, index }] }
      pending = undefined
    } catch (error) {
      if (!(error instanceof Unconfirmed)) pending = undefined
      throw error
    }
  }

  async function apply(kind: Kind, index: number) {
    if (!Number.isInteger(index) || !receipt.order.lines[index]) throw new Error('Invalid order line.')
    // Finish resolving the previous hash first, even if a different button was pressed.
    await refresh()
    const line = receipt.order.lines[index]
    if (line.status === (kind === 'refund' ? 1 : 2)) return receipt
    if (line.status !== 0) throw new Error('This line is already closed.')
    notify?.(kind === 'refund' ? 'Simulating the seller refund…' : 'Checking the cutoff on Testnet…')
    const signer = kind === 'refund' ? seller : keeper
    if (!signer) throw Error('Only the original merchant can refund a line.')
    try {
      const call = kind === 'settle' ? { method: kind, unlock: line.unlock, notify } : kind
      const submission = await invoke(signer, contract, call, orderId(id), xdr.ScVal.scvU32(index))
      pending = { kind, index, submission }
      notify?.('Waiting for ledger confirmation…')
      await refresh()
    } catch (error) {
      // Anyone can settle. If someone won the race, refresh the order without
      // attributing their transaction to this session.
      if (!pending && !(error instanceof CutoffPending)) {
        const latest = receipt.actions.at(-1) ?? receipt.funding
        const order = await getOrder(contract, id, latest.ledger).catch(() => undefined)
        if (order?.lines[index]?.status) {
          receipt = { ...receipt, order }
          throw new Error('This line was already closed on Testnet. The receipt has been refreshed.')
        }
      }
      throw error
    }
    return receipt
  }

  function run(kind: Kind, index: number) {
    if (running) {
      if (running.kind === kind && running.index === index) return running.promise
      return Promise.reject(new Error('Wait for the current line to finish.'))
    }
    const promise = apply(kind, index).finally(() => {
      running = undefined
    })
    running = { kind, index, promise }
    return promise
  }

  return {
    get receipt() {
      return receipt
    },
    observe(next: Receipt) {
      if (next.id !== id || next.contract !== contract || next.order.buyer !== receipt.order.buyer)
        throw Error('Unrelated receipt.')
      if (!running && !pending) receipt = next
    },
    refund: (index) => run('refund', index),
    settle: (index) => run('settle', index),
  }
}

// Anyone may pay the fee for an expired item. There is no merchant key in a shared session.
export async function join(r: Receipt, notify?: Notify): Promise<Session> {
  const keeper = Keypair.random()
  const report = progress(notify)
  report('Funding an independent fee payer on Testnet…')
  await airdrop(keeper.publicKey())
  return session(r, undefined, keeper, report)
}

function checkout(contract: string, basket: Basket) {
  const id = randomId()
  const dest = destination(contract, id)
  const buyer = Keypair.random()
  const seller = Keypair.random()
  const keeper = Keypair.random() // independent fee payer for permissionless settlement
  const terms = basket.map(({ gross, bps, window }) => ({
    gross,
    bps,
    window,
    creator: Keypair.random().publicKey(),
  }))
  const encoded = encodeTerms(terms)
  let setup: (Submission & { sequence: string }) | undefined
  let payment: Submission | undefined

  return async (notify?: Notify) => {
    if (!setup) {
      notify?.('Funding a temporary buyer with Testnet Friendbot…')
      await airdrop(buyer.publicKey())
      notify?.('Creating the seller, creators and settlement account…')
      const builder = await source(buyer)
      for (const address of [seller.publicKey(), keeper.publicKey(), ...terms.map((t) => t.creator)]) {
        builder.addOperation(Operation.createAccount({ destination: address, startingBalance: '10' }))
      }
      const tx = builder.build()
      setup = { ...(await submit(tx, buyer)), sequence: tx.sequence }
    }
    await confirm(setup)
    if (!payment) {
      notify?.('Simulating and signing the buyer payment…')
      payment = await invoke(
        buyer,
        contract,
        { method: 'fund', sequence: setup.sequence },
        orderId(id),
        new Address(dest).toScVal(),
        new Address(buyer.publicKey()).toScVal(),
        new Address(seller.publicKey()).toScVal(),
        encoded,
      )
    }
    notify?.('Confirming the payment and reading the order…')
    const funding = await confirm(payment)
    const order = await confirmedOrder(contract, id, funding)
    if (
      order.buyer !== buyer.publicKey() ||
      order.seller !== seller.publicKey() ||
      order.opened !== funding.at ||
      order.lines.length !== terms.length ||
      order.lines.some((line, i) => {
        const term = terms[i]
        return (
          line.creator !== term.creator ||
          line.gross !== term.gross ||
          line.bps !== term.bps ||
          line.unlock !== order.opened + term.window
        )
      })
    ) {
      throw new Unconfirmed(`The Testnet order did not match payment ${funding.hash}. Retry to verify.`)
    }
    return session({ id, contract, destination: dest, funding, order, actions: [] }, seller, keeper, notify)
  }
}

// Coalesce double clicks. Keep unresolved submissions in memory only until a retry
// confirms or definitively rejects them. A completed checkout always leaves this map.
type Opening = { resume: ReturnType<typeof checkout>; running?: Promise<Session> }
const openings = new Map<string, Opening>()

export async function start(contract: string, basket: Basket, notify?: Notify): Promise<Session> {
  const key = JSON.stringify([contract, basket.map((t) => [t.gross, t.bps, t.window])])
  const opening: Opening = openings.get(key) ?? { resume: checkout(contract, basket) }
  if (opening.running) return opening.running
  openings.set(key, opening)
  // Publish the in-flight promise before the first progress callback can re-enter start().
  opening.running = Promise.resolve()
    .then(() => opening.resume(progress(notify)))
    .then(
      (result) => {
        openings.delete(key)
        return result
      },
      (error) => {
        opening.running = undefined
        if (!(error instanceof Unconfirmed)) openings.delete(key)
        throw error
      },
    )
  return opening.running
}
