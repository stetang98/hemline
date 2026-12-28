import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseOrders, compare } from '../src/policy.ts'
import { feeBudget, hundredths } from '../src/fee-cost.ts'
const rows = parseOrders(readFileSync('src/orders.csv', 'utf8'))
test('Published cost table reproduces with exact cent-days and a conservative cent threshold', () => {
  for (const [floor, centDays, financing] of [
    [0, 69220, 19],
    [11, 74740, 21],
    [30, 84760, 24],
  ]) {
    const r = compare(rows, floor)
    assert.deepEqual(feeBudget(r, 1000, 100, 50), {
      fees: 4540,
      centDays,
      cartDays: 84760,
      financing,
      threshold: 100 + financing,
      gap: 50 + financing,
    })
    assert.equal(feeBudget(r, 1000, 100, 100 + financing).gap, 0)
    assert.equal(feeBudget(r, 1000, 100, 3060).gap, 0)
  }
})
test('Empty, negative, fractional cent and implausible inputs cannot produce savings', () => {
  for (const bad of ['', '-1', '1e8', '0.123', '0,3', 'NaN']) assert.throws(() => hundredths(bad))
  assert.equal(hundredths('12.5'), 1250)
  assert.equal(hundredths('0.09'), 9)
  const r = compare(rows, 0)
  for (const n of [NaN, -1, 0.5, Infinity]) assert.throws(() => feeBudget(r, 0, n, 0))
  assert.throws(() => feeBudget(r, 10001, 0, 0))
  assert.throws(() => feeBudget(r, 0, 0, 3061))
  assert.throws(() => feeBudget(r, 0, 100000000001, 0))
  assert.equal(feeBudget(r, 0, 0, 0).threshold, 0)
})
test('An immediate return ties up no capital, and a late refund is never counted as a kept dispute', () => {
  const r = compare(
    [
      { ...rows[0], returned: 0 },
      { ...rows[1], returned: 7 },
    ],
    0,
  )
  assert.equal(feeBudget(r, 1000, 0, 0).centDays, 480 * 7)
  assert.throws(() => feeBudget(r, 1000, 0, 1))
})
test('Supports maximum-size CSV without rounding the intermediate multiplication', () => {
  const r = compare(
    Array.from({ length: 10000 }, (_, i) => ({
      ...rows[0],
      gross: 10000000,
      bps: 10000,
      days: 90,
      returned: null,
      line: String(i),
    })),
    0,
  )
  assert.equal(feeBudget(r, 9999, 0, 0).financing, Math.ceil((9e12 * 0.9999) / 365))
})
