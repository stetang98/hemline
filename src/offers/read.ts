import { Server } from '@stellar/stellar-sdk/rpc'
import { scValToNative } from '@stellar/stellar-sdk/base'
import { orderId } from '../chain/codec.ts'
import { checkEntry, txList, type Currency, type Entry } from './model.ts'
import type { Tx } from '../types.ts'
import { readOrder, readQuote } from './client.ts'
import deployments from './deployments.ts'

export async function history(currency: Currency, id: string): Promise<Tx[]> {
  const contract = deployments[currency].contract
  const rpc = new Server('https://soroban-testnet.stellar.org', { timeout: 7000 })
  const { oldestLedger, latestLedger } = await rpc.getHealth()
  const topic = orderId(id).toXdr('base64')
  const { events } = await rpc.getEvents({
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
  return events
    .filter(
      (e) =>
        e.contractId?.contractId() === contract &&
        e.inSuccessfulContractCall !== false &&
        scValToNative(e.topic[1]) === BigInt(id),
    )
    .map((e) => ({ hash: e.txHash, at: Date.parse(e.ledgerClosedAt) / 1000, ledger: e.ledger }))
}

export async function load(currency: Currency, id: string, known: Tx[] = []): Promise<Entry> {
  const contract = deployments[currency].contract
  const [q, txs] = await Promise.all([readQuote(contract, id), history(currency, id).catch(() => [])])
  const order = q.funded ? await readOrder(contract, id) : undefined
  return checkEntry({ currency, id, quote: q, order, transactions: txList(known, txs) })
}
