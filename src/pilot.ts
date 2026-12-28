import { advance } from './advance'
import './style.css'
import './joint/board.css'
import './match.css'
import './pilot.css'
import { accuracy, audit, decision, header, type Costs, type Cycle } from './cycle'
import { hundredths } from './fee-cost'
import { unit } from './money'
import { reserveCap } from './reserve-cap'
import { csv, downloadCSV } from './export'

const $ = (id: string) => document.getElementById(id)!
const input = (id: string) => $(id) as HTMLInputElement
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const usd = (n: number) => money.format(n / 100)
const tab = [...document.querySelectorAll<HTMLButtonElement>('[data-mode]')]
const methods = ['scheduled', 'shop', 'joint'] as const
const names = ['Scheduled', 'Shop alone', 'Shop + desk']
const costFields = [
  ['minutes', 'Staff minutes saved', 30, 24],
  ['hourly', 'Hourly cost ($)', 15, 15],
  ['desk', 'Desk cost ($)', 3, 3],
  ['annual', 'Annual funding (%)', 10, 10],
  ['network', 'Other chain costs ($)', 1, 1],
  ['enforcement', 'Extra costs avoided by enforcing ($)', 0, 0],
] as const
let cycles: Cycle[] = []
let local = false
let version = 0

function sample(mode: string) {
  const rows = [header]
  for (const c of [1, 2]) {
    const order = c === 1 ? 'SET1' : 'SET2'
    for (const [i, fee] of [1, 1, 1, 2, 2, 2].entries()) {
      const last = i === 5
      const claim = last && (mode === 'same' || mode === 'partial') ? '' : 3
      const late = mode === 'late' && c === 2 && last
      rows.push(
        [
          c,
          order,
          'F' + (i + 1),
          fee,
          last ? 7 : 30,
          claim,
          last ? (late ? 7 : '') : 4,
          mode === 'partial' || claim === '' ? fee : 0,
          last && !late ? fee : 0,
        ].join(','),
      )
    }
  }
  return rows.join('\n') + '\n'
}
const template = $('template') as HTMLAnchorElement
template.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(sample('dispute'))
function table(data: Cycle[]) {
  return methods
    .map((m, i) => {
      const sum = (key: keyof Cycle['joint']) => data.reduce((s, c) => s + c[m][key], 0)
      return (
        '<tr><th scope="row">' +
        names[i] +
        '</th><td>' +
        usd(sum('under')) +
        '</td><td>' +
        usd(sum('over')) +
        '</td><td>' +
        sum('errors') +
        ' / ' +
        data.reduce((s, c) => s + c.lines, 0) +
        '</td></tr>'
      )
    })
    .join('')
}
function totals() {
  const changed = cycles.reduce((v, c) => v + c.changed, 0)
  const protectedFees = cycles.reduce((v, c) => v + c.protected, 0)
  const missed = cycles.reduce((v, c) => v + c.missed, 0)
  const errors = cycles.reduce((v, c) => v + c.joint.errors, 0)
  $('context').textContent = local
    ? 'Local file · Compared with shop alone'
    : 'Fictional · Compared with shop alone'
  $('tag').textContent = local ? 'Local data · Two cycles' : 'Fictional example · Two cycles'
  $('scores').innerHTML = table(cycles)
  $('impact').innerHTML = cycles
    .map((c, i) => {
      const mistakes = `${c.mistakes} · ${usd(c.missed)}`
      return `<tr><th scope="row">Cycle ${i + 1}</th>
        <td>${c.fixes} · ${usd(c.protected)}</td>
        <td>${c.mistakes ? `<b>${mistakes}</b>` : mistakes}</td></tr>`
    })
    .join('')
  $('split').innerHTML = cycles
    .map(
      (c, i) =>
        '<table><caption>Cycle ' +
        (i + 1) +
        ' · ' +
        usd(c.fees) +
        ' in fees · ' +
        c.matched +
        ' matched</caption><thead><tr><th>Fee rule</th><th>Too little</th><th>Too much</th><th>Wrong lines</th></tr></thead><tbody>' +
        table([c]) +
        '</tbody></table>',
    )
    .join('')
  $('protected').textContent = usd(protectedFees)
  $('title').textContent = 'in fees the creator would recover'
  $('finding').textContent =
    changed === 0
      ? 'The warehouse would change no payouts. Start with the shop’s own records.'
      : changed +
        ' of ' +
        cycles.reduce((n, c) => n + c.lines, 0) +
        ' payouts would change. ' +
        (missed
          ? 'Missing or late confirmations would add ' + usd(missed) + ' in overpayments.'
          : 'The shop would pay more to cover the agreed fees.')
  if (errors)
    $('finding').textContent +=
      ' Stop for review. The joint rule disagrees with ' +
      errors +
      ' final ' +
      (errors === 1 ? 'decision.' : 'decisions.')
  const policy = accuracy(cycles)
  if (policy === 'prorate') {
    const amount = cycles.reduce((n, c) => n + c.scheduled.over + c.scheduled.under, 0)
    $('context').textContent = (local ? 'Local file' : 'Fictional') + ' · Compared with schedule'
    $('protected').textContent = usd(amount)
    $('title').textContent = 'in differences fixed by the shop alone'
    $('finding').textContent =
      'Apply the shop’s item adjustments. Both rules match every agreed fee. Warehouse review adds no corrections. Skip escrow.'
  } else if (policy === 'review') {
    $('finding').textContent +=
      ' Review the exceptions manually. The desk did not improve both comparisons in both cycles.'
  }
  $('assumptions').hidden = local || policy !== null
  $('inputs').innerHTML =
    '<div class="input-row"><b>Cost per cycle</b><b>Cycle 1</b><b>Cycle 2</b></div>' +
    costFields
      .map(
        ([name, label]) =>
          '<div class="input-row"><span>' +
          label +
          '</span>' +
          [0, 1]
            .map(
              (i) =>
                '<input inputmode="decimal" aria-label="' +
                label +
                ' cycle ' +
                (i + 1) +
                '" id="' +
                name +
                i +
                '" maxlength="13" autocomplete="off"/>',
            )
            .join('') +
          '</div>',
      )
      .join('')
  $('results').hidden = false
  estimate()
}
function readCosts(i: number): Costs {
  const c = {} as Costs
  for (const [name] of costFields) {
    const raw = input(name + i).value.trim()
    if (!raw)
      throw Error(
        'Fill in costs for both cycles to test the budget. Enter 0 where no cost or benefit applies.',
      )
    if (name === 'minutes' && !/^\d+$/.test(raw)) throw Error('Use whole minutes.')
    c[name] = name === 'minutes' ? Number(raw) : hundredths(raw)
  }
  return c
}
function downloadTotals(outcome: string, estimates?: Record<string, string | number>[]) {
  const rows = cycles.map((c, i) => {
    const row: Record<string, string | number> = {
      source: local ? 'import' : 'fictional',
      cycle: i + 1,
      lines: c.lines,
      fee_cents: c.fees,
      cent_days: c.centDays,
      restored_cents: c.protected,
      incorrectly_restored_cents: c.missed,
      extra_fixes: c.fixes,
      new_mistakes: c.mistakes,
    }
    for (const method of methods) {
      row[method + '_short_cents'] = c[method].under
      row[method + '_excess_cents'] = c[method].over
      row[method + '_errors'] = c[method].errors
    }
    return { ...row, ...estimates?.[i], outcome }
  })
  downloadCSV(
    estimates ? 'hemline-cycles.csv' : 'hemline-eligibility.csv',
    csv([Object.keys(rows[0]), ...rows.map((row) => Object.values(row))]),
  )
}
function estimate() {
  const btn = $('save') as HTMLButtonElement
  btn.disabled = true
  btn.onclick = null
  $('details').textContent = ''
  const verdict = {
    stop: 'Stop. The joint rule would pay incorrectly.',
    baseline: 'Keep the current process. The schedule is correct.',
    prorate: 'Adjust by item at the shop. Skip escrow.',
    review: 'Review the exceptions. No repeat advantage.',
    cost: 'Review costs absorb the time saved.',
    local: 'Use the local check. Enforcement needs a surplus in both cycles.',
    trial: 'Test with a budget owner before committing.',
  }
  const policy = accuracy(cycles)
  if (policy) {
    $('budget').innerHTML =
      '<h3>' + verdict[policy] + '</h3>No recurring warehouse budget is justified by these results.'
    $('inputs').hidden = true
    btn.hidden = false
    btn.disabled = false
    btn.onclick = () => downloadTotals(policy)
    return
  }
  $('inputs').hidden = false
  btn.hidden = false
  try {
    const costs = [readCosts(0), readCosts(1)]
    const r = decision(cycles, costs)
    const pair = (label: string, value: (x: (typeof r.estimates)[number], i: number) => string) =>
      `<div class="cost-row"><span>${label}</span>${r.estimates
        .map((x, i) => `<b>${value(x, i)}</b>`)
        .join('')}</div>`
    $('budget').innerHTML =
      '<div class="micro">' +
      (local ? 'Your estimates' : 'Illustrative costs') +
      '</div><h3>' +
      verdict[r.next] +
      '</h3><div class="cost-row"><span>Estimates</span><b>Cycle 1</b><b>Cycle 2</b></div>' +
      pair('Local check after costs', (x) => usd(x.offline)) +
      pair('Funding cost', (x) => usd(x.financing)) +
      pair('Enforcement break-even', (x) => usd(x.breakEven)) +
      pair('Extra costs avoided', (_, i) => usd(costs[i].enforcement)) +
      pair('Enforcement balance', ({ onchain }) => {
        const label = onchain > 0 ? 'Headroom' : onchain < 0 ? 'Gap' : 'Break-even'
        return `${usd(onchain)}<small>${label}</small>`
      })
    $('details').textContent =
      'Local value is labor saved less desk cost. Enforcement breaks even when extra costs avoided cover funding and other chain costs. ' +
      (r.next === 'local' || r.next === 'trial'
        ? 'The smaller local surplus is ' + usd(r.check) + ' per cycle before software fees. '
        : '') +
      'No payout changes count as savings.'
    btn.disabled = false
    btn.onclick = () =>
      downloadTotals(
        r.next,
        r.estimates.map((x, i) => ({
          cost_source: local ? 'estimate' : 'illustrative',
          minutes: costs[i].minutes,
          hourly_cents: costs[i].hourly,
          desk_cents: costs[i].desk,
          annual_bps: costs[i].annual,
          chain_cents: costs[i].network,
          avoided_cents: costs[i].enforcement,
          financing_cents: x.financing,
          local_surplus_cents: x.offline,
          enforcement_break_even_cents: x.breakEven,
          enforcement_surplus_cents: x.onchain,
        })),
      )
  } catch (e) {
    $('budget').textContent = e instanceof Error ? e.message : 'Check the costs.'
  }
}
function clear() {
  resetAdvance()
  version++
  cycles = []
  $('save').onclick = null
  $('results').hidden = true
  for (const id of [
    'alert',
    'scores',
    'impact',
    'split',
    'inputs',
    'budget',
    'details',
    'protected',
    'finding',
    'tag',
  ])
    $(id).textContent = ''
}
function select(mode: string) {
  clear()
  local = mode === 'file'
  input('input').value = ''
  $('files').hidden = !local
  $('upload').setAttribute('aria-expanded', String(local))
  for (const b of tab) b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
  if (!local) {
    cycles = audit(sample(mode))
    totals()
  }
}
for (const b of tab) b.onclick = () => select(b.dataset.mode!)
$('assumptions').onclick = () => {
  if (local || cycles.length !== 2 || accuracy(cycles)) return
  for (const [name, , a, b] of costFields) {
    input(name + 0).value = String(a)
    input(name + 1).value = String(b)
  }
  estimate()
}
$('inputs').oninput = estimate
$('upload').onclick = $('clear').onclick = () => select('file')
input('input').onchange = async () => {
  clear()
  const token = version
  const f = input('input').files?.[0]
  if (!f) return
  try {
    if (f.size > 2000000) throw Error('File exceeds 2 MB.')
    const data = await f.text()
    if (token !== version) return
    cycles = audit(data)
    totals()
  } catch (e) {
    if (token === version) $('alert').textContent = e instanceof Error ? e.message : 'Unable to read file.'
  }
}
const cashFields = ['Eligible commission ($)', 'Days early', 'Avoidable fee paid ($)', 'All extra costs ($)']
$('cashInputs').innerHTML =
  '<div class="input-row"><b>Same payout date</b><b>First</b><b>Second</b></div>' +
  cashFields
    .map(
      (title, n) =>
        '<div class="input-row"><span>' +
        title +
        '</span>' +
        [1, 2]
          .map(
            (i) =>
              '<input id="cash' +
              i +
              n +
              '" aria-label="' +
              title +
              ' cycle ' +
              i +
              '" inputmode="decimal" autocomplete="off" maxlength="12">',
          )
          .join('') +
        '</div>',
    )
    .join('')
let fictional = false
function resetAdvance() {
  for (const el of $('cashInputs').querySelectorAll('input')) el.value = ''
  fictional = false
  calculateAdvance()
}
function calculateAdvance() {
  const target = $('cashResult')
  try {
    const runs = [1, 2].map((i) => {
      const [c, d, f, a] = cashFields.map((_, n) => input('cash' + i + n).value.trim())
      if (!c || !d || !f || !a)
        throw Error('Enter both cycles. Use zero for a fee you did not pay. No savings assumed.')
      if (!/^[0-9]{1,3}$/.test(d)) throw Error('Use whole days.')
      return advance(hundredths(c), Number(d), hundredths(f), hundredths(a))
    })
    const both = runs.every((r) => r.difference > 0)
    target.innerHTML =
      '<b>' +
      (fictional ? 'Fictional comparison' : 'Your estimates') +
      '</b>' +
      runs
        .map(
          (r, i) =>
            '<p>Cycle ' +
            (i + 1) +
            ' · listed fee ' +
            usd(r.published) +
            ' (' +
            (r.rate / 100).toFixed(2) +
            '%)<br><b>After added costs ' +
            usd(r.difference) +
            '</b></p>',
        )
        .join('') +
      (both
        ? 'Both cycles have room to negotiate. Verify timing and who pays each cost.'
        : 'No repeat cost advantage. Keep the current payment method.')
  } catch (e) {
    target.textContent = (e as Error).message
  }
}
$('cashInputs').oninput = calculateAdvance
$('cashReset').onclick = resetAdvance
$('cashExample').onclick = () => {
  fictional = true
  for (const i of [1, 2])
    ['100', '35', '3', i === 1 ? '2' : '4'].forEach((v, n) => (input('cash' + i + n).value = v))
  calculateAdvance()
}
const reserveFields = ['reserveCap', 'reserveOpen', 'reserveFee'].map(input)
const reserveUSD = (stroops: bigint) => usd(Number(stroops / (unit / 100n)))
function calculateReserve(example = false) {
  const target = $('reserveResult')
  const [cap, open, fee] = reserveFields.map((field) => field.value.trim())
  if (!cap || !open || !fee) {
    target.textContent = 'Enter all three amounts. Use 0 if no fees are open. No savings assumed.'
    return
  }
  try {
    const { orders, remaining, gap } = reserveCap(cap, open, fee)
    const balance =
      remaining < 0n ? `Already ${reserveUSD(-remaining)} over the cap.` : `${reserveUSD(remaining)} left.`
    const stop = orders
      ? `referral #${(orders + 1n).toLocaleString('en-US')} in this batch`
      : 'the next referral'
    target.innerHTML = `
      <div class="micro">${example ? 'Illustrative example' : 'Your estimate'}</div>
      <h3>${orders.toLocaleString('en-US')} more open ${orders === 1n ? 'order' : 'orders'}</h3>
      <p>${balance} The next fee would put you ${reserveUSD(gap)} over the cap.</p>
      <strong>Stop before ${stop}.</strong>`
  } catch (e) {
    target.textContent = (e as Error).message
  }
}
$('reserveInputs').oninput = () => calculateReserve()
$('reserveExample').onclick = () => {
  reserveFields.forEach((field, i) => (field.value = ['300', '0', '9'][i]))
  calculateReserve(true)
}
$('reserveReset').onclick = () => {
  for (const field of reserveFields) field.value = ''
  calculateReserve()
}
calculateReserve()
select('dispute')
