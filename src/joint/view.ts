import { boundPage, items, products } from '../bound/manifest.ts'
import { unitId } from './returns'
import comparison from '../../evidence/joint-cost.json' with { type: 'json' }
import { amount } from '../money'
import { ic } from '../lib'
import { ext, explorer, safe, short, human } from '../lib'
import { totals, indices } from './model'
import type { Pool, Step, RecordJoint } from './types'
export const btn = (id: string, label: string, cls = 'quiet', more = '') =>
  `<button type="button" class="${cls}" data-do="${id}" ${more}>${label}</button>`
export const panel = (title: string, body: string) =>
  `<div class="p-top"><h2 id="panel-title">${title}</h2>${btn('close', ic('X', 21), 'quiet', 'aria-label="Close"')}</div><div class="p-body">${body}</div>`
export const link = (type: 'account' | 'tx' | 'contract', id: string, label = short(id, 5)) =>
  ext(explorer(type, id), label)
export const names = ['Store funds', 'Store claims six', 'Desk confirms five', 'Creator paid']
export const words = [
  'The store locks 9 test USDC in one transaction. Every fee has a deadline and a fixed creator.',
  'The store asks for all six fees back. Nothing moves until a second account confirms the same items.',
  'The returns desk confirms five. The store recovers 7 USDC in one transfer. Fee 6 still belongs in escrow.',
  'A visitor released 2 USDC to the creator after the deadline. The store’s claim alone couldn’t take it.',
]
export const vote = (yes: boolean) =>
  yes
    ? `<span class="yes">${ic('Check', 15)}<span>Yes</span></span>`
    : '<span class="no" aria-label="No approval">—</span>'
const states = ['Held', 'Returned', 'Paid']
export function matrix(p: Pool) {
  return `<div class="matrix"><table><caption>Commission decisions in test USDC</caption><thead><tr><th>Line</th><th>Fee</th><th>Store</th><th>Desk</th><th>Outcome</th></tr></thead><tbody>
 ${p.fees
   .map((fee, i) => {
     const bit = 1 << i
     const status = p.voided & bit ? 1 : p.paid & bit ? 2 : 0
     const mixed = ((p.store_ok ^ p.desk_ok) & bit) !== 0
     return `<tr class="${mixed ? 'mixed' : ''}"><th scope="row">${String(i + 1).padStart(2, '0')}</th><td>${amount(BigInt(fee))}</td><td aria-label="${p.store_ok & bit ? 'Yes' : 'No approval'}">${vote(!!(p.store_ok & bit))}</td><td aria-label="${p.desk_ok & bit ? 'Yes' : 'No approval'}">${vote(!!(p.desk_ok & bit))}</td><td><span class="out st${status}">${states[status]}</span></td></tr>`
   })
   .join('')}</tbody></table></div>`
}
export function money(p: Pool, note: string, action: string) {
  const { total, creator, store, held } = totals(p)
  const labels = ['Back to store', 'To creator', 'In escrow']
  const colors = ['#ff9c68', '#d5ef7b', '#afc8c0']
  const values = [store, creator, held]
  return `<section class="stub" aria-label="Test USDC allocation"><div class="stubtop"><span>${ic('LockKeyhole', 16)} Store funded</span><small>TESTNET</small></div>
 <div class="big">${amount(total)}<span>USDC</span></div>
 <div class="seg">${values.map((v, i) => `<i style="background:${colors[i]};flex:${v}"></i>`).join('')}</div>
 ${values.map((v, i) => `<div class="split" style="--accent:${colors[i]}"><i></i><span>${labels[i]}</span><b>${amount(v)}</b></div>`).join('')}
 <p>${note}</p>${action}</section>`
}
export const pathFor = (id: string) => location.origin + location.pathname + '?id=' + id
export function parties(p: Pool) {
  return `<div class="people">${(
    [
      ['Store', p.store],
      ['Returns desk', p.desk],
      ['Creator', p.creator],
    ] as const
  )
    .map(([label, address]) => `<div><span>${label}</span>${link('account', address)}</div>`)
    .join('')}</div>`
}
export function steps(t: Step[]) {
  return t
    .map(
      (s, i) =>
        `<div class="call"><div><b>${names[i]}</b><span>${link('tx', s.hash, 'Ledger ' + s.ledger)}</span></div><small>${link('account', s.source)} · ${human(s.at)}</small></div>`,
    )
    .join('')
}
export function payoutProof(record: RecordJoint, f: number, p: Pool) {
  const step = record.steps[f],
    linkTx = link('tx', step.hash, 'Ledger ' + step.ledger)
  return `<div class="intro-j">
 <div><div class="micro"><i></i>Stellar Testnet　/　Recorded order</div>
 <h1>Six returns claimed.<br><em>Five confirmed.</em></h1></div>
 <div class="lead"><p>The store claimed all 9 USDC in fees. Requiring warehouse approval protected the creator’s last 2. ${btn('compare', 'Compare both orders ↗', 'difflink')}</p>
 <div class="row-actions">${btn('new', 'Run on Testnet ' + ic('ArrowRight', 16), 'solid')}<a href="./joint.mp4" target="_blank" class="play" rel="noopener">▶ Watch demo</a>${btn('proof', 'Verify ↗', 'quiet proof-short')}</div></div></div>
 <div role="group" aria-label="Recorded steps" class="stages">${record.steps.map((s, i) => `<button data-do="s${i}" aria-pressed="${f === i}"><i>${i + 1}</i><span>${names[i]}<small>${i === 0 ? '0s' : '+' + (s.at - p.opened) + 's'}</small></span></button>`).join('')}</div>
 <div class="layout"><section class="decisions"><div class="title-j"><h2>Return approvals</h2>${btn('copy', ic('Link2', 16) + ' Copy link')}</div>
 ${matrix(p)}<div class="after"><span>${linkTx}</span>${btn('terms', 'Signed terms ' + ic('ArrowUpRight', 15))}</div></section>
 ${money(p, words[f], btn('proof', 'Verify on Stellar ' + ic('ShieldCheck', 18), 'bright'))}</div>
 <section class="paired-j" aria-label="Same six claims on Testnet">
 <div><div class="micro">Two Testnet orders · Final results</div><h2>Same claims. Who got paid?</h2><p>In both runs, the store claimed every fee before its deadline. Only one contract required the desk to agree.</p></div>
 <div class="pair-data"><div><b>Test USDC</b><b>Store</b><b>Creator</b></div><div><span>Store alone</span><b>9.00</b><b>0.00</b></div><div><span>Joint approval</span><b>7.00</b><b>2.00</b></div></div>
 ${btn('compare', 'Verify both orders', 'solid')}</section>
 <div class="lower"><section><div class="micro">Try a different outcome</div><h2>What if the desk agrees?</h2>
 <p>Keep all six store approvals. Change what the desk received before the deadlines and see the final split.</p>
 <div class="chips" role="group" aria-label="Desk confirmations"></div><div id="what" aria-live="polite"></div>
 <small>Local projection · No network call or transfer</small></section>
 <section><div class="micro">Where trust remains</div><h2>Two accounts, two decisions.</h2>
 <p>The contract checks different signers. It cannot inspect the parcel or prove who controls either key. An unavailable desk means an unconfirmed fee can go to the creator.</p>
 <p>Product values are illustrative. Customer refunds stay in the original store. No warehouse or merchant integration.</p>
 <a href="./desk.html?case=six">Earlier example · five voluntary voids ↗</a>
 </section></div>
 <div class="meter-j"><div><div class="micro">Earlier cost study · Testnet</div><h2>What did settlement cost?</h2>
 <p>This study compares the joint order with a different store-only order. The store voluntarily voided five fees, leaving the same 7/2 split. Deadlines and storage differ. Setup and exchange excluded.</p>
 <a href="https://github.com/stetang98/hemline/blob/main/docs/joint-cost.md" target="_blank" rel="noopener">Inspect network charges ↗</a></div>
 <section><div><b>Joint approval</b><strong>${amount(BigInt(comparison.joint.total))} test XLM</strong><span>4 calls · 3 transfers</span></div>
 <div><b>Store only</b><strong>${amount(BigInt(comparison.storeOnly.total))} test XLM</strong><span>8 calls · 7 transfers</span></div></section></div>`
}
export function terms(p: Pool, id: string, contract: string) {
  return `<p>Order #${safe(id)} · Testnet USDC</p>${parties(p)}
 <p>Contract ${link('contract', contract)}</p><p>Both accounts must approve a return strictly before its ledger deadline. At the deadline, anyone can release the remaining fee only to the named creator.</p>
 <div class="cutoffs">${p.fees.map((v, i) => `<div><b>${i + 1} · ${amount(BigInt(v))}</b> <span>${human(p.cutoffs[i])}</span></div>`).join('')}</div>`
}
export function units(id: string, fees: string[]) {
  return `<details class="units"><summary>Check warehouse line IDs</summary>
  <p class="fine-j">One unit per fee. These example IDs come from the signed order number and fee position. ${boundPage ? 'The signed digest covers the product codes and quantities shown here.' : 'The contract has no product or warehouse file on record.'}</p>
  ${fees.map((f, i) => `<div><code>${safe(unitId(id, i))}${boundPage ? ' · ' + items(id)[i][1] : ''}</code><b>${amount(BigInt(f))} USDC</b></div>`).join('')}</details>`
}
export function options(p: Pool, mask: number, selected: number, order?: string) {
  return indices(mask)
    .map(
      (i) =>
        `<label class="selection"><input type="checkbox" value="${1 << i}" ${(1 << i) & selected ? 'checked' : ''}><span>Fee ${i + 1}${boundPage && order ? ' · ' + products[i] + ' / ' + items(order)[i][1] : ''}${order ? `<small class="unit-key">${safe(unitId(order, i))} · 1 unit</small>` : ''}</span><b>${amount(BigInt(p.fees[i]))} USDC</b></label>`,
    )
    .join('')
}
