import { compare, parseOrders } from './policy.ts'
import { planFromReport, type Plan } from './policy-transfer.ts'
import { amount, fee } from './money.ts'
import type { Terms } from './types.ts'

export const day = 86400
export const fastDay = 4
// Only the *bundled* catalogue may use query parameters. Local CSV data never enters a URL.
export function samplePlan(sampleCSV: string, order: string, minimum: string | null) {
  if (!minimum || !/^(0|[1-9]\d?)$/.test(minimum)) throw Error('Invalid sample minimum.')
  return planFromReport(compare(parseOrders(sampleCSV), Number(minimum)), order)
}

export function basisPoints(input: string) {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(input)) throw Error('Use a percentage with at most two decimal places.')
  const [whole, frac = ''] = input.split('.')
  const bps = Number(whole) * 100 + Number(frac.padEnd(2, '0'))
  if (bps < 1 || bps > 10000) throw Error('Use a rate from 0.01% to 100%.')
  return bps
}
export function schedule(p: Plan, fast: boolean): Terms[] {
  return p.lines.map((t) => ({
    gross: String(BigInt(t.cents) * 100000n),
    bps: t.bps,
    creator: '',
    window: t.days * (fast ? fastDay : day),
  }))
}
export function planSummary(p: Plan) {
  const t = schedule(p, false)
  const gross = t.reduce((s, r) => s + BigInt(r.gross), 0n)
  const fees = t.reduce((s, r) => s + fee(r), 0n)
  return { gross: amount(gross), fees: amount(fees), outside: amount(gross - fees) }
}
