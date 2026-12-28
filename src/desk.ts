import './style.css'
import './desk.css'
import { ext, ic, repo, safe, short } from './lib'
import { amount, formatTime } from './money'
import { button, scene, termsPanel, assetOptions, external, composer } from './offers/view'
import {
  demoLimit,
  limitText,
  parseId,
  parseMoney,
  total,
  txList,
  expectedTx,
  checkEntry,
  type Currency,
  type Entry,
} from './offers/model'
import offers from './offers/deployments.ts'
import usdc from '../evidence/usdc-order.json' with { type: 'json' }
import xlm from '../evidence/xlm-order.json' with { type: 'json' }
import type { Signer } from './offers/accounts'
import type { Open } from './offers/flow'
import type { Tx, Terms } from './types'
import { readPlan, type Plan } from './policy-transfer'
import { schedule, samplePlan, basisPoints } from './policy-draft'
import { reviewPlan } from './offers/plan'
import { isReserve, reserveTerms } from './offers/reserve'
import { bindBatch, matchReturns, returnFile, type Batch, type BoundBatch } from './offers/batch'
import { batchPanel, returnPanel } from './offers/batch-panel'
import sampleCSV from './orders.csv?raw'

import six from '../evidence/six.json' with { type: 'json' }
import held from '../evidence/reserve.json' with { type: 'json' }
import costs from '../evidence/fees.json' with { type: 'json' }
const cases = { six: checkEntry(six as Entry), reserve: checkEntry(held as Entry) }
const samples = { USDC: checkEntry(usdc as Entry), XLM: checkEntry(xlm as Entry) }
const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q)!
const app = $('#desk'),
  sheet = $<HTMLDialogElement>('#sheet'),
  notice = $('#notice')
const batches = new Map<string, BoundBatch>()
const records = new Map<string, Open>()
let wallet: Signer | undefined, flow: typeof import('./offers/flow') | undefined
let entry = samples.USDC,
  stage = 2,
  working = false,
  opening = false,
  message = '',
  toast = 0
const owned = () => wallet?.address === entry.quote.seller || !!flow?.hasSeller(entry)
const isSample = () => stage >= 0
const key = (o: { currency: Currency; id: string }) => o.currency + '-' + o.id
const url = () =>
  location.origin +
  location.pathname +
  '?asset=' +
  entry.currency +
  '&id=' +
  entry.id +
  (isSample() ? '&step=' + stage : '&live=1')
const asAsset = (val: unknown): Currency => {
  if (val !== 'USDC' && val !== 'XLM') throw Error('Select USDC or XLM.')
  return val
}
function modal(title: string, html: string) {
  sheet.innerHTML = `<div class="modal-top"><h2 id="heading">${safe(title)}</h2>${button('close', ic('X', 20), 'dismiss')}</div><div class="detail">${html}<div id="feedback" role="alert"></div></div>`
  sheet.querySelector('button')!.setAttribute('aria-label', 'Close')
  if (!sheet.open) sheet.showModal()
  sheet.scrollTop = 0
}
function notify(s: string) {
  clearTimeout(toast)
  notice.textContent = s
  notice.classList.add('show')
  toast = window.setTimeout(() => notice.classList.remove('show'), 3800)
}
function paint() {
  $('#connect').innerHTML =
    ic('LockKeyhole', 15) + ' ' + (wallet ? short(wallet.address, 4) : 'Connect wallet')
  if (opening) {
    app.innerHTML = `<section class="lookup" role="${working ? 'status' : 'alert'}"><div class="eyebrow">Stellar Testnet</div>
    <h1>${working ? 'Reading order…' : 'Order unavailable'}</h1>
    <p>${safe(message)}</p>
    ${working ? '' : '<div class="deal-actions">' + button('retry-link', 'Retry', 'primary') + button('library', 'Find an order') + button('sample-USDC', 'Open USDC replay') + '</div>'}</section>`
  } else app.innerHTML = scene(entry, stage, owned(), !!wallet, batches.has(key(entry)))
  document.querySelectorAll<HTMLAnchorElement>('header a').forEach((a) => {
    a.target = flow?.hasKeys() ? '_blank' : '_self'
  })
  if (message && !opening) {
    const el = document.createElement('div')
    el.className = working ? 'busy' : 'warning'
    el.setAttribute('role', working ? 'status' : 'alert')
    if (working) el.innerHTML = ic('LoaderCircle', 18)
    el.append(document.createTextNode(message))
    app.querySelector('.deal-actions')!.replaceWith(el)
    if (!working) el.insertAdjacentHTML('beforeend', button('dismiss', 'Dismiss', 'textlink'))
  }
  document.querySelectorAll<HTMLButtonElement>('body > :is(main,header) button').forEach((b) => {
    b.disabled = working || (opening && b.id === 'connect')
  })
}
function show(e: Entry, next = -1) {
  opening = false
  entry = e
  stage = next
  message = ''

  if (next === -1) records.set(key(e), { currency: e.currency, id: e.id, transactions: e.transactions })
  history.replaceState(null, '', url())
  paint()
}
function progress(s: string) {
  message = s
  paint()
  app.querySelector('.busy')?.scrollIntoView({ block: 'nearest' })
}
function report(error: unknown) {
  const msg = error instanceof Error ? error.message : 'Stellar Testnet is unavailable. Please retry.'
  if (sheet.open) {
    $('#feedback').textContent = msg
    $('#feedback').scrollIntoView({ block: 'nearest' })
  } else message = msg
}
async function task(fn: () => Promise<void>) {
  if (working) return
  working = true
  sheet.close()
  message = ''
  paint()
  try {
    await fn()
    message = ''
  } catch (error) {
    report(error)
  } finally {
    working = false
    paint()
    if (message) app.querySelector('.warning')?.scrollIntoView({ block: 'nearest' })
  }
}
function sample(c: Currency, step = 2) {
  sheet.close()
  show(samples[c], step)
}
async function refresh(o: Open) {
  progress('Reading the quote and order from Stellar…')
  const { load } = await import('./offers/read')
  show(await load(o.currency, o.id, o.transactions))
}
function library() {
  const recent = [...records.values()].reverse()
  modal(
    'Signed orders',
    `<p>Recorded Testnet checkouts</p>
 ${button('show-six', '6 items · 5 returns · Commission reserve ' + ic('ChevronRight'), 'record')}
 ${button('show-reserve', '2 items · Reserve 15.60 USDC ' + ic('ChevronRight'), 'record')}
 ${(['USDC', 'XLM'] as Currency[]).map((c) => button('sample-' + c, c + ' · ' + short(samples[c].id) + ' ' + ic('ChevronRight'), 'record')).join('')}
 ${recent.length ? '<h3>In this tab</h3>' + recent.map((o) => button('open-' + key(o), o.currency + ' · ' + short(o.id) + ' ' + ic('ChevronRight'), 'record')).join('') : ''}
 <h3>Find a signed quote</h3><form id="find"><label>Asset<select name="currency">${assetOptions(entry.currency)}</select></label><label>Order number<input name="number" inputmode="numeric" pattern="[1-9][0-9]{0,19}" required></label><button class="primary">Look up on Stellar</button></form>`,
  )
}
function walletPanel() {
  modal(
    'Stellar Testnet wallet',
    wallet
      ? `<p>Connected account</p><p>${external('account', wallet.address, wallet.address)}</p>
 <p id="funds">Checking balances…</p>
 ${button('trust', 'Enable Testnet USDC', 'minor')}<p class="small">Enable a trustline only if needed. Your wallet must have test XLM for the reserve and fees. This does not request USDC.</p>
 ${ext('https://faucet.circle.com/', 'Circle Testnet faucet')}<hr>${button('disconnect', 'Disconnect from this page', 'minor')}`
      : `<p class="lede">Bring your own Testnet account.</p><p>Use the Varial browser extension on Stellar Testnet to sign quotes or accept a shared order. For a demo without an extension, close this panel and create a signed quote.</p>
 <p class="small">Connect a separate test account only. You approve each wallet transaction. No seed phrase or mainnet funds are needed.</p>
 ${button('connect', 'Connect Varial', 'primary')}`,
  )
  if (wallet) {
    const el = $('#funds'),
      key = wallet.address
    void import('./offers/accounts')
      .then((m) => m.balances(key))
      .then((b) => {
        el.textContent =
          amount(BigInt(b.xlm)) +
          ' XLM · ' +
          (b.usdc === null ? 'No USDC trustline' : amount(BigInt(b.usdc)) + ' USDC')
        if (b.usdc !== null && el.isConnected) $('[data-cmd="trust"]').hidden = true
      })
      .catch(() => (el.textContent = 'Balance unavailable. Please check the extension.'))
  }
}
function proof(check = false) {
  const e = entry,
    meta = offers[e.currency]
  const charges = costs.orders.find(
    (o) =>
      o.id === e.id &&
      o.currency === e.currency &&
      o.calls.every((call, i) => call.hash === e.transactions[i]?.hash),
  )
  modal(
    'Order proof',
    `<p class="small">Stellar Testnet · #${e.id}</p>
 <div id="verified" role="status">${button('verify', ic('ShieldCheck', 17) + ' Verify on Stellar', 'primary')}</div>
 <p class="small">Reads the final available state, even when viewing an earlier step. No signing or payment.</p>
 ${e.order?.lines.every((l) => l.status !== 0) ? '<div id="closed-check" role="status">' + button('closure', 'Test a second payout', 'minor') + '</div><p class="small">Ask Testnet to simulate another payout and refund per item. No signing, broadcasting or history required.</p>' : ''}
 ${charges ? `<details class="cost"><summary>Network cost · ${amount(BigInt(charges.totalStroops))} test XLM</summary>${charges.calls.map((call) => `<div class="address"><span>${call.kind}</span><b>${amount(BigInt(call.feeChargedStroops))} XLM</b></div>`).join('')}<p class="small">Recorded transaction fees only. Excludes account setup and exchange. ${ext(repo + '/blob/main/docs/fees.md', 'Check fee records')}</p></details>` : ''}
 ${isSample() ? '<div id="archive" role="status">' + button('archive', 'Check saved transaction files', 'minor') + '</div><p class="small">Local consistency only. Saved records cannot prove ledger inclusion, execution, exact close times or current state.</p>' : ''}
 <div class="address"><span>Contract</span>${external('contract', meta.contract)}</div>
 <div class="address"><span>Asset</span>${external('contract', meta.token, e.currency)}</div>
 <div class="address"><span>Store</span>${external('account', e.quote.seller)}</div>
 ${e.order ? `<div class="address"><span>${isReserve(e) ? 'Funder' : 'Buyer'}</span>${external('account', e.order.buyer)}</div>` : ''}
 <h3>Transaction history</h3>
 ${e.transactions.map((tx, i) => `<div class="address"><span>${isSample() ? (isReserve(e) ? (i === 0 ? 'Quote' : i === 1 ? 'Store funds' : (e.quote.terms.length === 6 ? i === 7 : i === 2) ? 'Creator paid' : 'Void fee') : ['Quote', 'Payment', 'Cap split', 'Tote refund'][i]) : 'Ledger ' + tx.ledger}</span>${external('tx', tx.hash)}</div>`).join('')}
 <p class="fine">Published Wasm SHA-256</p><code class="digest">${meta.wasmSha256}</code>
 <p class="small">Saved examples remain replayable when RPC history expires. Live checks require retained records. Never send funds directly to the contract.</p>`,
  )
  if (e.transactions.length !== expectedTx(e)) {
    $('#verified').innerHTML =
      '<p class="warning">History unverified. Fetched ' +
      e.transactions.length +
      ' of ' +
      expectedTx(e) +
      ' calls. Testnet history may be delayed or expired.</p>' +
      button('retry-history', 'Read history again', 'minor')
  } else if (check) void verify(e, $('#verified'))
}
async function closure(e: Entry, el: HTMLElement) {
  el.textContent = 'Checking the current order and simulating repeat calls…'
  try {
    const { checkClosure } = await import('./offers/finality')
    const { checks } = await checkClosure(e)
    const last = Math.max(...checks.map((c) => c.ledger))
    el.innerHTML = `<div class="verified-closure"><b>All ${checks.length} repeat calls rejected</b><p class="small">Contract error #12 · Closed. Each item refused both another payout and a refund. Last simulation at ledger ${last}. No transaction sent.</p></div>`
  } catch (error) {
    el.innerHTML =
      `<p role="alert">Result unavailable. ${safe(error instanceof Error ? error.message : 'Retry the Testnet read.')}</p>` +
      button('closure', 'Retry simulation', 'minor')
  }
}
async function saved(e: Entry, el: HTMLElement) {
  el.textContent = 'Checking saved signatures and events…'
  try {
    const { checkSignedArchive } = await import('./offers/archive')
    const { calls, transfers } = await checkSignedArchive(e)
    el.innerHTML = `<b>Saved files consistent</b><p class="small">${calls} signed calls · ${transfers} recorded transfers · local check only</p>`
  } catch {
    el.innerHTML =
      '<p role="alert">Saved files unavailable or inconsistent.</p>' +
      button('archive', 'Retry local check', 'minor')
  }
}
async function verify(e: Entry, el: HTMLElement) {
  el.innerHTML = `<div class="busy">${ic('LoaderCircle', 16)} Checking deployed code…</div>`
  let confirmed = ''
  try {
    const { attest } = await import('./attest')
    const v = await attest(e.currency)
    confirmed = `<b>Deployed code matches</b><p class="small">Ledger ${v.ledger} · ${v.bytes.toLocaleString('en-US')} bytes · Testnet ${e.currency}</p>`
    el.innerHTML =
      confirmed + `<div class="busy">${ic('LoaderCircle', 16)} Checking signed transactions…</div>`
    if (e.transactions.length !== expectedTx(e))
      throw Error('Incomplete transaction history. Try Refresh or use a new order.')
    const { verifyTrail } = await import('./offers/trail')
    const { rows, ledger } = await verifyTrail(
      offers[e.currency].contract,
      e.id,
      e.currency,
      e.transactions,
      e,
    )
    const payments = rows.flatMap((r) => r.transfers)
    const names = {
      quote: 'Store signs',
      fund: isReserve(e) ? 'Store funds' : 'Buyer pays',
      settle: 'Release caller',
      refund: isReserve(e) ? 'Store voids' : 'Store refunds',
    }
    el.innerHTML = `<div class="verified">${confirmed}<b>${ic('BadgeCheck', 19)} ${rows.length} calls · ${payments.length} transfers verified</b>
 <p class="small">Sources, permissions, quote terms, token events and latest order match Testnet RPC. Ledger ${ledger}.</p>
 ${rows.map((r) => `<div class="address"><span>${names[r.kind]}</span>${external('account', r.source)}</div>`).join('')}
 ${button('csv', 'Export verification CSV ' + ic('ArrowUpRight', 14), 'textlink')}</div>`
    el.querySelector('[data-cmd="csv"]')?.addEventListener('click', async () => {
      const { downloadCSV, csv } = await import('./export')
      downloadCSV(
        'hemline-' + e.id + '.csv',
        csv([
          ['order', 'test_asset', 'call', 'source', 'ledger', 'transaction', 'from', 'to', 'amount'],
          ...rows.flatMap((r) =>
            (r.transfers.length ? r.transfers : [null]).map((t) => [
              'order-' + e.id,
              e.currency,
              r.kind,
              r.source,
              r.ledger,
              r.hash,
              t?.from ?? '',
              t?.to ?? '',
              t ? amount(BigInt(t.stroops)) : '',
            ]),
          ),
        ]),
      )
    })
  } catch (error) {
    el.innerHTML =
      confirmed +
      `<p class="warning">History unverified. ${safe(error instanceof Error ? error.message : 'Check RPC availability.')}</p>` +
      button('verify', 'Retry verification', 'minor')
  }
}
let plan: Plan | undefined,
  fast = false,
  reserveMode = false
function planView(p: Plan, quick = false, fees = false) {
  plan = p
  fast = quick
  reserveMode = fees
  modal('Review escrow terms', reviewPlan(p, quick, fees))
}
const file = $<HTMLInputElement>('#plan-file')
file.onchange = async () => {
  const chosen = file.files?.[0]
  file.value = ''
  if (!chosen) return
  const previous = sheet.firstChild
  try {
    if (chosen.size > 4096) throw Error('Choose a policy JSON under 4 KB.')
    const data = readPlan(await chosen.text())
    if (sheet.open && sheet.firstChild === previous) planView(data)
  } catch (error) {
    if (sheet.open && sheet.firstChild === previous) report(error)
  }
}
function issue(currency: Currency, terms: Terms[], actor?: Signer, feesOnly = false, batch?: Batch) {
  if (!actor && currency === 'USDC' && total(feesOnly ? reserveTerms(terms) : terms) > demoLimit)
    throw Error('Use a total up to ' + limitText + ' USDC for the demo.')
  void task(async () => {
    progress('Connecting to Stellar Testnet…')
    flow ??= await import('./offers/flow')
    const e = await flow.issue({ currency, terms, feesOnly, singleCreator: !!batch }, actor, progress, (o) =>
      records.set(key(o), o),
    )
    show(e)
    if (batch) batches.set(key(e), bindBatch(batch, e))
  })
}
function newQuote(draft?: Terms[]) {
  modal('Create signed quote', composer(draft ? 'USDC' : entry.currency, wallet?.address, draft))
  const mode = $<HTMLSelectElement>('[name="mode"]')
  mode.onchange = () => {
    const custom = mode.value === 'wallet'
    document.querySelectorAll<HTMLElement>('.payee').forEach((l) => {
      l.hidden = !custom
      const i = l.querySelector('input')!
      i.required = custom
      i.disabled = !custom
    })
    $('#setup-note').textContent = custom
      ? 'Enter two funded Testnet recipients. USDC requires a trustline for each account.'
      : 'Demo accounts use only free test funds.'
  }
}
sheet.addEventListener('submit', (event) => {
  event.preventDefault()
  const form = event.target as HTMLFormElement,
    data = new FormData(form)
  try {
    const currency = asAsset(data.get('currency'))
    if (form.matches('#find')) {
      const id = parseId(String(data.get('number')))
      return void task(() => refresh({ currency, id, transactions: [] }))
    }
    if (!form.matches('#compose')) return
    const actor = data.get('mode') === 'wallet' ? wallet : undefined
    const terms = [0, 1].map((i) => ({
      gross: parseMoney(String(data.get('gross' + i))),
      bps: basisPoints(String(data.get('rate' + i))),
      window: Number(data.get('window' + i)),
      creator: String(data.get('creator' + i) ?? ''),
    }))
    issue(currency, terms, actor)
  } catch (error) {
    report(error)
  }
})
async function submit(action: 'pay' | 'refund' | 'release', index: number, demo = false) {
  const e = entry
  await task(async () => {
    progress('Checking order…')
    flow ??= await import('./offers/flow')
    const tx = await flow.act(e, action, index, demo ? undefined : wallet, progress)
    const transactions = txList(e.transactions, [tx])
    const o = { currency: e.currency, id: e.id, transactions }
    records.set(key(o), o)
    await refresh(o)
  })
}
async function voidBatch(b: BoundBatch, text: string) {
  const original = entry
  await task(async () => {
    let confirmed = 0
    let current = original
    flow ??= await import('./offers/flow')
    try {
      progress('Checking the reserve on Stellar…')
      await refresh(original)
      current = entry
      const ids = matchReturns(b, current, text, Math.floor(Date.now() / 1000))
      for (const i of ids) {
        matchReturns(b, current, returnFile(b, [i]), Math.floor(Date.now() / 1000))
        const tx = await flow.act(current, 'refund', i, undefined, (s) =>
          progress(confirmed + 1 + ' of ' + ids.length + ' · ' + s),
        )
        confirmed++
        const next = {
          currency: current.currency,
          id: current.id,
          transactions: txList(current.transactions, [tx]),
        }
        records.set(key(current), next)
        await refresh(next)
        current = entry
        if (current.order?.lines[i].status !== 1) throw Error('Void not visible yet.')
      }
      notify(confirmed + (confirmed === 1 ? ' fee' : ' fees') + ' voided to the store.')
    } catch (err) {
      const known = records.get(key(original))
      if (known) await refresh(known).catch(() => undefined)
      throw Error(
        confirmed +
          ' confirmed in this run. Refresh before retrying. ' +
          (err instanceof Error ? err.message : 'Check the receipt.'),
      )
    }
  })
}
function command(cmd: string, b: HTMLElement) {
  const c = entry.currency
  if (cmd === 'close') return sheet.close()
  if (cmd === 'dismiss') {
    message = ''
    paint()
    return
  }
  if (cmd === 'retry-link') return init()
  if (cmd === 'wallet') return walletPanel()
  if (cmd === 'connect' || cmd === 'trust')
    return void task(async () => {
      progress('Waiting for your Testnet wallet…')
      const a = await import('./offers/accounts')
      if (cmd === 'connect') wallet = await a.connectWallet()
      else if (wallet) await a.trustUSDC(wallet)
      walletPanel()
    })
  if (cmd === 'disconnect') {
    wallet = undefined
    sheet.close()
    paint()
    return
  }
  if (cmd === 'asset') return sample(c === 'USDC' ? 'XLM' : 'USDC', stage)
  if (cmd === 'frame') return show(entry, Number(b.dataset.index))
  if (cmd === 'show-six' || cmd === 'show-reserve') {
    sheet.close()
    return show(cmd === 'show-six' ? cases.six : cases.reserve, 3)
  }
  if (cmd === 'retry-history') {
    const previous = entry
    const el = $('#verified')
    el.textContent = 'Reading retained events…'
    void import('./offers/read')
      .then((m) => m.load(previous.currency, previous.id, previous.transactions))
      .then((fresh) => {
        if (!sheet.open || !el.isConnected || entry !== previous) return
        show(fresh)
        proof(true)
      })
      .catch(() => {
        el.innerHTML = '<p>History unavailable.</p>' + button('retry-history', 'Read history again', 'minor')
      })
    return
  }
  if (cmd === 'closure') return void closure(entry, $('#closed-check'))
  if (cmd.startsWith('sample-')) return sample(asAsset(cmd.slice(7)))
  if (cmd === 'library') return library()
  if (cmd === 'load-plan') return file.click()
  if (cmd === 'example-plan') return planView(samplePlan(sampleCSV, 'A104', '11'), true, true)
  if (plan && sheet.open && sheet.querySelector('.review')) {
    if (cmd === 'fees' || cmd === 'full') return planView(plan, fast, cmd === 'fees')
    if (cmd === 'exact' || cmd === 'fast') return planView(plan, cmd === 'fast', reserveMode)
    if (cmd === 'draft-plan') return newQuote(schedule(plan, fast))
    if (cmd === 'fund-fees' && reserveMode) {
      try {
        issue('USDC', schedule(plan, fast), undefined, true)
      } catch (err) {
        report(err)
      }
      return
    }
  }
  if (cmd === 'batch')
    return batchPanel({ sheet, modal, report }, (b) => issue('USDC', b.terms, undefined, true, b))
  const batch = batches.get(key(entry))
  if (cmd === 'returns' && batch && !isSample() && owned())
    return returnPanel({ sheet, modal, report }, batch, entry, (text) => void voidBatch(batch, text))
  if (cmd === 'new') return newQuote()
  if (cmd === 'guide')
    return modal(
      'Who can move funds?',
      `<p class="lede">A store signs. A buyer pays. A visitor can trigger release.</p>
 <h3>1 · Store</h3><p>Sign the prices, deadlines and creator accounts. Copy the quote link into a private window.</p>
 <h3>2 · Buyer</h3><p>Check the recipients, then pay once in the quoted Testnet asset. The store can return each full item before its deadline.</p>
 <h3>3 · Creator or visitor</h3><p>Open the link and refresh. Once an item expires anyone can call Release. The store and creator receive their fixed shares together.</p>
 <p class="small">A single tab can simulate different accounts. For a separate buyer, copy the link before payment. The first buyer to accept a quote funds it. Refunds require the original seller key, which demo mode loses on reload. Testnet only.</p>`,
    )
  if (cmd === 'archive' && isSample()) return void saved(entry, $('#archive'))
  if (cmd === 'terms') return modal('Signed terms', termsPanel(entry))
  if (cmd === 'detail' || cmd === 'verify') return proof(cmd === 'verify')
  if (cmd === 'copy') {
    const s = url()
    void (navigator.clipboard?.writeText(s) ?? Promise.reject()).then(
      () => notify('Public link copied'),
      () => modal('Public order link', `<p>${safe(s)}</p>`),
    )
    return
  }
  if (cmd.startsWith('open-') || cmd === 'sync') {
    const o = records.get(cmd === 'sync' ? key(entry) : cmd.slice(5))
    if (o) void task(() => refresh(o))
    return
  }
  if (isSample()) return
  if (cmd === 'pay') {
    const value = amount(total(entry.quote.terms))
    return modal(
      'Confirm payment',
      termsPanel(entry) +
        `<p class="small">The demo uses free Testnet funds.${c === 'USDC' ? ' The temporary buyer exchanges at most 10 test XLM per test USDC on Stellar. Wallet mode uses your existing test balance.' : ''}</p>
 ${wallet ? button('wallet-pay', 'Pay ' + value + ' ' + c + ' with wallet', 'primary') : ''}
 ${button('demo-pay', 'Pay ' + value + ' ' + c + ' with demo buyer', wallet ? 'minor' : 'primary')}`,
    )
  }
  if (cmd === 'demo-pay' || (cmd === 'wallet-pay' && wallet)) return void submit('pay', 0, cmd === 'demo-pay')
  if (cmd.startsWith('refund-') || cmd.startsWith('release-')) {
    const [choice, num] = cmd.split('-')
    const i = Number(num)
    if (choice === 'refund' && !owned()) return
    const label = choice === 'release' ? 'Release' : isReserve(entry) ? 'Void' : 'Refund'
    return modal(
      label + ' item',
      `<p>${label} ${amount(BigInt(entry.quote.terms[i].gross))} test ${c} ${choice === 'refund' ? (isReserve(entry) ? 'back to the funding store' : 'to the original buyer') : isReserve(entry) ? 'to the signed creator' : 'to the signed store and creator addresses'}? This closes the item.</p>
 ${button('confirm-' + cmd, 'Confirm ' + label.toLowerCase(), 'primary')}`,
    )
  }
  if (cmd.startsWith('confirm-')) {
    const [, choice, num] = cmd.split('-')
    if (choice === 'refund' || choice === 'release') void submit(choice, Number(num))
  }
}
document.addEventListener('click', (event) => {
  const el = (event.target as Element).closest<HTMLElement>('[data-cmd]')
  if (el && !working) command(el.dataset.cmd!, el)
})
setInterval(() => {
  if (opening || isSample() || working || message) return
  for (const node of app.querySelectorAll<HTMLElement>('[data-clock]')) {
    const secs = Number(node.dataset.clock) - Math.floor(Date.now() / 1000)
    if (secs <= 0) {
      paint()
      return
    }
    node.textContent = formatTime(secs)
  }
  if (!entry.order && entry.quote.expires <= Date.now() / 1000 && !app.innerText.includes('Quote expired'))
    paint()
}, 500)
$('#resources').innerHTML = ext('./signed.mp4', 'Checkout film') + ext(repo, 'GitHub')
function init() {
  opening = true
  message = ''
  const params = new URL(location.href).searchParams
  try {
    const c = asAsset(params.get('asset') ?? 'USDC')
    const chosen = params.get('case')
    if (chosen && (c !== 'USDC' || (chosen !== 'six' && chosen !== 'reserve') || params.has('id')))
      throw Error('Invalid case link.')
    const id = params.has('id')
      ? parseId(params.get('id'))
      : chosen === 'six'
        ? cases.six.id
        : chosen === 'reserve'
          ? cases.reserve.id
          : samples[c].id
    const replay = [samples[c], cases.six, cases.reserve].find((r) => r.currency === c && r.id === id)
    if (replay && !params.has('live') && (!params.has('id') || params.has('step'))) {
      opening = false
      const step = params.get('step')
      if (step !== null && /^[0-3]$/.test(step)) stage = Number(step)
      else stage = isReserve(replay) ? 3 : 2
      entry = replay
      paint()
      if (params.has('example') && !params.has('id')) {
        const p = samplePlan(sampleCSV, params.get('example')!, params.get('minimum'))
        history.replaceState(null, '', location.pathname)
        planView(p)
      }
    } else void task(() => refresh({ id, currency: c, transactions: replay?.transactions ?? [] }))
  } catch (error) {
    opening = true
    report(error)
    paint()
  }
}
init()
