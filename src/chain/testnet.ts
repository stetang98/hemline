import { readSimulation } from './read-simulation.ts'
import {
  Account,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  type Keypair,
  type Transaction,
  type xdr,
} from '@stellar/stellar-sdk/base'
import { Api, assembleTransaction, Server } from '@stellar/stellar-sdk/rpc'
import type { Notify, Order, Tx } from '../types.ts'
import { decodeOrder, orderId } from './codec.ts'

const rpc = new Server('https://soroban-testnet.stellar.org', { timeout: 12_000 })
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Bound the entire read loop, including slow RPCs. Racing a submission
// against this timer could leave a payment untracked.
async function withReadDeadline<T>(
  expired: Error,
  run: (wait: <R>(request: Promise<R>) => Promise<R>) => Promise<T>,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(expired), 12_000)
  })
  try {
    return await run((request) => Promise.race([request, timeout]))
  } finally {
    clearTimeout(timer)
  }
}

function builder(account: Account) {
  return new TransactionBuilder(account, { networkPassphrase: Networks.TESTNET, fee: '10000' }).setTimeout(60)
}

export async function airdrop(buyer: string) {
  const response = await fetch(`https://friendbot.stellar.org/?addr=${buyer}`, {
    signal: AbortSignal.timeout(30_000),
  }).catch(() => undefined)
  if (!response?.ok) throw new Error('Testnet Friendbot could not fund the demo buyer. Please retry.')
}

export async function source(key: Keypair) {
  // Friendbot success can precede ingestion by the RPC node.
  const unavailable = new Error('Could not load the funded Testnet account. Please retry.')
  return withReadDeadline(unavailable, async (wait) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (attempt) await wait(sleep(500 * attempt))
      const result = await wait(rpc.getAccount(key.publicKey()).catch(() => undefined))
      if (result) return builder(result)
    }
    throw unavailable
  })
}

type Method = 'fund' | 'refund' | 'settle'
type Settlement = { method: 'settle'; unlock: number; notify?: Notify }
type Invocation = Method | Settlement | { method: 'fund'; sequence: string }
const tooEarly = 'Error(Contract, #14)'

export class CutoffPending extends Error {}

function contractError(sim: Api.SimulateTransactionResponse | undefined) {
  if (sim && Api.isSimulationError(sim)) return sim.error.match(/Error\(Contract, #\d+\)/)?.[0]
}

// The browser countdown is an estimate. Only retry an unsigned TooEarly simulation,
// and only once the network reports a ledger at or beyond this line's cutoff.
async function retrySettlement(tx: Transaction, { unlock, notify }: Settlement) {
  notify?.('Waiting for the Testnet ledger to reach the release cutoff…')
  const pending = new CutoffPending(
    'Testnet has not confirmed the release cutoff yet. Try again in a few seconds.',
  )
  return withReadDeadline(pending, async (wait) => {
    while (true) {
      await wait(sleep(1_200))
      const ledger = await wait(rpc.getLatestLedger().catch(() => undefined))
      const at = Number(ledger?.headerXdr?.scpValue.closeTime ?? ledger?.closeTime)
      if (!Number.isSafeInteger(at) || at < unlock) continue
      const sim = await wait(rpc.simulateTransaction(tx).catch(() => undefined))
      if (contractError(sim) !== tooEarly) return sim
    }
  })
}

async function simulate(tx: Transaction, method: Method | 'get', settlement?: Settlement, retryRead = true) {
  let sim =
    method === 'get' && retryRead
      ? await readSimulation(rpc, tx)
      : await rpc.simulateTransaction(tx).catch(() => undefined)
  if (settlement && contractError(sim) === tooEarly) sim = await retrySettlement(tx, settlement)
  if (!sim) throw new Error(`Testnet RPC could not simulate ${method}. Please retry.`)
  if (Api.isSimulationError(sim)) {
    const code = contractError(sim)
    const hint = method === 'settle' ? ' Check the ledger cutoff and line status.' : ''
    throw new Error(`Testnet ${method} simulation failed${code ? ' · ' + code : ''}.${hint}`)
  }
  if (Api.isSimulationRestore(sim)) throw new Error('This Testnet contract requires a ledger restore.')
  if (!sim.result) throw new Error('Missing Testnet simulation result.')
  return { ...sim, result: sim.result }
}

export async function invoke(signer: Keypair, contract: string, call: Invocation, ...args: xdr.ScVal[]) {
  const options = typeof call === 'string' ? { method: call } : call
  const operation = new Contract(contract).call(options.method, ...args)
  // This disposable buyer has no other writer. A second RPC read immediately
  // after setup can return its pre-setup sequence from a lagging node.
  const txBuilder =
    'sequence' in options ? builder(new Account(signer.publicKey(), options.sequence)) : await source(signer)
  const raw = txBuilder.addOperation(operation).build()
  const simulated = await simulate(raw, options.method, 'unlock' in options ? options : undefined)
  return submit(assembleTransaction(raw, simulated).build(), signer)
}

export async function getOrder(contract: string, id: string, minLedger = 0): Promise<Order> {
  // This unsigned simulation needs neither a funded source nor any session keys.
  if (!StrKey.isValidContract(contract)) throw new Error('Expected a Stellar contract address.')
  const reader = new Account(StrKey.encodeEd25519PublicKey(new Uint8Array(32)), '0')
  const call = new Contract(contract).call('get', orderId(id))
  // After a confirmed write, confirmedOrder already retries using the minimum ledger.
  const sim = await simulate(builder(reader).addOperation(call).build(), 'get', undefined, minLedger === 0)
  if (sim.latestLedger < minLedger) throw new Error('Testnet RPC is still catching up.')
  return decodeOrder(sim.result.retval)
}

export type Submission = { hash: string; maxTime: number; confirmed?: Tx }

// Retain the hash even when the POST times out. The network may have accepted it.
export async function submit(tx: Transaction, signer: Keypair): Promise<Submission> {
  const maxTime = Number(tx.timeBounds?.maxTime)
  if (
    tx.networkPassphrase !== Networks.TESTNET ||
    tx.source !== signer.publicKey() ||
    !Number.isSafeInteger(maxTime) ||
    maxTime <= 0
  ) {
    throw new Error('Unexpected Testnet signing request.')
  }
  tx.sign(signer)
  const hash = Array.from(tx.hash(), (byte) => byte.toString(16).padStart(2, '0')).join('')
  const sent = await rpc.sendTransaction(tx).catch(() => undefined)
  if (sent?.status === 'ERROR' || sent?.status === 'TRY_AGAIN_LATER') {
    throw new Error(
      `Testnet rejected the transaction (${sent.errorResult?.result.type ?? sent.status}). Please retry.`,
    )
  }
  return { hash, maxTime }
}

export class Unconfirmed extends Error {}

export async function confirm(submission: Submission): Promise<Tx> {
  if (submission.confirmed) return submission.confirmed
  const { hash, maxTime } = submission
  const until = Date.now() + 35_000
  do {
    const result = await rpc.getTransaction(hash).catch(() => undefined)
    if (result?.status === Api.GetTransactionStatus.SUCCESS) {
      // RPC may serialize createdAt as a decimal string even when typed number.
      const at = Number(result.createdAt)
      if (Number.isSafeInteger(at) && at > 0 && result.ledger > 0) {
        submission.confirmed = { hash, ledger: result.ledger, at }
        return submission.confirmed
      }
    }
    if (result?.status === Api.GetTransactionStatus.FAILED) {
      throw new Error(
        `Transaction failed in Testnet ledger ${result.ledger} (${result.resultXdr.result.type}).`,
      )
    }
    if (
      result?.status === Api.GetTransactionStatus.NOT_FOUND &&
      Number(result.latestLedgerCloseTime) > maxTime
    ) {
      throw new Error('The Testnet transaction expired. Please retry.')
    }
    await sleep(1_200)
  } while (Date.now() < until)
  throw new Unconfirmed(`Testnet confirmation pending for ${hash}. Retry to check its status.`)
}

export async function confirmedOrder(contract: string, id: string, tx: Tx): Promise<Order> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(600 * attempt)
    const order = await getOrder(contract, id, tx.ledger).catch(() => undefined)
    if (order) return order
  }
  throw new Unconfirmed(`Confirmed in ledger ${tx.ledger}. Retry to refresh order ${id}.`)
}
