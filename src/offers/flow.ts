import { attest } from '../attest.ts'
import offers from './deployments.ts'
import { randomId } from '../chain/codec.ts'
import { balances, provision, prepareDemo, temporary, trustUSDC, type Signer } from './accounts.ts'
import { readQuote, quote, settle, fund, refund } from './client.ts'
import { loadTestUSDC } from './liquidity.ts'
import { verifyTerms, total, type Currency, type Entry } from './model.ts'
import type { Terms, Notify, Tx } from '../types.ts'
import { load } from './read.ts'
import { isReserve, reserveTerms } from './reserve.ts'

export type Draft = { currency: Currency; terms: Terms[]; feesOnly?: boolean; singleCreator?: boolean }
export type Open = { currency: Currency; id: string; transactions: Tx[] }
type Demo = Awaited<ReturnType<typeof prepareDemo>>
const demo = new Map<string, Demo>()
const localBuyers = new Map<string, Signer>()
let visitor: Signer | undefined

export const hasSeller = (e: Entry, key?: Signer) =>
  e.quote.seller === key?.address || demo.get(e.id)?.seller.address === e.quote.seller
export const hasKeys = () => !!(demo.size || localBuyers.size)

async function checkRecipient(address: string, currency: Currency) {
  const funds = await balances(address)
  if (funds.xlm === '0') throw Error('The store and both creators need funded Testnet accounts.')
  if (currency === 'USDC' && funds.usdc === null)
    throw Error('The store and both creators must have a Testnet USDC trustline.')
}

export async function issue(
  d: Draft,
  wallet: Signer | undefined,
  progress: Notify,
  reserve: (o: Open) => void,
) {
  if (d.singleCreator && (!d.feesOnly || d.terms.some((t) => t.bps !== 10000)))
    throw Error('Only complete creator fees may be batched.')
  const id = randomId(),
    { currency } = d,
    contract = offers[currency].contract
  progress('Checking the deployed contract…')
  await attest(currency)
  const parties = wallet ? undefined : await prepare(currency, progress)
  if (d.feesOnly && (!parties || currency !== 'USDC'))
    throw Error('Use a demo store for this Testnet fee reserve.')
  if (d.feesOnly && parties) parties.seller = parties.buyer
  const seller = wallet ?? parties!.seller
  const terms = (d.feesOnly ? reserveTerms(d.terms) : d.terms).map((t, i) => ({
    ...t,
    creator: parties?.creators[d.singleCreator ? 0 : i].address ?? t.creator,
  }))
  if (!parties) {
    progress('Checking recipient accounts…')
    await Promise.all(
      [seller.address, ...terms.map((t) => t.creator)].map((a) => checkRecipient(a, currency)),
    )
  } else demo.set(id, parties)
  progress(wallet ? 'Approve the quote in your Testnet wallet…' : 'Signing the quote as the store…')
  const o = { id, currency, transactions: [] as Tx[] }
  reserve(o)
  o.transactions.push(await quote(seller, contract, id, terms, 3600))
  progress('Reading the signed terms…')
  const result = await load(currency, id, o.transactions)
  if (result.quote.seller !== seller.address) throw Error('Unexpected quote seller.')
  verifyTerms(terms, result.quote.terms)
  if (!d.feesOnly) return result
  progress('Funding commissions from the same store account…')
  o.transactions.push(await act(result, 'pay', 0, undefined, progress))
  const funded = await load(currency, id, o.transactions)
  if (!isReserve(funded))
    throw Error('The payer differs from the store. Inspect Signed orders before continuing.')
  return funded
}
function prepare(currency: Currency, progress: Notify) {
  progress(
    currency === 'USDC'
      ? 'Creating separate Testnet accounts and USDC trustlines…'
      : 'Creating separate Testnet accounts…',
  )
  return prepareDemo(currency)
}
async function demoBuyer(e: Entry, progress: Notify) {
  let signer = demo.get(e.id)?.buyer || localBuyers.get(e.id)
  if (!signer) {
    signer = temporary()
    localBuyers.set(e.id, signer)
  }
  if (!demo.has(e.id)) {
    progress('Funding a temporary buyer with test XLM…')
    await provision(signer)
    if (e.currency === 'USDC') await trustUSDC(signer)
  }
  if (e.currency === 'USDC') {
    progress('Exchanging free test XLM for test USDC…')
    const prior = await balances(signer.address)
    const need = total(e.quote.terms) - BigInt(prior.usdc ?? '0')
    if (need > 0n) await loadTestUSDC(signer, need)
  }
  return signer
}
export async function act(
  e: Entry,
  action: 'pay' | 'refund' | 'release',
  index: number,
  wallet: Signer | undefined,
  progress: Notify,
): Promise<Tx> {
  const { currency, id } = e
  const contract = offers[currency].contract
  if (action === 'pay') {
    const checkQuote = async () => {
      const q = await readQuote(contract, id)
      verifyTerms(e.quote.terms, q.terms)
      if (
        q.seller !== e.quote.seller ||
        q.expires !== e.quote.expires ||
        q.funded ||
        Date.now() >= q.expires * 1000
      )
        throw Error('This offer changed, expired or has been paid. Refresh this order.')
    }
    await Promise.all([attest(currency), checkQuote()])
    const buyer = wallet ?? (await demoBuyer(e, progress))
    if (wallet) {
      const funds = await balances(wallet.address)
      const balance = currency === 'USDC' ? funds.usdc : funds.xlm
      if (!balance || BigInt(balance) < total(e.quote.terms))
        throw Error('Insufficient Testnet ' + currency + '. Fund the wallet and check the trustline.')
    }
    progress('Comparing the approved amounts, deadlines and recipients…')
    await checkQuote()
    progress(wallet ? 'Approve the payment in your Testnet wallet…' : 'The buyer is signing one payment…')
    return fund(buyer, contract, id)
  }
  if (action === 'refund') {
    const seller = demo.get(id)?.seller ?? wallet
    if (!seller || seller.address !== e.quote.seller) throw Error('Only the signing store can refund.')
    progress(
      isReserve(e)
        ? 'Voiding fee ' + (index + 1) + ' as the store…'
        : 'Requesting a full item refund as the store…',
    )
    return refund(seller, contract, id, index)
  }
  const signer = wallet ?? demo.get(id)?.visitor ?? (visitor ??= temporary())
  if (!wallet && !demo.has(id)) {
    progress('Funding a separate Testnet fee payer…')
    await provision(signer)
  }
  progress('Calling settle with the signed recipients…')
  try {
    return await settle(signer, contract, id, index)
  } catch (error) {
    // Only retry an unsigned simulation at the boundary between two ledgers.
    if (!(
      error instanceof Error && error.message.includes('settle simulation failed · Error(Contract, #14)')
    ))
      throw error
    progress('Waiting for the next ledger to pass the cutoff…')
    await new Promise((resolve) => setTimeout(resolve, 6000))
    return settle(signer, contract, id, index)
  }
}
