import { test } from 'node:test'
import assert from 'node:assert/strict'
import example from '../evidence/example.json' with { type: 'json' }
import other from '../evidence/cap-first.json' with { type: 'json' }
import film from '../evidence/film.json' with { type: 'json' }
import type { Receipt } from '../src/types'
import { frame, completeHistory, transferCsv } from '../src/replay'
import { totals } from '../src/money'
import { csv } from '../src/export'

test('two real event orders produce two different intermediate balances without rewriting final state', () => {
  for (const r of [example, other, film] as Receipt[]) {
    const before = structuredClone(r)
    assert.equal(totals(frame(r, 0).order).held, 1200000000n)
    const middle = frame(r, 1)
    assert.equal(totals(middle.order).held, r.id === example.id ? 480000000n : 720000000n)
    assert.equal(totals(frame(r, 2).order).held, 0n)
    if (r.id === other.id) {
      assert.equal(middle.order.lines[0].unlock - middle.at, 270)
      assert.match(middle.message, /270 seconds/)
    }
    assert.deepEqual(r, before)
  }
})
test('do not infer a history from missing, duplicate, early or misordered actions', () => {
  const r = structuredClone(other) as Receipt
  assert.equal(completeHistory({ ...r, actions: [r.actions[1]] }), false)
  assert.equal(completeHistory({ ...r, actions: [...r.actions].reverse() }), false)
  assert.equal(completeHistory({ ...r, actions: [r.actions[0], r.actions[0]] }), false)
  assert.throws(() => frame(r, -1))
  r.actions[0].at = r.order.opened
  assert.equal(completeHistory(r), false)
})
test('CSV quotes and distinguishes a full-width order number from a spreadsheet number', () => {
  assert.equal(csv([['a,b', '"', '-sheet', ' =1']]), `"a,b","""","'-sheet","' =1"\r\n`)
  const r = example as Receipt
  assert.match(
    transferCsv(r, [
      { kind: 'fund', index: -1, from: r.order.buyer, to: r.contract, stroops: '1200000000', ...r.funding },
    ]),
    /order-4206040964359205599/,
  )
})
