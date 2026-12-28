import { reconcile } from './reconcile.ts'
import { hundredths } from './fee-cost.ts'

export const header = 'cycle,order,line,fee_usd,window_days,claim_day,receipt_day,scheduled_usd,agreed_usd'

function score() {
  return { under: 0, over: 0, errors: 0, paid: 0 }
}
function compare(s: ReturnType<typeof score>, paid: number, agreed: number) {
  s.paid += paid
  s.under += Math.max(agreed - paid, 0)
  s.over += Math.max(paid - agreed, 0)
  if (paid !== agreed) s.errors++
}

function cycle() {
  return {
    lines: 0,
    fees: 0,
    matched: 0,
    centDays: 0,
    fixes: 0,
    mistakes: 0,
    protected: 0,
    missed: 0,
    changed: 0,
    scheduled: score(),
    shop: score(),
    joint: score(),
  }
}

export type Cycle = ReturnType<typeof cycle>

// Keep the original schedule and the independently adjudicated decision separate.
// No source aliases are retained in the result. All amounts are cents.
export function audit(text: string) {
  if (text.length > 2_000_000 || text.includes('"')) throw Error('Use an unquoted CSV up to 2 MB.')
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/, 10003)
  if (rows.at(-1) === '') rows.pop()
  if (rows.shift() !== header || rows.length > 10000)
    throw Error('Use the template header and up to 10,000 lines.')
  const orders = new Map<string, string>()
  const data = rows.map((row, i) => {
    const parts = row.split(',', 10)
    const [batch, order, line, fee, days, claim, receipt, scheduled, agreed] = parts
    if (parts.length !== 9 || (batch !== '1' && batch !== '2'))
      throw Error('Expected nine fields and cycle 1 or 2 on row ' + (i + 2) + '.')
    if (orders.has(order) && orders.get(order) !== batch)
      throw Error('An order spans both cycles. Use distinct closed orders.')
    orders.set(order, batch)
    if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(agreed))
      throw Error('Missing or invalid agreed fee on row ' + (i + 2) + '.')
    return {
      batch,
      agreed: hundredths(agreed),
      store: [order, line, fee, days, claim, scheduled].join(','),
      desk: [order, line, receipt].join(','),
    }
  })
  // Reuse the same ID, amount, uniqueness, schedule and strict day-cutoff checks as the payout review.
  const { rows: lines } = reconcile(
    ['order,line,fee_usd,window_days,claim_day,scheduled_usd', ...data.map((r) => r.store)].join('\n'),
    ['order,line,receipt_day', ...data.map((r) => r.desk)].join('\n'),
  )
  const out = [cycle(), cycle()]
  lines.forEach((r, i) => {
    const { batch, agreed } = data[i]
    if (agreed !== 0 && agreed !== r.fee)
      throw Error('Agreed payout must be zero or the full unit fee on row ' + (i + 2) + '.')
    const c = out[Number(batch) - 1]
    const shop = r.claim !== null && r.claim < r.window ? 0 : r.fee
    const joint = r.status === 'matched' ? 0 : r.fee
    c.lines++
    c.fees += r.fee
    c.centDays += r.fee * (joint === 0 ? Math.max(r.claim!, r.receipt!) : r.window)
    if (joint === 0) c.matched++
    // Compare each line before summing. The desk can only restore a fee withheld
    // by the shop, so a fix recovers creator pay and a new mistake overpays it.
    const improvement = Math.abs(shop - agreed) - Math.abs(joint - agreed)
    if (improvement > 0) {
      c.fixes++
      c.protected += improvement
    } else if (improvement < 0) {
      c.mistakes++
      c.missed += -improvement
    }
    if (shop !== joint) c.changed++
    compare(c.scheduled, r.scheduled!, agreed)
    compare(c.shop, shop, agreed)
    compare(c.joint, joint, agreed)
  })
  if (out.some((c) => !c.lines))
    throw Error('Supply two closed cycles. A single period cannot establish repeatability.')
  return out
}

export type Costs = {
  minutes: number
  hourly: number
  desk: number
  annual: number
  network: number
  enforcement: number
}
export function budget(c: Cycle, input: Costs) {
  const { minutes, hourly, desk, annual, network, enforcement } = input
  if (
    ![minutes, hourly, desk, annual, network, enforcement].every(
      (v) => Number.isSafeInteger(v) && v >= 0 && v <= 1e9,
    ) ||
    minutes > 100000 ||
    annual > 10000
  )
    throw Error('Use nonnegative inputs up to 100,000 minutes, $10 million and 100% annual cost.')
  // Credit only invoiceable time that can actually be eliminated. Never treat a payout change as revenue.
  const labor = Math.floor((minutes * hourly) / 60)
  const financing = Number((BigInt(c.centDays) * BigInt(annual) + 3649999n) / 3650000n)
  const breakEven = financing + network
  return { labor, financing, offline: labor - desk, breakEven, onchain: enforcement - breakEven }
}
export function decision(cycles: Cycle[], costs: Costs[]) {
  if (cycles.length !== 2 || costs.length !== 2) throw Error('Supply two cost records.')
  const estimates = cycles.map((c, i) => budget(c, costs[i]))
  const check = Math.min(...estimates.map((v) => v.offline))
  const enforce = Math.min(...estimates.map((v) => v.onchain))
  const next = accuracy(cycles) ?? (check <= 0 ? 'cost' : enforce <= 0 ? 'local' : 'trial')
  return { estimates, check, enforce, next } as const
}

/** Give a decision about correctness even before the buyer supplies any cost data. */
export function accuracy(cycles: Cycle[]) {
  if (cycles.some((c) => c.joint.errors)) return 'stop'
  if (cycles.every((c) => !c.scheduled.errors)) return 'baseline'
  if (cycles.every((c) => !c.shop.errors)) return 'prorate'
  if (cycles.some((c) => !c.shop.errors || !c.scheduled.errors)) return 'review'
  return null
}
