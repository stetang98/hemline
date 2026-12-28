import './style.css'
import './planner.css'
import { feeBudget, hundredths } from './fee-cost'
import { ordersForExport, showPlan } from './plan-panel'
import { ic, safe } from './lib'
import { compare, parseOrders, type Report } from './policy'
import { csv, downloadCSV } from './export'
import holdout from '../evidence/holdout.json' with { type: 'json' }
import sample from './orders.csv?raw'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T
const slider = el<HTMLInputElement>('floor'),
  file = el<HTMLInputElement>('file')
const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const usd = (n: number) => fmt.format(n / 100)
const days = (n: number) => n + ' day' + (n === 1 ? '' : 's')
const price = (n: number) => (n / 100).toFixed(2)
const PAGE = 12
const statuses = {
  kept: 'Kept',
  refunded: 'Refund covered',
  late: 'Missed cutoff',
  beyond: 'Late under both',
}
let rows = parseOrders(sample)
let isSample = true,
  page = 0,
  revision = 0
let report = compare(rows, 0)

function table() {
  const start = page * PAGE,
    end = Math.min(start + PAGE, rows.length)
  el('lines').innerHTML = report.details
    .slice(start, end)
    .map(({ row: r, baseline, deadline, status, fee }) => {
      const chart = `<div class="window-bars"><i style="width:${(deadline / baseline) * 100}%"></i></div>`
      return `<tr>
 <td><b>${safe(r.line)}</b><small>${safe(r.order)}</small></td><td>${usd(r.gross)}</td>
 <td><div class="window-measure">${baseline}d → ${deadline}d ${chart}</div></td>
 <td>${r.returned === null ? '—' : 'Day ' + r.returned}</td>
 <td>${usd(status === 'refunded' ? 0 : fee)}</td>
 <td><span class="status ${status}">${statuses[status]}</span></td>
 </tr>`
    })
    .join('')
  el('pages').hidden = rows.length <= PAGE
  el('page').textContent = `${start + 1}–${end} of ${rows.length}`
  el<HTMLButtonElement>('prev').disabled = page === 0
  el<HTMLButtonElement>('next').disabled = end >= rows.length
}
function estimate() {
  el('budget-source').textContent =
    (isSample ? 'Fictional sample' : 'Local CSV') +
    ' · ' +
    report.orders +
    ' orders · ' +
    usd(report.keptFees) +
    ' in kept-item fees'
  const read = (field: string) => hundredths(el<HTMLInputElement>(field).value)
  const panel = el('estimate')
  try {
    const disputed = read('disputed')
    const b = feeBudget(report, read('annual'), read('ops'), disputed)
    const note = !report.keptFees
      ? 'No kept commission to protect in these rows.'
      : !disputed
        ? 'No disputed fees entered. These rows alone do not justify a second signer.'
        : b.gap
          ? 'Even if every disputed fee were protected, costs would exceed that amount by ' + usd(b.gap) + '.'
          : 'At least ' +
            usd(b.threshold) +
            ' of ' +
            usd(disputed) +
            ' would have to be protected to cover these costs across both parties.'
    panel.innerHTML =
      '<div><small>Fee dollar-days</small><b>' +
      usd(b.centDays) +
      '</b><small>Cart hold · ' +
      usd(b.cartDays) +
      '</small></div><div><small>Funding cost</small><b>' +
      usd(b.financing) +
      '</b><small>On ' +
      usd(b.fees) +
      ' in total fees</small></div><div><small>Cost including operations</small><b>' +
      usd(b.threshold) +
      '</b><small>For all loaded rows</small></div><p>' +
      note +
      '</p>'
  } catch (error) {
    panel.textContent = error instanceof Error ? error.message : 'Review the cost inputs.'
  }
}
for (const id of ['annual', 'disputed', 'ops']) el(id).oninput = estimate
function refresh() {
  const floor = Number(slider.value)
  report = compare(rows, floor)
  showPlan(report, isSample, floor)
  estimate()
  const {
    orders,
    mixed,
    earlyFees,
    keptFees,
    feeDays,
    extraLateCount,
    extraLateGross,
    extraLateFees,
    beyondCount,
  } = report
  el('source').textContent =
    `${isSample ? 'Illustrative sample' : 'Local CSV'} · ${orders} ${orders === 1 ? 'order' : 'orders'} · ${rows.length} ${rows.length === 1 ? 'item' : 'items'} · ${mixed} mixed`
  el('days').textContent = floor ? days(floor) : 'Item terms'
  slider.setAttribute('aria-valuetext', el('days').textContent)
  el('end').textContent = days(Number(slider.max))
  el('days-saved').textContent = keptFees ? (feeDays / keptFees).toFixed(1) + ' days' : '—'
  el('early').textContent = usd(earlyFees)
  el('early-desc').textContent = `Of ${usd(keptFees)} total fees on kept items`
  el('late').textContent = usd(extraLateGross)
  el('late').classList.toggle('risk', extraLateCount > 0)
  el('late-desc').textContent =
    `${extraLateCount} additional late refund${extraLateCount === 1 ? '' : 's'} · ${usd(extraLateFees)} in fees already released`
  const locked = (whole: boolean) =>
    report.details.reduce((sum, { row, baseline, deadline }) => {
      const limit = whole ? baseline : deadline
      return sum + row.gross * Math.min(limit, row.returned ?? limit)
    }, 0)
  const initial = locked(true),
    item = locked(false)
  el('locked').textContent = 'Escrow duration × amount'
  el('explanation').textContent =
    usd(item) +
    ' vs ' +
    usd(initial) +
    ' in dollar-days held across all orders. Assumes immediate settlement at cutoff or earlier refund. This measures capital tied up, not revenue.'
  const floorNeeded = report.details.reduce(
    (d, { row, baseline }) =>
      row.returned !== null && row.returned < baseline && row.returned >= row.days
        ? Math.max(d, row.returned + 1)
        : d,
    0,
  )
  const showRisk = extraLateCount > 0
  el('hint').textContent = showRisk
    ? 'Some refunds would arrive after the item payout but before the whole cart would have settled.'
    : 'No additional refunds miss the cutoff in these rows. Longer holds can delay creator payouts.'
  el('cover').textContent = showRisk
    ? `Set minimum to ${floorNeeded} days →`
    : floor
      ? 'Restore item terms ↺'
      : 'Compare with cart hold →'
  el('cover').onclick = () => {
    slider.value = String(showRisk ? floorNeeded : floor ? 0 : slider.max)
    refresh()
  }
  el('caption').textContent =
    `${beyondCount} refund${beyondCount === 1 ? ' falls' : 's fall'} outside both schedules. Late items show the fee already released.`
  table()
}
function reset() {
  page = 0
  for (const id of ['annual', 'disputed', 'ops']) {
    const field = el<HTMLInputElement>(id)
    field.value = field.defaultValue
  }
  ordersForExport(rows)
  slider.value = '0'
  slider.max = String(rows.reduce((d, r) => Math.max(d, r.days), 1))
  el('input-error').hidden = true
  refresh()
}
el<HTMLAnchorElement>('sample').href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(sample)
el('import').insertAdjacentHTML('afterbegin', ic('Plus', 18))
el('export').insertAdjacentHTML('afterbegin', ic('ArrowUpRight', 17))
slider.oninput = refresh
// History traversal may restore form controls after pageshow. Recalculate once restoration finishes.
window.addEventListener('pageshow', () => requestAnimationFrame(refresh))
window.addEventListener('popstate', () => requestAnimationFrame(refresh))
el('prev').onclick = () => {
  page--
  table()
}
el('next').onclick = () => {
  page++
  table()
}
el('reset').onclick = () => {
  revision++
  rows = parseOrders(sample)
  isSample = true
  reset()
}
el('import').onclick = () => file.click()
file.onchange = async () => {
  const f = file.files?.[0]
  if (!f) return
  file.value = ''
  const id = ++revision
  try {
    if (f.size > 2_000_000) throw Error('Use a CSV under 2 MB.')
    const input = await f.text()
    if (id !== revision) return
    const next = parseOrders(input)
    rows = next
    isSample = false
    reset()
  } catch (e) {
    if (id !== revision) return
    el('input-error').hidden = false
    el('input-error').textContent =
      (e instanceof Error ? e.message : 'Could not load that CSV.') +
      ' The previous comparison is still shown.'
  }
}
el('export').onclick = () => {
  refresh()
  const lines = report.details.map(({ row, fee, status, baseline, deadline }) => [
    isSample ? 'Illustrative' : 'Imported',
    row.order,
    row.line,
    price(row.gross),
    row.bps,
    row.days,
    slider.value,
    baseline,
    deadline,
    row.returned ?? '',
    status,
    price(status === 'refunded' ? 0 : fee),
  ])
  downloadCSV(
    'hemline-policy.csv',
    csv([
      [
        'source',
        'order',
        'line',
        'price_usd',
        'creator_bps',
        'window_days',
        'minimum_days',
        'cart_days',
        'item_days',
        'refund_day',
        'outcome',
        'released_creator_fee_usd',
      ],
      ...lines,
    ]),
  )
}
reset()

const num = (v: number) => v.toLocaleString('en-US')
function showHoldout(idx: number) {
  const s = holdout.scenarios[idx]
  el('horizons')
    .querySelectorAll('button')
    .forEach((b, i) => b.setAttribute('aria-pressed', String(i === idx)))
  document.querySelector('.study-stats')!.innerHTML = [
    [s.daysEarlier + ' days', 'Earlier eligibility vs a 30-day cart hold'],
    [
      num(s.earlierLines),
      'Unmatched lines eligible sooner out of ' + num(holdout.test.shortLines) + ' short-term lines',
    ],
    [
      s.newlyMissed + ' of ' + holdout.test.shortMatches,
      'Matched cancellations newly outside the shorter window',
    ],
  ]
    .map(([value, label]) => `<div><b>${value}</b><span>${label}</span></div>`)
    .join('')
}
holdout.scenarios.forEach((s, i) => {
  const b = document.createElement('button')
  b.textContent = s.itemDays + ' days'
  b.onclick = () => showHoldout(i)
  el('horizons').append(b)
})
showHoldout(0)
