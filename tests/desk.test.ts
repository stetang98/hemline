import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkEntry,
  clock,
  expectedTx,
  net,
  parseId,
  parseMoney,
  total,
  txList,
  verifyTerms,
  type Entry,
} from '../src/offers/model.ts'
import { totals } from '../src/money.ts'
import sample from '../evidence/usdc-order.json' with { type: 'json' }
import native from '../evidence/xlm-order.json' with { type: 'json' }

test('Prices in stroops and u64 order numbers keep all significant digits', () => {
  assert.equal(parseMoney('0.01'), '100000')
  assert.equal(parseMoney('999.99'), '9999900000')
  assert.equal(parseMoney('7.2'), parseMoney('7.20'))
  for (const v of ['1000', '0', '-1', '01', '1.234', '2e2', '.01', '5.', ' 1'])
    assert.throws(() => parseMoney(v))
  assert.equal(parseId('18446744073709551615'), '18446744073709551615')
  for (const v of [null, '0', '-1', '01', '1.2', '1e10', ' 1', '18446744073709551616'])
    assert.throws(() => parseId(v))
  assert.deepEqual([15, 300, 86400, 7776000].map(clock), ['15 sec', '5 min', '1 day', '90 days'])
})
test('Changing any quoted recipient, amount, rate, line order or window invalidates review', () => {
  const t = sample.quote.terms
  for (const delta of [{ creator: t[1].creator }, { gross: '10' }, { bps: 1 }, { window: 1 }]) {
    assert.throws(() => verifyTerms(t, [{ ...t[0], ...delta }, t[1]]), /Terms differ/)
  }
  assert.throws(() => verifyTerms(t, t.slice(1)))
  assert.throws(() => verifyTerms(t, t.slice().reverse()))
})
test('An order must match the quote signer, payment cutoff and original clocks', () => {
  const edits: ((e: Entry) => void)[] = [
    (e) => (e.quote.funded = false),
    (e) => delete e.order,
    (e) => e.quote.terms.pop(),
    (e) => (e.order!.seller = e.order!.buyer),
    (e) => (e.quote.expires = e.order!.opened),
    (e) => e.order!.lines[1].unlock++,
  ]
  for (const edit of edits) {
    const altered = structuredClone(sample) as Entry
    edit(altered)
    assert.throws(() => checkEntry(altered))
  }
})
for (const example of [sample, native] as Entry[]) {
  test(example.currency + ' replay stays consistent through both cutoffs', () => {
    const e = checkEntry(structuredClone(example)),
      [quote, payment, release, refund] = e.transactions
    assert.deepEqual(txList([payment, refund], [release, payment, quote]), e.transactions)
    assert.equal(expectedTx(e), 4)
    assert.ok(quote.at <= payment.at && payment.at === e.order!.opened)
    assert.ok(release.at >= e.order!.lines[1].unlock && release.at < e.order!.lines[0].unlock)
    assert.ok(refund.at >= release.at && refund.at < e.order!.lines[0].unlock)
    assert.deepEqual(
      e.order!.lines.map((l) => l.status),
      [1, 2],
    )
    const result = totals(e.order!)
    assert.equal(result.paid, total(e.quote.terms))
    assert.equal(result.held, 0n)
    assert.equal(result.returned, BigInt(e.quote.terms[0].gross))
    assert.equal(net(e.quote.terms[1]), '4.32')
    e.order!.lines[0].status = 0
    assert.equal(expectedTx(e), 3)
    assert.equal(totals(e.order!).held, result.returned)
    e.order!.lines[1].status = 0
    assert.equal(expectedTx(e), 2)
    assert.equal(totals(e.order!).held, result.paid)
    delete e.order
    e.quote.funded = false
    assert.equal(expectedTx(checkEntry(e)), 1)
  })
}
