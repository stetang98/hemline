/** Historical prices and commissions are in cents. Days are measured from the order date. */
export type Row = {
  order: string
  line: string
  gross: number
  bps: number
  days: number
  returned: number | null
}

export type Report = {
  orders: number
  lines: number
  mixed: number
  keptFees: number
  earlyFees: number
  feeDays: number
  extraLateCount: number
  extraLateGross: number
  extraLateFees: number
  beyondCount: number
  details: Array<{
    row: Row
    baseline: number
    deadline: number
    fee: number
    status: 'kept' | 'refunded' | 'late' | 'beyond'
  }>
}

const header = 'order,line,price,creator_bps,window_days,refund_day'
const maxRows = 10_000
const identifier = /^[A-Za-z0-9_-]{1,32}$/

function invalid(n: number, message: string): never {
  throw new Error(`Row ${n}: ${message}`)
}

function inRange(value: number, min: number, max: number) {
  return Number.isInteger(value) && value >= min && value <= max
}

// Validate both entry points so even manually supplied rows stay within the arithmetic bounds.
function validate(row: Row, n: number, seen: Set<string>) {
  if (n > maxRows + 1) invalid(n, 'Use at most 10,000 data rows.')
  if (!row) invalid(n, 'An order line is required.')
  for (const field of ['order', 'line'] as const) {
    if (typeof row[field] !== 'string' || !identifier.test(row[field]))
      invalid(n, `${field} must use 1–32 ASCII letters, digits, underscores or hyphens.`)
  }
  const pair = row.order + ':' + row.line
  if (seen.has(pair)) invalid(n, 'Duplicate order and line pair.')
  seen.add(pair)

  if (!inRange(row.gross, 1, 10_000_000))
    invalid(n, 'price must be 0.01 to 100000.00 with at most two decimal places.')
  if (!inRange(row.bps, 1, 10_000)) invalid(n, 'creator_bps must be a whole number from 1 to 10000.')
  if (!inRange(row.days, 1, 90)) invalid(n, 'window_days must be a whole number from 1 to 90.')
  if (row.returned !== null && !inRange(row.returned, 0, 365))
    invalid(n, 'refund_day must be blank or a whole number from 0 to 365.')
}

// None of the six fields permits embedded commas, quotes or newlines. Only outer quotes are optional.
function cells(line: string, n: number) {
  const fields = line.split(',', 7)
  if (fields.length !== 6) invalid(n, 'Expected exactly six columns.')
  return fields.map((field) => {
    if (!field.includes('"')) return field
    if (!/^"[^"]*"$/.test(field)) invalid(n, 'Check the quotes around each field.')
    return field.slice(1, -1)
  })
}

function cents(price: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(price)
  if (!match) return NaN
  return Number(match[1] + (match[2] ?? '').padEnd(2, '0'))
}

function integer(field: string) {
  return /^\d+$/.test(field) ? Number(field) : NaN
}

export function parseOrders(csv: string): Row[] {
  // Bound allocation even on a file full of blank lines. Allow one final record separator.
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/, maxRows + 3)
  if (cells(lines[0], 1).join(',') !== header) invalid(1, `Expected the header ${header}.`)
  if (lines.at(-1) === '') lines.pop()
  if (lines.length === 1) invalid(2, 'Include at least one order line.')

  const seen = new Set<string>()
  const rows: Row[] = []
  for (let i = 1; i < lines.length; i++) {
    const [order, line, price, bps, days, refund] = cells(lines[i], i + 1)
    const row = {
      order,
      line,
      gross: cents(price),
      bps: integer(bps),
      days: integer(days),
      returned: refund === '' ? null : integer(refund),
    }
    validate(row, i + 1, seen)
    rows.push(row)
  }
  return rows
}

export function compare(rows: Row[], floorDays: number): Report {
  if (!inRange(floorDays, 0, 90)) throw new Error('The floor must be a whole number from 0 to 90 days.')
  const orders = new Map<string, { baseline: number; kept: boolean; refunded: boolean }>()
  const seen = new Set<string>()
  for (const [i, row] of rows.entries()) {
    validate(row, i + 2, seen)
    const order = orders.get(row.order) ?? { baseline: 0, kept: false, refunded: false }
    order.baseline = Math.max(order.baseline, row.days)
    if (row.returned === null) order.kept = true
    else order.refunded = true
    orders.set(row.order, order)
  }

  const report: Report = {
    orders: orders.size,
    lines: rows.length,
    mixed: 0,
    keptFees: 0,
    earlyFees: 0,
    feeDays: 0,
    extraLateCount: 0,
    extraLateGross: 0,
    extraLateFees: 0,
    beyondCount: 0,
    details: [],
  }
  for (const order of orders.values()) {
    if (order.kept && order.refunded) report.mixed++
  }

  for (const row of rows) {
    const { baseline } = orders.get(row.order)!
    const deadline = Math.min(baseline, Math.max(floorDays, row.days))
    // At most 10^11 before division and 8.9 × 10^12 total cent-days, both safe integers.
    const fee = Math.floor((row.gross * row.bps) / 10_000)
    let status: Report['details'][number]['status']
    if (row.returned === null) {
      status = 'kept'
      report.keptFees += fee
      if (deadline < baseline) {
        report.earlyFees += fee
        report.feeDays += fee * (baseline - deadline)
      }
    } else if (row.returned >= baseline) {
      status = 'beyond'
      report.beyondCount++
    } else if (row.returned >= deadline) {
      status = 'late'
      report.extraLateCount++
      report.extraLateGross += row.gross
      report.extraLateFees += fee
    } else {
      status = 'refunded'
    }
    report.details.push({ row, baseline, deadline, fee, status })
  }
  return report
}
