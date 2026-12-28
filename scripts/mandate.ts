/** Produce a separate public Testnet receipt. Only public transaction records are saved. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { attest } from '../src/attest.ts'
import { randomId } from '../src/chain/codec.ts'
import { approve, nominate, probeDesk, readMandate, readPool, release, reserve } from '../src/joint/client.ts'
import { fees, frames, samePool, totals, windows } from '../src/joint/model.ts'
import type { Step } from '../src/joint/types.ts'
import deployment from '../src/mandate/deployment.ts'
import { prepareDemo, balances } from '../src/offers/accounts.ts'
import { loadTestUSDC } from '../src/offers/liquidity.ts'
import { history } from '../src/offers/trail-rpc.ts'
const { contract, token } = deployment
const id = randomId()
const dir = '.tmp/mandate-' + id
await mkdir(dir + '/history', { recursive: true })
const save = (file: string, data: unknown) =>
  writeFile(dir + '/' + file + '.json', JSON.stringify(data, null, 2) + '\n')
console.log(dir, contract, await attest('mandate'))
const {
  buyer: store,
  seller: desk,
  creators: [creator, other],
  visitor,
} = await prepareDemo('USDC')
await loadTestUSDC(store, 90000000n)
const steps: Step[] = []
async function capture(s: Step) {
  steps.push(s)
  console.log(s.kind, s.ledger, s.hash)
  await save('steps', steps)
}
await capture(await nominate(creator, contract, id, store.address, desk.address, fees, windows))
const mandate = await readMandate(contract, id)
assert.deepEqual(mandate, {
  creator: creator.address,
  desk: desk.address,
  store: store.address,
  fees,
  windows,
  expires: steps[0].at + 3600,
})
console.log('Substitute desk denied before deposit', await probeDesk(contract, id, mandate, other.address))
assert.equal((await balances(store.address)).usdc, '90000000')
const states: Awaited<ReturnType<typeof readPool>>[] = []
const deposit = await reserve(store, contract, id, desk.address, creator.address, fees, windows)
await capture(deposit)
states.push(await readPool(contract, id))
await capture(await approve(store, contract, id, 63))
states.push(await readPool(contract, id))
await capture(await approve(desk, contract, id, 31))
states.push(await readPool(contract, id))
await wait(Math.max(0, (deposit.at + windows[5] + 6) * 1000 - Date.now()))
await capture(await release(visitor, contract, id, 32))
const pool = await readPool(contract, id)
states.push(pool)
const record = { id, pool, steps }
await save('mandate-order', record)
frames({ ...record, steps: steps.slice(1) }).forEach((p, i) => {
  assert.ok(samePool(p, states[i]))
  console.log(totals(p))
})
const { steps: rows } = await history(contract, token, steps)
const transactions = rows.map(({ tx, envelope, operationResult, events }) => ({
  ledger: tx.ledger,
  at: tx.at,
  envelopeXdr: envelope.toXdr(),
  operationResultXdr: operationResult.toXdr('base64'),
  eventsXdr: events.map((e) => e.toXdr('base64')),
}))
await save('history/mandate', { id, transactions })
console.log('Substitute desk denied after deposit', await probeDesk(contract, id, mandate, other.address))
const actual = await Promise.all(
  [store, desk, creator, visitor].map(async (s) => (await balances(s.address)).usdc),
)
assert.deepEqual(actual, ['70000000', '0', '20000000', '0'])
console.log('Balances checked', actual)
console.log('Captured', dir)
