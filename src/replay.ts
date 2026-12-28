import type { Receipt } from './types'
import { amount, fee, totals } from './money'
import { csv } from './export'
import type { Transfer } from './audit/plan'

/** Only offer snapshots when the receipt contains the closing event for every item. */
export function completeHistory(r: Receipt) {
  const { order, actions, funding } = r
  if (order.lines.length !== 2 || !funding?.hash || funding.at !== order.opened || actions.length !== 2)
    return false
  const seen = new Set<number>()
  return actions.every((a, i) => {
    const l = order.lines[a.index]
    const prev = i ? actions[i - 1] : funding
    if (
      !l ||
      seen.has(a.index) ||
      !Number.isInteger(a.index) ||
      !Number.isSafeInteger(a.at) ||
      a.at < prev.at ||
      a.ledger < prev.ledger ||
      !/^[0-9a-f]{64}$/.test(a.hash)
    )
      return false
    seen.add(a.index)
    return a.kind === 'refund'
      ? l.status === 1 && a.at < l.unlock
      : a.kind === 'settle' && l.status === 2 && a.at >= l.unlock
  })
}

/** Reconstruct only the display. Never mutate the live order or pass this view to a signer. */
export function frame(r: Receipt, step: number) {
  if (!completeHistory(r) || !Number.isInteger(step) || step < 0 || step > r.actions.length)
    throw new Error('Incomplete history.')
  const last = step ? r.actions[step - 1] : r.funding
  const closed = new Set(r.actions.slice(0, step).map((a) => a.index))
  const lines = r.order.lines.map((l, i) => ({ ...l, status: closed.has(i) ? l.status : (0 as const) }))
  const order = { ...r.order, lines }
  const { held } = totals(order)
  const action = r.actions[0]
  const l = lines[action.index],
    other = lines[1 - action.index]
  const remaining = Math.max(0, other.unlock - last.at)
  let message = `One buyer paid ${amount(held)} XLM. Both items were held in escrow with separate return deadlines.`
  if (step === 1) {
    message =
      action.kind === 'refund'
        ? `The buyer got ${amount(BigInt(l.gross))} XLM back. The other ${amount(held)} XLM stayed in escrow.`
        : `The creator received ${amount(fee(l))} XLM. ` +
          (remaining
            ? `The ${amount(held)} XLM item had ${remaining} seconds left in its return window.`
            : `The other ${amount(held)} XLM was still held.`)
  }
  return { order, at: last.at, ledger: last.ledger, message }
}

export function transferCsv(r: Receipt, transfers: Transfer[]) {
  const rows = transfers.map((t) => [
    'Stellar Testnet',
    'order-' + r.id,
    r.destination,
    t.hash,
    t.ledger,
    t.index === -1 ? '' : t.index + 1,
    t.kind,
    t.from,
    t.to,
    t.stroops,
    amount(BigInt(t.stroops)),
  ])
  return csv([
    [
      'network',
      'order',
      'muxed_destination',
      'tx_hash',
      'ledger',
      'item',
      'transfer',
      'from',
      'to',
      'stroops',
      'xlm',
    ],
    ...rows,
  ])
}
