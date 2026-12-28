import type { Order, Terms, Tx } from '../types.ts'
import { amount, fee } from '../money.ts'

export const demoLimit = 120n * 10_000_000n
export const limitText = String(demoLimit / 10_000_000n)
export const issuer = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'
export type Currency = 'USDC' | 'XLM'
export type Entry = {
  currency: Currency
  id: string
  quote: { seller: string; terms: Terms[]; expires: number; funded: boolean }
  order?: Order
  transactions: Tx[]
}
export const total = (terms: Terms[]) => terms.reduce((sum, t) => sum + BigInt(t.gross), 0n)
export const clock = (s: number) =>
  s % 86400 === 0 ? s / 86400 + (s === 86400 ? ' day' : ' days') : s % 60 === 0 ? s / 60 + ' min' : s + ' sec'
export const net = (t: Terms) => amount(BigInt(t.gross) - fee(t))
export function parseMoney(value: string) {
  if (!/^(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/.test(value))
    throw Error('Use a positive price below 1,000 with at most two decimal places.')
  const [whole, fraction = ''] = value.split('.')
  const n = BigInt(whole + fraction.padEnd(7, '0'))
  if (n <= 0n) throw Error('Each price must be positive.')
  return n.toString()
}
export function parseId(input: string | null) {
  if (input === null || !/^[1-9][0-9]{0,19}$/.test(input) || BigInt(input) > 0xffffffffffffffffn)
    throw Error('Use a valid order number.')
  return input
}
export function verifyTerms(terms: Terms[], seen: Terms[]) {
  if (
    terms.length !== seen.length ||
    terms.some(
      (t, i) =>
        t.creator !== seen[i].creator ||
        t.gross !== seen[i].gross ||
        t.window !== seen[i].window ||
        t.bps !== seen[i].bps,
    )
  )
    throw Error('Terms differ. Read the quote again before paying.')
}
export function checkEntry(data: Entry) {
  const { order, quote: q } = data
  if (q.terms.length < 1 || q.terms.length > 16) throw Error('Expected 1 to 16 items.')
  if (q.funded !== !!order) throw Error('Payment is updating on Stellar. Refresh the order.')
  if (order) {
    if (order.seller !== q.seller || order.opened >= q.expires)
      throw Error('Payment does not match the signed offer.')
    verifyTerms(
      q.terms,
      order.lines.map((l) => ({ ...l, window: l.unlock - order.opened })),
    )
  }
  return data
}
export function txList(...lists: Tx[][]) {
  return Array.from(new Map(lists.flat().map((t) => [t.hash, t])).values()).sort(
    (a, b) => a.ledger - b.ledger,
  )
}
export const expectedTx = (e: Entry) =>
  1 + (e.order ? 1 + e.order.lines.filter((l) => l.status !== 0).length : 0)
