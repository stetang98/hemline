import { Networks } from '@stellar/stellar-sdk/base'
import { orderId } from '../chain/codec.ts'
import type { Tx } from '../types.ts'
import { readOrder, readQuote } from './client.ts'
import type { Currency, Entry } from './model.ts'
import { assetFor, replay } from './trail-replay.ts'
import { history } from './trail-rpc.ts'

/** Replay successful Testnet calls against the immutable quote and the latest public order. */
export async function verifyTrail(
  contract: string,
  id: string,
  currency: Currency,
  transactions: Tx[],
  displayed?: Entry,
) {
  orderId(id)
  const token = assetFor(currency).contractId(Networks.TESTNET)
  const { ledger, steps } = await history(contract, token, transactions)
  const quote = await readQuote(contract, id)
  const order = quote.funded && steps.length > 1 ? await readOrder(contract, id) : undefined
  const rows = replay(contract, { id, currency, quote, order }, steps)
  if (displayed) {
    if (displayed.id !== id || displayed.currency !== currency)
      throw Error('Displayed order differs from Testnet.')
    replay(contract, displayed, steps)
  }
  return { ledger, rows }
}
