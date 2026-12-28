import { ic, safe, ext, explorer, short, human, repo } from '../lib'
import { amount, fee, totals, formatTime } from '../money'
import { clock, total, net, type Entry, type Currency } from './model'
import offers from './deployments.ts'
import type { Order } from '../types'

export const button = (action: string, label: string, kind = 'minor') =>
  `<button type="button" class="${kind}" data-cmd="${action}">${label}</button>`
export const external = (type: 'tx' | 'contract' | 'account', value: string, label?: string) =>
  ext(explorer(type, value), safe(label ?? short(value, 5)))
export function assetOptions(c: Currency) {
  return `<option value="USDC" ${c === 'USDC' ? 'selected' : ''}>USDC</option><option value="XLM" ${c === 'XLM' ? 'selected' : ''}>XLM</option>`
}
const title = ['Merchant signs', 'Buyer pays', 'Visitor releases', 'Store refunds']
const name = (i: number) => (i ? 'Studio Cap' : 'Market Tote')
const coin = (n: bigint, c: Currency) => `${amount(n)} <small>${c}</small>`
function explain(e: Entry, stage: number) {
  const currency = e.currency
  const t = e.quote.terms
  const creators = fee(t[1])
  const price = amount(BigInt(t[0].gross))
  const copy = [
    [
      'One signed offer.',
      'Two deadlines.',
      'The store fixed both prices, recipients and return windows on Stellar. No funds have moved.',
    ],
    [
      'One payment.',
      'Two clocks.',
      `One transfer of ${amount(total(t))} ${currency} funded both items. Each return window starts at the payment ledger.`,
    ],
    [
      'One paid out.',
      'One still held.',
      `A visitor released ${amount(creators)} ${currency} to the cap’s creator and ${net(t[1])} to the store. The tote’s ${price} was still refundable.`,
    ],
    [
      'Tote refunded.',
      'Cap paid out.',
      `The store refunded ${price} ${currency} to the buyer. The cap’s creator kept ${amount(creators)}. Every unit of the payment is accounted for.`,
    ],
  ]
  return copy[stage]
}
function timeline(e: Entry, stage: number) {
  return `<div class="events-strip" role="group" aria-label="Replay signed order">${e.transactions
    .map(
      (tx, i) => `<button data-cmd="frame" data-index="${i}" aria-pressed="${i === stage}">
 <span class="stage-num">${i + 1}</span><span>${title[i]}<small>${i === 0 ? 'Quote' : i === 1 ? 'Payment · 0s' : '+' + (tx.at - e.transactions[1].at) + 's'}</small></span></button>`,
    )
    .join('')}</div>`
}
const now = () => Math.floor(Date.now() / 1000)
function lines(e: Entry, order: Order | undefined, sample: boolean, seller: boolean, at: number) {
  return e.quote.terms
    .map((term, i) => {
      const line = order?.lines[i]
      const remain = line ? line.unlock - at : term.window
      const closed = line?.status
      const status =
        closed === 1
          ? 'Refunded'
          : closed === 2
            ? 'Paid out'
            : !line
              ? 'Quoted'
              : remain > 0
                ? 'Refundable'
                : 'Ready to release'
      const deadline =
        line && !closed && remain > 0
          ? `<span ${sample ? '' : 'data-clock="' + line.unlock + '"'}>${formatTime(remain)}</span> left`
          : clock(term.window) + ' window'
      const action =
        line && !sample && !closed
          ? remain > 0
            ? seller
              ? button('refund-' + i, 'Refund', 'mini')
              : ''
            : button('release-' + i, 'Release', 'mini pay')
          : ''
      return `<div class="item" data-line="${i}"><div class="photo ${i ? 'cap' : 'tote'}"><i></i></div>
 <div class="product"><h3>${name(i)}</h3><span class="creator">${closed === 1 ? 'Creator fee voided' : `${term.bps / 100}% creator · ${amount(fee(term))} ${e.currency}`}</span>
 <span class="timing ${closed ? 'closed' : ''}">${ic(closed ? 'Check' : 'Clock3', 14)} ${deadline}</span></div>
 <div class="price"><b>${coin(BigInt(term.gross), e.currency)}</b>${action || `<span>${status}</span>`}</div></div>`
    })
    .join('')
}
function statement(e: Entry, order: Order | undefined, stage: number) {
  const quoted = total(e.quote.terms)
  const money = order ? totals(order) : null
  const values = [money?.held ?? 0n, money?.seller ?? 0n, money?.creators ?? 0n, money?.returned ?? 0n]
  const labels = ['In escrow', 'Store', 'Creators', 'Buyer refund']
  const colors = ['#edc777', '#aedbc3', '#d5ef78', '#ff9568']
  const shown = stage >= 0 ? e.transactions[stage] : e.transactions.at(-1)
  const focus = stage === 2 ? 2 : stage === 3 ? 3 : money?.held ? 0 : -1
  return `<section class="settlement" aria-label="Escrow balances"><div class="statement-top"><span>${ic('LockKeyhole', 16)} Soroban escrow</span>
 <span class="asset">${e.currency} · TESTNET</span></div>
 <div class="gross"><small>${money ? 'Payment received' : 'Quoted total'}</small><strong>${coin(quoted, e.currency)}</strong></div>
 <div class="bar-chart">${money ? values.map((v, i) => `<i style="flex:${Number(v)};background:${colors[i]}"></i>`).join('') : ''}</div>
 <div class="routing">${values.map((v, i) => `<div class="leg ${i === focus && money ? 'focus' : ''}" style="--tint:${colors[i]}"><i></i><span>${labels[i]}</span><b>${amount(v)}</b></div>`).join('')}</div>
 <div class="statement-end">${shown ? external('tx', shown.hash, 'Ledger ' + shown.ledger) : 'Event history unavailable'}${button('detail', 'View proof ' + ic('ArrowUpRight', 15), 'textlink')}</div></section>`
}
export function scene(e: Entry, stage: number, seller: boolean, wallet: boolean) {
  const sample = stage >= 0
  const stamp = sample ? e.transactions[stage].at : now()
  const order = sample
    ? stage === 0
      ? undefined
      : {
          ...e.order!,
          lines: e.order!.lines.map((l, i) => ({
            ...l,
            status: stage < 2 || (stage === 2 && i === 0) ? (0 as const) : l.status,
          })),
        }
    : e.order
  const done = order && order.lines.every((l) => l.status)
  const expired = !order && stamp >= e.quote.expires
  const role = sample
    ? 'Recorded Testnet order'
    : done
      ? 'Closed order'
      : !order
        ? expired
          ? 'Quote expired'
          : 'Signed quote'
        : seller
          ? 'Store controls'
          : 'Public order'
  const [top, bottom, description] = sample
    ? explain(e, stage)
    : done
      ? [
          'Order closed.',
          'Funds accounted for.',
          'Inspect the final recipients or verify the signed transactions against Stellar Testnet.',
        ]
      : !order
        ? expired
          ? [
              'Quote expired.',
              'No payment.',
              'This quote can no longer accept funds. Create a new one with a fresh ID.',
            ]
          : [
              'Terms signed.',
              'Ready to fund.',
              'Review the store and creator addresses before paying. The first buyer to fund this public quote gets the receipt.',
            ]
        : [
            'Payment held.',
            'Settle by item.',
            seller
              ? 'You can refund an item before its deadline. Afterward anyone can trigger the fixed split.'
              : 'Anyone can release an expired item. Only the signing store can refund before its cutoff.',
          ]
  const controls = sample
    ? button('new', 'Create signed quote ' + ic('ArrowRight', 18), 'primary') +
      button('verify', 'Verify on Stellar', 'minor')
    : !order && !expired
      ? button('pay', wallet ? 'Review wallet payment' : 'Pay with demo buyer', 'primary') +
        button('sync', 'Refresh', 'minor')
      : button('verify', 'Verify on Stellar', 'primary') + button('sync', 'Refresh', 'minor')
  const hint = sample
    ? 'Try a live order with free test funds. No wallet needed.'
    : expired
      ? 'The deadline is enforced on ledger time.'
      : done
        ? 'Open the proof to inspect the transaction sources.'
        : seller
          ? 'Keep this tab open to retain your store key.'
          : 'Testnet only. Fees are separate. The ledger decides eligibility.'
  return `<section class="desk-tools">
 <div class="desk-id">${button('library', ic('ReceiptText', 16) + ' ' + role + ' · #' + short(e.id, 4), 'textlink')}
 ${sample ? button('asset', 'Switch to ' + (e.currency === 'USDC' ? 'XLM' : 'USDC'), 'switcher') : ''}</div>
 <div>${button('copy', ic('Link2', 15) + ' Copy link', 'textlink')}${!sample ? button('new', ic('Plus', 15) + ' New quote', 'textlink') : ''}</div></section>
 <div class="deal">
 <section class="case"><div class="eyebrow"><i></i>${sample ? 'Signed escrow · Replay' : 'Soroban · Stellar Testnet'}</div>
 <h1>${top}<br><em>${bottom}</em></h1><p class="intro">${description}</p>
 <div class="items">${lines(e, order, sample, seller, stamp)}</div>
 <div class="signing">${ic('ShieldCheck', 15)} Store ${external('account', e.quote.seller)} ${button('terms', 'Signed terms ' + ic('ArrowUpRight', 14), 'textlink')}</div>
 <div class="deal-actions">${controls}</div><div class="disclaimer">${hint}</div>
 </section>${statement(e, order, stage)}</div>
 ${sample ? timeline(e, stage) : ''}
 <div class="desk-foot">${button('guide', 'How roles work', 'textlink')}${external('contract', offers[e.currency].contract, 'Soroban contract')}${ext(repo + '/tree/main/offers', 'Rust source')}</div>`
}
export function termsPanel(e: Entry) {
  const meta = offers[e.currency]
  return `<p class="lede">The buyer can accept these terms once. No price or destination can change.</p>
 <p>Store · ${external('account', e.quote.seller)}<br>Payment cutoff · ${human(e.quote.expires)}<br>Asset · ${external('contract', meta.token, 'Testnet ' + e.currency)}</p>
 ${e.quote.terms.map((t, i) => `<h3>${name(i)} · ${amount(BigInt(t.gross))} ${e.currency}</h3><p>Creator · ${external('account', t.creator)}<br>If released, creator receives ${amount(fee(t))} (${t.bps / 100}%) · Store receives ${net(t)}<br>Refund window · ${clock(t.window)} after payment${e.order ? '<br>Cutoff · ' + human(e.order.lines[i].unlock) : ''}</p>`).join('')}
 <details class="identities"><summary>Full recipient addresses</summary><p>Store ${external('account', e.quote.seller, e.quote.seller)}</p>${e.quote.terms.map((t, i) => `<p>${name(i)} creator ${external('account', t.creator, t.creator)}</p>`).join('')}</details>
 <p class="fine">Product labels are illustrative. The contract stores amounts, recipients, rates and times. Only the store can refund whole items. No delivery oracle or dispute service.</p>`
}
export function composer(c: Currency, wallet?: string) {
  const durations = [15, 60, 300, 900, 3600, 86400, 604800, 1209600, 1814400, 2592000, 5184000, 7776000]
  return `<form id="compose"><p class="small">The store signs first. A buyer has one hour to pay. Item clocks start when payment lands.</p>
 <div class="pair"><label>Test asset<select name="currency">${assetOptions(c)}</select></label>
 <label>Store signer<select name="mode"><option value="demo">Demo store</option>${wallet ? '<option value="wallet">Wallet · ' + short(wallet, 4) + '</option>' : ''}</select></label></div>
 ${[0, 1]
   .map(
     (i) => `<h3>${name(i)}</h3><div class="triplet">
 <label>Price<input type="number" name="gross${i}" min="0.01" max="999.99" step=".01" value="${i ? '4.80' : '7.20'}" required></label>
 <label>Creator %<input name="rate${i}" type="number" min="1" max="100" step="1" value="${i ? 10 : 15}" required></label>
 <label>Window<select name="window${i}">${durations.map((d) => `<option value="${d}" ${d === (i ? 15 : 300) ? 'selected' : ''}>${clock(d)}</option>`).join('')}</select></label>
 </div><label class="payee" hidden>Creator ${i + 1} Testnet account<input name="creator${i}" placeholder="G…" spellcheck="false" autocomplete="off" pattern="G[A-Z2-7]{55}" disabled></label>`,
   )
   .join('')}
 <p class="small" id="setup-note">Creates five temporary Testnet accounts. Demo USDC payments use a test exchange capped at 100 USDC per order. Never use real funds.</p>
 <p class="small">Public, one-use quote. Keep this tab open for demo refunds. Long windows may require ledger renewal. Product labels are examples.</p>
 <button class="primary" type="submit">Sign quote on Testnet ${ic('ArrowRight', 17)}</button></form>`
}
