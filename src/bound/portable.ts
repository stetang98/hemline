import { inspect } from './inspect.ts'
import { StrKey } from '@stellar/stellar-sdk/base'
import { release } from '../joint/client.ts'
import { totals, sum, assertState, samePool } from '../joint/model.ts'
import { provision, temporary, type Signer } from '../offers/accounts.ts'
import { amount } from '../money.ts'
import { products } from './manifest.ts'
import deployment from './deployment.ts'
import { coordinates } from './save.ts'
const { contract } = deployment
const el = (s: string) => document.getElementById(s)!
const put = (s: string, t: string) => {
  el(s).textContent = t
}
const read = el('read') as HTMLButtonElement
const send = el('send') as HTMLButtonElement
const [id, address, ...extra] = (document.body.dataset.order || '').split('-')
async function check(previous?: { sequence: number; at: number }) {
  const state = await inspect(id, address, previous)
  return { ...state, ready: state.mask, ledger: state.sequence }
}
type Snapshot = Awaited<ReturnType<typeof check>>
let latest: Snapshot | undefined,
  caller: Signer | undefined,
  busy = false
function render(s: Snapshot) {
  const { pool: p, ready, ledger, at } = s
  const x = totals(p)
  put('total', amount(sum(p, ready)))
  put('state', !x.held ? 'Fully settled' : ready ? 'Ready for release' : 'Waiting for cutoff')
  put('store', amount(x.store))
  put('paid', amount(x.creator))
  put('held', amount(x.held))
  put('manifest', p.manifest)
  put('clock', 'Stellar ledger ' + ledger + ' · ' + new Date(at * 1000).toISOString().slice(11, 19) + ' UTC')
  el('items').replaceChildren(
    ...products.map((name, i) => {
      const bit = 1 << i,
        row = document.createElement('div')
      for (const text of [
        name,
        amount(BigInt(p.fees[i])),
        p.voided & bit
          ? 'Returned'
          : p.paid & bit
            ? 'Paid'
            : ready & bit
              ? 'Ready'
              : p.cutoffs[i] - at + 's left',
      ]) {
        const cell = document.createElement('span')
        cell.textContent = text
        row.append(cell)
      }
      return row
    }),
  )
  el('facts').hidden = false
  send.hidden = !ready
  send.textContent = 'Release ' + amount(sum(p, ready)) + ' test USDC to creator'
}
async function run(write: boolean) {
  if (busy || (write && !latest?.ready)) return
  const seen = latest
  latest = undefined
  busy = true
  read.disabled = send.disabled = true
  send.hidden = true
  el('facts').hidden = true
  el('items').replaceChildren()
  put('manifest', '')
  put('state', 'Checking Stellar…')
  put('total', '—')
  put('status', 'Verifying deployed code, item list and recipient…')
  let done = ''
  try {
    let s = await check(seen)
    if (write && seen) {
      assertState(
        s.ready === seen.ready && samePool(seen.pool, s.pool),
        'Order changed. Check again before releasing.',
      )
      put('status', 'Preparing a temporary Testnet caller. No wallet required…')
      caller ??= temporary()
      await provision(caller)
      s = await check(s)
      assertState(
        s.ready === seen.ready && samePool(seen.pool, s.pool),
        'Order changed. Check again before releasing.',
      )
      put('status', 'Waiting for Stellar to confirm the release…')
      const tx = await release(caller, contract, id, s.ready)
      done = 'Release confirmed at ledger ' + tx.ledger + '. '
      put('hash', tx.hash)
      el('proof').hidden = false
      const after = await check({ sequence: tx.ledger, at: tx.at })
      assertState((after.pool.paid & s.ready) === s.ready, 'Confirmed. Refresh to see updated state.')
      s = after
    }
    latest = s
    render(s)
    put(
      'status',
      done +
        (s.ready
          ? 'Anyone may trigger payment. The recipient is fixed.'
          : totals(s.pool).held
            ? 'Check again after the cutoff.'
            : 'No more fees can be released.'),
    )
  } catch (e) {
    put('state', 'Check incomplete')
    put(
      'status',
      done +
        (e instanceof Error ? e.message : 'Testnet unavailable.') +
        ' Read current state before trying again.',
    )
  } finally {
    busy = false
    read.disabled = send.disabled = false
  }
}
try {
  assertState(
    !extra.length &&
      coordinates(id, address) === document.body.dataset.order &&
      StrKey.isValidEd25519PublicKey(address),
  )
  put('order', id)
  put('address', address)
  put('target', contract)
  read.disabled = false
  read.onclick = () => void run(false)
  send.onclick = () => void run(true)
} catch {
  put('status', 'Use Save payout file on a verified order to personalize this file.')
}
