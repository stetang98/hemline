import { downloadPass } from '../bound/save.ts'
import boundDeployment from '../bound/deployment.ts'
import { boundPage, commitment, swapped } from '../bound/manifest'
import { card, work, example, pin, labels, signedTerms, startInfo, handoff, type Keys } from '../mandate/view'
import type { Seat } from '../mandate/session'
import type { Mandate } from './types'
import mandateDeployment from '../mandate/deployment'
import '../mandate/choice.css'
import { inspection, propose } from './inspection'
import { warehouseFile, received } from './returns'
import '../style.css'
import './board.css'
import { amount, formatTime } from '../money'
import { ic, safe, short } from '../lib'
import { csv, downloadCSV } from '../export'
import { parseId } from '../offers/model'
import {
  btn,
  link,
  matrix,
  money,
  names,
  options,
  units,
  panel,
  parties,
  pathFor,
  payoutProof,
  steps,
  terms,
} from './view'
import { bits, candidates, frames, indices, sum, totals } from './model'
import type { Pool, RecordJoint, Step } from './types'
import deployment from './deployment'
import single from '../../evidence/store-all.json' with { type: 'json' }
import type { Entry } from '../offers/model'
import receipt from '../../evidence/joint-order.json' with { type: 'json' }

const choice = document.body.dataset.choice === 'creator'
let seat: Seat | undefined,
  keys: Keys = {},
  draft = '',
  invitation: Mandate | undefined
const record = receipt as RecordJoint
const snapshots = frames(record)
const board = document.querySelector<HTMLElement>('#board')!
const dialog = document.querySelector<HTMLDialogElement>('#panel')!
const toast = document.querySelector<HTMLElement>('#toast')!
const now = () => Math.floor(Date.now() / 1000)
type Action = 'store' | 'desk' | 'release'
type Runtime = typeof import('./live')
let api: Runtime | undefined,
  stage = choice ? 4 : 3,
  projection = 31,
  id = '',
  pool: Pool | undefined
let deskKey = '',
  working = false,
  warning = '',
  pending: Action | undefined,
  stamp = '',
  timer = 0
const calls: Step[] = []
const runtime = async () => {
  if (!api) {
    api = await import('./live')
    if (choice) api.useMandate({})
  }
  return api
}
const current = () => pool ?? snapshots[stage]
const field = (q: string) => dialog.querySelector<HTMLInputElement>(q)!.value.trim()
const sameTab = () => !!(id || deskKey || seat)
const replace = (suffix: string) => history.replaceState(null, '', location.pathname + suffix)
const warn = (e: unknown) => (e instanceof Error ? e.message : 'Unable to contact Stellar. Try again.')
function modal(title: string, html: string) {
  dialog.innerHTML = panel(title, html)
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    clearTimeout(timer)
    toast.textContent = 'Copied'
    timer = window.setTimeout(() => (toast.textContent = ''), 2600)
  } catch {
    modal('Copy this value', '<p class="key">' + safe(value) + '</p>')
  }
}
function project() {
  const p = record.pool
  board.querySelector('.chips')!.innerHTML = p.fees
    .map((f, i) =>
      btn(
        'what' + i,
        amount(BigInt(f)),
        'chip',
        `aria-pressed="${!!(projection & (1 << i))}" aria-label="Desk confirms fee ${i + 1}"`,
      ),
    )
    .join('')
  const back = sum(p, projection)
  board.querySelector('#what')!.innerHTML =
    `Store <b>${amount(back)}</b> · Creator <b>${amount(totals(p).total - back)}</b> USDC`
}
function panelNew() {
  modal(
    'Try a fresh order',
    `<p class="kicker">Free test funds · No wallet needed</p>
 <p>Reserve six creator fees in one payment. The first five expire in 5 minutes, the last in 45 seconds. Use the store to claim all six, then confirm only five as the returns desk.</p>
 <div class="rules"><b>9.00 test USDC</b><span>1.00 + 1.20 + 1.40 + 1.60 + 1.80 + 2.00</span></div>
 <details id="pair"><summary>Use a separate returns desk</summary>
 <p>Open the <a href="./joint.html?desk=1" rel="noopener" target="_blank">desk tab ↗</a> in another browser. Create its free account and paste its public address here. After funding, send that tab your order number.</p>
 <label>Desk public address<input autocomplete="off" id="other" placeholder="G…" spellcheck="false"></label>
 </details>
 <p class="fine-j">Default run uses separate keys in this tab. Your store key disappears on reload. Only public order details go to Stellar Testnet. No real purchase or warehouse.</p>
 ${btn('start', 'Reserve 9 test USDC', 'solid')}<div role="alert" id="msg"></div>`,
  )
}
function drawDesk() {
  board.innerHTML = `<section class="startdesk"><div class="micro">Stellar Testnet / Returns desk</div><h1>Confirm received items.</h1>
 ${
   deskKey
     ? `<p>Send this public address to the store before it reserves the fees. Keep this tab open.</p><code class="key" id="desk-key">${safe(deskKey)}</code>${btn('copy-key', 'Copy public address', 'solid')}
 <p>Paste the funded order number or link here. This tab can approve only for the desk named on that order.</p><label>Order number or link<input id="join" autocomplete="off"></label>${btn('join', 'Open order', 'solid')}`
     : `<p>Create a temporary Testnet account to sign warehouse decisions. The key stays in this tab. Closing or refreshing this page discards it.</p>${btn('setup', 'Create desk account', 'solid')}`
 }</section>`
}
function actionBar(p: Pool) {
  const role = api!.rights(p)
  const at = now()
  const buttons = [
    ...(role.store ? ['store' as const] : []),
    ...(role.desk ? ['desk' as const] : []),
    'release' as const,
  ].filter((r) => candidates(p, at, r))
  const labels = { store: 'Claim returns', desk: 'Confirm receipts', release: 'Release to creator' }
  return `<div class="row-actions">${buttons.map((r) => btn(r, labels[r], 'solid')).join('')}${btn('refresh', ic('RefreshCcw', 16) + ' Refresh')}</div>`
}
function drawLive(p: Pool) {
  const auth = api!.rights(p)
  const role = auth.store
    ? auth.desk
      ? 'Store + desk demo'
      : 'Store tab'
    : auth.desk
      ? 'Returns desk tab'
      : 'Public view'
  const { held } = totals(p)
  const next = p.cutoffs
    .filter((v, i) => v > now() && !((p.voided | p.paid) & (1 << i)))
    .sort((a, b) => a - b)[0]
  const ready = candidates(p, now(), 'release')
  const tip = !held
    ? 'All fees settled. Customer refunds are handled by the store.'
    : ready
      ? 'Anyone can now release ' + amount(sum(p, ready)) + ' USDC to the named creator.'
      : auth.store && !p.store_ok
        ? 'Select the fees the store wants to reverse. A store decision alone moves no money.'
        : auth.desk
          ? 'Confirm the items received at the desk. Only fees approved by both sides go back to the store.'
          : 'Waiting for matching approvals or a deadline. Refresh for the other account’s decision.'
  board.innerHTML = `<div class="intro-j active-j"><div><div class="micro"><i></i>Stellar Testnet　/　${role}</div>
 <h1>${held ? 'Fees in escrow.' : 'Order closed.'}</h1><div class="order-num">#<span id="oid">${safe(id)}</span> ${btn('copy', ic('Copy', 16) + ' Copy link')}</div>${boundPage ? btn('save-file', '↓ Save payout file') : ''}</div>
 <div class="lead"><p>${tip}</p>${actionBar(p)}</div></div>
 <div class="layout"><section class="decisions"><div class="title-j"><h2>Return approvals</h2>${btn('terms', 'View terms ↗')}</div>
 ${matrix(p)}${boundPage && 'manifest' in p ? '<p class="fine-j">Signed items checked · ' + safe(String(p.manifest).slice(0, 16)) + '…</p>' : ''}<div class="after">${next ? `<span>Next cutoff in <b data-clock="${next}">${formatTime(next - now())}</b></span>` : '<span>Ledger time decides eligibility</span>'}
 ${btn('read', 'Check on Stellar ' + ic('ShieldCheck', 16))}</div></section>
 ${money(p, auth.store || auth.desk ? 'Keep this tab open. Temporary keys are lost on reload. Only the original accounts can sign approvals.' : 'This public order link contains no signers. Only the store and desk can approve returns.', btn('terms', 'Recipients and deadlines', 'bright'))}</div>
 <div class="liveproof">${parties(p)}${
   calls.length
     ? '<h2>Transactions from this tab</h2>' +
       calls
         .map(
           (t) =>
             `<div class="call"><div><b>${t.kind === 'nominate' ? 'Creator nominated desk' : t.kind === 'reserve' ? 'Store funded' : t.kind === 'release' ? 'Creator paid' : t.source === p.store ? 'Store approval' : 'Desk approval'}</b>${link('tx', t.hash, 'Ledger ' + t.ledger)}</div><small>${link('account', t.source)} · ${
               t.kind === 'reserve'
                 ? 'All fees'
                 : 'Lines ' +
                   indices(t.mask)
                     .map((i) => i + 1)
                     .join(', ')
             }</small></div>`,
         )
         .join('')
     : ''
 }</div>`
  stamp = signature(p)
}
function signature(p: Pool) {
  return [candidates(p, now(), 'store'), candidates(p, now(), 'desk'), candidates(p, now(), 'release')].join(
    '/',
  )
}
function draw() {
  if (pool) drawLive(pool)
  else if (id)
    board.innerHTML = `<section class="startdesk"><div class="micro">Testnet order</div><h1>Order unavailable.</h1><p>Check the order number and the network.</p>${btn('refresh', 'Read again', 'solid')} ${btn('replay', 'Recorded example')}</section>`
  else if (choice) board.innerHTML = seat ? work(seat, keys, draft, invitation) : card(stage)
  else if (new URLSearchParams(location.search).has('desk')) drawDesk()
  else {
    board.innerHTML = payoutProof(record, stage, snapshots[stage])
    project()
  }
  if (warning) {
    board.insertAdjacentHTML(
      'afterbegin',
      `<div class="err" role="alert">${safe(warning)} ${btn('dismiss', 'Dismiss')}</div>`,
    )
    board.querySelector('.err')!.scrollIntoView({ block: 'nearest' })
  }
  document
    .querySelectorAll<HTMLAnchorElement>('header a')
    .forEach((a) => (a.target = sameTab() ? '_blank' : '_self'))
}
function progress(text: string) {
  board.innerHTML = `<section class="startdesk" role="status"><div class="micro">Stellar Testnet</div><div class="waiting"></div><h2>${safe(text)}</h2><p>Keep this tab open. Test transactions can take several ledgers.</p></section>`
}
async function run(fn: () => Promise<void>) {
  if (working) return
  working = true
  warning = ''
  dialog.close()
  progress('Connecting to Stellar…')
  try {
    await fn()
  } catch (e) {
    warning = warn(e)
  } finally {
    working = false
    draw()
  }
}
async function open(target: string) {
  const service = await runtime()
  const result = await service.open(target)
  pool = result
  id = target
  replace('?id=' + id)
}
async function compareReceipts(live: boolean) {
  modal(
    'Same six claims',
    `<div class="micro">Two recorded orders · Stellar Testnet</div>
    <p>Both stores funded 9 test USDC for six fees. The first five deadlines were 300 seconds and the last was 45 seconds. Each store claimed all six in time.</p>
    <p><b>Store alone · Creator received 0</b><br>The store reclaimed fee six in ${link('tx', single.transactions[2].hash, 'ledger ' + single.transactions[2].ledger)} and then reclaimed the other five.</p>
    <p><b>Joint approval · Creator received 2</b><br>Only five matched. A visitor paid the creator in ${link('tx', record.steps[3].hash, 'ledger ' + record.steps[3].ledger)}.</p>
    <div id="pairedProof" role="status">${live ? 'Reading both contracts on Testnet…' : 'Checking saved signatures…'}</div>
    ${live ? btn('compare-local', 'Check both saved receipts') : btn('compare', 'Verify both on Stellar', 'solid')}
    <p class="fine-j">Different contracts, accounts and execution times. The warehouse is simulated. RPC history can expire.</p>`,
  )
  const el = dialog.querySelector<HTMLElement>('#pairedProof')!
  try {
    const { compareRuns } = await import('./comparison')
    const r = await compareRuns(record, single as Entry, live)
    const count = r.calls + ' calls · ' + r.transfers + ' transfers'
    el.innerHTML = r.ledgers
      ? `<div class="ok">${ic('BadgeCheck', 21)} ${count} verified</div><p>Both deployed programs, orders and transfers match Testnet. RPC ledgers ${r.ledgers.join(' and ')}.</p>`
      : `<p>Local only · ${count} match the saved records. No proof of ledger inclusion, timing or current state.</p>`
  } catch (e) {
    el.innerHTML = `<p role="alert">${live ? 'Live verification unavailable.' : 'Local check failed.'} ${safe(warn(e))}</p>`
  }
}
async function proof() {
  modal(
    'Verify the recorded order',
    `<div class="micro">Stellar Testnet · All four steps</div><div id="result" role="status">Reading the contract and signed calls…</div>
 <div id="saved" role="status">${btn('local', 'Check saved signatures')}</div>
 ${steps(record.steps)}<p class="fine-j">Contract ${link('contract', deployment.contract)}. RPC history can expire. A saved file alone cannot establish inclusion.</p>`,
  )
  const el = dialog.querySelector<HTMLElement>('#result')!
  try {
    const { liveProof } = await import('./check')
    const v = await liveProof(record)
    const charged = v.fees.reduce((n, f) => n + BigInt(f), 0n)
    el.innerHTML = `<div class="ok">${ic('BadgeCheck', 21)} 4 calls · 3 transfers verified</div><p>Signed decisions, USDC movements and final balances in the order agree. Deployed code matches at ledger ${v.code.ledger}.</p><p>Four calls cost ${amount(charged)} test XLM. Setup and exchange excluded.</p>${btn('csv', 'Download audit CSV', 'solid')}`
    el.querySelector('button')!.onclick = () =>
      downloadCSV(
        'joint-' + record.id + '.csv',
        csv([
          ['order', 'step', 'caller', 'ledger', 'hash', 'fee_xlm', 'store_usdc', 'creator_usdc', 'held_usdc'],
          ...record.steps.map((s, i) => {
            const vls = totals(snapshots[i])
            return [
              'order-' + record.id,
              names[i],
              s.source,
              s.ledger,
              s.hash,
              amount(BigInt(v.fees[i])),
              amount(vls.store),
              amount(vls.creator),
              amount(vls.held),
            ]
          }),
        ]),
      )
  } catch (e) {
    el.innerHTML = `<p role="alert">Live verification unavailable. ${safe(warn(e))}</p>${btn('proof', 'Retry live check', 'solid')}`
  }
}
function decide(role: Action) {
  if (!pool) return
  const mask = candidates(pool, now(), role)
  if (!mask) {
    draw()
    return
  }
  pending = role
  const defaults = role === 'desk' ? mask & 31 : mask
  modal(
    role === 'store' ? 'Store claim' : role === 'desk' ? 'Desk confirmation' : 'Release fees',
    `<p>${role === 'release' ? 'Only matured fees go to the original creator. The caller cannot redirect them.' : 'Select the returned lines. Your decision cannot be withdrawn. Only matching approvals move money.'}</p>
 ${role === 'desk' ? '<details id="warehouse"><summary>Match a warehouse file</summary><p class="fine-j">Local ShipHero-style example. Use mapped test IDs and one unit per line. We check quantities, not who produced the file. Review before signing.</p>' + (choice ? btn('review-mixed', 'Load a mixed inspection', 'solid') + '<p class="fine-j">Fictional Happy Returns fields. Only passed units are selected. Confirm what actually arrived separately.</p>' : '') + btn('sample-file', 'Download sample JSON') + '<label>Load mapped return update<input type="file" id="receipt" accept="application/json,.json"></label><div id="mapping" role="status"></div></details>' : ''}
 <div id="options">${options(pool, mask, defaults, choice && role !== 'release' ? id : undefined)}</div>
 <p class="fine-j" id="impact"></p>${btn('confirm', 'Review selection', 'solid')}`,
  )
  updateDecision()
}
const selection = () =>
  [...dialog.querySelectorAll<HTMLInputElement>('#options input:checked')].reduce(
    (m, c) => m | Number(c.value),
    0,
  )
async function fileReceipt(input: HTMLInputElement) {
  const file = input.files?.[0]
  input.value = ''
  if (!file || !pool) return
  const target = dialog.querySelector<HTMLElement>('#mapping')!
  const boxes = [...dialog.querySelectorAll<HTMLInputElement>('#options input')]
  boxes.forEach((c) => {
    c.checked = false
    c.disabled = true
  })
  input.disabled = true
  updateDecision()
  try {
    if (file.size > 8192) throw Error('Use a return file up to 8 KB.')
    const mask = received(id, pool.fees.length, await file.text())
    if (!dialog.open || !input.isConnected) return
    const available = candidates(pool, now(), 'desk')
    if (mask & ~available) throw Error('A matched line has expired or closed, or already has a desk vote.')
    boxes.forEach((c) => (c.checked = !!(Number(c.value) & mask)))
    target.textContent =
      bits(mask) + ' received · ' + amount(sum(pool, mask)) + ' USDC selected. Review each line.'
  } catch (err) {
    target.textContent = warn(err)
  } finally {
    if (dialog.open && input.isConnected) {
      input.disabled = false
      boxes.forEach((c) => (c.disabled = false))
      updateDecision()
    }
  }
}
function updateDecision() {
  if (!pool || !pending || !dialog.open) return
  const choice = selection()
  const moves = pending === 'release' ? choice : choice & (pending === 'store' ? pool.desk_ok : pool.store_ok)
  const target = dialog.querySelector<HTMLButtonElement>('[data-do=confirm]')!
  target.disabled = !choice
  target.textContent =
    (pending === 'release' ? 'Release' : pending === 'desk' ? 'Confirm' : 'Claim') +
    ' ' +
    bits(choice) +
    (bits(choice) === 1 ? ' fee · ' : ' fees · ') +
    amount(sum(pool, choice)) +
    ' USDC'
  dialog.querySelector('#impact')!.textContent =
    amount(sum(pool, moves)) +
    ' test USDC would move now to the ' +
    (pending === 'release' ? 'creator.' : 'store. Deadlines use ledger time.')
}
async function showInspection(live: boolean) {
  modal(
    'Creator-selected desk',
    `<div class="micro">Recorded Testnet order · All five calls</div>
 <div id="result" role="status">Checking ${live ? 'Stellar Testnet' : 'saved signatures'}…</div>
 ${btn(live ? 'mandate-local' : 'mandate-live', live ? 'Check saved signatures' : 'Verify on Stellar')}
 ${example.steps.map((s, i) => `<div class="call"><div><b>${labels[i]}</b>${link('tx', s.hash, 'Ledger ' + s.ledger)}</div><small>${link('account', s.source)} · ${i ? '+' + (s.at - example.steps[0].at) + 's' : 'Signed'}</small></div>`).join('')}
 <p>Contract ${link('contract', mandateDeployment.contract)} · RPC history can expire.</p>`,
  )
  const el = dialog.querySelector<HTMLElement>('#result')!
  try {
    const { online } = await (await import('../mandate/check')).checkCreator(example, live)
    el.innerHTML = online
      ? `<div class="ok">5 calls · 3 transfers verified</div><p>Signed terms and the funded order agree. Deployed code matches at ledger ${online.code.ledger}. Calls cost ${amount(online.charged)} test XLM, excluding setup and exchange.</p>`
      : 'Local only · 5 signed calls and 3 transfers agree. No proof of inclusion, timing, rejection or current state.'
  } catch (e) {
    el.innerHTML = `<p role="alert">${live ? 'Live verification unavailable.' : 'Local check failed.'} ${safe(warn(e))}</p>`
  }
}
const byId = (id: string) => document.querySelector<HTMLInputElement>('#' + id)?.value.trim() || ''
const acknowledged = () => document.querySelector<HTMLInputElement>('#identity')?.checked
const sessions = () => import('../mandate/session')
const person = () => (seat === 'demo' ? keys.creator : seat ? keys[seat] : undefined)
function orderNumber(raw: string) {
  if (!raw.startsWith('http')) return parseId(raw)
  const u = new URL(raw)
  if (u.origin !== location.origin || u.pathname !== location.pathname)
    throw Error('Use the order number or a link from this page.')
  return parseId(u.searchParams.get('review') || u.searchParams.get('id'))
}
async function mandateAction(cmd: string) {
  if (/^m[0-4]$/.test(cmd)) {
    stage = Number(cmd[1])
    replace('?step=' + stage)
    draw()
    return
  }
  if (['audit-pair', 'audit-none', 'audit-all', 'audit-six'].includes(cmd)) {
    const count = cmd === 'audit-six' ? 6 : 2
    const event = inspection(
      example.id,
      count,
      cmd === 'audit-pair' ? 1 : cmd === 'audit-none' ? 0 : cmd === 'audit-six' ? 31 : 3,
    )
    const mask = propose(example.id, count, event)
    const amountBack = amount(sum(example.pool, mask))
    const remaining = amount(sum(example.pool, ((1 << count) - 1) ^ mask))
    const items = event.items
      .map(
        (item) =>
          '<div><span>Fee ' +
          safe(item.orderLineItemID.split('-').at(-1)!) +
          '</span><b>' +
          (item.auditStatus === 'passed_audit' ? 'Passed · propose reversal' : 'Failed · review exception') +
          '</b></div>',
      )
      .join('')
    return modal(
      'One return, different items',
      '<p>A return can fail inspection even when one item passed. Check each line before reversing a commission.</p><div class="row-actions">' +
        ['audit-pair', 'audit-none', 'audit-all', 'audit-six']
          .map((k, i) =>
            btn(
              k,
              ['Mixed', 'Both failed', 'Both passed', 'Six fees'][i],
              'chip',
              'aria-pressed="' + (k === cmd) + '"',
            ),
          )
          .join('') +
        '</div><p class="fine-j">Fictional example · overall <b id="event-kind">' +
        event.event +
        '</b></p><div class="people">' +
        items +
        '</div><p class="rules" id="inspect-result">With timely shop and desk signatures, ' +
        amountBack +
        ' would return to the store and ' +
        remaining +
        ' could go to the creator at expiry. Test USDC only.</p>' +
        '<p class="fine-j">Uses the first ' +
        count +
        ' demo fees. A failed inspection alone cannot decide entitlement. These examples assume a kept-item agreement and independent review. No signature or payment.</p>' +
        '<a class="difflink" href="https://developer.happyreturns.com/partner/webhooks/return-audit/" target="_blank" rel="noopener">Happy Returns example schema ↗</a> · <a class="difflink" href="./pilot.html">Test two cycles →</a>',
    )
  }
  if (cmd === 'run-m') return modal('Start a new order', startInfo())
  if (cmd === 'mandate-terms') return modal('Signed terms', signedTerms())
  if (cmd === 'mandate-live' || cmd === 'mandate-local') return showInspection(cmd === 'mandate-live')
  if (cmd === 'probe-items' && boundPage && invitation) {
    modal(
      'Switch the tote and cap?',
      '<p>The total stays at 9 test USDC. Only the two product codes change. Running an unsigned funding simulation…</p><div id="item-result" role="status"></div>',
    )
    const el = dialog.querySelector<HTMLElement>('#item-result')!
    try {
      const { probeManifest, readMandate } = await import('./client')
      const m = await readMandate(boundDeployment.contract, draft, true)
      const r = await probeManifest(
        boundDeployment.contract,
        draft,
        m,
        await commitment(draft, swapped(draft)),
        'reserve',
      )
      el.textContent = 'List rejected · #' + r.code + ' at ledger ' + r.ledger + '. No money moved.'
    } catch (e) {
      el.textContent = 'No rejection verified. ' + warn(e)
    }
    return
  }
  if (cmd === 'swap' || cmd === 'probe') {
    const m = invitation || pin
    if (cmd === 'swap') {
      return modal(
        'Can the store switch desks?',
        `<p>Keep the store, creator, fees and deadlines. Replace only the desk. This unsigned simulation uses Stellar Testnet and moves no money.</p>
 <p>Creator’s choice</p><code class="key">${safe(m.desk)}</code>
 <label>Replacement public address<input id="alternate" autocomplete="off" spellcheck="false" value="${example.steps[4].source}"></label>
 <div id="probe-status" role="status"></div>
 ${btn('probe', 'Simulate replacement', 'solid')}
 <p class="fine-j">The contract checks the desk before duplicate funding. You can repeat this test after settlement. No wallet or signature required.</p>`,
      )
    }
    const el = dialog.querySelector<HTMLElement>('#probe-status')!
    const input = dialog.querySelector<HTMLInputElement>('#alternate')!
    const button = dialog.querySelector<HTMLButtonElement>('[data-do=probe]')!
    if (button.disabled) return
    const other = input.value.trim()
    button.disabled = true
    input.disabled = true
    el.textContent = 'Simulating on Stellar Testnet…'
    try {
      const outcome = await (
        await sessions()
      ).testSwap(invitation ? draft : example.id, m, other, !invitation)
      el.innerHTML = `<div class="ok">${ic('ShieldCheck', 18)} Replacement rejected · #${outcome.code}</div><p>Ledger ${outcome.ledger}. The proposed address differs from the signed desk. ${outcome.control ? 'Unchanged terms returned duplicate #4 at ledger ' + outcome.control.ledger + '.' : ''} No transaction submitted.</p>`
    } catch (e) {
      el.innerHTML = `<p role="alert">No rejection verified. ${safe(warn(e))}</p>`
    } finally {
      button.disabled = false
      input.disabled = false
      input.oninput = () => {
        el.textContent = ''
      }
    }
    return
  }
  if (cmd.startsWith('setup-') || cmd === 'wallet-desk') {
    const role = cmd === 'wallet-desk' ? 'desk' : (cmd.slice(6) as Seat)
    return run(async () => {
      const service = await sessions()
      const next = await service.setup(role, cmd === 'wallet-desk', progress)
      seat = role
      keys = next
      ;(await runtime()).useMandate(service.actors())
    })
  }
  if (cmd === 'copy-seat') return copy(person()!)
  if (cmd === 'invite') return copy(handoff(draft))
  if (cmd === 'invite-id') return copy(draft)
  if (cmd === 'nominate') {
    const shop = keys.store || byId('shop'),
      warehouse = keys.desk || byId('warehouse-key')
    if (seat !== 'demo' && (!acknowledged() || !shop || !warehouse))
      throw Error('Confirm both public addresses with their owners before signing.')
    return run(async () => {
      const s = await sessions()
      progress('Creator is signing the desk and all six fees…')
      const t = await s.issue(shop, warehouse, (k) => (draft = k))
      calls.push(t)
      invitation = await s.readTerms(draft)
    })
  }
  if (cmd === 'inspect' || cmd === 'restore-invite' || cmd === 'desk-open' || cmd === 'follow') {
    const target = cmd === 'restore-invite' || cmd === 'follow' ? draft : orderNumber(byId('join-m'))
    const expected = byId('expected')
    return run(async () => {
      if (cmd === 'inspect' || cmd === 'restore-invite') {
        invitation = await (await sessions()).readTerms(target, seat === 'store' ? expected : undefined)
        draft = target
      } else {
        const service = await runtime()
        const state = await service.open(target)
        if (
          (keys.desk && state.desk !== keys.desk) ||
          (keys.creator && state.creator !== keys.creator) ||
          (keys.store && state.store !== keys.store)
        )
          throw Error('This order names a different account. Check the order and signers.')
        pool = state
        id = target
        replace('?id=' + id)
      }
    })
  }
  if (cmd === 'deposit-m' && invitation) {
    if (seat === 'store' && !acknowledged()) throw Error('Check the signed terms and addresses first.')
    return run(async () => {
      progress('Funding only the creator’s signed terms…')
      const tx = await (await sessions()).fund(draft, invitation!)
      calls.push(tx)
      id = draft
      replace('?id=' + id)
      pool = await api!.after(id, tx)
    })
  }
}

async function perform(cmd: string) {
  if (working) return
  if (cmd === 'close') return dialog.close()
  if (cmd === 'dismiss') {
    warning = ''
    draw()
    return
  }
  if (cmd === 'save-file' && boundPage && pool && id) {
    await downloadPass(id, pool.creator)
    modal(
      'Your payout file',
      '<p>Keep the downloaded HTML file. Open it in Chrome to check Stellar and release due fees if this site is down. It contains only the order number, creator address and program code. No keys.</p><p>Testnet access is required. Verify the creator address before relying on the file.</p>',
    )
    return
  }
  if (cmd === 'copy') return copy(id ? pathFor(id) : location.origin + location.pathname + '?step=' + stage)
  if (choice && !pool && !id) return mandateAction(cmd)
  if (cmd === 'copy-key') return copy(deskKey)
  if (cmd === 'new') return panelNew()
  if (cmd === 'review-mixed' && choice && pool && pending === 'desk') {
    const input = dialog.querySelector<HTMLInputElement>('#receipt')
    if (!input || input.disabled) return
    const selected = propose(id, 6, inspection(id, 6, 31))
    const available = candidates(pool, now(), 'desk')
    const expired = Boolean(selected & ~available)
    dialog.querySelectorAll<HTMLInputElement>('#options input').forEach((c) => {
      c.checked = !expired && !!(Number(c.value) & selected)
    })
    dialog.querySelector<HTMLElement>('#mapping')!.textContent = expired
      ? 'A matched fee is no longer open. Review the selection.'
      : 'Mixed inspection · 5 passed, 1 failed. Only passed items selected. Check IDs and eligibility before signing.'
    updateDecision()
    return
  }
  if (cmd === 'sample-file' && pool) {
    const a = document.createElement('a')
    const url = URL.createObjectURL(
      new Blob([warehouseFile(id, pool.fees.length, candidates(pool, now(), 'desk') & 31)], {
        type: 'application/json',
      }),
    )
    a.href = url
    a.download = 'desk-' + id + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    return
  }
  if (cmd === 'setup')
    return run(async () => {
      progress('Preparing a temporary desk account…')
      deskKey = await (await runtime()).reviewer()
    })
  if (cmd === 'join') {
    const raw = board.querySelector<HTMLInputElement>('#join')!.value.trim()
    return run(async () => {
      const target = parseId(raw.startsWith('http') ? new URL(raw).searchParams.get('id') : raw)
      const service = await runtime()
      const state = await service.open(target)
      if (state.desk !== deskKey) throw Error('This order names a different desk. Check the order number.')
      id = target
      pool = state
      replace('?id=' + id)
    })
  }
  if (cmd === 'start') {
    const address = dialog.querySelector<HTMLDetailsElement>('#pair')?.open ? field('#other') : ''
    if (dialog.querySelector<HTMLDetailsElement>('#pair')?.open && !address) {
      dialog.querySelector('#msg')!.textContent = 'Add a desk address or close the separate desk option.'
      return
    }
    return run(async () => {
      const result = await (
        await runtime()
      ).start(address, progress, (key) => {
        id = key
        replace('?id=' + id)
      })
      calls.push(result.step)
      pool = await api!.after(id, result.step)
    })
  }
  if (cmd === 'terms')
    return modal(
      'Escrow terms',
      terms(
        current(),
        id || record.id,
        boundPage ? boundDeployment.contract : choice ? mandateDeployment.contract : deployment.contract,
      ) + (choice ? units(id || example.id, current().fees) : ''),
    )
  if (cmd === 'compare' || cmd === 'compare-local') return compareReceipts(cmd === 'compare')
  if (cmd === 'proof') return proof()
  if (cmd === 'local') {
    const el = dialog.querySelector<HTMLElement>('#saved')!
    el.textContent = 'Checking saved signatures…'
    try {
      const { checkArchive } = await import('./archive')
      const result = await checkArchive(record)
      el.textContent = `Local only · ${result.calls} signed calls and ${result.transfers} transfers match the saved receipt. This cannot establish inclusion, timing or current state.`
    } catch (e) {
      el.textContent = 'Archive check failed. ' + warn(e)
    }
    return
  }
  if (cmd === 'refresh') return run(() => open(id))
  if (cmd === 'read' && pool) {
    return run(async () => {
      await open(id)
      toast.textContent = 'Deployed code checked and order reloaded.'
      clearTimeout(timer)
      timer = window.setTimeout(() => (toast.textContent = ''), 3400)
    })
  }
  if (cmd === 'store' || cmd === 'desk' || cmd === 'release') return decide(cmd)
  if (cmd === 'confirm' && pool && pending) {
    const role = pending,
      mask = selection(),
      prior = pool
    return run(async () => {
      const tx = await api!.act(id, prior, role, mask, progress)
      calls.push(tx)
      pool = await api!.after(id, tx)
    })
  }
  if (cmd === 'replay')
    return location.assign(boundPage ? './creator.html' : choice ? './mandate.html' : './joint.html')
  if (/^s[0-3]$/.test(cmd)) {
    stage = Number(cmd[1])
    replace('?step=' + stage)
    draw()
    return
  }
  if (/^what[0-5]$/.test(cmd)) {
    projection ^= 1 << Number(cmd.at(-1))
    project()
    board.querySelector<HTMLButtonElement>('[data-do=' + cmd + ']')!.focus({ preventScroll: true })
  }
}
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLElement>('[data-do]')
  if (b)
    void perform(b.dataset.do!).catch((err) => {
      warning = warn(err)
      dialog.close()
      draw()
    })
})
dialog.onchange = (e) => {
  const target = e.target as HTMLInputElement
  if (target.id === 'receipt') return void fileReceipt(target)
  if (dialog.querySelector('#options')) {
    const msg = dialog.querySelector('#mapping')
    if (msg) msg.textContent = ''
    updateDecision()
  }
}
window.setInterval(() => {
  if (!pool || working || dialog.open) return
  if (stamp !== signature(pool)) return draw()
  const clock = board.querySelector<HTMLElement>('[data-clock]')
  if (clock) clock.textContent = formatTime(Math.max(0, Number(clock.dataset.clock) - now()))
}, 700)
const params = new URLSearchParams(location.search)
if (params.has('id')) {
  id = params.get('id') || 'invalid'
  void run(() => open(parseId(id)))
} else {
  const chosen = params.get('step')
  if (chosen && (choice ? /^[0-4]$/ : /^[0-3]$/).test(chosen)) stage = Number(chosen)
  const desired = params.get('role')
  if (choice && desired && ['creator', 'desk', 'store'].includes(desired)) seat = desired as Seat
  if (boundPage && !seat) seat = 'demo'
  if (choice && params.has('review')) {
    seat = 'store'
    draft = params.get('review') || ''
  }
  draw()
}
