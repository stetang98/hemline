import { test } from 'node:test'
import assert from 'node:assert/strict'
import { atFrame, cartHold } from '../src/offers/replay.ts'
import type { Entry } from '../src/offers/model.ts'
import { basisPoints, schedule, planSummary, samplePlan } from '../src/policy-draft.ts'
import usdc from '../evidence/usdc-order.json' with { type: 'json' }
import six from '../evidence/six.json' with { type: 'json' }
import { readFileSync } from 'node:fs'
test('The same payment and return under a cart hold leaves the cap locked until the last deadline', () => {
  const e = structuredClone(usdc) as Entry
  assert.equal(cartHold(e, 0), undefined)
  assert.deepEqual(
    atFrame(e, 1)?.lines.map((l) => l.status),
    [0, 0],
  )
  assert.deepEqual(cartHold(e, 1), { cart: 120000000n, item: 120000000n, seconds: 300 })
  assert.deepEqual(cartHold(e, 2), { cart: 120000000n, item: 72000000n, seconds: 270 })
  assert.deepEqual(cartHold(e, 3), { cart: 48000000n, item: 0n, seconds: 255 })
  e.order!.lines[1].unlock = e.transactions[2].at + 1
  assert.throws(() => cartHold(e, 2))
})
test('A real planner export offers an exact 11 days or explicitly compressed 44 seconds with the same fee', () => {
  const plan = samplePlan(readFileSync('src/orders.csv', 'utf8'), 'A104', '11')
  assert.deepEqual(planSummary(plan), { gross: '120.00', fees: '15.60', outside: '104.40' })
  assert.deepEqual(
    schedule(plan, false).map((t) => t.window),
    [2592000, 950400],
  )
  assert.deepEqual(
    schedule(plan, true).map((t) => t.window),
    [120, 44],
  )
  assert.equal(basisPoints('12.5'), 1250)
  assert.equal(basisPoints('1.15'), 115)
  assert.equal(basisPoints('0.01'), 1)
  for (const bad of ['0', '-1', '5.555', '1e1', '101', '100.01']) assert.throws(() => basisPoints(bad))
})

test('The five reversals precede the creator payment and do not inflate the whole-cart comparison', () => {
  const e = structuredClone(six) as Entry
  assert.deepEqual(
    atFrame(e, 2)!.lines.map((l) => l.status),
    [1, 1, 1, 1, 1, 0],
  )
  assert.deepEqual(cartHold(e, 3), { cart: 20000000n, item: 0n, seconds: 270 })
  e.quote.terms[0].window++
  assert.throws(() => cartHold(e, 3))
})
