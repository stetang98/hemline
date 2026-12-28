import type { Report } from './policy.ts'

const version = 'hemline-policy-v1'
export type Plan = {
  version: typeof version
  lines: { cents: number; bps: number; days: number }[]
}

function hasOnly(value: unknown, ...keys: string[]): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  )
}

function line(value: unknown, index: number) {
  const item = `Item ${index + 1}`
  if (!hasOnly(value, 'cents', 'bps', 'days'))
    throw Error(`${item} must contain exactly the fields cents, bps and days.`)

  function whole(n: unknown, max: number, unit: string) {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > max)
      throw Error(`${item} requires a whole number from 1 to ${max} ${unit}.`)
    return n
  }
  const cents = whole(value.cents, 99_999, 'cents')
  const bps = whole(value.bps, 10_000, 'basis points')
  const days = whole(value.days, 90, 'days')

  // One basis point of one cent is 10 stroops. Only whole-cent fees survive the planner's rounding.
  if ((cents * bps) % 10_000 !== 0)
    throw Error(`${item} has a fractional-cent fee. Adjust the price or rate so the fee is in whole cents.`)
  return { cents, bps, days }
}

function plan(lines: unknown): Plan {
  if (!Array.isArray(lines) || lines.length !== 2) throw Error('Choose one order with exactly two items.')
  return { version, lines: lines.map(line) }
}

export function planFromReport(report: Report, order: string): Plan {
  const items = report.details.filter(({ row }) => row.order === order)
  return plan(items.map(({ row, deadline }) => ({ cents: row.gross, bps: row.bps, days: deadline })))
}

export function readPlan(text: string): Plan {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw Error('Use a valid JSON policy file exported by the planner.')
  }
  if (!hasOnly(data, 'version', 'lines')) throw Error('A policy must contain only version and lines.')
  if (data.version !== version)
    throw Error('Unsupported policy version. Export a new policy from the planner.')
  return plan(data.lines)
}
