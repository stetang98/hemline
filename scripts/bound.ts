/** Produce a separate public Testnet receipt. Only public transaction records are saved. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { commitment, swapped, canonical } from '../src/bound/manifest.ts'
import { attest } from '../src/attest.ts'
import { randomId } from '../src/chain/codec.ts'
import {
  approve,
  nominate,
  probeManifest,
  readMandate,
  readPool,
  release,
  reserve,
} from '../src/joint/client.ts'
import { fees, frames, samePool, totals, windows } from '../src/joint/model.ts'
import type { Step } from '../src/joint/types.ts'
import deployment from '../evidence/bound-deployment.json' with { type: 'json' }
import { prepareDemo, balances } from '../src/offers/accounts.ts'
import { loadTestUSDC } from '../src/offers/liquidity.ts'
import { history } from '../src/offers/trail-rpc.ts'
const { contract, token } = deployment
const id = randomId()
const manifest = await commitment(id)
const changed = await commitment(id, swapped(id))
const dir = '.tmp/bound-' + id
await mkdir(dir + '/history', { recursive: true })
const save = (file: string, data: unknown) =>
  writeFile(dir + '/' + file + '.json', JSON.stringify(data, null, 2) + '\n')
console.log(dir, contract, await attest('bound'))
const {
  buyer: store,
  seller: desk,
  creators: [creator],
  visitor,
} = await prepareDemo('USDC')
await loadTestUSDC(store, 90000000n)
const steps: Step[] = []
async function capture(s: Step) {
  steps.push(s)
  console.log(s.kind, s.ledger, s.hash)
  await save('steps', steps)
}
await capture(await nominate(creator, contract, id, store.address, desk.address, fees, windows, manifest))
const mandate = await readMandate(contract, id, true)
assert.deepEqual(mandate, {
  creator: creator.address,
  desk: desk.address,
  store: store.address,
  fees,
  windows,
  manifest,
  expires: steps[0].at + 3600,
})
console.log(
  'Swapped products rejected before deposit',
  await probeManifest(contract, id, mandate, changed, 'reserve'),
)
assert.equal((await balances(store.address)).usdc, '90000000')
const states: Awaited<ReturnType<typeof readPool>>[] = []
const deposit = await reserve(store, contract, id, desk.address, creator.address, fees, windows, manifest)
await capture(deposit)
states.push(await readPool(contract, id, true))
await capture(await approve(store, contract, id, 63, manifest))
states.push(await readPool(contract, id, true))
console.log(
  'Swapped list rejected before warehouse vote',
  await probeManifest(contract, id, mandate, changed, 'approve'),
)
await capture(await approve(desk, contract, id, 31, manifest))
states.push(await readPool(contract, id, true))
await wait(Math.max(0, (deposit.at + windows[5] + 6) * 1000 - Date.now()))
await capture(await release(visitor, contract, id, 32))
const pool = await readPool(contract, id, true)
states.push(pool)
const record = { id, pool, steps }
await save('bound-order', record)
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
await save('history/bound', { id, transactions })
console.log(
  'Swapped products rejected after deposit',
  await probeManifest(contract, id, mandate, changed, 'reserve'),
)
const actual = await Promise.all(
  [store, desk, creator, visitor].map(async (s) => (await balances(s.address)).usdc),
)
assert.deepEqual(actual, ['70000000', '0', '20000000', '0'])
console.log('Balances checked', actual)
await writeFile(dir + '/manifest.json', canonical(id))
console.log('Captured', dir)
