import '../style.css'
import './home.css'
import receipt from '../../evidence/exit-order.json' with { type: 'json' }
import { downloadPass } from './save'
import deployment from './deployment.ts'
import { consent } from '../mandate/terms'
import { totals } from '../joint/model'
import type { RecordJoint } from '../joint/types'
import { ic, ext, short, explorer, human, safe, repo } from '../lib'
import { amount } from '../money'
import { items, products, canonical, fileDigest, commitment, swapped } from './manifest'
const { pool, id, steps } = receipt
const { states } = consent(receipt as RecordJoint)
const lines = items(id)
const q = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
const label = ['Sign', 'Fund', 'Claim', 'Confirm', 'Release']
const descriptions = [
  'The creator signs the store, returns desk and item list. No money has moved.',
  'The store sets aside all six commissions. The customer’s payment stays with the shop.',
  'The store claims all six returns. Its signature alone cannot move a single fee.',
  'The warehouse confirms five. The store gets 7 back. The cap fee is still locked.',
  'Anyone can trigger a payout after the deadline. Only the named creator can receive the cap fee.',
]
const fields = ['Creator', 'Store', 'Store', 'Warehouse', 'Visitor']
const link = (n: number) => ext(explorer('tx', steps[n].hash), 'Ledger ' + steps[n].ledger)
const file = (name: string, data: string) =>
  '<a class="flat" href="data:application/json;charset=utf-8,' +
  encodeURIComponent(data) +
  '" download="' +
  name +
  '.json">' +
  ic('ReceiptText') +
  ' Download ' +
  name +
  '</a>'
const params = new URLSearchParams(location.search)
const initial = params.get('step') ?? '4'
const help = 'No wallet · read-only · Stellar Testnet'
q('#receipt').innerHTML =
  `<div class="rim"><div class="rn"><a class="brand" href="./creator.html"><svg width="39" height="33" viewBox="0 0 41 32" aria-hidden="true"><path stroke="currentColor" stroke-width="6.3" d="M3 29 16 3M14 29 27 3M25 29 38 3"/></svg>Hemline</a>
<div class="links"><a class="here" href="./creator.html">Creator receipt</a><a href="./pilot.html">Business case</a><a href="./match.html">Payout check</a></div>
<a class="src" href="${repo}">${ic('Github')} Source code</a></div></div>
<div class="page">
<section class="mast"><div><div class="flag"><i></i>Stellar Testnet · recorded payment</div><h1>The shop goes quiet.<br><em>Can you get paid?</em></h1></div>
<div class="pitch"><p>A store claims six returns. The creator’s warehouse confirms five. With Hemline blocked, a visitor used a saved file to release the last commission.</p>
<div class="row"><button id="exit" class="cta">${ic('ReceiptText', 18)} Try the saved file</button><a href="./exit.mp4" class="film">▶　Watch 60s</a><button id="swap" class="flat">${ic('ScanLine', 19)} Try swapping items</button></div></div></section>
<section class="grid">
<article class="pay"><div class="eyeline">${ic('LockKeyhole', 17)} <span id="owner"></span><small>Test USDC</small></div>
<div id="allocation" aria-live="polite"></div><button class="cta" id="live">${ic('ShieldCheck', 19)} Verify on Stellar</button><p class="quiet">No wallet or login</p></article>
<article class="paper"><div class="top"><h2>Commission receipt</h2><button id="list" class="flat">${ic('ReceiptText', 16)} Item list</button></div>
<div class="tabs" role="group" aria-label="Replay the transaction">${label.map((s, i) => '<button data-i="' + i + '"><b>' + (i + 1) + '</b>' + s + '</button>').join('')}</div><div id="table"></div><div class="under"><span id="tx"></span><button class="flat" id="share">${ic('Link2', 16)} Copy step</button></div></article>
</section>
<div class="caption"><b>Why the sixth item?</b> A <a href="https://community.shopify.com/t/loophole-for-abuse-on-shopify-collabs/719041">merchant reported</a> full commission after five of six returns. We added a sixth claim to test what protects the creator. All goods and roles here are simulated.</div>
<section class="launch"><div><div class="flag">Sign a new order</div><h2>Try it with four separate accounts.</h2><p>Use temporary Testnet keys. Each refresh discards them. Start the store and warehouse first, then give their public addresses to the creator. A visitor can release the last fee after 45 seconds.</p>
<div class="row"><a class="cta" href="./sign.html">Rehearse in one tab ${ic('ArrowRight')}</a>${['store', 'desk', 'creator'].map((role, i) => '<a target="_blank" rel="noopener" href="./sign.html?role=' + role + '">' + ['Store', 'Warehouse', 'Creator'][i] + ' ↗</a>').join('')}</div></div>
<div class="how"><div class="flag">Proof you can check</div><h2>What did everyone sign?</h2><p>Four signatures refer to one list of products, quantities, fees and deadlines. You can check the file without connecting to Stellar. A matching file cannot prove a parcel arrived.</p><div class="row"><button id="archive" class="flat">Verify saved signatures →</button>${ext(explorer('contract', deployment.contract), 'Contract')}</div></div></section>
<section class="business"><div class="flag">For creator managers</div><h2>Who still needs to pay you?</h2>
<div class="cols"><div><h3>Before a campaign</h3><p>Agree on a cap with the brand. A general account balance can pay other bills first. Here, the shop reserves each fee for a specific order. Unfunded sales have no protection.</p><a href="./pilot.html#reserve">How many orders can the brand cover? →</a></div>
<div><h3>When returns close</h3><p>Keep your existing system if both sides trust its corrections. For disputed items, compare the shop’s decision with an independent count and the resolved payout.</p><a href="./pilot.html">Check two payout cycles →</a></div>
<div><h3>After the deadline</h3><p>Save the file before leaving. A visitor can trigger payment to the original address. You still need Stellar and access to your receiving account. A late warehouse can cause a wrong payout.</p><a href="${repo}/blob/main/docs/site-exit.md">See the test and limits ↗</a></div></div></section>
<div class="end"><span>Hemline　/　Stellar Testnet</span><a href="./mandate.html">Earlier desk test</a><a href="./joint.html">Store-only control</a><a href="${repo}/blob/main/bound/src/lib.rs">Soroban source ↗</a></div>
</div><dialog id="audit" aria-labelledby="atitle"><div class="top"><h2 id="atitle"></h2><button aria-label="Close" id="close">${ic('X', 23)}</button></div><div id="body"></div></dialog>`
function render(i: number) {
  const p = states[Math.max(0, i - 1)],
    t = totals(p)
  const paid = i === 4
  q('#owner').textContent = paid ? 'Paid to creator' : i ? 'In escrow' : 'Awaiting funding'
  q('#allocation').innerHTML =
    `<div class="cash">${amount(i ? (paid ? t.creator : t.held) : 0n)}</div><div class="meter">${[t.store, t.creator, t.held].map((v, k) => '<i style="flex:' + (i ? v : k === 2 ? 1 : 0) + '"></i>').join('')}</div><div class="figures">${['Store', 'Creator', 'Held'].map((s, k) => '<div><span>' + s + '</span><b>' + amount(i ? [t.store, t.creator, t.held][k] : 0n) + '</b></div>').join('')}</div><p class="story">${descriptions[i]}</p>`
  q('#table').innerHTML =
    '<table><thead><tr><th>Item</th><th>Fee</th><th>Store</th><th>Desk</th><th>Goes to</th></tr></thead><tbody>' +
    lines
      .map((line, k) => {
        const bit = 1 << k
        const mark = (mask: number) =>
          i && mask & bit
            ? '<span aria-label="Yes" role="img">' + ic('Check', 16) + '</span>'
            : '<span aria-label="No" role="img">—</span>'
        const target = !i ? 'Pending' : p.paid & bit ? 'Creator' : p.voided & bit ? 'Store' : 'Held'
        return (
          '<tr><th><small>0' +
          (k + 1) +
          '</small>' +
          products[k] +
          '</th><td>' +
          amount(BigInt(line[3])) +
          '</td><td>' +
          mark(p.store_ok) +
          '</td><td>' +
          mark(p.desk_ok) +
          '</td><td><span class="to ' +
          target +
          '">' +
          target +
          '</span></td></tr>'
        )
      })
      .join('') +
    '</tbody></table>'
  q('#tx').innerHTML = link(i)
  for (const el of document.querySelectorAll<HTMLButtonElement>('[data-i]')) {
    el.setAttribute('aria-pressed', String(el.dataset.i === String(i)))
    el.onclick = () => {
      const idx = Number(el.dataset.i)
      history.replaceState(null, '', '?step=' + idx)
      render(idx)
    }
  }
  q('#share').textContent = 'Copy step'
}
render(/^[0-4]$/.test(initial) ? Number(initial) : 4)
const modal = q<HTMLDialogElement>('#audit')
q('#close').onclick = () => modal.close()
function open(title: string, body: string) {
  q('#atitle').textContent = title
  q('#body').innerHTML = body
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
q('#share').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href)
    q('#share').textContent = 'Copied'
  } catch {
    open('Share this step', '<code>' + safe(location.href) + '</code>')
  }
}
const detail = steps
  .map(
    (s, i) => '<div class="eventline"><span>' + fields[i] + ' · ' + label[i] + '</span>' + link(i) + '</div>',
  )
  .join('')
function itemList() {
  open(
    'Check the item list',
    `<p>Order #${id}. Each row commits to a warehouse line, product code, quantity, fee in stroops and seconds from funding. There is one unit per fee.</p>
 ${lines.map((r, i) => '<div class="eventline"><span>0' + (i + 1) + '　' + r[1] + ' × 1</span><b>' + amount(BigInt(r[3])) + ' · ' + r[4] + ' s</b></div>').join('')}
 <p>Signed SHA-256</p><code>${pool.manifest}</code><div class="row">${file('items', canonical(id))}${file('swapped', canonical(id, swapped(id)))}</div>
 <label class="drop">Check a downloaded list locally<input id="compare" type="file" accept="application/json,.json"></label>
 <div id="fileResult" role="status">Use only the fictional sample files. No uploads.</div>
 <p>Creator · ${ext(explorer('account', pool.creator), short(pool.creator))}<br>Funded · ${human(pool.opened)}</p>`,
  )
  const input = q<HTMLInputElement>('#compare'),
    out = q('#fileResult')
  input.onchange = async () => {
    const f = input.files?.[0]
    input.value = ''
    if (!f) return
    input.disabled = true
    try {
      if (f.size > 4096) throw Error('Use a file of at most 4 KB.')
      const h = await fileDigest(
        id,
        new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await f.arrayBuffer()),
      )
      out.textContent =
        h === pool.manifest
          ? 'Matches the saved item digest. Check signatures separately.'
          : 'Mismatch. This list is different. Do not sign.'
    } catch (e) {
      out.textContent = 'Cannot match this file. ' + (e as Error).message
    } finally {
      input.disabled = false
    }
  }
}
q('#list').onclick = itemList
function swap() {
  open(
    'Same total. Different goods.',
    `<p>Swap the tote and cap on lines 5 and 6. Keep every fee, deadline and signer unchanged.</p>
 <div class="compare"><div><div class="photo"><i></i></div><b>Tote · 1.80</b><small>BAG-05 → CAP-06</small></div>${ic('GitBranch', 24)}<div><div class="photo cap"><i></i></div><b>Cap · 2.00</b><small>CAP-06 → BAG-05</small></div></div>
 <div class="eventline"><span>Signed list</span><b>${short(pool.manifest, 10)}</b></div>
 <div class="eventline"><span>Changed list</span><b id="changed">Computing…</b></div>
 <div id="sim" role="status"></div><button class="cta" id="simulate">Simulate on Stellar ${ic('ArrowRight')}</button><p class="note">${help}. These checks run against a settled order. The contract checks the list before checking for a duplicate.</p>`,
  )
  const result = q('#sim'),
    digest = q('#changed'),
    btn = q<HTMLButtonElement>('#simulate')
  commitment(id, swapped(id))
    .then((h) => (digest.textContent = short(h, 10)))
    .catch(() => (digest.textContent = 'Unavailable'))
  btn.onclick = async () => {
    btn.disabled = true
    result.textContent = 'Checking code and simulating four calls…'
    try {
      const { fund, vote, control, desk } = await (await import('./exit')).swapTest()
      result.innerHTML = `<p class="result">Swap rejected · #19</p><p>Store funding and desk approval rejected the changed list. No transaction was sent.</p>${[fund, vote, desk, control].map((r, i) => '<div class="eventline"><span>' + ['Fund · changed list', 'Vote · changed list', 'Replace desk', 'Original · duplicate'][i] + '</span><b>#' + r.code + ' · ' + r.ledger + '</b></div>').join('')}`
    } catch (e) {
      result.textContent = 'No rejection verified. ' + (e as Error).message
    } finally {
      btn.disabled = false
      btn.textContent = 'Run again'
      if (modal.open && result.isConnected) result.scrollIntoView({ block: 'nearest' })
    }
  }
}
q('#swap').onclick = swap
async function check(live: boolean) {
  open(
    live ? 'Verify on Stellar' : 'Saved signatures',
    `<p>Full recorded order #${id} · 9 test USDC</p><div id="result" role="status">Checking the signed item list${live ? ' and reading Stellar Testnet…' : ' locally…'}</div>${detail}
 <p class="note">The five calls use four demo accounts. The visitor signs the release transaction but cannot change the recipient. RPC history expires.</p><div class="row"><button id="retry" class="flat">Retry</button><button id="other" class="flat">${live ? 'Check saved signatures' : 'Verify on Stellar'} →</button></div>`,
  )
  const out = q('#result'),
    again = q<HTMLButtonElement>('#retry')
  again.disabled = true
  again.onclick = () => check(live)
  q('#other').onclick = () => check(!live)
  try {
    const api = await import('./exit')
    if (live) {
      const v = await api.liveExit()
      out.innerHTML = `<p class="result">Verified · 5 calls and 3 transfers</p><p>Item digest, authorizations, transfers and final state agree. Ledger ${v.ledger}. Deployed code matches all ${v.code.bytes.toLocaleString('en-US')} bytes. Calls cost ${amount(v.charged)} test XLM, excluding setup and exchange.</p><p id="credit">Cross-checking the creator’s credit on Horizon…</p>`
      const credit = out.querySelector('#credit')!
      try {
        const hit = await api.checkPayout(v.fees)
        credit.textContent =
          'Horizon matched the 2.00 test USDC credit to ' +
          short(pool.creator) +
          ' at ledger ' +
          hit.ledger +
          '. The caller paid the release fee.'
      } catch {
        credit.textContent = 'The separate Horizon credit check did not complete. Retry before relying on it.'
      }
    } else {
      await api.localExit()
      out.textContent =
        'Local only · 5 signed calls and 3 transfers match the saved list. Files cannot prove inclusion, execution, timing or current state.'
    }
  } catch (e) {
    out.textContent = 'Verification unavailable. ' + (e as Error).message
  } finally {
    again.disabled = false
  }
}
q('#live').onclick = () => check(true)
q('#archive').onclick = () => check(false)

function savedFile() {
  open(
    'Try without Hemline',
    `
 <p><b>We closed three tabs and blocked this site.</b> A visitor opened a local HTML file in a fresh browser and released 2.00 test USDC to the creator. You can recheck that same order.</p>
 <div class="eventline"><span>Release</span>${link(4)}</div>
 <div class="eventline"><span>Creator</span><b>${short(pool.creator, 8)}</b></div>
 <button class="cta" id="download">Save payout file ↓</button>
 <div role="status" id="notice">Already settled. It can’t pay twice.</div>
 <p>Open the download in desktop Chrome, close this tab and choose <b>Check on Stellar</b>. Compare the recipient with the original address.</p>
 <code>${pool.creator}</code>
 <p class="note">Internet and Stellar Testnet are required. The file includes public details and executable code. No keys or wallet prompts. Only open a file you trust. The payment is on chain. The closed tabs are a browser test.</p>
 <div class="row"><a href="./sign.html">Try a fresh order →</a><a href="${repo}/blob/main/docs/site-exit.md">Test and CLI ↗</a></div>`,
  )
  const btn = q<HTMLButtonElement>('#download'),
    status = q('#notice')
  btn.onclick = async () => {
    btn.disabled = true
    status.textContent = 'Preparing a standalone copy…'
    try {
      await downloadPass(id, pool.creator)
      status.textContent = 'Open hemline-' + id + '.html on your computer. This order is already settled.'
    } catch {
      status.textContent = 'Could not save the file. Please try again.'
    } finally {
      btn.disabled = false
    }
  }
}
q('#exit').onclick = savedFile
if (location.hash === '#file') savedFile()
