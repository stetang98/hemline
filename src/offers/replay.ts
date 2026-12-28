import type { Entry } from './model.ts'
import type { Order } from '../types.ts'
import { totals } from '../money.ts'

/** Two-item films release the last line first. The six-item case groups five voids before the payout. */
export function frames(e: Entry) {
  const { order, quote, transactions: t } = e
  if (
    !order ||
    t.length !== quote.terms.length + 2 ||
    t[1].at !== order.opened ||
    t[0].at > order.opened ||
    t.some((tx, i) => i > 0 && (tx.at < t[i - 1].at || tx.ledger < t[i - 1].ledger))
  )
    throw Error('Unexpected recording sequence.')
  const final = order.lines.at(-1)!
  const six = order.lines.length === 6
  const end = t.at(-1)!
  const payout = six ? end : t[2]
  const voids = six ? t.at(-2)! : end
  if (
    quote.terms.some((term, i) => term.window + order.opened !== order.lines[i].unlock) ||
    final.status !== 2 ||
    payout.at < final.unlock ||
    order.lines.slice(0, -1).some((l) => l.status !== 1 || l.unlock <= voids.at)
  )
    throw Error('These timestamps cannot reproduce this payout.')
  return [t[0], t[1], six ? voids : payout, end]
}
export function atFrame(e: Entry, step: number): Order | undefined {
  if (step < 0) return e.order
  frames(e)
  if (!Number.isInteger(step) || step > 3) throw Error('Unknown replay step.')
  if (step === 0) return
  return {
    ...e.order!,
    lines: e.order!.lines.map((l) => ({
      ...l,
      status: step === 1 || (step === 2 && l.status === (e.order!.lines.length === 6 ? 2 : 1)) ? 0 : l.status,
    })),
  }
}
/** Model a whole-cart lock with the same refunds at the same times.
 * Before the last cutoff, only refunded amounts leave the pool. */
export function cartHold(e: Entry, step: number) {
  const order = atFrame(e, step)
  if (!order || step < 1) return
  const at = frames(e)[step].at
  const last = Math.max(...order.lines.map((l) => l.unlock))
  if (at >= last) return
  const balance = totals(order)
  return { cart: balance.paid - balance.returned, item: balance.held, seconds: last - at }
}
