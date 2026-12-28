/** Create a NEW public reference on Stellar Testnet. Never overwrite the published receipt. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { prepareDemo, balances } from '../src/offers/accounts.ts'
import { loadTestUSDC } from '../src/offers/liquidity.ts'
import { randomId } from '../src/chain/codec.ts'
import { approve, readPool, release, reserve } from '../src/joint/client.ts'
import { fees, windows, frames, totals, samePool } from '../src/joint/model.ts'
import type { Step, RecordJoint } from '../src/joint/types.ts'
import { attest } from '../src/attest.ts'
import deployment from '../evidence/joint-deployment.json' with { type: 'json' }

const { contract } = deployment
const id = randomId()
const dir = '.tmp/joint-' + id
await mkdir(dir, { recursive: true })
console.log(dir, contract, await attest('joint'))
const {
  buyer: store,
  seller: desk,
  creators: [creator],
  visitor,
} = await prepareDemo('USDC')
await loadTestUSDC(store, 90000000n)
const steps: Step[] = []
const states: RecordJoint['pool'][] = []
async function capture(step: Step) {
  steps.push(step)
  console.log(step.kind, step.ledger, step.hash)
  let p = await readPool(contract, id)
  for (
    let i = 0;
    i < 5 &&
    ((steps.length === 2 && !p.store_ok) ||
      (steps.length === 3 && !p.voided) ||
      (steps.length === 4 && !p.paid));
    i++
  ) {
    await wait(1100)
    p = await readPool(contract, id)
  }
  states.push(p)
  console.log(totals(p))
  const data: RecordJoint = { id, pool: p, steps }
  await writeFile(dir + '/order.json', JSON.stringify(data, null, 2) + '\n')
  return data
}
const { pool } = await capture(
  await reserve(store, contract, id, desk.address, creator.address, fees, windows),
)
await capture(await approve(store, contract, id, 63))
await capture(await approve(desk, contract, id, 31))
await wait(Math.max(0, (pool.cutoffs[5] + 6) * 1000 - Date.now()))
const record = await capture(await release(visitor, contract, id, 32))
frames(record).forEach((p, i) => assert.ok(samePool(p, states[i])))
await wait(2000)
const actual = await Promise.all(
  [store, desk, creator, visitor].map(async (s) => (await balances(s.address)).usdc),
)
console.log('USDC balances (stroops) for store, desk, creator and visitor', actual)
assert.deepEqual(actual, ['70000000', '0', '20000000', '0'])
console.log('Captured', dir)
