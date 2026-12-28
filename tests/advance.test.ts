import assert from 'node:assert/strict'
import test from 'node:test'
import { advance } from '../src/advance.ts'
test('The fee bracket is descriptive only. Only actual avoidable expense counts.', () => {
  for (const [i, end] of [15, 30, 40, 50, 60, 70, 80, 90, 105, 120].entries()) {
    const bps = [150, 250, 300, 400, 500, 600, 650, 750, 850, 950][i]
    assert.equal(advance(10000, end, 0, 500).published, bps)
    assert.equal(advance(10000, end, 0, 500).difference, -500)
    if (end < 120) assert.ok(advance(10000, end + 1, 0, 0).rate > bps)
  }
  assert.deepEqual(advance(10000, 35, 300, 400), { rate: 300, published: 300, difference: -100 })
  assert.equal(advance(100, 8, 0, 0).published, 2)
})
test('Unknown days, fractional cents and impossible advance amounts fail closed', () => {
  for (const d of [0, 7, 121, 15.1, NaN]) assert.throws(() => advance(200, d, 0, 0))
  for (const n of [-1, 0, 2.5, 1e9 + 1]) assert.throws(() => advance(n, 10, 0, 0))
  assert.throws(() => advance(100, 10, 101, 0))
  assert.throws(() => advance(100, 10, 0, -1))
})
