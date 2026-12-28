import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspection, propose } from '../src/joint/inspection'
import { sum } from '../src/joint/model'
import r from '../evidence/mandate-order.json' with { type: 'json' }
test('mixed audit has one failed overall event and retains each item outcome', () => {
  const pair = inspection('1', 2, 1)
  assert.equal(pair.event, 'failed_audit')
  assert.equal(propose('1', 2, pair), 1)
  assert.equal(propose('1', 2, inspection('1', 2, 0)), 0)
  assert.equal(propose('1', 2, inspection('1', 2, 3)), 3)
  const mask = propose(r.id, 6, inspection(r.id, 6, 31))
  assert.equal(mask, r.pool.desk_ok)
  assert.equal(sum(r.pool, mask), 70000000n)
  assert.equal(sum(r.pool, 63 ^ mask), 20000000n)
})
test('all six-line permutations of passed items use mapped IDs in either order', () => {
  for (let mask = 0; mask < 64; mask++) {
    const event = inspection('99', 6, mask)
    assert.equal(propose('99', 6, event), mask)
    event.items.reverse()
    assert.equal(propose('99', 6, event), mask)
  }
})
test('pending or altered identities and incomplete evidence cannot propose a vote', () => {
  const run = (fn: (v: ReturnType<typeof inspection>) => unknown) => {
    const v = inspection('1', 2, 1)
    fn(v)
    assert.throws(() => propose('1', 2, v))
  }
  run((v) => (v.event = 'pending_audit'))
  run((v) => (v.items[0].auditStatus = 'pending_audit'))
  run((v) => (v.items[0].auditStatus = 'passed_audit'))
  run((v) => (v.event = 'passed_audit'))
  run((v) => (v.retailerID = 'other'))
  run((v) => (v.happyReturnsReturnID = 'other'))
  run((v) => (v.items[0].orderID = 'bad'))
  run((v) => (v.items[0].happyReturnsItemID = v.items[1].happyReturnsItemID))
  run((v) => (v.items[0].orderLineItemID = v.items[1].orderLineItemID))
  run((v) => (v.items[0] = v.items[1]))
  run((v) => v.items.pop())
})
