import type { Report } from './policy.ts'

// Compare on the same set of rows. All money is in cents, and rates are basis points.
export function feeBudget(report: Report, rate: number, operations: number, disputed: number) {
  if (
    ![rate, operations, disputed].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    rate > 10000 ||
    operations > 100000000000
  )
    throw Error('Use a rate from 0 to 100% and nonnegative costs up to $1 billion.')
  if (disputed > report.keptFees)
    throw Error('Disputed fees cannot exceed the commissions on kept items in these rows.')
  let centDays = 0,
    cartDays = 0,
    fees = 0
  for (const { row, deadline, baseline, fee } of report.details) {
    fees += fee
    centDays += fee * Math.min(deadline, row.returned ?? deadline)
    cartDays += fee * Math.min(baseline, row.returned ?? baseline)
  }
  // Max input can exceed Number.MAX_SAFE_INTEGER in the intermediate product.
  // Round up once: the minimum number of whole cents that covers this cost.
  const denominator = 365n * 10000n
  const financing = Number((BigInt(centDays) * BigInt(rate) + denominator - 1n) / denominator)
  const threshold = operations + financing
  return { fees, centDays, cartDays, financing, threshold, gap: Math.max(0, threshold - disputed) }
}

export function hundredths(raw: string) {
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(raw.trim()))
    throw Error('Enter a nonnegative value with up to two decimal places in each field.')
  const [whole, fraction = ''] = raw.trim().split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}
