import { ext, explorer, ic, safe, short, repo } from './lib'
import meta from './deployment.ts'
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

export const contractInfo = () => `<div class="detail">
 <p class="lede">One native XLM payment. An independent escrow for each item.</p>
 <h3>What the code enforces</h3>
 <div class="math rules">
 <div><span>Fund once</span><b>Buyer signs</b></div>
 <div><span>Refund before cutoff</span><b>Store signs</b></div>
 <div><span>Settle at cutoff or later</span><b>Anyone</b></div>
 </div>
 <p class="small">The seller and creator addresses are fixed at funding. The two payouts succeed together or both roll back.</p>
 <h3>Stellar Testnet</h3>
 <div class="address"><span>Contract</span><div>${ext(explorer('contract', meta.contract), short(meta.contract, 7))}<button class="tiny" data-copy="${meta.contract}" aria-label="Copy contract">${ic('Copy', 14)}</button></div></div>
 <div class="address"><span>Deployed</span>${ext(explorer('tx', meta.deploy.hash), 'Ledger ' + meta.deploy.ledger)}</div>
 <div class="address"><span>Source</span>${ext(repo + '/blob/main/contract/src/lib.rs', 'Rust · lib.rs')}</div>
 <p class="small">Expected Wasm SHA-256</p>
 <code class="digest">${meta.wasmSha256}</code>
 <div class="audit-card" role="status" id="code-check">
 <button type="button" class="primary" data-do="attest">${ic('ShieldCheck', 18)} Verify deployed code</button>
 <p class="fine">Read current code from Testnet and compare its hash and native asset configuration with the pinned deployment. No signing.</p>
 </div>
 <p class="small">This checks the deployed binary against the recorded hash. To compare the source, ${ext(repo + '#rebuild-the-contract', 'rebuild the Wasm')}. Never send funds directly to this address.</p>
 </div>`

export async function checkCode(status: HTMLElement) {
  if (status.getAttribute('aria-busy') === 'true') return
  status.setAttribute('aria-busy', 'true')
  status.innerHTML = `<div class="busy">${ic('LoaderCircle', 18)} Reading contract and Wasm…</div>`
  try {
    const { attest } = await import('./attest')
    const match = await attest()
    if (!status.isConnected) return
    status.innerHTML = `<div class="audit-result">${ic('BadgeCheck', 22)} <b>Deployed code matches</b></div>
   <p class="small">Testnet ledger ${match.ledger} · ${match.bytes.toLocaleString('en-US')} bytes · Native XLM</p>
   <code class="digest">${safe(match.sha256)}</code>`
  } catch (e) {
    if (!status.isConnected) return
    status.innerHTML = `<div class="audit-result"><b>Could not verify code</b></div><p class="fine">${safe(e instanceof Error ? e.message : 'Testnet RPC is unavailable.')}</p><button type="button" class="textlink" data-do="attest">Retry verification</button>`
  } finally {
    status.removeAttribute('aria-busy')
  }
}

export async function checkSaved(receipt: Receipt, area: HTMLElement) {
  area.textContent = 'Checking saved signatures and balance changes…'
  try {
    const { checkArchive } = await import('./archive')
    const { transfers } = await checkArchive(receipt)
    area.innerHTML =
      '<b>Local files agree · ' +
      transfers.length +
      ' transfers</b><p class="small">Signatures, events and balance changes match the saved receipt. This cannot establish ledger inclusion, exact timing or current state.</p>'
  } catch {
    area.textContent = 'Unable to check saved files. Load the site online to download the archive.'
  }
}
