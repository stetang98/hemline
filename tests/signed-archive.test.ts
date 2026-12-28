import assert from 'node:assert/strict'
import test from 'node:test'
import { Server } from '@stellar/stellar-sdk/rpc'
import usdc from '../evidence/usdc-order.json' with { type: 'json' }
import xlm from '../evidence/xlm-order.json' with { type: 'json' }
import saved from '../evidence/history/signed-usdc.json' with { type: 'json' }
import { checkSignedArchive } from '../src/offers/archive.ts'
import type { Entry } from '../src/offers/model.ts'

test('both signed examples reconcile four calls and four token transfers without RPC', async (t) => {
  const offline = () => assert.fail('Unexpected network request')
  t.mock.method(globalThis, 'fetch', offline)
  for (const method of ['getNetwork', 'getTransaction', 'getLedgerEntries', 'simulateTransaction'] as const)
    t.mock.method(Server.prototype, method, offline)
  for (const entry of [usdc, xlm] as Entry[])
    assert.deepEqual(await checkSignedArchive(entry), { calls: 4, transfers: 4 })
})

test('rejects substitutions, altered references, rewritten terms and a consistent prefix', async () => {
  const edits: ((e: Entry) => void)[] = [
    (e) => (e.currency = 'XLM'),
    (e) => (e.id = xlm.id),
    (e) => (e.transactions[0].hash = xlm.transactions[0].hash),
    (e) => e.transactions[1].ledger++,
    (e) => e.transactions[2].at++,
    (e) => (e.order!.buyer = e.quote.seller),
    (e) => (e.quote.terms[0].gross = e.order!.lines[0].gross = '72000001'),
    (e) => (e.order!.lines[1].status = 1),
    (e) => {
      e.transactions.pop()
      e.order!.lines[0].status = 0
    },
  ]
  for (const edit of edits) {
    const entry = structuredClone(usdc) as Entry
    edit(entry)
    await assert.rejects(checkSignedArchive(entry))
  }
})

test('rejects altered signatures, results, events and matching edits to local times', async (t) => {
  const original = saved.transactions
  t.after(() => {
    saved.transactions = original
  })
  async function reject(edit: (rows: typeof original, entry: Entry) => void, reason: RegExp) {
    saved.transactions = structuredClone(original)
    const entry = structuredClone(usdc) as Entry
    edit(saved.transactions, entry)
    await assert.rejects(checkSignedArchive(entry), reason)
  }
  await reject(([quote]) => {
    const bytes = Buffer.from(quote.envelopeXdr, 'base64')
    bytes[bytes.length - 1] ^= 1 // Signature bytes are outside the transaction hash.
    quote.envelopeXdr = bytes.toString('base64')
  }, /signature/)
  await reject(([quote, fund]) => (quote.operationResultXdr = fund.operationResultXdr), /operation result/)
  await reject(([, , settle]) => settle.eventsXdr.reverse(), /operation result/)
  // A matching result and event list still have to describe the signed call.
  await reject(([, fund, , refund]) => {
    fund.eventsXdr = refund.eventsXdr
    fund.operationResultXdr = refund.operationResultXdr
  }, /SAC transfer/)
  await reject((rows, e) => (rows[2].at = e.transactions[2].at = e.order!.lines[1].unlock - 1), /cutoff/)
  await reject((rows, e) => (rows[3].at = e.transactions[3].at += 120), /time bounds/)
})
