import type { Basket, Order } from './types'
export const unit = 10_000_000n
export const basket: Basket = [
  { gross: '720000000', bps: 1500, window: 300 },
  { gross: '480000000', bps: 1000, window: 15 },
]
export const goods = [
  { name: 'Market Tote', color: 'Persimmon', creator: 'Juno', key: 'tote' },
  { name: 'Studio Cap', color: 'Pine', creator: 'Remy', key: 'cap' },
]
export function amount(value: bigint) {
  const digits = (value % unit).toString().padStart(7, '0').replace(/0+$/, '').padEnd(2, '0')
  return (value / unit).toString() + '.' + digits
}
export function fee(line: { gross: string; bps: number }) {
  return (BigInt(line.gross) * BigInt(line.bps)) / 10_000n
}
export function totals({ lines }: Pick<Order, 'lines'>) {
  let paid = 0n,
    held = 0n,
    returned = 0n,
    seller = 0n,
    creators = 0n
  for (const line of lines) {
    const v = BigInt(line.gross)
    if (v <= 0n || !Number.isInteger(line.bps) || line.bps < 0 || line.bps > 10000)
      throw Error('Invalid line')
    paid += v
    switch (line.status) {
      case 0:
        held += v
        break
      case 1:
        returned += v
        break
      case 2:
        creators += fee(line)
        seller += v - fee(line)
        break
      default:
        throw Error('Unrecognized contract state')
    }
  }
  if (held + returned + seller + creators !== paid) throw Error('Invalid balance')
  return { paid, held, returned, seller, creators }
}
export const formatTime = (secs: number) =>
  Math.floor(Math.max(secs, 0) / 60) + ':' + String(Math.max(secs, 0) % 60).padStart(2, '0')
