import { fee } from '../money.ts'
import type { Terms } from '../types.ts'
import { checkEntry, type Entry } from './model.ts'

/** Convert validated retail terms to creator-only obligations, in stroops. */
export function reserveTerms(terms: Terms[]): Terms[] {
  if (terms.length < 1 || terms.length > 16) throw Error('Expected 1 to 16 fees for the reserve.')
  return terms.map((term) => {
    const commission = fee(term)
    if (commission <= 0n) throw Error('Each commission must be at least one stroop.')
    return { ...term, gross: commission.toString(), bps: 10_000 }
  })
}

/** A public quote can be funded by anyone. Only the funded order identifies the payer. */
export function isReserve(e: Entry): boolean {
  try {
    const { order, quote } = checkEntry(e)
    return !!order && order.buyer === quote.seller && quote.terms.every((t) => t.bps === 10_000)
  } catch {
    return false
  }
}
