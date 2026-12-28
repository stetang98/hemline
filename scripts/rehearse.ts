import { writeFile, mkdir } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { start, read } from '../src/chain'
import { basket, totals } from '../src/money'
import meta from '../evidence/deployment.json' with { type: 'json' }

const live = await start(meta.contract, basket, console.log)
const initial = live.receipt
console.log('Funded', initial.id, initial.funding)
assert.equal(totals(initial.order).held, 1_200_000_000n)
const partial = await live.refund(0)
assert.equal(totals(partial.order).held, 480_000_000n)
assert.equal(totals(partial.order).returned, 720_000_000n)
console.log('Refunded', partial.actions[0])
await sleep(Math.max(0, (partial.order.lines[1].unlock + 5) * 1000 - Date.now()))
const final = await live.settle(1)
console.log('Released', final.actions[1])
const order = await read(final.contract, final.id)
assert.deepEqual(final.order, order)
assert.deepEqual(
  order.lines.map((l) => l.status),
  [1, 2],
)
assert.deepEqual(totals(order), {
  paid: 1200000000n,
  held: 0n,
  returned: 720000000n,
  creators: 48000000n,
  seller: 432000000n,
})
if (process.argv.includes('--save')) {
  await mkdir('.tmp', { recursive: true })
  await writeFile('.tmp/order-' + final.id + '.json', JSON.stringify(final, null, 2) + '\n')
}
console.log('Reconciled all 120 XLM', final.id)
