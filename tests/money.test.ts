import { test } from 'node:test'
import assert from 'node:assert/strict'
import { amount, basket, fee, totals } from '../src/money'
test('1 stroop and values above safe JS precision survive formatting and floor', () => {
  assert.equal(amount(1n), '0.0000001')
  assert.equal(amount(10_000_000n), '1.00')
  assert.equal(amount(123456789123456789n), '12345678912.3456789')
  assert.equal(fee({ gross: '31', bps: 1000 }), 3n)
})
test('all nine terminal and pending combinations fully reconcile without dust', () => {
  for (const a of [0, 1, 2] as const)
    for (const b of [0, 1, 2] as const) {
      const lines = basket.map((t, i) => ({ ...t, creator: 'A', unlock: 1, status: i ? b : a }))
      const t = totals({ lines })
      assert.equal(t.held + t.seller + t.creators + t.returned, 1200000000n)
      assert.equal(t.creators, (a === 2 ? 108000000n : 0n) + (b === 2 ? 48000000n : 0n))
      assert.equal(t.returned, (a === 1 ? 720000000n : 0n) + (b === 1 ? 480000000n : 0n))
      if (a === 1 && b === 2) assert.equal(t.seller, 432000000n)
    }
})
