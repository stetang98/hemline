import { assertState, fees, windows, frames } from '../joint/model.ts'
import type { Mandate, Pool, RecordJoint } from '../joint/types.ts'

export function fromPool(p: Pool, expires: number): Mandate {
  return {
    creator: p.creator,
    store: p.store,
    desk: p.desk,
    fees: p.fees,
    windows: p.cutoffs.map((c) => c - p.opened),
    expires,
  }
}
export function sameTerms(a: Mandate, b: Mandate) {
  return (
    a.creator === b.creator &&
    a.store === b.store &&
    a.desk === b.desk &&
    a.expires === b.expires &&
    a.fees.length === b.fees.length &&
    a.windows.length === b.windows.length &&
    a.fees.every((f, i) => f === b.fees[i]) &&
    a.windows.every((w, i) => w === b.windows[i])
  )
}
export function consent(r: RecordJoint) {
  const [first, ...steps] = r.steps
  const states = frames({ ...r, steps })
  assertState(
    first.kind === 'nominate' &&
      first.mask === 0 &&
      first.source === r.pool.creator &&
      Number.isSafeInteger(first.at) &&
      first.at > 0 &&
      first.at < steps[0].at &&
      first.at + 3600 > steps[0].at &&
      Number.isSafeInteger(first.ledger) &&
      first.ledger > 0 &&
      first.ledger < steps[0].ledger &&
      /^[a-f0-9]{64}$/.test(first.hash) &&
      !steps.some((s) => s.hash === first.hash),
    'The creator nomination is missing or inconsistent.',
  )
  return { states, mandate: fromPool(r.pool, first.at + 3600) }
}
export function ensureDemo(m: Mandate, expected: { store: string; creator: string }, now: number) {
  assertState(
    m.store === expected.store && m.creator === expected.creator,
    'Store or creator differs from the expected account. Verify both outside this link.',
  )
  assertState(
    sameTerms(m, { ...m, fees, windows }),
    'Only the six published demo amounts and windows can be funded here.',
  )
  assertState(Number.isSafeInteger(m.expires) && m.expires > now, 'The funding invitation expired.')
}
