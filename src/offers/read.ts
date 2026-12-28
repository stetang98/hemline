import { type Api, Server } from '@stellar/stellar-sdk/rpc'
import { xdr } from '@stellar/stellar-sdk/base'
import { orderId } from '../chain/codec.ts'
import { checkEntry, expectedTx, txList, type Currency, type Entry } from './model.ts'
import type { Tx } from '../types.ts'
import { readOrder, readQuote } from './client.ts'
import deployments from './deployments.ts'

const timeout = 2500
const rpc = new Server('https://soroban-testnet.stellar.org', { timeout })
const quoted = xdr.ScVal.scvSymbol('quoted')

// History is optional. Bound even a stalled response and keep already discovered calls.
async function request<T>(read: Promise<T>, ms = timeout): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  try {
    return await Promise.race([read, late])
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

function retention() {
  return { until: Date.now() + 6000, health: request(rpc.getHealth()) }
}

async function scan(currency: Currency, id: string, { until, health } = retention(), entry?: Entry) {
  const { contract, deploy } = deployments[currency]
  const key = orderId(id)
  const topic = key.toXdr('base64')
  const topics = [
    ['*', topic],
    ['*', topic, '*'],
  ]
  const filters: Api.EventFilter[] = [{ type: 'contract', contractIds: [contract], topics }]
  const hashes = new Set(entry?.transactions.map((tx) => tx.hash))
  const expected = entry ? expectedTx(entry) : Infinity
  // Quotes last at least 60 seconds and must be signed no later than funding.
  const lastQuote = entry ? Math.min(entry.quote.expires - 60, entry.order?.opened ?? Infinity) : Infinity
  const head = await health
  if (!head || ('oldestLedgerCloseTime' in head && Number(head.oldestLedgerCloseTime) > lastQuote)) return []
  let oldest = Math.max(deploy.ledger, head.oldestLedger)
  let endLedger = head.latestLedger + 1
  const found: Api.EventResponse[] = []
  // endLedger is exclusive. Scan one window at a time so a recent order costs one request.
  while (endLedger > oldest && hashes.size < expected) {
    const remaining = until - Date.now()
    if (remaining <= 0) break
    const startLedger = Math.max(oldest, endLedger - 10_000)
    // Each ID has at most 18 events: one quote, one payment and up to 16 lines.
    const page = await request(
      rpc.getEvents({ startLedger, endLedger, filters, limit: 20 }),
      Math.min(timeout, remaining),
    )
    if (!page) break
    const matches = page.events.filter(
      (e) =>
        e.contractId?.contractId() === contract &&
        e.inSuccessfulContractCall !== false &&
        e.topic[1]?.equals(key),
    )
    found.push(...matches)
    for (const e of matches) hashes.add(e.txHash)
    if (matches.some((e) => e.topic[0].equals(quoted)) || Number(page.oldestLedgerCloseTime) > lastQuote)
      break
    if (page.oldestLedger > oldest) oldest = page.oldestLedger
    endLedger = startLedger
  }
  return txList(
    found
      .sort((a, b) => a.ledger - b.ledger || a.transactionIndex - b.transactionIndex)
      .map((e) => ({ hash: e.txHash, at: Date.parse(e.ledgerClosedAt) / 1000, ledger: e.ledger })),
  )
}

export function history(currency: Currency, id: string): Promise<Tx[]> {
  return scan(currency, id)
}

export async function load(currency: Currency, id: string, known: Tx[] = []): Promise<Entry> {
  const contract = deployments[currency].contract
  const quote = await readQuote(contract, id)
  const pending = known.length ? undefined : retention()
  const order = quote.funded ? await readOrder(contract, id) : undefined
  const entry = checkEntry({ currency, id, quote, order, transactions: txList(known) })
  if (entry.transactions.length < expectedTx(entry)) {
    const range = pending ?? retention()
    // Keep payment, settlement and refund controls responsive on active orders.
    if (!order || order.lines.some((l) => l.status === 0))
      range.until = Math.min(range.until, Date.now() + timeout)
    const discovered = await scan(currency, id, range, entry)
    entry.transactions = txList(discovered, known)
  }
  return entry
}
