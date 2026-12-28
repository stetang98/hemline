import test from 'node:test'
import assert from 'node:assert/strict'
import { localProof } from '../src/bound/check.ts'
import receipt from '../evidence/bound-order.json' with { type: 'json' }
import deployment from '../evidence/bound-deployment.json' with { type: 'json' }
import history from '../evidence/history/bound.json' with { type: 'json' }
import type { RecordJoint } from '../src/joint/types.ts'
import { checkMandateArchive } from '../src/joint/mandate-proof.ts'
import { commitment, swapped } from '../src/bound/manifest.ts'
test('Bound Testnet archive signs the published item list with all four decisions', async () => {
  assert.deepEqual(await localProof(), { calls: 5, transfers: 3 })
  const m = await commitment(receipt.id, swapped(receipt.id))
  const altered = structuredClone(receipt)
  altered.pool.manifest = m
  await assert.rejects(checkMandateArchive(deployment.contract, altered as RecordJoint, history, m))
})
