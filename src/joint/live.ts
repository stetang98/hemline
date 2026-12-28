import bound from '../bound/deployment.ts'
import { boundPage, commitment, validateBinding } from '../bound/manifest.ts'
import { StrKey } from '@stellar/stellar-sdk/base'
import { attest } from '../attest.ts'
import { randomId } from '../chain/codec.ts'
import { balances, prepareDemo, provision, temporary, type Signer } from '../offers/accounts.ts'
import { loadTestUSDC } from '../offers/liquidity.ts'
import { parseId } from '../offers/model.ts'
import deployment from './deployment.ts'
import { reserve, approve, release, readPool } from './client.ts'
import { samePool, fees, windows, assertState, candidates } from './model.ts'
import type { Pool, Step } from './types.ts'

import mandate from '../mandate/deployment.ts'
let contract = deployment.contract
let mode: 'bound' | 'mandate' | 'joint' = 'joint'
export function useMandate(seats: { store?: Signer; desk?: Signer; visitor?: Signer }) {
  mode = boundPage ? 'bound' : 'mandate'
  contract = (boundPage ? bound : mandate).contract
  store = seats.store
  desk = seats.desk
  visitor = seats.visitor
}
type Update = (message: string) => void
const now = () => Math.floor(Date.now() / 1000)
type Role = 'store' | 'desk' | 'release'
let store: Signer | undefined, desk: Signer | undefined, visitor: Signer | undefined
export async function reviewer() {
  if (store) throw Error('Use a different tab for the returns desk.')
  desk ??= temporary()
  await provision(desk)
  return desk.address
}
export function rights(pool: Pool) {
  return { store: store?.address === pool.store, desk: desk?.address === pool.desk }
}
async function currentPool(id: string) {
  if (mode === 'bound') return validateBinding(id, await readPool(contract, id, true))
  return readPool(contract, id)
}
export async function open(id: string) {
  parseId(id)
  await attest(mode)
  return currentPool(id)
}
export async function start(external: string, update: Update, remember: (id: string) => void) {
  if (mode !== 'joint') throw Error('Use the creator invitation.')
  if (store || desk) throw Error('Keep this order open and use a new tab to start another run.')
  if (external) {
    if (!StrKey.isValidEd25519PublicKey(external)) throw Error('Enter the public address from the desk tab.')
    update('Checking the separate returns desk…')
    if ((await balances(external)).xlm === '0') throw Error('Use a funded returns desk on Stellar Testnet.')
  }
  update('Checking the joint returns contract on Stellar…')
  await attest('joint')
  update('Creating temporary Testnet accounts and USDC trustlines…')
  const demo = await prepareDemo('USDC')
  update('Exchanging free test XLM for 9 test USDC…')
  await loadTestUSDC(demo.buyer, 90000000n)
  const id = randomId()
  store = demo.buyer
  desk = external ? undefined : demo.seller
  visitor = demo.visitor
  remember(id)
  update('Reserving all six fees in one store transaction…')
  const step = await reserve(
    store,
    contract,
    id,
    external || demo.seller.address,
    demo.creators[0].address,
    [...fees],
    [...windows],
  )
  return { step, id }
}
export async function act(id: string, shown: Pool, role: Role, mask: number, update: Update): Promise<Step> {
  update('Checking current decisions and deadlines…')
  const current = await open(id)
  assertState(samePool(current, shown), 'This order changed. Refresh and review the new amounts.')
  assertState(
    mask > 0 && (mask & candidates(current, now(), role)) === mask,
    'A selected fee has expired or closed. Refresh this order.',
  )
  if (role === 'release') {
    if (!visitor) {
      visitor = temporary()
    }
    update('Preparing a separate Testnet fee payer…')
    await provision(visitor)
    update('Releasing fees to the original creator…')
    return release(visitor, contract, id, mask)
  }
  const who = role === 'store' ? store : desk
  assertState(who && who.address === current[role], 'This tab cannot approve for that signer.')
  update(role === 'store' ? 'Submitting the store decision…' : 'Submitting the desk decision…')
  return approve(who, contract, id, mask, mode === 'bound' ? await commitment(id) : undefined)
}
export async function after(id: string, step: Step) {
  for (let n = 0; n < 4; n++) {
    if (n) await new Promise((resolve) => setTimeout(resolve, 900))
    const p = await currentPool(id)
    const result = step.kind === 'release' ? p.paid : step.source === p.store ? p.store_ok : p.desk_ok
    if ((result & step.mask) === step.mask) return p
  }
  throw Error('Transaction confirmed. Refresh to load the new ledger.')
}
