import test from 'node:test'
import assert from 'node:assert/strict'
import { reconcile } from '../src/reconcile.ts'
const shop = 'order,line,fee_usd,window_days,claim_day,scheduled_usd\n'
const desk = 'order,line,receipt_day\nA,Y,\nA,X,2'
test('An exact total can still give both units the wrong payout', () => {
  const r = reconcile(shop + 'A,X,5,4,1,5.00\nA,Y,5,4,,0', desk)
  assert.equal(r.total - r.matched, 500)
  assert.deepEqual(r.comparison, { scheduled: 500, lower: 500, higher: 500, changes: 2 })
})
test('Scheduled line review requires a bounded amount on every line', () => {
  for (const x of ['', '-1', '0.009', '+2', '5.01', '1e0', 'NaN', 'Infinity']) {
    assert.throws(() => reconcile(shop + 'A,X,5,4,1,0\nA,Y,5,4,,' + x, desk), /scheduled_usd/)
  }
})
test('On a partial schedule, line differences reconcile exactly to the batch delta', () => {
  for (let cent = 0; cent <= 100; cent++) {
    const r = reconcile(shop + 'A,X,1,4,1,' + (cent / 100).toFixed(2) + '\nA,Y,5,4,,4.11', desk)
    const c = r.comparison!
    assert.equal(c.lower, cent)
    assert.equal(c.higher, 89)
    assert.equal(c.scheduled - c.lower + c.higher, r.total - r.matched)
  }
})
