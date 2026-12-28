import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import saved from '../evidence/reserve.json' with { type: 'json' }
import { totals } from '../src/money.ts'
import { compare, parseOrders } from '../src/policy.ts'
import { checkSignedArchive, replaySignedArchive } from '../src/offers/archive.ts'
import { total, type Entry } from '../src/offers/model.ts'
import { isReserve, reserveTerms } from '../src/offers/reserve.ts'

const csv = readFileSync(new URL('../src/orders.csv', import.meta.url), 'utf8')
const { details } = compare(
  parseOrders(csv).filter((r) => r.order === 'A104'),
  11,
)
const retail = details.map(({ row, deadline }) => ({
  creator: row.line,
  gross: (BigInt(row.gross) * 100_000n).toString(),
  bps: row.bps,
  window: deadline * 4,
}))

test('A104 reserves only the two fees in order, after applying the 11-day floor', () => {
  const original = structuredClone(retail)
  const terms = reserveTerms(retail)
  assert.deepEqual(retail, original)
  assert.equal(total(retail), 1_200_000_000n)
  assert.deepEqual(terms, [
    { creator: 'Tote', gross: '108000000', bps: 10_000, window: 120 },
    { creator: 'Cap', gross: '48000000', bps: 10_000, window: 44 },
  ])
  assert.equal(total(terms), 156_000_000n)
})

test('sub-cent commissions keep stroop precision and a zero fee rejects the entire reserve', () => {
  const tiny = { ...retail[0], gross: '100000', bps: 1 }
  assert.equal(reserveTerms([tiny, retail[1]])[0].gross, '10')
  assert.throws(() => reserveTerms([retail[0], { ...tiny, gross: '1' }]), /commission/)
  assert.equal(reserveTerms([retail[0]]).length, 1)
  assert.throws(() => reserveTerms([]))
  assert.throws(() => reserveTerms(Array(17).fill(retail[0])))
})

const entry = saved as Entry
test('only a matching funded order with the same payer and seller and all 100% shares qualifies', () => {
  assert.ok(isReserve(entry))
  assert.ok(isReserve({ ...entry, id: '1', currency: 'XLM', transactions: [] }))
  const edits: ((e: Entry) => void)[] = [
    (e) => {
      e.quote.funded = false
      delete e.order
    },
    (e) => (e.order!.buyer = e.quote.terms[1].creator),
    (e) => (e.order!.seller = e.quote.terms[0].creator),
    (e) => (e.quote.terms[1].bps = e.order!.lines[1].bps = 9999),
    (e) => e.order!.lines[0].unlock++,
    (e) => (e.quote.funded = false),
  ]
  for (const edit of edits) {
    const changed = structuredClone(entry)
    edit(changed)
    assert.equal(isReserve(changed), false)
  }
})

test('the signed reserve reconciles the A104 terms, independent release and store refund offline', async () => {
  const { seller, terms } = entry.quote
  assert.equal(entry.currency, 'USDC')
  assert.deepEqual(terms, reserveTerms(retail.map((t, i) => ({ ...t, creator: terms[i].creator }))))
  assert.deepEqual(await checkSignedArchive(entry), { calls: 4, transfers: 3 })
  const [quote, fund, release, refund] = replaySignedArchive(entry)
  assert.deepEqual([quote.source, fund.source, refund.source], [seller, seller, seller])
  assert.equal(new Set([seller, release.source, ...terms.map((t) => t.creator)]).size, 4)
  assert.deepEqual([release.kind, release.index, refund.kind, refund.index], ['settle', 1, 'refund', 0])
  const [tote, cap] = entry.order!.lines
  assert.ok(cap.unlock <= release.at && release.at < refund.at && refund.at < tote.unlock)
  assert.equal(totals({ lines: [{ ...tote, status: 0 }, cap] }).held, 108_000_000n)
  assert.deepEqual(totals(entry.order!), {
    paid: 156_000_000n,
    held: 0n,
    returned: 108_000_000n,
    seller: 0n,
    creators: 48_000_000n,
  })
})

test('matching local changes to commission terms still fail the signed invocation check', async () => {
  const changed = structuredClone(entry)
  changed.quote.terms[1].gross = changed.order!.lines[1].gross = '48000001'
  assert.ok(isReserve(changed))
  await assert.rejects(checkSignedArchive(changed), /quote invocation/)
})
