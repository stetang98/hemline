import type { Report } from './policy'
import { planFromReport } from './policy-transfer'
import { planSummary } from './policy-draft'

const picker = document.querySelector<HTMLSelectElement>('#basket')!
const summary = document.querySelector('#terms-preview')!
const transfer = document.querySelector<HTMLButtonElement>('#download-plan')!
const demo = document.querySelector<HTMLAnchorElement>('#open-plan')!
const hint = document.querySelector('#handoff-hint')!

export function ordersForExport(rows: { order: string }[]) {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.order, (counts.get(row.order) ?? 0) + 1)
  const options = document.createDocumentFragment()
  for (const [id, count] of counts) if (count === 2) options.append(new Option(id, id))
  picker.replaceChildren(options)
  picker.disabled = !picker.options.length
}
export function showPlan(report: Report, sample: boolean, minimum: number) {
  picker.onchange = () => showPlan(report, sample, minimum)
  demo.hidden = true
  demo.removeAttribute('href')
  transfer.disabled = true
  transfer.onclick = null
  try {
    if (!picker.value) throw Error('Choose a file with at least one two-item order to make a draft.')
    const plan = planFromReport(report, picker.value)
    const { gross, fees, outside } = planSummary(plan)
    summary.textContent = `${plan.lines.map((t) => t.days + 'd').join(' / ')} · $${gross} full payment or $${fees} in fees only. The latter leaves $${outside} outside escrow.`
    if (sample) {
      demo.href = './desk.html?example=' + encodeURIComponent(picker.value) + '&minimum=' + minimum
      demo.hidden = false
    }
    hint.textContent = sample
      ? 'Try the sample with free test funds. The store approves each cancellation.'
      : 'Save terms, then open Signed orders → Create signed quote → Load policy file. The file includes only prices, rates and windows in row order.'
    transfer.disabled = false
    transfer.onclick = () => {
      const blob = new Blob([JSON.stringify(plan, null, 2) + '\n'], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'hemline-policy.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    }
  } catch (e) {
    summary.textContent = e instanceof Error ? e.message : 'These terms cannot be exported.'
    hint.textContent = 'The comparison and report still work for every row.'
  }
}
