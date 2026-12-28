import { auditCard } from './proof'
import cap from '../evidence/cap-first.json' with { type: 'json' }
import metadata from './deployment.ts'
import recording from '../evidence/film.json' with { type: 'json' }
import reference from '../evidence/example.json' with { type: 'json' }
import type { Order, Receipt, Tx } from './types'
import { amount, fee, totals } from './money'
import { ic, safe, ext, explorer, short, human } from './lib'

export const deployment = metadata
export const film = recording as Receipt
export const example = reference as Receipt
export const capFirst = cap as Receipt
export const fromHere = (r: Receipt) => r.contract === deployment.contract && /^[1-9]\d{0,19}$/.test(r.id)
export function records(): Receipt[] {
  let list: Receipt[] = []
  try {
    list = JSON.parse(localStorage.getItem('hemline:v1') ?? '[]') as Receipt[]
    list = list.filter((r) => {
      if (!fromHere(r) || !r.order?.lines?.length || !Array.isArray(r.actions)) return false
      if (
        !r.order.lines.every(
          (l) =>
            typeof l.gross === 'string' &&
            /^\d{1,14}$/.test(l.gross) &&
            Number.isSafeInteger(l.unlock) &&
            typeof l.creator === 'string',
        )
      )
        return false
      totals(r.order)
      return Number.isSafeInteger(r.order.opened)
    })
  } catch {
    list = []
  }
  return list.slice(0, 24)
}
export function remember(result: Receipt) {
  try {
    const { contract, id, order, destination, funding, actions } = result
    localStorage.setItem(
      'hemline:v1',
      JSON.stringify(
        [
          { id, order, contract, destination, funding, actions },
          ...records().filter((r) => r.id !== id),
        ].slice(0, 24),
      ),
    )
  } catch {
    /* A private browser may disable persistence. Signing keys are never stored. */
  }
}
export const terminal = (order: Order) => order.lines.every((l) => l.status !== 0)
function address(label: string, value: string, link = true) {
  return `<div class="address"><span>${safe(label)}</span><div>${link ? ext(explorer('account', value), short(value, 7)) : safe(short(value, 7))}<button class="tiny" data-copy="${safe(value)}" aria-label="Copy ${safe(label)}">${ic('Copy', 14)}</button></div></div>`
}
export function details(r: Receipt) {
  const t = totals(r.order)
  const log = (label: string, tx: Tx) =>
    `<div class="event"><div><b>${safe(label)}</b><span>Ledger ${safe(tx.ledger)} · ${human(tx.at)}</span></div>${ext(explorer('tx', tx.hash), short(tx.hash))}</div>`
  return `<div class="detail">
 <div class="audit-sum">${ic('ScanLine', 24)}<div><b>Order ${safe(r.id)}</b><p>${human(r.order.opened)}</p></div></div>
 ${auditCard()}
 ${[example.id, capFirst.id, film.id].includes(r.id) ? '<div id="archive"><button class="textlink" data-do="archive">Check saved transaction files</button><p class="fine">Local consistency only. Does not confirm ledger inclusion.</p></div>' : ''}
 <h3>Where the payment went</h3>
 <div class="math">${[
   ['Funded', t.paid],
   ['Still held', t.held],
   ['Returned to buyer', t.returned],
   ['Merchant received', t.seller],
   ['Creators received', t.creators],
 ]
   .map(([k, v]) => `<div><span>${k}</span><span>${amount(v as bigint)} XLM</span></div>`)
   .join('')}</div>
 <p class="small">Calculated from item states. Network fees are separate.</p>
 <h3>Transfer history</h3>
 ${r.funding?.hash ? log('Order funded', r.funding) : ''}
 ${r.actions.map((a) => log((a.kind === 'refund' ? 'Refund' : 'Payout') + ' · Item ' + (a.index + 1), a)).join('')}
 <p class="small">Links come from your saved receipt or recent Testnet events. Older events can expire even while the contract still holds the order.</p>
 <h3>Order routing</h3>
 ${address('Order address · W', r.destination, false)}
 <div class="address"><span>Contract · C</span><div>${ext(explorer('contract', r.contract), short(r.contract, 7))}<button class="tiny" data-copy="${safe(r.contract)}" aria-label="Copy contract">${ic('Copy', 14)}</button></div></div>
 <p class="small">The W address combines this contract and the order number. The contract checks both before pulling payment. Direct transfers outside fund cannot be recovered.</p>
 ${address('Buyer', r.order.buyer)}${address('Merchant', r.order.seller)}
 ${r.order.lines.map((l, i) => address(`Creator ${i + 1} · ${l.bps / 100}%`, l.creator) + `<p class="fine">${l.status === 1 ? 'Voided' : l.status === 0 ? 'Conditional' : 'Paid'} · ${amount(fee(l))} XLM · Cutoff ${human(l.unlock)}</p>`).join('')}
 </div>`
}
export const guide = () => `<div class="detail">
 <p class="lede">One refund should never put another creator’s payout on hold.</p>
 <h3>1 · Check out in one payment</h3>
 <p>Hemline opens disposable buyer, store and creator accounts. Stellar’s Friendbot supplies test XLM. No wallet, real funds or login. This demo plays every role in your browser.</p>
 <h3>2 · Return just the tote</h3>
 <p>Before a line’s deadline, only the store can approve its full refund. The buyer gets the full price back. The store owes no commission on that item.</p>
 <h3>3 · Release the cap</h3>
 <p>After its deadline anyone can trigger the fixed split. The contract sends both shares in one transaction. Each line can close only once. Deadlines run on ledger time, shortened to seconds and minutes for this demo.</p>
 <h3>4 · Check the proof</h3>
 <p>Open the receipt to compare amounts, view Stellar Explorer, or re-read this order directly from the deployed contract. Try opening a shared link in a different browser. It can trigger a payout after the cutoff using a fresh account, with no control over where the funds go. Choose Verify transfers to reconcile the receipt against each native XLM balance change. The countdown is an estimate. The ledger decides.</p>
 <p class="small">Testnet prototype. Merchants decide eligibility. No shipping verification, arbitration, partial-unit refunds or automatic scheduler. Keys stay in this tab’s memory. Refreshing ends your ability to approve refunds. Historical orders remain readable while the ledger data is available.</p>
 ${deployment.contract ? ext(explorer('contract', deployment.contract), 'View Soroban contract') : ''}
 </div>`
