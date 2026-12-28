import QRCode from 'qrcode'
import type { Order, Receipt } from './types'
import { amount, goods, fee, totals } from './money'
import { brand, ic, safe, permalink } from './lib'
import { terminal } from './protocol'

export function qr(id: string) {
  const {
    modules: { size, data },
  } = QRCode.create(permalink(id), { errorCorrectionLevel: 'M' })
  let path = ''
  for (let i = 0; i < data.length; i++)
    if (data[i]) path += 'M' + (i % size) + ' ' + Math.floor(i / size) + 'h1v1h-1z'
  return `<svg aria-label="Scan to read order" class="qr" viewBox="-3 -3 ${size + 6} ${size + 6}"><path fill="currentColor" d="${path}"/></svg>`
}

export function slip(order: Order, current: Receipt | undefined, replay = false) {
  const t = totals(order),
    done = terminal(order)
  const rows = current
    ? ([
        ['In escrow', t.held, 'gold'],
        ['Buyer refund', t.returned, 'orange'],
        ['Merchant', t.seller, 'pine'],
        ['Creators', t.creators, 'lime'],
      ] as const)
    : ([
        ['Merchant', t.paid - order.lines.reduce((v, l) => v + fee(l), 0n), 'pine'],
        ...order.lines.map(
          (l, i) => [goods[i].creator + ' · ' + l.bps / 100 + '%', fee(l), i ? 'gold' : 'orange'] as const,
        ),
      ] as const)
  return `<section class="mat" aria-label="Payment receipt">
 <div class="crosses" aria-hidden="true"><i>+</i><i>+</i><i>+</i><i>+</i></div>
 <div class="paper-wrap"><div class="tape"></div>
 <div class="paper">
  <div class="shop">${brand} Hemline</div>
  <div class="sub-shop">STELLAR TESTNET</div>
  <div class="meta"><span>${current ? '#' + safe(current.id) : 'ORDER RECEIPT'}</span><strong class="stamp ${current ? 'green' : ''}">${!current ? 'Preview' : replay ? 'Replay' : done ? 'Closed' : 'Funded'}</strong></div>
  <div class="cut"></div>
  ${order.lines.map((l, i) => `<div class="printrow"><span>1 × ${goods[i]?.name ?? 'Item ' + (i + 1)}</span><span>${amount(BigInt(l.gross))}</span></div>`).join('')}
  <div class="cut"></div>
  <div class="printrow total"><span>${current ? 'Paid' : 'Total'}</span><span>${amount(t.paid)} XLM</span></div>
  <div class="breakdown">
  <div class="types">${current ? 'Funds by destination' : 'If both items are kept'}</div>
  <div class="meter">${rows.map(([, v, color]) => `<i class="${color}" style="flex:${Number(v) / Number(t.paid)}"></i>`).join('')}</div>
  ${rows.map(([label, v, color]) => `<div class="printrow share"><span><i class="${color}"></i>${label}</span><span>${amount(v)}</span></div>`).join('')}
  </div>
  <div class="cut"></div>
  ${
    current
      ? `<div class="scan">${qr(current.id)}<div><button class="textlink" data-do="proof">${replay ? 'Final proof' : 'Inspect proof'} ${ic('ArrowUpRight', 15)}</button><button class="textlink" data-do="copy">${ic('Link2', 14)} Copy link</button></div></div>`
      : `<div class="barcode" aria-hidden="true"></div><div class="under">Powered by Soroban</div>`
  }
 </div></div>
 </section>`
}
