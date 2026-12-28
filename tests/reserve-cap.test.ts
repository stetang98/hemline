import assert from 'node:assert/strict'
import test from 'node:test'
import { unit } from '../src/money.ts'
import { reserveCap } from '../src/reserve-cap.ts'

const cent = unit / 100n

test('Only fully funded referrals fit under the cap', () => {
  assert.deepEqual(reserveCap('300', '0', '9'), { orders: 33n, remaining: 3n * unit, gap: 6n * unit })
  assert.deepEqual(reserveCap('300', '3', '9'), { orders: 33n, remaining: 0n, gap: 9n * unit })
  assert.deepEqual(reserveCap('0.30', '0.10', '0.1'), { orders: 2n, remaining: 0n, gap: 10n * cent })
  assert.deepEqual(reserveCap('10', '2.01', '4'), { orders: 1n, remaining: 399n * cent, gap: cent })
})

test('An exhausted or exceeded cap stops new referrals and includes any deficit in the gap', () => {
  assert.deepEqual(reserveCap('0', '0', '9'), { orders: 0n, remaining: 0n, gap: 9n * unit })
  assert.deepEqual(reserveCap('5', '6', '9'), { orders: 0n, remaining: -unit, gap: 10n * unit })
})

test('Blanks, invalid amounts and zero fees never give a capacity estimate', () => {
  for (const bad of ['', ' ', '-1', '1e2', '1.001', 'NaN', '10000000000']) {
    assert.throws(() => reserveCap(bad, '0', '1'))
    assert.throws(() => reserveCap('10', bad, '1'))
    assert.throws(() => reserveCap('10', '0', bad))
  }
  assert.throws(() => reserveCap('10', '0', '0.00'), /greater than zero/)
})
