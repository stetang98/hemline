import { frame, completeHistory } from './replay'
import { checkSaved, verifyCard, contractInfo, checkCode } from './proof'
import './replay.css'
import './style.css'
import { amount, basket, fee, formatTime, goods, totals, unit } from './money'
import { ic, safe, ext, explorer, short, human, origin, permalink, repo } from './lib'
import { details, deployment, example, capFirst, film, guide, remember, records, terminal } from './protocol'
import { slip } from './slip'
import type { Basket, Order, Receipt, Session } from './types'

const app = document.querySelector<HTMLElement>('#app')!
const dialog = document.querySelector<HTMLDialogElement>('#sheet')!
const toast = document.querySelector<HTMLElement>('#notice')!
const { contract } = deployment
const sessions = new Map<string, Session>()
const guests = new Map<string, Session>()
let cart: Basket = structuredClone(basket)
let current: Receipt | undefined
let mode: 'saved' | 'live' | 'active' = 'saved'
let pending = '',
  warning = '',
  timer = 0
let lastReady = ''
let step = 2
const examples = [capFirst, example, film]
const isExample = (id?: string) => examples.some((r) => r.id === id)
const playing = () => !!current && step < 2 && completeHistory(current)
const sharedUrl = () => (current ? permalink(current.id) + (playing() ? '&step=' + step : '') : origin())
const active = () => current && sessions.get(current.id)
const now = () => Math.floor(Date.now() / 1000)
const isOpen = (ts: number) => now() < ts
const formatWindow = (s: number) => (s % 60 === 0 ? s / 60 + ' min' : s + ' sec')
const draft = (): Order => ({
  opened: 0,
  buyer: '',
  seller: '',
  lines: cart.map((l) => ({ ...l, status: 0, creator: '', unlock: l.window })),
})
const list = () =>
  [...sessions.values()].map((s) => s.receipt).concat(records().filter((r) => !sessions.has(r.id)))
const recorded = (id: string) => examples.find((r) => r.id === id) ?? list().find((r) => r.id === id)
function say(message: string) {
  clearTimeout(timer)
  toast.textContent = message
  toast.classList.add('show')
  timer = window.setTimeout(() => toast.classList.remove('show'), 3600)
}
function modal(title: string, body: string) {
  dialog.innerHTML = `<div class="modal-top"><h2 id="dialog-title">${title}</h2><button aria-label="Close" data-do="close">${ic('X', 22)}</button></div>${body}<div id="copy-msg" role="status"></div>`
  dialog.showModal()
  dialog.scrollTop = 0
}
function showHistory() {
  const item = (r: Receipt) =>
    `<button class="record" data-do="load" data-id="${safe(r.id)}"><span><b>${example === r ? 'Refund first · ' : r === capFirst ? 'Payout first · ' : r === film ? 'Video · ' : ''}#${safe(short(r.id, 5))}</b><small>${human(r.order.opened)}</small></span><span>${amount(totals(r.order).paid)} XLM<small>${terminal(r.order) ? 'Closed' : sessions.has(r.id) ? 'Active tab' : 'Saved'}</small></span>${ic('ChevronRight')}</button>`
  const mine = list()
  modal(
    'Receipts',
    `<div class="detail">
 ${example ? item(example) : ''}${item(capFirst)}${item(film)}<h3>In this browser</h3>
 ${mine.map(item).join('') || '<p>Your test checkouts will appear here.</p>'}
 <p class="small">Records contain public order details only. Check Stellar for the latest state.</p>
 <h3>Find an order on Stellar</h3>
 <form id="lookup"><input name="orderNumber" aria-label="Order number" inputmode="numeric" pattern="[1-9][0-9]{0,19}" placeholder="Order number" required><button class="minor">Look up</button></form>
 </div>`,
  )
}
function edit() {
  const fields = cart
    .map(
      (l, i) => `<fieldset><legend>${goods[i].name}</legend>
 <label>Price · XLM<input name="price${i}" type="number" min="1" max="999" step="0.01" required value="${amount(BigInt(l.gross))}"></label>
 <label>Creator · %<input name="rate${i}" type="number" min="1" max="100" step="1" required value="${l.bps / 100}"></label>
 <label>Window · sec<input name="time${i}" type="number" min="15" max="3600" step="1" required value="${l.window}"></label>
 </fieldset>`,
    )
    .join('')
  modal(
    'Edit checkout',
    `<div class="detail"><p>Set the price, creator cut and return window for each item. The clock starts when payment lands on Stellar.</p>
 <form id="edit">${fields}<button class="primary">Update checkout ${ic('Check')}</button></form>
 <button class="textlink" data-do="reset">${ic('RotateCcw', 14)} Reset defaults</button></div>`,
  )
}
function lineRows(order: Order, at?: number) {
  return order.lines
    .map((l, i) => {
      const g = goods[i],
        open = at !== undefined ? at < l.unlock : isOpen(l.unlock)
      const state = !current || l.status === 0 ? '' : l.status === 1 ? 'Refunded' : 'Paid out'
      const icon = l.status === 1 ? 'Undo2' : 'Check'
      const note = !current
        ? g.color
        : state
          ? l.status === 1
            ? 'To buyer'
            : amount(fee(l)) + ' to ' + (g?.creator ?? 'creator')
          : open
            ? 'Return open'
            : 'Ready to release'
      const label = g?.name ?? 'Item ' + (i + 1)
      const canRelease = current && !open && (mode === 'live' || guests.has(current.id))
      const action =
        at === undefined && (active() || canRelease) && !l.status
          ? `<button class="mini ${open ? '' : 'pay'}" data-do="${open ? 'refund' : 'settle'}" data-index="${i}" aria-label="${open ? 'Refund' : 'Release'} ${label}">${open ? 'Refund' : 'Release'} ${ic(open ? 'Undo2' : 'ArrowRight', 14)}</button>`
          : ''
      return `<div class="item">
   <div class="photo ${g?.key || ''}"><i></i></div>
   <div class="product"><h3>${label}</h3>
   <span class="creator">${g?.creator ?? 'Creator ' + (i + 1)} · ${l.bps / 100}% commission</span>
   <span class="timing ${state ? 'closed' : ''}">${ic(state ? icon : 'Clock3', 14)}
    ${state ? state : !current ? formatWindow(l.unlock) + ' return window' : open ? `<span data-unlock="${l.unlock}">${formatTime(l.unlock - (at ?? now()))}</span> ${at === undefined ? 'to return' : 'left then'}` : 'Window closed'}</span>
   </div>
   <div class="price"><b>${amount(BigInt(l.gross))} <small>XLM</small></b>
   ${action || `<span>${note || ''}</span>`}</div>
  </div>`
    })
    .join('')
}
function intro(order: Order) {
  const done = terminal(order)
  const hasRefund = order.lines.some((l) => l.status === 1)
  const hasPaid = order.lines.some((l) => l.status === 2)
  const sample = current && isExample(current.id)
  if (current && playing()) {
    const snap = frame(current, step)
    const title =
      step === 0
        ? 'One payment.<br><em>Two clocks.</em>'
        : current.actions[0].kind === 'settle'
          ? 'One paid out.<br><em>One still held.</em>'
          : 'One returned.<br><em>One still held.</em>'
    return `<div class="eyebrow"><i></i>Replay · Ledger ${snap.ledger}</div><h1>${title}</h1><p class="intro">${snap.message}</p>`
  }
  const title = !current
    ? 'One payment.<br><em>Two deadlines.</em>'
    : done
      ? hasRefund && hasPaid && order.lines.length === 2
        ? 'One returned.<br><em>One paid out.</em>'
        : 'Order closed.<br><em>All accounted for.</em>'
      : active()
        ? 'Payment held.<br><em>Choose by item.</em>'
        : 'Order open.<br><em>Shared receipt.</em>'
  const desc = !current
    ? 'Only the store can refund an item early. Once its window closes, anyone can release the fixed split.'
    : done
      ? 'The escrow is empty. Check each transfer against the original payment on Stellar.'
      : !active()
        ? mode === 'saved'
          ? 'Check Stellar to load the latest state and release any expired items.'
          : 'Anyone can release an expired item to its fixed recipients. Only the store can refund.'
        : order.lines[0].status === 0 && isOpen(order.lines[0].unlock)
          ? 'Try refunding the tote as the store. Release the cap’s split when its timer ends.'
          : order.lines[1]?.status === 0
            ? 'Release the cap to pay its creator and the store together when the timer ends.'
            : 'Each item settles separately. A refund goes back to the original buyer.'
  return `<div class="eyebrow"><i></i>${!current ? 'Soroban escrow · Stellar Testnet' : mode === 'saved' ? (sample ? 'Recorded testnet example' : 'Saved receipt') : mode === 'live' ? 'Read from Stellar' : 'Confirmed on Stellar'}</div>
 <h1>${title}</h1><p class="intro">${desc}</p>`
}
function controls(order: Order) {
  if (pending)
    return `<div class="busy" role="status">${ic('LoaderCircle', 20)}<span>${safe(pending)}</span></div>`
  const error = warning ? `<p class="warning" role="alert">${safe(warning)}</p>` : ''
  if (!current)
    return (
      error +
      `<button class="primary" data-do="pay">Pay ${amount(totals(order).paid)} XLM ${ic('ArrowRight', 21)}</button>
 <div class="disclaimer">${ic('LockKeyhole', 14)} Free test XLM · No wallet required</div>
 <button class="textlink sample" data-do="load" data-id="${capFirst.id}" data-index="1">${ic('ReceiptText', 16)} Replay a Testnet payout ${ic('ArrowUpRight', 15)}</button>`
    )
  return (
    error +
    `<div class="actions"><button class="primary" data-do="proof">${ic('ReceiptText', 18)} ${playing() ? 'Inspect final receipt' : 'Inspect receipt'}</button><button class="minor" data-do="refresh">${ic('RefreshCcw', 15)} Check Stellar</button></div>
 <div class="disclaimer">${ic('ShieldCheck', 15)} ${playing() ? 'Replay from recorded Testnet events' : active() && !terminal(order) ? 'Keep this tab open. Signing keys stay here.' : mode === 'saved' ? 'Stored record · Check Stellar for a live read' : 'Order state confirmed by Stellar Testnet'}</div>
 <button class="textlink sample" data-do="home">${ic('Plus', 16)} New checkout</button>`
  )
}
function updateBusy(text: string) {
  pending = text
  const el = app.querySelector('.busy span')
  if (el) el.textContent = text
  else render()
}
function timeline(r: Receipt) {
  if (!completeHistory(r)) return ''
  const options = ['Funded', ...r.actions.map((a) => (a.kind === 'settle' ? 'Paid out' : 'Refunded'))]
  return `<div class="timeline" role="group" aria-label="Replay order">
 ${options.map((label, i) => `<button data-do="step" data-index="${i}" aria-pressed="${step === i}"><span>${label}</span><small>${i ? '+' + (r.actions[i - 1].at - r.order.opened) + 's' : 'Start'}</small></button>`).join('')}
 </div>`
}
function render() {
  const snap = current && playing() ? frame(current, step) : undefined
  const order = snap?.order ?? current?.order ?? draft()
  for (const el of document.querySelectorAll<HTMLAnchorElement>('#merchant,#signed'))
    el.target = pending || sessions.size ? '_blank' : '_self'
  lastReady = order.lines.map((l) => isOpen(l.unlock)).join()
  app.innerHTML = `<section class="checkout">
 ${intro(order)}
 <div class="cart-head"><strong>${current ? 'Order' : 'Your items'} <small>${current ? '#' + safe(short(current.id, 4)) : '(' + order.lines.length + ')'}</small></strong>
 ${current ? `<button class="textlink" data-do="copy">${ic('Link2', 15)} Copy link</button>` : `<button class="textlink" data-do="edit">${ic('SlidersHorizontal', 15)} Edit terms</button>`}</div>
 ${current ? timeline(current) : ''}<div class="items">${lineRows(order, snap?.at)}</div>
 <div class="buttons">${controls(order)}</div></section>
 ${slip(order, current, !!snap, sharedUrl())}`
  document.querySelectorAll<HTMLButtonElement>('button[data-do]').forEach((el) => {
    el.disabled = !!pending && !['guide', 'close'].includes(el.dataset.do!)
  })
  document
    .querySelectorAll('nav button')
    .forEach((b) =>
      b.classList.toggle(
        'active',
        b.getAttribute('data-do') === (current && !active() ? 'receipts' : 'home'),
      ),
    )
}
function select(r?: Receipt, via: typeof mode = 'saved', initial = 2) {
  step = r && completeHistory(r) && [0, 1].includes(initial) ? initial : 2
  current = r
  mode = via
  warning = ''
  history.replaceState(null, '', sharedUrl())
}
async function run(task: () => Promise<void>, msg: string) {
  if (pending) return
  warning = ''
  updateBusy(msg)
  try {
    await task()
  } catch (e) {
    warning = e instanceof Error ? e.message : 'Testnet is unavailable. Try again.'
    if (warning.includes('#14'))
      warning = 'The ledger hasn’t closed yet. Wait a few seconds, then release again.'
    if (warning.includes('#13'))
      warning = 'The return window closed on Stellar. Refresh the receipt to release the item.'
  } finally {
    pending = ''
    render()
  }
}
async function checkout() {
  await run(async () => {
    const { start } = await import('./chain')
    const session = await start(contract, cart, updateBusy)
    sessions.set(session.receipt.id, session)
    remember(session.receipt)
    select(session.receipt, 'active')
  }, 'Connecting to Testnet…')
}
async function act(kind: 'refund' | 'settle', i: number) {
  const r = current
  if (!r) return
  await run(async () => {
    let s = sessions.get(r.id) ?? guests.get(r.id)
    if (!s && mode === 'live' && kind === 'settle') {
      const { join } = await import('./chain')
      s = await join(r, updateBusy)
      guests.set(r.id, s)
    }
    if (!s) throw Error('Check Stellar to refresh this receipt.')
    try {
      await s[kind](i)
    } finally {
      select(s.receipt, sessions.has(r.id) ? 'active' : 'live')
      remember(s.receipt)
    }
  }, 'Checking this item…')
}
async function refresh(id: string, initial = 2) {
  await run(async () => {
    const { lookup } = await import('./trace')
    const saved = recorded(id)
    const receipt = await lookup(contract, id, saved)
    sessions.get(id)?.observe(receipt)
    guests.get(id)?.observe(receipt)
    select(receipt, 'live', initial)
    if (!isExample(id)) remember(receipt)
    say('Order read from the live contract')
  }, 'Reading this order from Stellar…')
}
async function copy(value: string) {
  let msg = 'Copied to clipboard'
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    msg = value
  }
  if (dialog.open) dialog.querySelector('#copy-msg')!.textContent = msg
  else say(msg)
}
document.addEventListener('submit', (event) => {
  event.preventDefault()
  const form = event.target as HTMLFormElement
  const data = new FormData(form)
  dialog.close()
  if (form.matches('#lookup')) {
    void refresh(String(data.get('orderNumber')))
    return
  }
  if (!form.matches('#edit')) return
  cart = cart.map((_, i) => ({
    gross: String((BigInt(Math.round(Number(data.get('price' + i)) * 100)) * unit) / 100n),
    bps: Number(data.get('rate' + i)) * 100,
    window: Number(data.get('time' + i)),
  }))
  render()
})
document.addEventListener('click', (event) => {
  const el = (event.target as Element).closest<HTMLElement>('[data-do],[data-copy],.brand')
  if (!el) return
  event.preventDefault()
  const { do: action, id, index } = el.dataset
  if (el.dataset.copy) {
    void copy(el.dataset.copy)
    return
  }
  if (action === 'close') return dialog.close()
  if (action === 'archive' && current) {
    const area = dialog.querySelector<HTMLElement>('#archive')
    if (area) void checkSaved(current, area)
    return
  }
  if (action === 'verify' && current) {
    const card = dialog.querySelector<HTMLElement>('#audit-card')
    if (card) void verifyCard(current, card)
    return
  }
  if (action === 'contract') {
    modal('Soroban escrow', contractInfo())
    return
  }
  if (action === 'attest') {
    const status = dialog.querySelector<HTMLElement>('#code-check')
    if (status) void checkCode(status)
    return
  }
  if (action === 'guide') return modal('How it works', guide())
  if (pending) return
  dialog.close()
  switch (action) {
    case 'receipts':
      return showHistory()
    case 'edit':
      return edit()
    case 'reset':
      cart = structuredClone(basket)
      break
    case 'pay':
      return void checkout()
    case 'step':
      if (!current || !completeHistory(current)) return
      select(current, mode, Number(index))
      render()
      app
        .querySelector<HTMLButtonElement>('[data-do=step][aria-pressed=true]')
        ?.focus({ preventScroll: true })
      return
    case 'refund':
    case 'settle':
      return void act(action, Number(index))
    case 'proof':
      if (current) return modal(playing() ? 'Final receipt' : 'Payment proof', details(current))
      return
    case 'refresh':
      if (current) void refresh(current.id)
      return
    case 'copy':
      if (current) void copy(sharedUrl())
      return
    case 'load':
      select(recorded(id!), sessions.has(id!) ? 'active' : 'saved', Number(index ?? 2))
      break
    default:
      select()
  }
  render()
  window.scrollTo({ top: 0, behavior: 'instant' })
})
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close()
  }
})
setInterval(() => {
  if (!current || pending || terminal(current.order)) return
  const ready = current.order.lines.map((l) => isOpen(l.unlock)).join()
  if (lastReady !== ready) {
    render()
    return
  }
  app
    .querySelectorAll<HTMLElement>('[data-unlock]')
    .forEach((el) => (el.textContent = formatTime(Number(el.dataset.unlock) - now())))
}, 500)
document.querySelector('#foot')!.innerHTML = [
  ext('./demo.mp4', 'Watch 44s demo'),
  ext(explorer('contract', contract), 'Soroban contract'),
  ext(repo, 'GitHub'),
].join('')
const id = new URLSearchParams(location.search).get('order')
const initialStep = Number(new URLSearchParams(location.search).get('step') ?? 2)
if (id && recorded(id)) select(recorded(id), 'saved', initialStep)
render()
// Bundled examples open instantly even when RPC is down. Only explicit checks label them live.
if (id && !isExample(id)) void refresh(id, initialStep)
if (!id && location.hash === '#contract') modal('Soroban escrow', contractInfo())
