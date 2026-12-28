import { hundredths } from './fee-cost'
import { unit } from './money'

// Parse USD to the cent, then keep the entire reserve calculation in stroops.
const stroops = (usd: string) => BigInt(hundredths(usd)) * (unit / 100n)

export function reserveCap(cap: string, open: string, perOrder: string) {
  const available = stroops(cap) - stroops(open)
  const fee = stroops(perOrder)
  if (!fee) throw Error('Enter a fee greater than zero.')
  const orders = available > 0n ? available / fee : 0n
  const remaining = available - orders * fee
  return { orders, remaining, gap: fee - remaining }
}
