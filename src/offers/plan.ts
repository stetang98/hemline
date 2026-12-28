import { amount, fee } from '../money'
import { planSummary, schedule, fastDay } from '../policy-draft'
import type { Plan } from '../policy-transfer'
import { clock, limitText } from './model'
import { button } from './view'

/** Only economics travel from the planner. The next step always needs an explicit signature. */
export function reviewPlan(plan: Plan, fast: boolean, reserve: boolean) {
  const { gross, fees, outside } = planSummary(plan)
  const terms = schedule(plan, fast)
  return `<div class="review">
 <p class="small">Unsigned draft · Testnet USDC · Two items in file order</p>
 <div class="choice" role="group" aria-label="Funds in escrow">
 <button data-cmd="full" aria-pressed="${!reserve}">Full payment<b>${gross}</b></button>
 <button data-cmd="fees" aria-pressed="${reserve}">Creator fees only<b>${fees}</b></button></div>
 <p class="small">${reserve ? 'The demo store funds both fees. ' + outside + ' stays outside this escrow. Customer payments and returns stay with the store. Voiding a fee returns it to the store.' : 'The buyer pays the full price. Only the signing store may refund each item to the buyer before its cutoff.'}</p>
 <div class="review-lines">${terms.map((t, i) => `<div><b>Item ${i + 1} · ${amount(BigInt(t.gross))}</b><span>${plan.lines[i].days} days${fast ? ' → ' + clock(t.window) : ''}</span><span>${t.bps / 100}% fee · ${amount(fee(t))}</span><span>${t.window.toLocaleString('en-US')} seconds</span></div>`).join('')}</div>
 <div class="choice" role="group" aria-label="Ledger time scale">
 <button data-cmd="exact" aria-pressed="${!fast}">Exact days</button>
 <button data-cmd="fast" aria-pressed="${fast}">1 day → ${fastDay} sec</button></div>
 <p class="small">${fast ? 'Accelerated rehearsal. These shorter windows are enforced on Testnet.' : 'Full-length windows. Long-lived orders may require ledger renewal. Demo keys disappear on reload.'}</p>
 <p class="small">Public terms include amounts, recipients, rates and times. Never use sensitive data. ${reserve ? 'Quote and funding use the same temporary signer. The public quote can be accepted by another account before funding. Check the resulting funder.' : 'Review the draft next and choose a signer. No transaction yet.'}</p>
 ${reserve ? `<p class="fine">Uses a temporary store and free test funds. Maximum ${limitText} test USDC. Keep this tab open to void fees.</p>` : ''}
 ${button(reserve ? 'fund-fees' : 'draft-plan', reserve ? 'Sign and reserve ' + fees + ' test USDC' : 'Review full quote', 'primary')}
 ${button('load-plan', 'Load policy file', 'textlink')}</div>`
}
