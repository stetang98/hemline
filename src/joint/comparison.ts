import { attest } from '../attest.ts'
import { totals as orderTotals, unit } from '../money.ts'
import { replaySignedArchive } from '../offers/archive.ts'
import offers from '../offers/deployments.ts'
import type { Entry } from '../offers/model.ts'
import { verifyTrail } from '../offers/trail.ts'
import { checkArchive } from './archive.ts'
import { liveProof } from './check.ts'
import { frames, assertState, totals } from './model.ts'
import type { RecordJoint } from './types.ts'

// Two different deployments and sets of keys. Compare terms and all six timely
// store decisions, never a cooperative five-void order with a shorter last window.
export function matchedTerms(joint: RecordJoint, single: Entry) {
  const p = joint.pool,
    { order, quote } = single
  frames(joint)
  assertState(
    single.currency === 'USDC' &&
      order &&
      order.seller === order.buyer &&
      order.seller === quote.seller &&
      quote.funded,
    'Expected a funded store reserve.',
  )
  const creator = quote.terms[0]?.creator
  assertState(
    creator &&
      creator !== order.seller &&
      quote.terms.length === p.fees.length &&
      order.lines.length === p.fees.length &&
      quote.terms.every(
        (t, i) =>
          t.creator === creator &&
          t.gross === p.fees[i] &&
          t.bps === 10000 &&
          t.window === p.cutoffs[i] - p.opened &&
          order.lines[i].status === 1 &&
          order.lines[i].unlock - order.opened === t.window,
      ),
    'Expected the same six fees and deadlines with six store refunds.',
  )
  const solo = orderTotals(order),
    both = totals(p)
  assertState(
    solo.paid === both.total &&
      solo.returned === both.total &&
      solo.held === 0n &&
      both.held === 0n &&
      both.creator === 2n * unit &&
      both.store === 7n * unit,
    'Unexpected split.',
  )
  return { solo: solo.creators, joint: both.creator }
}
export async function compareRuns(joint: RecordJoint, single: Entry, live: boolean) {
  const delta = matchedTerms(joint, single)
  const solo = replaySignedArchive(single)
  const rows = solo.filter((r) => r.kind === 'refund')
  assertState(
    solo.length === 8 &&
      rows.length === 6 &&
      new Set(rows.map((r) => r.index)).size === 6 &&
      rows.every((r) => r.source === single.order!.seller && r.at < single.order!.lines[r.index!].unlock),
  )
  const saved = await checkArchive(joint)
  const calls = solo.length + saved.calls
  const transfers = solo.flatMap((r) => r.transfers).length + saved.transfers
  assertState(calls === 12 && transfers === 10)
  const result = { ...delta, calls, transfers }
  if (!live) return { ...result, ledgers: null }
  const [dual, one] = await Promise.all([
    liveProof(joint),
    (async () => {
      await attest('USDC')
      return verifyTrail(offers.USDC.contract, single.id, 'USDC', single.transactions, single)
    })(),
  ])
  return { ...result, ledgers: [one.ledger, dual.ledger] }
}
