// impact.com Lightning Pay public schedule, 2026-12-28. Treat day 7 as
// unresolved: the FAQ excludes "within 7 days" but the first tier starts at 7.
const tiers = [
  [15, 150],
  [30, 250],
  [40, 300],
  [50, 400],
  [60, 500],
  [70, 600],
  [80, 650],
  [90, 750],
  [105, 850],
  [120, 950],
] as const
export function advance(cents: number, days: number, paid: number, expense: number) {
  if (
    ![cents, days, paid, expense].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e9) ||
    cents === 0 ||
    paid > cents
  )
    throw Error('Check amounts. Use positive earnings up to $10 million and a fee no greater than earnings.')
  const tier = tiers.find(([end]) => days <= end)
  if (days < 8 || !tier) throw Error('Use 8–120 whole days. We exclude the ambiguous seven-day boundary.')
  const rate = tier[1]
  return { rate, published: Math.floor((cents * rate + 5000) / 10000), difference: paid - expense }
}
