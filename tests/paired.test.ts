import test from 'node:test'
import assert from 'node:assert/strict'
import a from '../evidence/store-all.json' with { type: 'json' }
import b from '../evidence/joint-order.json' with { type: 'json' }
import other from '../evidence/six.json' with { type: 'json' }
import type { RecordJoint } from '../src/joint/types.ts'
import type { Entry } from '../src/offers/model.ts'
import { compareRuns, matchedTerms } from '../src/joint/comparison.ts'

const one = a as Entry,
  two = b as RecordJoint
test('The same six claims produce a 2 USDC difference, independently of RPC', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected request'))
  assert.deepEqual(await compareRuns(two, one, false), {
    solo: 0n,
    joint: 20000000n,
    calls: 12,
    transfers: 10,
    ledgers: null,
  })
})
test('Reject a voluntary five-void order, a different deadline, a different rate or price and mixed creators', () => {
  assert.throws(() => matchedTerms(two, other as Entry))
  for (const update of [
    (e: Entry) => e.quote.terms[5].window--,
    (e: Entry) => e.order!.lines[5].unlock++,
    (e: Entry) => e.quote.terms[1].bps--,
    (e: Entry) => (e.quote.terms[0].gross = '9999999'),
    (e: Entry) => (e.quote.terms[0].creator = two.pool.creator),
    (e: Entry) => (e.order!.buyer = two.pool.desk),
    (e: Entry) => (e.order!.lines[0].status = 0),
  ]) {
    const changed = structuredClone(one)
    update(changed)
    assert.throws(() => matchedTerms(two, changed))
  }
})
test('A swapped transaction in either receipt precludes verifying the pair', async () => {
  const e = structuredClone(one),
    j = structuredClone(two)
  e.transactions[4].hash = j.steps[1].hash
  await assert.rejects(compareRuns(two, e, false))
  j.steps[1].hash = one.transactions[4].hash
  await assert.rejects(compareRuns(j, one, false))
})
