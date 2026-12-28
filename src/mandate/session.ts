import bound from '../bound/deployment.ts'
import { boundPage, commitment, validateBinding } from '../bound/manifest.ts'
import { StrKey } from '@stellar/stellar-sdk/base'
import { attest } from '../attest.ts'
import { randomId } from '../chain/codec.ts'
import {
  temporary,
  balances,
  provision,
  trustUSDC,
  prepareDemo,
  connectWallet,
  type Signer,
} from '../offers/accounts.ts'
import { loadTestUSDC } from '../offers/liquidity.ts'
import { nominate, readMandate, reserve, probeDesk, probeDuplicate } from '../joint/client.ts'
import type { Mandate } from '../joint/types.ts'
import { assertState, fees, windows } from '../joint/model.ts'
import deployment from './deployment.ts'
import { ensureDemo, sameTerms } from './terms.ts'
const { contract } = boundPage ? bound : deployment
const variant = boundPage ? 'bound' : 'mandate'
export type Seat = 'creator' | 'store' | 'desk' | 'demo'
type Update = (s: string) => void
const now = () => Math.floor(Date.now() / 1000)
let creator: Signer | undefined,
  store: Signer | undefined,
  desk: Signer | undefined,
  visitor: Signer | undefined
let active: Seat | undefined
export const actors = () => ({ store, desk, visitor })
export const publicKeys = () => ({ store: store?.address, creator: creator?.address, desk: desk?.address })
export async function setup(seat: Seat, wallet: boolean, progress: Update) {
  if (active && active !== seat) throw Error('Use a separate tab for another role.')
  progress('Checking the deployed program on Testnet…')
  await attest(variant)
  if (!active) {
    if (seat === 'demo') {
      progress('Creating Testnet roles and trustlines…')
      const a = await prepareDemo('USDC')
      creator = a.creators[0]
      desk = a.seller
      store = a.buyer
      visitor = a.visitor
    } else {
      if (wallet && seat !== 'desk') throw Error('Only the returns desk supports an existing wallet here.')
      progress(wallet ? 'Check the Testnet connection in Varial…' : 'Creating a disposable Testnet account…')
      const signer = wallet ? await connectWallet() : temporary()
      if (wallet) {
        assertState((await balances(signer.address)).xlm !== '0', 'Use a funded Testnet desk wallet.')
      } else {
        await provision(signer)
        if (seat !== 'desk') await trustUSDC(signer)
      }
      if (seat === 'store') store = signer
      if (seat === 'desk') desk = signer
      if (seat === 'creator') creator = signer
    }
    active = seat
  }
  if (store) {
    progress('Preparing 9 USDC with free test XLM…')
    const have = (await balances(store.address)).usdc
    if (have === null) throw Error('Waiting for the USDC trustline. Retry in this tab.')
    if (BigInt(have) < 90000000n) await loadTestUSDC(store, 90000000n - BigInt(have))
  }
  return publicKeys()
}
export async function issue(shop: string, warehouse: string, remember: (id: string) => void) {
  assertState(creator, 'Create a creator account first.')
  assertState(
    [shop, warehouse].every((x) => StrKey.isValidEd25519PublicKey(x)) &&
      new Set([shop, warehouse, creator.address]).size === 3,
    'Use three different public Stellar addresses.',
  )
  const checks = await Promise.all([balances(shop), balances(warehouse)])
  assertState(
    checks[0].usdc !== null && checks[1].xlm !== '0',
    'Check the store USDC trustline and the funded desk address.',
  )
  await attest(variant)
  const id = randomId()
  remember(id)
  return nominate(
    creator,
    contract,
    id,
    shop,
    warehouse,
    fees,
    windows,
    boundPage ? await commitment(id) : undefined,
  )
}
export async function readTerms(id: string, expected?: string) {
  await attest(variant)
  const m = boundPage
    ? await validateBinding(id, await readMandate(contract, id, true))
    : await readMandate(contract, id)
  if (store && expected !== undefined) ensureDemo(m, { store: store.address, creator: expected }, now())
  if (creator) assertState(m.creator === creator.address, 'A different creator signed this order.')
  return m
}
export async function fund(id: string, shown: Mandate) {
  assertState(store, 'Only the nominated store can fund.')
  const fresh = await readTerms(id, shown.creator)
  assertState(sameTerms(fresh, shown), 'These terms changed. Review the signed terms again.')
  return reserve(
    store,
    contract,
    id,
    fresh.desk,
    fresh.creator,
    fresh.fees,
    fresh.windows,
    boundPage ? await commitment(id) : undefined,
  )
}
export async function testSwap(id: string, m: Mandate, alternate: string, funded = false) {
  await attest(variant)
  const fresh = await readTerms(id)
  assertState(sameTerms(fresh, m), 'The nomination differs from the displayed terms.')
  const [changed, control] = await Promise.all([
    probeDesk(contract, id, fresh, alternate),
    funded ? probeDuplicate(contract, id, fresh) : null,
  ])
  return { ...changed, control }
}
