import './style.css'
import './joint/board.css'
import './match.css'
import { safe } from './lib'
import { csv, downloadCSV } from './export'
import { hundredths } from './fee-cost'
import { reconcile } from './reconcile'
import fixed from '../evidence/mandate-order.json' with { type: 'json' }

const el = (id: string) => document.getElementById(id)!
const field = (id: string) => el(id) as HTMLInputElement
const display = (id: string, v: string) => {
  el(id).textContent = v
}
const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const usd = (cents: number) => fmt.format(cents / 100)
type Report = ReturnType<typeof reconcile>
type Mode = 'offset' | 'disagree' | 'agree' | 'late' | 'private'
const labels = {
  matched: 'Match',
  storeOnly: 'Claim only',
  deskOnly: 'Desk only',
  late: 'Late',
  clear: 'No claim',
}
const pageSize = 8
let report: Report | undefined,
  mode: Mode = 'disagree',
  page = 0,
  filtered = false,
  revision = 0
const examples = [...document.querySelectorAll<HTMLButtonElement>('[data-case]')]
function sample(kind: Mode) {
  if (kind === 'offset')
    return [
      'order,line,fee_usd,window_days,claim_day,scheduled_usd\nB1,F1,5.00,14,2,5.00\nB2,F2,5.00,14,,0.00\n',
      'order,line,receipt_day\nB2,F2,\nB1,F1,4\n',
    ] as const
  const shop = ['order,line,fee_usd,window_days,claim_day']
  const desk = ['order,line,receipt_day']
  fixed.pool.fees.forEach((stroops, i) => {
    const fee = Number(stroops) / 10000000
    const claim = kind === 'agree' && i === 5 ? '' : '3'
    const receipt = i === 5 ? (kind === 'late' ? '7' : '') : '4'
    shop.push(`A1,F${i + 1},${fee.toFixed(2)},${i === 5 ? 7 : 30},${claim}`)
    desk.splice(1, 0, `A1,F${i + 1},${receipt}`)
  })
  return [shop.join('\n') + '\n', desk.join('\n') + '\n'] as const
}

function difference(r: Report['rows'][number]) {
  return r.scheduled === undefined ? 0 : (r.status === 'matched' ? 0 : r.fee) - r.scheduled
}
function drawTable() {
  if (!report) return
  const rows = filtered
    ? report.rows.filter((r) => (r.status !== 'matched' && r.status !== 'clear') || difference(r) !== 0)
    : report.rows
  const start = page * pageSize,
    slice = rows.slice(start, start + pageSize)
  const when = (day: number | null) => (day === null ? '—' : 'D' + day)
  el('unitrows').innerHTML =
    slice
      .map(
        (r) =>
          `<tr><th scope="row">${safe(r.line)}<small>${safe(r.order)} · D${r.window}</small></th><td>${usd(r.fee)}</td><td>${when(r.claim)}</td><td>${when(r.receipt)}</td><td><span class="${r.status}">${labels[r.status]}</span>${difference(r) ? `<small class="shift">${difference(r) > 0 ? '+' : '−'}${usd(Math.abs(difference(r)))}</small>` : ''}</td></tr>`,
      )
      .join('') || '<tr><td colspan="5">No exceptions in these rows.</td></tr>'
  el('pages').hidden = rows.length <= pageSize
  display('page', `${start + 1}–${start + slice.length} / ${rows.length}`)
  ;(el('prev') as HTMLButtonElement).disabled = !page
  ;(el('next') as HTMLButtonElement).disabled = start + slice.length >= rows.length
  el('filter').setAttribute('aria-pressed', String(filtered))
  display('filter', filtered ? 'All lines' : 'Exceptions only')
}
function compare() {
  if (!report) return
  const { total, matched } = report
  const scheduled = field('scheduled').value.trim(),
    costs = field('costs').value.trim()
  if (!scheduled || !costs) return display('delta', 'No estimate until both amounts are supplied.')
  try {
    const current = hundredths(scheduled),
      extra = hundredths(costs)
    if (current > total || extra > 100000000000)
      throw Error('Scheduled fees must be within the original total. Use costs up to $1 billion.')
    const change = current - (total - matched),
      net = change - extra
    const effect =
      net === 0
        ? 'Store outlay is unchanged.'
        : `Store outlay would be ${usd(Math.abs(net))} ${net > 0 ? 'lower' : 'higher'} after costs.`
    display(
      'delta',
      (change === 0
        ? 'Batch totals agree. Check individual lines.'
        : `${usd(Math.abs(change))} ${change > 0 ? 'less' : 'more'} would go to the creator. `) +
        ' ' +
        effect +
        ' Verify exceptions before changing a payout.',
    )
  } catch (err) {
    display('delta', err instanceof Error ? err.message : 'Review your amounts.')
  }
}
function draw(r: Report) {
  report = r
  page = 0
  filtered = false
  const demo = mode !== 'private'
  const exceptions = r.storeOnly + r.deskOnly + r.late
  display('heading', demo ? 'Fictional example' : 'Your local comparison')
  display(
    'sub',
    `${r.orders} order${r.orders === 1 ? '' : 's'} · ${r.rows.length} line${r.rows.length === 1 ? '' : 's'} · ${r.mixed} mixed order${r.mixed === 1 ? '' : 's'}`,
  )
  display(
    'timing',
    'D = day from funding. The day below each line is its deadline. A dash means no recorded event.',
  )
  display('total', usd(r.total))
  display('matched', usd(r.matched))
  display('payout', usd(r.total - r.matched))
  display('exceptions', usd(exceptions))
  display(
    'quick',
    (demo ? 'Example' : 'Local CSV') +
      ' · Creator ' +
      usd(r.total - r.matched) +
      ' · To review ' +
      usd(exceptions),
  )
  const checks = [
    r.storeOnly && usd(r.storeOnly) + ' claimed by the store only',
    r.deskOnly && usd(r.deskOnly) + ' received by the desk only',
    r.late && usd(r.late) + ' at or after cutoff',
  ].filter(Boolean)
  display(
    'advice',
    exceptions
      ? `Review ${checks.join(', ')}. The creator keeps these fees under this rule.`
      : 'Both exports agree. A second signature would make no difference to these cancellations.',
  )
  const c = r.comparison
  field('scheduled').readOnly = !!c
  if (c)
    display(
      'advice',
      c.changes === 0
        ? 'All scheduled lines match this rule. Review any missing or late evidence separately.'
        : `Compared with the scheduled amounts, ${c.changes} fees change. ${usd(c.lower)} less on some lines and ${usd(c.higher)} more on others. The table shows each change from schedule.`,
    )
  el('proof').hidden = mode !== 'disagree'
  display(
    'caption',
    mode === 'offset'
      ? 'Illustration · Two $5 fees, two orders. One returned line is still scheduled for payment. One unclaimed line has no scheduled fee. Checking only the $5 batch total misses both.'
      : demo
        ? 'Illustration · The fees mirror our Testnet amounts. Dates are fictional. Keeping the payout unchanged pays $9.00. Canceling the entire order pays $0.00. Five timely matches leave $2.00 for the creator.'
        : 'Local projection only · The totals assume all windows have closed. The example on Stellar is separate. Check the agreement and each exception with the other party.',
  )
  field('scheduled').value = c ? (c.scheduled / 100).toFixed(2) : demo ? '9.00' : ''
  field('costs').value = demo ? '0.00' : ''
  el('results').hidden = false
  drawTable()
  compare()
}
function reset(next: Mode) {
  revision++
  mode = next
  report = undefined
  display('alert', '')
  for (const id of ['scheduled', 'costs']) field(id).value = ''
  for (const id of [
    'unitrows',
    'quick',
    'page',
    'advice',
    'payout',
    'matched',
    'exceptions',
    'total',
    'sub',
    'delta',
  ])
    el(id).replaceChildren()
  el('results').hidden = true
  el('files').hidden = mode !== 'private'
  display('choose', mode === 'private' ? 'Back to example' : 'Compare two CSVs')
  el('choose').setAttribute('aria-expanded', String(mode === 'private'))
  for (const b of examples) b.setAttribute('aria-pressed', String(mode === b.dataset.case))
}
function select(next: Mode) {
  reset(next)
  field('shop').value = ''
  field('desk').value = ''
  if (next !== 'private') draw(reconcile(...sample(next)))
  else display('alert', 'Select both files to start. Each new selection replaces the previous result.')
}
async function read() {
  reset('private')
  const token = revision
  const files = [field('shop').files?.[0], field('desk').files?.[0]]
  if (!files[0] || !files[1]) return display('alert', 'Select both files to start.')
  try {
    if (files[0].size > 2_000_000 || files[1].size > 2_000_000) throw Error('Use files up to 2 MB each.')
    const [shop, desk] = await Promise.all([files[0].text(), files[1].text()])
    if (token !== revision) return
    draw(reconcile(shop, desk))
  } catch (err) {
    if (token === revision)
      display('alert', err instanceof Error ? err.message : 'The files could not be read.')
  }
}
for (const b of examples) b.onclick = () => select(b.dataset.case as Mode)
el('choose').onclick = () => select(mode === 'private' ? 'disagree' : 'private')
for (const [i, k] of ['store', 'desk'].entries())
  (el(k + '-offset') as HTMLAnchorElement).href =
    'data:text/csv;charset=utf-8,' + encodeURIComponent(sample('offset')[i])
el('clear').onclick = () => select('private')
for (const [i, key] of ['shop', 'desk'].entries()) {
  field(key).onchange = read
  ;(el(key + '-example') as HTMLAnchorElement).href =
    'data:text/csv;charset=utf-8,' + encodeURIComponent(sample('disagree')[i])
}
for (const key of ['scheduled', 'costs']) field(key).oninput = compare
el('prev').onclick = () => {
  page--
  drawTable()
}
el('next').onclick = () => {
  page++
  drawTable()
}
el('filter').onclick = () => {
  filtered = !filtered
  page = 0
  drawTable()
}
el('save').onclick = () => {
  if (!report) return
  const r = report
  downloadCSV(
    'hemline-review.csv',
    csv([
      [
        'scenario',
        'orders',
        'units',
        'mixed_orders',
        'total_cents',
        'matched_cents',
        'store_only_cents',
        'desk_only_cents',
        'late_cents',
        'clear_cents',
        'creator_cents',
        ...(r.comparison ? ['scheduled_cents', 'changed_lines', 'lower_cents', 'higher_cents'] : []),
      ],
      [
        mode === 'private' ? 'Imported' : 'Fictional-' + mode,
        r.orders,
        r.rows.length,
        r.mixed,
        r.total,
        r.matched,
        r.storeOnly,
        r.deskOnly,
        r.late,
        r.clear,
        r.total - r.matched,
        ...(r.comparison
          ? [r.comparison.scheduled, r.comparison.changes, r.comparison.lower, r.comparison.higher]
          : []),
      ],
    ]),
  )
}
window.addEventListener('pagehide', () => select('disagree'))
select('disagree')
