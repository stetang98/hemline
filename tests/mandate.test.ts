import { test } from 'node:test'
import assert from 'node:assert/strict'
import receipt from '../evidence/mandate-order.json' with { type: 'json' }
import type { RecordJoint } from '../src/joint/types.ts'
import { consent, sameTerms, ensureDemo } from '../src/mandate/terms.ts'
import { checkCreator } from '../src/mandate/check.ts'
import { totals } from '../src/joint/model.ts'
const r = receipt as RecordJoint
test('reconcile the actual five signed decisions and balances without RPC', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('network access'))
  assert.deepEqual(await checkCreator(r, false), { calls: 5, transfers: 3, online: null })
  const { states } = consent(r)
  assert.deepEqual(
    states.map((p) => totals(p).held),
    [90000000n, 90000000n, 20000000n, 0n],
  )
  assert.equal(totals(states[3]).creator, 20000000n)
})
test('nomination is tied to the creator, distinct transaction and strict funding window', () => {
  for (const alter of [
    (j: RecordJoint) => (j.steps[0].source = j.pool.store),
    (j: RecordJoint) => (j.steps[0].hash = j.steps[1].hash),
    (j: RecordJoint) => (j.steps[0].at = j.pool.opened - 3600),
    (j: RecordJoint) => (j.steps[0].kind = 'approve'),
    (j: RecordJoint) => (j.steps[0].mask = 1),
  ]) {
    const d = structuredClone(r)
    alter(d)
    assert.throws(() => consent(d))
  }
})
test('an invitation link cannot change expected recipient, price, time, identity or terms', () => {
  const { mandate: m } = consent(r)
  const last = m.expires - 1
  ensureDemo(m, m, last)
  assert.throws(() => ensureDemo(m, m, m.expires))
  assert.throws(() => ensureDemo(m, { ...m, creator: m.desk }, last))
  assert.throws(() => ensureDemo(m, { ...m, store: m.desk }, last))
  assert.throws(() => ensureDemo({ ...m, fees: m.fees.slice(1) }, m, last))
  assert.throws(() => ensureDemo({ ...m, windows: m.windows.toReversed() }, m, last))
  assert.equal(sameTerms(m, { ...m, desk: r.steps[4].source }), false)
  assert.equal(sameTerms(m, { ...m, expires: m.expires + 1 }), false)
})
