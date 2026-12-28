import deployment from './deployment.ts'
import receipt from './record.ts'
import history from '../../evidence/history/bound.json' with { type: 'json' }
import { attest } from '../attest.ts'
import { readPool, readMandate, probeManifest, probeDesk } from '../joint/client.ts'
import { checkMandateArchive, verifyMandate } from '../joint/mandate-proof.ts'
import { samePool, assertState } from '../joint/model.ts'
import type { RecordJoint } from '../joint/types.ts'
import { sameTerms, consent } from '../mandate/terms.ts'
import { validateBinding, commitment, swapped } from './manifest.ts'
const { contract } = deployment
const r = receipt as RecordJoint & { pool: { manifest: string } }
export async function localProof() {
  const digest = await commitment(r.id)
  consent(r)
  const result = await checkMandateArchive(contract, r, history, digest)
  assertState(result.calls === 5 && result.transfers === 3, 'Unexpected number of calls or transfers.')
  return result
}
async function nomination() {
  const code = await attest('bound')
  const m = await validateBinding(r.id, await readMandate(contract, r.id, true))
  assertState(sameTerms(consent(r).mandate, m) && r.pool.manifest === m.manifest, 'Unexpected signed terms.')
  return { code, m }
}
export async function liveProof() {
  const local = await localProof()
  const { code, m } = await nomination()
  const [pool, proof] = await Promise.all([
    readPool(contract, r.id, true),
    verifyMandate(contract, r, m.manifest),
  ])
  assertState(pool.manifest === m.manifest && samePool(pool, r.pool), 'Unexpected public pool.')
  assertState(proof.fees.length === 5 && proof.fees.every((f) => /^[1-9][0-9]*$/.test(f)))
  return { ...local, code, ledger: proof.ledger, charged: proof.fees.reduce((n, f) => n + BigInt(f), 0n) }
}
export async function challenge(i = 4, j = 5) {
  const { m } = await nomination()
  const changed = await commitment(r.id, swapped(r.id, i, j))
  const [fund, vote, control, desk] = await Promise.all([
    probeManifest(contract, r.id, m, changed, 'reserve'),
    probeManifest(contract, r.id, m, changed, 'approve'),
    probeManifest(contract, r.id, m, m.manifest, 'control'),
    probeDesk(contract, r.id, m, r.steps[4].source),
  ])
  assertState(fund.code === 19 && vote.code === 19 && desk.code === 17 && control.code === 4)
  return { fund, vote, control, desk, changed }
}
