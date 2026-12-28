import assert from 'node:assert/strict'
import test from 'node:test'
import { xdr } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import example from '../evidence/example.json' with { type: 'json' }
import capFirst from '../evidence/cap-first.json' with { type: 'json' }
import film from '../evidence/film.json' with { type: 'json' }
import history from '../evidence/history/example.json' with { type: 'json' }
import type { Receipt } from '../src/types.ts'

const { checkArchive } = await import('../src/archive.ts')

test('all three saved receipts reconcile locally in transaction order without RPC', async (t) => {
  const offline = () => assert.fail('Unexpected network request')
  const reads = [
    t.mock.method(globalThis, 'fetch', offline),
    t.mock.method(Server.prototype, 'getNetwork', offline),
    t.mock.method(Server.prototype, 'getTransaction', offline),
    t.mock.method(Server.prototype, 'getLedgerEntries', offline),
  ]
  for (const r of [example, capFirst, film]) {
    const { contract, funding, actions, order } = r
    const { buyer, seller, lines } = order
    const { transfers } = await checkArchive(r as Receipt)
    assert.deepEqual(
      transfers.map(({ kind, from, to, stroops, hash, ledger }) => [kind, from, to, stroops, hash, ledger]),
      [
        ['fund', buyer, contract, '1200000000', funding.hash, funding.ledger],
        ...actions.flatMap(({ kind, hash, ledger }) =>
          kind === 'refund'
            ? [['refund', contract, buyer, '720000000', hash, ledger]]
            : [
                ['seller', contract, seller, '432000000', hash, ledger],
                ['creator', contract, lines[1].creator, '48000000', hash, ledger],
              ],
        ),
      ],
    )
  }
  reads.forEach((read) => assert.equal(read.mock.callCount(), 0))
})

test('reject other orders, altered receipts and even a self-consistent prefix of a recorded order', async () => {
  for (const edit of [
    (r: Receipt) => (r.id = '1'),
    (r: Receipt) => (r.contract = r.order.buyer),
    (r: Receipt) => (r.destination = film.destination),
    (r: Receipt) => (r.funding.hash = film.funding.hash),
    (r: Receipt) => r.actions[1].ledger++,
    (r: Receipt) => r.actions[0].at++,
    (r: Receipt) => (r.actions[0].at = r.order.lines[0].unlock),
    (r: Receipt) => r.actions.reverse(),
    (r: Receipt) => (r.order.lines[0].gross = '720000001'),
    (r: Receipt) => (r.order.lines[1].creator = r.order.seller),
    (r: Receipt) => r.order.lines[0].bps++,
    (r: Receipt) => {
      r.actions.pop()
      r.order.lines[1].status = 0
    },
  ]) {
    const r = structuredClone(example) as Receipt
    edit(r)
    await assert.rejects(checkArchive(r))
  }
})

test('reject altered archive data even with the original receipt', async (t) => {
  const saved = history.transactions
  t.after(() => {
    history.transactions = saved
  })
  async function reject(edit: (rows: typeof saved) => void, reason: RegExp) {
    history.transactions = structuredClone(saved)
    edit(history.transactions)
    await assert.rejects(checkArchive(example as Receipt), reason)
  }
  await reject((rows) => rows.pop(), /count/)
  await reject(([fund, refund]) => (fund.envelopeXdr = refund.envelopeXdr), /hash/)
  await reject(([fund]) => {
    const bytes = Buffer.from(fund.envelopeXdr, 'base64')
    bytes[bytes.length - 1] ^= 1 // The signature is outside the transaction hash.
    fund.envelopeXdr = bytes.toString('base64')
  }, /signature/)
  await reject(([fund, refund]) => (fund.operationResultXdr = refund.operationResultXdr), /result/)
  await reject(([fund]) => fund.eventsXdr.pop(), /events/)
  await reject(([, , settle]) => (settle.eventsXdr[0] = settle.eventsXdr[1]), /Native XLM/)
  await reject(([, refund]) => refund.changesXdr.pop(), /Incomplete/)
  // Substitute the post-refund order for the pre-refund order.
  await reject(([, refund, settle]) => (refund.changesXdr[2] = settle.changesXdr[2]), /Order history/)
  await reject(([fund]) => {
    const changes = fund.changesXdr
    const debit = xdr.LedgerEntryChange.fromXdr(changes.at(-1)!, 'base64').toXdrObject()
    assert.ok(debit.type === 1 && debit.updated.data.type === 0)
    debit.updated.data.account.balance++
    changes[changes.length - 1] = xdr.LedgerEntryChange.fromXdrObject(debit).toXdr('base64')
  }, /Incorrect native XLM balance/)

  // Matching edits to both local timestamps still have to respect the signed transaction expiry.
  const r = structuredClone(example) as Receipt
  history.transactions = structuredClone(saved)
  r.actions[1].at += 100
  history.transactions[2].at = r.actions[1].at
  await assert.rejects(checkArchive(r), /time bounds/)
})
