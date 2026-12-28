/** Wire types use decimal strings for all 64/128-bit values. Money in stroops (10^−7 XLM). */
export type Terms = { creator: string; gross: string; bps: number; window: number }
export type Line = Omit<Terms, 'window'> & { unlock: number; status: 0 | 1 | 2 }
export type Order = { buyer: string; seller: string; opened: number; lines: Line[] }
export type Tx = { hash: string; ledger: number; at: number }
export type Receipt = {
  id: string
  contract: string
  destination: string
  order: Order
  funding: Tx
  actions: Array<Tx & { kind: 'refund' | 'settle'; index: number }>
}
export type Basket = Array<{ gross: string; bps: number; window: number }>
export interface Session {
  receipt: Receipt
  observe(next: Receipt): void
  refund(index: number): Promise<Receipt>
  settle(index: number): Promise<Receipt>
}
export type Notify = (message: string) => void
