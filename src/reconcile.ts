type Status = 'matched' | 'storeOnly' | 'deskOnly' | 'late' | 'clear'

type ShopLine = {
  order: string
  line: string
  fee: number
  window: number
  claim: number | null
  scheduled?: number
}

type Report = {
  rows: (ShopLine & { receipt: number | null; status: Status })[]
  total: number
  matched: number
  storeOnly: number
  deskOnly: number
  late: number
  clear: number
  orders: number
  mixed: number
  comparison?: { scheduled: number; lower: number; higher: number; changes: number }
}

const headers = {
  Shop: 'order,line,fee_usd,window_days,claim_day',
  Desk: 'order,line,receipt_day',
}
const maxRows = 10_000
// Keep IDs case-sensitive, exclude the pair separator, and reject spreadsheet formula prefixes.
const identifier = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,31}$/

function parse<T>(csv: string, source: keyof typeof headers, read: (cells: string[], where: string) => T) {
  if (typeof csv !== 'string' || csv.length > 2_000_000)
    throw new Error(`${source} CSV must be text up to 2 MB.`)
  if (csv.includes('"')) throw new Error(`${source} CSV must use simple, unquoted fields.`)

  // Limit both splits before allocating arrays. Allow a BOM and one final record separator.
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/, maxRows + 3)
  if (lines.at(-1) === '') lines.pop()
  const header =
    source === 'Shop' && lines[0] === headers.Shop + ',scheduled_usd' ? lines[0] : headers[source]
  if (lines[0] !== header) throw new Error(`${source} CSV must start with the exact header ${header}.`)
  if (lines.length < 2 || lines.length > maxRows + 1)
    throw new Error(`${source} CSV requires 1 to 10,000 data rows.`)

  const width = header.split(',').length
  const records = new Map<string, T>()
  for (let i = 1; i < lines.length; i++) {
    const where = `${source} row ${i + 1}`
    const cells = lines[i].split(',', width + 1)
    if (cells.length !== width) throw new Error(`${where} must have exactly ${width} columns.`)
    const [order, line] = cells
    if (!identifier.test(order) || !identifier.test(line))
      throw new Error(
        `${where} needs opaque order and line IDs of 1–32 ASCII letters, digits, underscores or hyphens. A hyphen cannot come first.`,
      )
    const key = order + ':' + line
    if (records.has(key)) throw new Error(`${where} has a duplicate order and line pair.`)
    records.set(key, read(cells, where))
  }
  return records
}

function cents(field: string, where: string) {
  const parts = /^(\d+)(?:\.(\d{1,2}))?$/.exec(field)
  // Convert decimal digits directly so no binary fraction is rounded to a cent.
  const fee = parts ? Number(parts[1] + (parts[2] ?? '').padEnd(2, '0')) : NaN
  if (!(fee >= 1 && fee <= 10_000_000))
    throw new Error(`${where} needs fee_usd from 0.01 to 100000.00 with at most two decimal places.`)
  return fee
}

function day(field: string, where: string, column: 'claim_day' | 'receipt_day') {
  if (field === '') return null
  if (!/^\d+$/.test(field) || Number(field) > 365)
    throw new Error(`${where} needs a blank ${column} or a whole day from 0 to 365.`)
  return Number(field)
}

function classify({ claim, window }: ShopLine, receipt: number | null): Status {
  if (claim === null && receipt === null) return 'clear'
  if ((claim !== null && claim >= window) || (receipt !== null && receipt >= window)) return 'late'
  if (claim === null) return 'deskOnly'
  if (receipt === null) return 'storeOnly'
  return 'matched'
}

/** One unit per order/line in each export. Days start at funding. Fees and status totals are USD cents. */
export function reconcile(shopCSV: string, deskCSV: string): Report {
  const shop = parse(shopCSV, 'Shop', ([order, line, price, days, claim, scheduled], where) => {
    const window = Number(days)
    if (!/^\d+$/.test(days) || window < 1 || window > 90)
      throw new Error(`${where} needs whole window_days from 1 to 90.`)
    const row: ShopLine = {
      order,
      line,
      fee: cents(price, where),
      window,
      claim: day(claim, where, 'claim_day'),
    }
    if (scheduled !== undefined) {
      const parts = /^(\d+)(?:\.(\d{1,2}))?$/.exec(scheduled)
      const amount = parts ? Number(parts[1] + (parts[2] ?? '').padEnd(2, '0')) : NaN
      if (!Number.isInteger(amount) || amount < 0 || amount > row.fee)
        throw Error(where + ' needs scheduled_usd between 0 and fee_usd with up to two decimal places.')
      row.scheduled = amount
    }
    return row
  })
  const desk = parse(deskCSV, 'Desk', (cells, where) => day(cells[2], where, 'receipt_day'))

  const report: Report = {
    rows: [],
    total: 0,
    matched: 0,
    storeOnly: 0,
    deskOnly: 0,
    late: 0,
    clear: 0,
    orders: 0,
    mixed: 0,
  }
  const orders = new Map<string, Set<Status>>()
  for (const [key, row] of shop) {
    const receipt = desk.get(key)
    // A blank day is explicit evidence of no record as of export. A missing row is an incomplete export.
    if (receipt === undefined) throw new Error(`Missing desk row for shop row ${report.rows.length + 2}.`)
    const status = classify(row, receipt)
    report.rows.push({ ...row, receipt, status })
    report.total += row.fee
    report[status] += row.fee
    if (row.scheduled !== undefined) {
      const c = (report.comparison ??= { scheduled: 0, lower: 0, higher: 0, changes: 0 })
      const change = (status === 'matched' ? 0 : row.fee) - row.scheduled
      c.scheduled += row.scheduled
      if (change !== 0) c.changes++
      if (change < 0) c.lower -= change
      else c.higher += change
    }
    const statuses = orders.get(row.order) ?? new Set<Status>()
    statuses.add(status)
    orders.set(row.order, statuses)
  }
  if (desk.size !== shop.size) throw new Error('Missing shop row for an order and line pair in the desk CSV.')

  report.orders = orders.size
  for (const statuses of orders.values()) {
    if (statuses.has('matched') && statuses.has('storeOnly')) report.mixed++
  }
  return report
}
