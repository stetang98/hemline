import deployment from './deployment.ts'
import { checkCredit } from './credit.ts'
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
const original = receipt as RecordJoint & { pool: { manifest: string } }
export async function localProof(r = original, archive = history) {
  const digest = await commitment(r.id)
  consent(r)
  const result = await checkMandateArchive(contract, r, archive, digest)
  assertState(result.calls === 5 && result.transfers === 3, 'Unexpected number of calls or transfers.')
  return result
}
async function nomination(r: typeof original) {
  const code = await attest('bound')
  const m = await validateBinding(r.id, await readMandate(contract, r.id, true))
  assertState(sameTerms(consent(r).mandate, m) && r.pool.manifest === m.manifest, 'Unexpected signed terms.')
  return { code, m }
}
export async function liveProof(r = original, archive = history) {
  const local = await localProof(r, archive)
  const { code, m } = await nomination(r)
  const [pool, proof] = await Promise.all([
    readPool(contract, r.id, true),
    verifyMandate(contract, r, m.manifest),
  ])
  assertState(pool.manifest === m.manifest && samePool(pool, r.pool), 'Unexpected public pool.')
  assertState(proof.fees.length === 5 && proof.fees.every((f) => /^[1-9][0-9]*$/.test(f)))
  return {
    ...local,
    fees: proof.fees,
    code,
    ledger: proof.ledger,
    charged: proof.fees.reduce((n, f) => n + BigInt(f), 0n),
  }
}
export async function challenge(i = 4, j = 5, r = original) {
  const { m } = await nomination(r)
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

export async function creditForRelease(r: typeof original, fees: string[]) {
  const tx = r.steps[4]
  assertState(tx.kind === 'release' && tx.mask === 32 && r.pool.paid === 32 && r.pool.voided === 31)
  const credit = await checkCredit(tx.hash, r.pool.creator, r.pool.fees[5])
  assertState(
    credit.ledger === tx.ledger && credit.source === tx.source && credit.fee === fees[4],
    'Credit does not match the recorded release.',
  )
  return credit
}
