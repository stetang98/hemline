import { ext, explorer, ic, safe, short } from './lib'
import { amount } from './money'
import { downloadCSV } from './export'
import type { Receipt } from './types'
import { transferCsv } from './replay'

export const auditCard = () => `<div id="audit-card" class="audit-card" role="status">
 <button type="button" class="primary" data-do="verify">${ic('ShieldCheck', 18)} Verify transfers</button>
 <p class="fine">Read-only. Check each transfer, recipient and ledger balance against Stellar Testnet.</p>
 </div>`

export async function verifyCard(r: Receipt, card: HTMLElement) {
  if (card.getAttribute('aria-busy') === 'true') return
  card.setAttribute('aria-busy', 'true')
  card.innerHTML = `<div class="busy">${ic('LoaderCircle', 18)} Comparing Testnet transactions…</div>`
  try {
    const { audit } = await import('./audit')
    const { ledger, transfers } = await audit(r)
    if (!card.isConnected) return
    const labels = {
      fund: 'Buyer → Escrow',
      refund: 'Escrow → Buyer',
      seller: 'Escrow → Store',
      creator: 'Escrow → Creator',
    }
    card.innerHTML = `<div class="audit-result">${ic('BadgeCheck', 22)} <b>${transfers.length} transfers verified</b></div>
   <p class="fine">Testnet ledger ${ledger} · Order, permissions and native XLM balance changes match.</p>
   ${transfers.map((t) => `<div class="payment-line"><span>${labels[t.kind]}<small>${ext(explorer('tx', t.hash), short(t.hash))}</small></span><strong>${amount(BigInt(t.stroops))} XLM</strong></div>`).join('')}
   <button class="textlink save-proof" type="button">${ic('ArrowUpRight', 16)} Export transfers CSV</button>`
    card
      .querySelector('.save-proof')!
      .addEventListener('click', () => downloadCSV('hemline-' + r.id + '.csv', transferCsv(r, transfers)))
  } catch (e) {
    if (!card.isConnected) return
    card.innerHTML = `<div class="audit-result"><b>Could not verify transfers</b></div><p class="fine">${safe(e instanceof Error ? e.message : 'The RPC service is unavailable.')}</p>
   <button class="textlink" data-do="verify">${ic('RefreshCcw', 14)} Retry verification</button>`
  } finally {
    card.removeAttribute('aria-busy')
  }
}
