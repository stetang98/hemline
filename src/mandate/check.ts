import { attest } from '../attest.ts'
import { readMandate, readPool } from '../joint/client.ts'
import { verifyMandate, checkMandateArchive } from '../joint/mandate-proof.ts'
import { assertState, samePool } from '../joint/model.ts'
import type { RecordJoint } from '../joint/types.ts'
import deployment from './deployment.ts'
import { consent, sameTerms } from './terms.ts'
import referenceHistory from '../../evidence/history/mandate.json' with { type: 'json' }
export async function checkCreator(r: RecordJoint, live: boolean, history = referenceHistory) {
  const { mandate } = consent(r)
  const { contract } = deployment
  const local = await checkMandateArchive(contract, r, history)
  assertState(
    local.calls === 5 && local.transfers === 3,
    'Incorrect number of signed decisions or transfers.',
  )
  if (!live) return { ...local, online: null }
  const code = await attest('mandate')
  const [m, p, proof] = await Promise.all([
    readMandate(contract, r.id),
    readPool(contract, r.id),
    verifyMandate(contract, r),
  ])
  assertState(
    samePool(p, r.pool) && sameTerms(mandate, m),
    'The signed nomination or funded pool differs from Testnet.',
  )
  assertState(proof.fees.length === 5 && proof.fees.every((f) => /^[1-9][0-9]*$/.test(f)))
  return { ...local, online: { ...proof, code, charged: proof.fees.reduce((sum, f) => sum + BigInt(f), 0n) } }
}
