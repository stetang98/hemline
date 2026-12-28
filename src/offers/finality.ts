import { Account, Contract, Networks, StrKey, TransactionBuilder, xdr } from '@stellar/stellar-sdk/base'
import { Api, Server } from '@stellar/stellar-sdk/rpc'
import { attest } from '../attest.ts'
import { orderId } from '../chain/codec.ts'
import { decodeOrder, decodeQuote } from './codec.ts'
import deployments from './deployments.ts'
import type { Entry } from './model.ts'

type Check = { index: number; method: 'settle' | 'refund'; code: 12; ledger: number }
const reader = StrKey.encodeEd25519PublicKey(new Uint8Array(32))

/** The top-level ledger is the deployment attestation. Each unsigned probe has its own ledger. */
export async function checkClosure(e: Entry): Promise<{ ledger: number; checks: Check[] }> {
  const { currency, quote, order } = e
  if (currency !== 'USDC' && currency !== 'XLM') throw Error('Unsupported Testnet currency.')
  if (
    quote.funded !== true ||
    !order ||
    !order.lines.length ||
    order.lines.some((l) => l.status !== 1 && l.status !== 2)
  )
    throw Error('Every item must be closed before checking this order.')

  const id = orderId(e.id)
  const { ledger, liveUntil } = await attest(currency)
  const contract = new Contract(deployments[currency].contract)
  const rpc = new Server('https://soroban-testnet.stellar.org', { timeout: 12_000 })
  async function simulate(method: 'get_quote' | 'get' | Check['method'], ...args: xdr.ScVal[]) {
    const tx = new TransactionBuilder(new Account(reader, '0'), {
      networkPassphrase: Networks.TESTNET,
      fee: '10000',
    })
      .addOperation(contract.call(method, id, ...args))
      .setTimeout(120)
      .build()
    const sim = await rpc.simulateTransaction(tx).catch(() => {
      throw Error('Testnet RPC unavailable. Please retry.')
    })
    if (!Number.isSafeInteger(sim.latestLedger) || sim.latestLedger < ledger || sim.latestLedger > liveUntil)
      throw Error('Unexpected Testnet simulation ledger. Please retry.')
    if ('restorePreamble' in sim) throw Error('This Testnet order requires a ledger restore.')
    return sim
  }

  const [offer, payment] = await Promise.all([simulate('get_quote'), simulate('get')])
  if (Api.isSimulationError(offer) || !offer.result || Api.isSimulationError(payment) || !payment.result)
    throw Error('Could not read the current Testnet quote and order.')
  const { seller, funded, expires, terms } = decodeQuote(offer.result.retval)
  const current = decodeOrder(payment.result.retval)
  const mismatch = new Error('The displayed quote or order differs from Testnet.')
  if (
    !funded ||
    seller !== quote.seller ||
    expires !== quote.expires ||
    current.seller !== seller ||
    current.seller !== order.seller ||
    current.buyer !== order.buyer ||
    current.opened !== order.opened ||
    current.opened >= expires ||
    terms.length !== quote.terms.length ||
    terms.length !== current.lines.length ||
    terms.length !== order.lines.length
  )
    throw mismatch
  for (const [i, term] of terms.entries()) {
    const shown = order.lines[i]
    const line = current.lines[i]
    if (
      [quote.terms[i], shown, line].some(
        (t) => t.creator !== term.creator || t.gross !== term.gross || t.bps !== term.bps,
      ) ||
      quote.terms[i].window !== term.window ||
      line.unlock !== current.opened + term.window ||
      line.unlock !== shown.unlock ||
      line.status !== shown.status
    )
      throw mismatch
  }

  const readLedger = Math.max(offer.latestLedger, payment.latestLedger)
  async function probe(index: number, method: Check['method']): Promise<Check> {
    const sim = await simulate(method, xdr.ScVal.scvU32(index))
    if (sim.latestLedger < readLedger) throw Error('Stale Testnet simulation ledger. Please retry.')
    if (
      !Api.isSimulationError(sim) ||
      Api.isSimulationSuccess(sim) ||
      'result' in sim ||
      (sim.error !== 'HostError: Error(Contract, #12)' && sim.error !== 'Error(Contract, #12)')
    )
      throw Error(`Testnet did not confirm Closed (#12) for ${method} on item ${index + 1}.`)
    return { index, method, code: 12, ledger: sim.latestLedger }
  }

  const checks = await Promise.all(current.lines.flatMap((_, i) => [probe(i, 'settle'), probe(i, 'refund')]))
  return { ledger, checks }
}
