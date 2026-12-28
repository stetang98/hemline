import { attest } from '../attest.ts'
import { readPool } from './client.ts'
import { verifyJoint } from './proof.ts'
import { frames, samePool, assertState } from './model.ts'
import type { RecordJoint } from './types.ts'
import deployment from '../../evidence/joint-deployment.json' with { type: 'json' }

export async function liveProof(r: RecordJoint) {
  frames(r)
  const a = await attest('joint')
  const [current, proof] = await Promise.all([
    readPool(deployment.contract, r.id),
    verifyJoint(deployment.contract, r),
  ])
  assertState(samePool(current, r.pool), 'The recorded fees differ from the public order.')
  assertState(
    proof.fees.length === 4 && proof.fees.every((f) => /^[1-9][0-9]*$/.test(f)),
    'Missing fee data.',
  )
  return { code: a, ledger: proof.ledger, fees: proof.fees }
}
