import assert from 'node:assert/strict'
import test from 'node:test'
import { Server } from '@stellar/stellar-sdk/rpc'
import receipt from '../evidence/six.json' with { type: 'json' }
import saved from '../evidence/history/six.json' with { type: 'json' }
import { checkSix } from '../scripts/verify-six.ts'
import offers from '../src/offers/deployments.ts'
import type { Entry } from '../src/offers/model.ts'

test('one store funds six fees, voids five and leaves one visitor-triggered payout', (t) => {
  const offline = () => assert.fail('Unexpected network request')
  t.mock.method(globalThis, 'fetch', offline)
  for (const method of ['getNetwork', 'getTransaction', 'getLedgerEntries', 'simulateTransaction'] as const)
    t.mock.method(Server.prototype, method, offline)
  const { rows, transfers } = checkSix(receipt as Entry, saved)
  const { contract } = offers.USDC
  const { seller, buyer, lines } = receipt.order
  const creator = lines[0].creator
  assert.equal(seller, buyer)
  assert.equal(rows.length, 8)
  assert.equal(transfers, 7)
  assert.equal(rows[0].source, seller)
  assert.deepEqual(rows[1].transfers, [{ from: seller, to: contract, stroops: '90000000' }])
  const refunds = rows.filter((row) => row.kind === 'refund')
  const fees = ['10000000', '12000000', '14000000', '16000000', '18000000']
  assert.deepEqual(refunds.map((r) => r.index).sort(), [0, 1, 2, 3, 4])
  for (const row of refunds) {
    assert.equal(row.source, seller)
    assert.ok(row.at < receipt.order.opened + 300)
    assert.deepEqual(row.transfers, [{ from: contract, to: seller, stroops: fees[row.index!] }])
  }
  const payout = rows.find((row) => row.kind === 'settle')!
  assert.equal(payout.index, 5)
  assert.ok(payout.at >= receipt.order.opened + 15)
  assert.ok(![seller, creator].includes(payout.source))
  assert.deepEqual(payout.transfers, [{ from: contract, to: creator, stroops: '20000000' }])
})

test('offline replay rejects a changed fee, missing refund or substituted signer', () => {
  const entry = structuredClone(receipt) as Entry
  entry.quote.terms[1].gross = entry.order!.lines[1].gross = '12000001'
  assert.throws(() => checkSix(entry, saved), /quote invocation/)
  const incomplete = structuredClone(receipt) as Entry
  incomplete.order!.lines[2].status = 0
  assert.throws(() => checkSix(incomplete, saved), /line history/)
  const altered = structuredClone(saved)
  const settlement = altered.transactions.at(-1)!
  const bytes = Buffer.from(settlement.envelopeXdr, 'base64')
  bytes[bytes.length - 1] ^= 1
  settlement.envelopeXdr = bytes.toString('base64')
  assert.throws(() => checkSix(receipt as Entry, altered), /signature/)
})

test('offline replay binds the saved events, ledger and cutoff to the receipt', () => {
  const altered = structuredClone(saved)
  altered.transactions[2].eventsXdr = saved.transactions[3].eventsXdr
  assert.throws(() => checkSix(receipt as Entry, altered), /operation result/)
  const entry = structuredClone(receipt) as Entry
  entry.transactions[1].ledger++
  assert.throws(() => checkSix(entry, saved))
  const early = structuredClone(receipt) as Entry
  const history = structuredClone(saved)
  const at = receipt.order.opened + 14
  for (let i = 2; i < 8; i++) early.transactions[i].at = history.transactions[i].at = at - (7 - i)
  assert.throws(() => checkSix(early, history), /cutoff/)
})
