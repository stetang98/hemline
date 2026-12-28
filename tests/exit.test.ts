import assert from 'node:assert/strict'
import test from 'node:test'
import { localExit } from '../src/bound/exit.ts'
import { localProof } from '../src/bound/check.ts'
import { coordinates } from '../src/bound/save.ts'
import record from '../evidence/exit-order.json' with { type: 'json' }
import history from '../evidence/history/exit.json' with { type: 'json' }
import type { RecordJoint } from '../src/joint/types.ts'
test('Saved payout reconciles and cannot borrow an earlier archive', async () => {
  const p = await localExit()
  assert.equal(p.calls, 5)
  assert.equal(p.transfers, 3)
  const sample = record as RecordJoint & { pool: { manifest: string } }
  await assert.rejects(localProof(sample))
  const copy = structuredClone(sample)
  copy.pool.creator = copy.steps[4].source
  await assert.rejects(localProof(copy, history))
  const edited = structuredClone(history)
  edited.transactions[4].eventsXdr = edited.transactions[3].eventsXdr
  await assert.rejects(localProof(sample, edited))
})
test('Personalization accepts only a public reference and address-shaped text', () => {
  const { id, pool } = record
  assert.equal(coordinates(id, pool.creator), id + '-' + pool.creator)
  for (const bad of ['0', '01', '18446744073709551616', id + '-other'])
    assert.throws(() => coordinates(bad, pool.creator))
  for (const bad of ['S' + pool.creator.slice(1), pool.creator + '"', '', pool.creator.toLowerCase()])
    assert.throws(() => coordinates(id, bad))
})
