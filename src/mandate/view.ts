import { boundPage, items, products } from '../bound/manifest.ts'
import { parseId } from '../offers/model'
import { amount } from '../money'
import { ic, short, safe, human } from '../lib'
import { btn, link, matrix, money, words, terms, units } from '../joint/view'
import type { Mandate } from '../joint/types'
import type { Seat } from './session'
import { consent } from './terms'
import deployment from './deployment'
import receipt from '../../evidence/mandate-order.json' with { type: 'json' }
import type { RecordJoint } from '../joint/types'
export const example = receipt as RecordJoint
const { states, mandate } = consent(example)
export const pin = mandate
export const labels = [
  'Creator picks desk',
  'Store funds',
  'Claims six',
  'Desk confirms five',
  'Creator paid',
]
export function signedTerms() {
  return (
    terms(example.pool, example.id, deployment.contract) +
    units(example.id, example.pool.fees) +
    `<p>Creator signed at ${human(example.steps[0].at)}. Funding had to occur before ${human(pin.expires)}. The store cannot replace these terms.</p>`
  )
}
export function card(stage: number) {
  const s = example.steps[stage]
  const p = states[Math.max(0, stage - 1)]
  const verify = btn('mandate-live', 'Verify five calls ' + ic('ShieldCheck', 18), 'bright')
  const box =
    stage === 0
      ? `<section class="stub"><div class="stubtop">Creator’s signed terms<small>TESTNET</small></div><div class="big">0.00<span>USDC</span></div><p>No deposit yet. The creator chose the desk, store, fees and deadlines. Funding must match within one hour.</p><p>The last fee expires 45 seconds after funding. The other five expire in 300 seconds.</p>${verify}</section>`
      : money(p, words[stage - 1], verify)
  const table =
    stage === 0
      ? `<div class="mandate-copy"><p>The creator authorized these exact accounts. Check each address with its owner outside Hemline.</p>${fullKeys(pin)}<p>${link('tx', s.hash, 'Inspect the creator signature ↗')}</p></div>`
      : matrix(p)
  return `<div class="intro-j">
 <div><div class="micro"><i></i>Stellar Testnet　/　Recorded order</div><h1>Six returns claimed.<br><em>Five confirmed.</em></h1></div>
 <div class="lead"><p>Pay all six fees and the store pays for returns. Cancel all six and the creator loses 2 USDC. The creator chose a desk to check each claim.</p>
 <div class="row-actions">${btn('swap', 'Try replacing the desk ↗', 'solid')}<a href="./mandate.mp4" class="play" target="_blank" rel="noopener">▶ Watch 60s</a>${btn('mandate-live', 'Verify ↗', 'quiet proof-short')}</div></div></div>
 <div role="group" aria-label="Recorded steps" class="stages five">${example.steps.map((t, i) => `<button data-do="m${i}" aria-pressed="${i === stage}"><i>${i + 1}</i><span>${labels[i]}<small>${i === 0 ? 'Signed' : '+' + (t.at - example.steps[0].at) + 's'}</small></span></button>`).join('')}</div>
 <div class="layout"><section class="decisions"><div class="title-j"><h2>${stage === 0 ? 'Signed accounts' : 'Return approvals'}</h2>${btn('copy', ic('Link2', 16) + ' Copy link')}</div>
 ${table}<div class="after">${link('tx', s.hash, 'Ledger ' + s.ledger)}${btn('mandate-terms', 'Signed terms ↗')}</div></section>${box}</div>
 <aside class="case-m"><p><b>Why this order?</b> A merchant reported full commission after five of six items came back. We added a sixth claim to test the opposite risk. ${btn('audit-pair', 'Replay a mixed inspection ↗')}</p><a href="./pilot.html">Test the business case →</a></aside>
 <section class="paired-j"><div><div class="micro">Run a new Testnet order</div><h2>Who picks the warehouse?</h2>
 <p>Use separate browser sessions or rehearse with temporary accounts in one tab.</p></div>
 <div class="role-j"><a href="./mandate.html?role=creator" target="_blank" rel="noopener">Creator ↗</a><a href="./mandate.html?role=store" target="_blank" rel="noopener">Store ↗</a><a href="./mandate.html?role=desk" target="_blank" rel="noopener">Desk ↗</a></div>
 ${btn('run-m', 'Start new order', 'solid')}</section>
 <div class="lower"><section><div class="micro">Three recorded orders · Test USDC</div><h2>Who gets the last fee?</h2>
 <div class="pair-data history-j"><div><b>Return authority</b><b>Store</b><b>Creator</b></div>
 <div><span>Store alone</span><b>9.00</b><b>0.00</b></div><div><span>Store picks desk</span><b>7.00</b><b>2.00</b></div><div><span>Creator picks desk</span><b>7.00</b><b>2.00</b></div></div>
 <p>Same six fees and deadlines. Both desks confirmed five. The new contract fixes who can sign before the store pays.</p>
 <a href="./joint.html">Check the two earlier orders ↗</a></section>
 <section><div class="micro">Market evidence</div><h2>Who needs this?</h2>
 <p>An agency checking returns for a retailer that pays commission on kept goods. If the shop’s records settle every dispute, skip escrow.</p>
 <p>In 126 fashion offers with a listed payment term, the median was 73.5 days. Our own 14 orders showed no fit. No pilot has run.</p>
 <a href="./match.html#why">Inspect the sources ↗</a> · <a href="./pilot.html#why">Payment terms ↗</a></section></div>`
}
export function fullKeys(m: Mandate) {
  return (['creator', 'store', 'desk'] as const)
    .map(
      (k) =>
        `<div class="keyline"><b>${k === 'desk' ? 'Returns desk' : k}</b><code>${safe(m[k])}</code></div>`,
    )
    .join('')
}
export const handoff = (id: string) => location.origin + location.pathname + '?review=' + id
export const value = (id: string, title: string, example = 'G…', prefill = '') =>
  `<label>${title}<input id="${id}" autocomplete="off" spellcheck="false" placeholder="${example}" value="${safe(prefill)}"></label>`
export const confirmIdentity = `<label class="selection agree-m"><input type="checkbox" id="identity">I checked the public addresses separately with the parties.</label>`
export function startInfo() {
  return `<p>Use 9 free test USDC for six creator fees. Temporary accounts disappear on refresh. No real merchant or wallet is required.</p>
 ${btn('setup-demo', 'Rehearse in this tab', 'solid')}
 <h3>Separate sessions</h3><p>1. Open the <a href="?role=store" target="_blank" rel="noopener">store</a> and <a href="?role=desk" target="_blank" rel="noopener">returns desk</a> separately. Share only public addresses with the creator.</p>
 <p>2. The <a href="?role=creator" target="_blank" rel="noopener">creator</a> checks both addresses, signs and sends the invitation to the store. The store verifies the named accounts before funding.</p>
 <p>3. Claim six within 45 seconds. The desk opens the funded link and confirms five. Anyone can open the same link and release the sixth fee after its cutoff.</p>`
}
export type Keys = { creator?: string; store?: string; desk?: string }
export function work(seat: Seat, keys: Keys, draft: string, m?: Mandate) {
  const key = seat === 'demo' ? keys.creator : keys[seat]
  const title =
    seat === 'demo'
      ? 'One-tab rehearsal'
      : seat === 'creator'
        ? 'Creator'
        : seat === 'store'
          ? 'Store'
          : 'Returns desk'
  const header = `<div class="micro">Stellar Testnet　/　${title}${boundPage ? ' · Signed items' : ''}</div>`
  const action =
    seat === 'creator'
      ? 'Choose your returns desk.'
      : seat === 'store'
        ? 'Fund a signed order.'
        : seat === 'desk'
          ? 'Confirm arrivals.'
          : 'Choose a desk.'
  if (!key && seat === 'store' && draft) {
    try {
      parseId(draft)
    } catch {
      return `<section class="startdesk">${header}<h1>Invalid invitation.</h1><p>Ask the creator for the public order number. Paste it into your original store tab.</p></section>`
    }
    return `<section class="startdesk">${header}<h1>Return to your store tab.</h1>
 <p>Invitation #${safe(draft)} identifies an order. Paste the number into the original tab with the store account. Check the creator’s public address separately before funding.</p>
 ${btn('invite-id', 'Copy order number', 'solid')}
 <p>Keep the original tab open. If you lost that temporary key, <a href="?role=store">prepare a new store account</a> and ask the creator to sign a new order.</p></section>`
  }
  if (!key)
    return `<section class="startdesk">${header}<h1>${action}</h1><p>Each role controls its own key. Share only your public address. Keep the tab open. Reloading discards temporary keys.</p>
 <p>${seat === 'store' ? 'Prepare 9 test USDC with free test XLM. The creator needs your store address before signing.' : seat === 'creator' ? 'Collect the store and warehouse public addresses separately. No wallet needed.' : 'Send your desk address directly to the creator. The store cannot replace it later.'}</p>
 ${btn('setup-' + seat, 'Create temporary account', 'solid')} ${seat === 'desk' ? btn('wallet-desk', 'Use a Testnet Varial wallet ↗') : ''}</section>`
  let body = ''
  if (m) {
    const total = m.fees.reduce((n, x) => n + BigInt(x), 0n)
    body = `<h2>Invitation #<span id="mid">${safe(draft)}</span></h2>
 <p>${seat === 'creator' ? 'Ask the store to paste the invitation into its original tab and check your public address.' : 'Check the creator, desk and payment before funding. Only the named store can pay.'} Funding expires ${human(m.expires)}.</p>
 ${fullKeys(m)}${boundPage && 'manifest' in m ? '<p>Item list matches the signed digest</p><code class="key">' + safe(m.manifest) + '</code>' : ''}${units(draft, m.fees)}<p><b>${amount(total)} test USDC</b> · ${m.fees.map((n, i) => amount(BigInt(n)) + ' / ' + m.windows[i] + 's').join(' · ')}</p>
 ${seat === 'store' || seat === 'demo' ? (seat === 'store' ? confirmIdentity : '') + btn('deposit-m', 'Fund 9 test USDC', 'solid') + ' ' + (boundPage ? btn('probe-items', 'Try swapping items') : btn('swap', 'Try replacing the desk')) : btn('invite', 'Copy invitation', 'solid')}
 <p>${btn('follow', 'Check funded order ↗')} · ${btn('invite-id', 'Copy order number')}</p>`
  } else if (seat === 'creator' || seat === 'demo') {
    body = `<h2>Sign the six fees</h2><p>One creator. Five fees of 1.00, 1.20, 1.40, 1.60 and 1.80 with 300 seconds each. One fee of 2.00 with 45 seconds. All in test USDC. Clocks start at funding. Each fee maps to one demo unit, numbered 1–6 in this order.</p>
 ${
   boundPage
     ? '<p><b>Item list · one unit each</b><br>' +
       items('1')
         .map((r, i) => i + 1 + ' ' + products[i] + ' (' + r[1] + ')')
         .join(' · ') +
       '</p><p class="fine-j">Your signature fixes each item, quantity, fee and deadline. Every approval must use the same list.</p>'
     : ''
 }
 ${seat === 'demo' ? `<p>Demo accounts in this tab. Store ${short(keys.store!, 6)} and desk ${short(keys.desk!, 6)}.</p>` : value('shop', 'Verified store address') + value('warehouse-key', 'Verified desk address') + confirmIdentity}
 ${btn('nominate', 'Sign desk and terms', 'solid')}${draft ? btn('restore-invite', 'Recheck invitation #' + safe(draft)) : ''}`
  } else {
    body = `${value('join-m', seat === 'store' ? 'Creator invitation' : 'Funded order', 'Order number or link', draft)}
 ${seat === 'store' ? value('expected', 'Expected creator address') + btn('inspect', 'Review invitation', 'solid') : btn('desk-open', 'Open funded order', 'solid')}`
  }
  return `<section class="startdesk work-m">${header}<h1>${action}</h1>
 <div class="public-m"><b>Public address</b>${btn('copy-seat', 'Copy address')}<code id="seat-key">${safe(key)}</code></div>
 ${body}<p class="fine-j">Keep this tab open. Never share a secret key. A warehouse address alone cannot prove independent ownership.</p></section>`
}
