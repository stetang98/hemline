import { Server } from '@stellar/stellar-sdk/rpc'
import { scValToNative } from '@stellar/stellar-sdk/base'
import { orderId } from './chain/codec'
import { read, destination } from './chain'
import type { Receipt, Order } from './types'

// An id-only link can recover transaction links without a central indexer.
// The event lookup is best effort. The get() simulation is the authority on state.
async function recent(contract: string, id: string, order: Order) {
  const server = new Server('https://soroban-testnet.stellar.org', { timeout: 5500 })
  const topic = orderId(id).toXdr('base64')
  const { latestLedger, oldestLedger } = await server.getHealth()
  const events = await server.getEvents({
    startLedger: Math.max(oldestLedger, latestLedger - 9999),
    filters: [
      {
        type: 'contract',
        contractIds: [contract],
        topics: [
          ['*', topic],
          ['*', topic, '*'],
        ],
      },
    ],
    limit: 20,
  })
  const actions: Receipt['actions'] = []
  let funding: Receipt['funding'] | undefined
  for (const event of events.events) {
    if (event.contractId?.contractId() !== contract || event.inSuccessfulContractCall === false) continue
    const [name, key, index] = event.topic.map((t) => scValToNative(t))
    if (key !== BigInt(id)) continue
    const tx = { hash: event.txHash, ledger: event.ledger, at: Date.parse(event.ledgerClosedAt) / 1000 }
    if (name === 'funded' && tx.at === order.opened) funding = tx
    if (name === 'refunded' && order.lines[index]?.status === 1)
      actions.push({ ...tx, kind: 'refund', index })
    if (name === 'settled' && order.lines[index]?.status === 2) actions.push({ ...tx, kind: 'settle', index })
  }
  return { funding, actions }
}
export async function lookup(contract: string, id: string, saved?: Receipt): Promise<Receipt> {
  const order = await read(contract, id)
  const recentHistory = await recent(contract, id, order).catch(() => undefined)
  const prior = saved?.order.buyer === order.buyer && saved.order.opened === order.opened ? saved : undefined
  const funding = recentHistory?.funding ?? prior?.funding ?? { at: order.opened, hash: '', ledger: 0 }
  const byLine = new Map((prior?.actions ?? []).map((a) => [a.index, a]))
  recentHistory?.actions.forEach((a) => byLine.set(a.index, a))
  return {
    contract,
    id,
    order,
    destination: destination(contract, id),
    funding,
    actions: Array.from(byLine.values()).sort((a, b) => a.ledger - b.ledger),
  }
}
