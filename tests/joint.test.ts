import test from 'node:test'
import assert from 'node:assert/strict'
import data from '../evidence/joint-order.json' with { type: 'json' }
import { type RecordJoint } from '../src/joint/types.ts'
import { frames, totals, candidates, sum, all, indices } from '../src/joint/model.ts'
import { received, warehouseFile } from '../src/joint/returns.ts'

const r = data as RecordJoint
test('Only matching decisions release the five commissions to the store, line 6 survives its claim', () => {
  const rows = frames(r)
  assert.deepEqual(
    rows.map((p) => [p.store_ok, p.desk_ok, p.voided, p.paid]),
    [
      [0, 0, 0, 0],
      [63, 0, 0, 0],
      [63, 31, 31, 0],
      [63, 31, 31, 32],
    ],
  )
  const m = rows.map(totals)
  assert.deepEqual(
    m.map((v) => v.held),
    [90000000n, 90000000n, 20000000n, 0n],
  )
  assert.deepEqual(
    m.map((v) => v.store),
    [0n, 0n, 70000000n, 70000000n],
  )
  assert.equal(m[3].creator, 20000000n)
  const t = r.pool.cutoffs[5]
  assert.equal(candidates(rows[2], t - 1, 'desk'), 32)
  assert.equal(candidates(rows[2], t, 'desk'), 0)
  assert.equal(candidates(rows[2], t - 1, 'release'), 0)
  assert.equal(candidates(rows[2], t, 'release'), 32)
  assert.equal(candidates(rows[3], t + 1, 'release'), 0)
})
test('Clock, role, amount, and partial vote substitutions invalidate the replay', () => {
  for (const f of [
    (a: RecordJoint) => (a.steps[1].mask = 31),
    (a: RecordJoint) => (a.steps[3].source = a.pool.creator),
    (a: RecordJoint) => (a.steps[1].at = a.pool.cutoffs[5]),
    (a: RecordJoint) => (a.steps[3].at = a.pool.cutoffs[5] - 1),
    (a: RecordJoint) => (a.pool.fees[0] = '1'),
    (a: RecordJoint) => a.pool.cutoffs[3]++,
    (a: RecordJoint) => (a.pool.store_ok = 31),
    (a: RecordJoint) => (a.steps[0].hash = a.steps[1].hash),
  ]) {
    const changed = structuredClone(r)
    f(changed)
    assert.throws(() => frames(changed))
  }
})
test('Any combination of six received lines preserves money, including reversed order and zero receipts', () => {
  for (let m = 0; m < 64; m++) {
    const file = warehouseFile(r.id, 6, m)
    assert.equal(received(r.id, 6, file), m)
    assert.equal(sum(r.pool, m) + sum(r.pool, all(6) ^ m), 90000000n)
  }
  assert.equal(received(r.id, 16, warehouseFile(r.id, 16, 65535)), 65535)
  assert.deepEqual(indices(0x8001), [0, 15])
})
test('Import does not infer receipt from a claim, restock flag, duplicate, foreign order or partial count', () => {
  const file = warehouseFile(r.id, 6, 31)
  const data = JSON.parse(file)
  assert.equal(received(r.id, 6, JSON.stringify({ ...data, items: [{ ...data.items[0], restock: 1 }] })), 0)
  for (const bad of [
    '{}',
    'oops',
    file.replace(r.id, '3'),
    file.replace('Return Update', 'Order Update'),
    file.replace('quantity_received": 0', 'quantity_received": 2'),
    file.replace('quantity": 1', 'quantity": 2'),
    file.replace('-6"', '-1"'),
    file.replace('-6"', '-9"'),
    ' '.repeat(8193) + file,
  ]) {
    assert.throws(() => received(r.id, 6, bad))
  }
})
