import { amount } from '../money'
import { downloadCSV } from '../export'
import { safe } from '../lib'
import { button } from './view'
import { clock, total, type Entry } from './model'
import { exampleFees, matchReturns, parseFees, returnFile, type Batch, type BoundBatch } from './batch'

type WindowUI = {
  sheet: HTMLDialogElement
  modal: (title: string, html: string) => void
  report: (e: unknown) => void
}

function fileInput(label: string) {
  return '<label>' + label + '<input type="file" id="batch-file" accept=".csv,text/csv"></label>'
}
function listen(ui: WindowUI, load: (s: string) => void) {
  const input = ui.sheet.querySelector<HTMLInputElement>('#batch-file')!
  input.onchange = async () => {
    const f = input.files?.[0]
    if (!f) return
    input.value = ''
    const current = () => ui.sheet.open && input.isConnected
    const action = ui.sheet.querySelector<HTMLButtonElement>('[data-cmd=batch-submit]')
    if (action) action.disabled = true
    input.disabled = true
    try {
      if (f.size > 4096) throw Error('Choose a CSV up to 4 KB.')
      const text = await f.text()
      if (current()) load(text)
    } catch (err) {
      if (current()) {
        input.disabled = false
        ui.report(err)
      }
    }
  }
}
function list(b: Batch, indices: number[]) {
  return (
    '<div class="review-lines">' +
    indices
      .map(
        (i) =>
          `<div><b>Fee ${i + 1} · ${safe(b.refs[i])}</b><span>${amount(BigInt(b.terms[i].gross))} USDC</span><span>Window</span><span>${clock(b.terms[i].window)}</span></div>`,
      )
      .join('') +
    '</div>'
  )
}
export function batchPanel(ui: WindowUI, issue: (batch: Batch) => void) {
  function draw(text: string) {
    const b = parseFees(text)
    ui.modal(
      'Reserve creator fees',
      `<div class="batch"><p class="small">One demo creator · ${b.refs.length} fees · Testnet USDC</p>
    <p>The store pays only commissions. Keep customer refunds in your own checkout.</p>
    ${button('batch-template', 'Download example CSV', 'textlink')}
    ${fileInput('Or load 1–16 fees for one creator')}
    <p class="small">Use anonymous line references. They stay in this tab. Fee amounts and windows become public when signed.</p>
    ${list(
      b,
      b.terms.map((_, i) => i),
    )}
    <p class="small">Temporary accounts and free test funds. The same store signs and funds a public quote. Another account could fund it first. Keep this tab open to void fees.</p>
    ${button('batch-submit', 'Sign and reserve ' + amount(total(b.terms)) + ' test USDC', 'primary')}</div>`,
    )
    ui.sheet.querySelector<HTMLButtonElement>('[data-cmd=batch-template]')!.onclick = () =>
      downloadCSV('example-fees.csv', exampleFees)
    ui.sheet.querySelector<HTMLButtonElement>('[data-cmd=batch-submit]')!.onclick = () => issue(b)
    listen(ui, draw)
  }
  draw(exampleFees)
}
export function returnPanel(ui: WindowUI, b: BoundBatch, e: Entry, submit: (text: string) => void) {
  const eligible = () =>
    e.order!.lines.flatMap((l, i) => (!l.status && l.unlock > Math.floor(Date.now() / 1000) ? [i] : []))
  function draw(text?: string) {
    const candidates = eligible()
    const ids = text ? matchReturns(b, e, text, Math.floor(Date.now() / 1000)) : candidates
    const sum = amount(total(ids.map((i) => b.terms[i])))
    const example = parseFees(exampleFees)
    const sample =
      b.refs.join() === example.refs.join() &&
      b.terms.every((t, i) => t.gross === example.terms[i].gross && t.window === example.terms[i].window) &&
      [0, 1, 2, 3, 4].every((i) => candidates.includes(i))
    ui.modal(
      'Match store returns',
      `<div class="batch"><p class="small">Order #${e.id} · Store tab only</p>
    <p>Download the list and keep only returned items. Check the references before approving. A void returns the fee to the store.</p>
    ${button('return-template', 'Download open fees CSV', 'textlink')}
    ${fileInput('Load returns CSV')}
    ${sample && !text ? button('five-returns', 'Use five example returns', 'minor') : ''}
    <h3>${text ? 'Matched returns' : 'Open fees'} · ${sum} USDC</h3>
    ${list(b, ids)}
    <p class="small">One transaction per fee, earliest deadline first. A failure stops the sequence. Earlier voids stand. The ledger decides the cutoff.</p>
    ${text ? button('batch-submit', 'Confirm ' + ids.length + ' ' + (ids.length === 1 ? 'void' : 'voids') + ' · ' + sum + ' USDC', 'primary') : ''}</div>`,
    )
    ui.sheet.querySelector<HTMLButtonElement>('[data-cmd=return-template]')!.onclick = () =>
      downloadCSV('open-fees-' + e.id + '.csv', returnFile(b, candidates))
    const five = ui.sheet.querySelector<HTMLButtonElement>('[data-cmd=five-returns]')
    if (five)
      five.onclick = () => {
        try {
          draw(returnFile(b, [0, 1, 2, 3, 4]))
        } catch (err) {
          ui.report(err)
        }
      }
    if (text)
      ui.sheet.querySelector<HTMLButtonElement>('[data-cmd=batch-submit]')!.onclick = () => submit(text)
    listen(ui, draw)
  }
  draw()
}
