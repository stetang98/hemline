import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exampleFees, parseFees, bindBatch, returnFile, matchReturns } from '../src/offers/batch.ts'
import { total, type Entry } from '../src/offers/model.ts'
import { atFrame } from '../src/offers/replay.ts'
import sample from '../evidence/six.json' with { type: 'json' }

function example() {
  const e = structuredClone(sample) as Entry
  e.order = atFrame(e, 1)
  const batch = parseFees(exampleFees)
  const b = bindBatch(batch, e)
  return { e, b, at: e.order!.opened, text: returnFile(b, [4, 0, 2, 1, 3]) }
}
test('Opaque returns map back to five correct fee indices even out of order', () => {
  const { b, e, at, text } = example()
  const ids = matchReturns(b, e, text, at + 16)
  assert.deepEqual(ids, [0, 1, 2, 3, 4])
  assert.equal(total(ids.map((i) => b.terms[i])), 70_000_000n)
  assert.equal(total(b.terms) - total(ids.map((i) => b.terms[i])), 20_000_000n)
  assert.equal(JSON.stringify(b.terms).includes('Y7S5'), false)
  assert.deepEqual(matchReturns(b, e, returnFile(b, [1, 5]), at + 14), [5, 1])
  assert.throws(() => matchReturns(b, e, returnFile(b, [1, 5]), at + 15), /deadline/)
  assert.throws(() => matchReturns(b, e, text, at + 300), /deadline/)
})
test('No cross-order reuse, changed amounts, duplicate rows, mismatched offsets or previously closed fees', () => {
  const { b, e, at, text } = example()
  for (const invalid of [
    text.replace(e.id, '333'),
    text.replace('K7N2', 'KKK'),
    text.replace('K7N2', 'C2T6'),
    text.replace('1.00', '1.01'),
    text + text.split('\n')[2],
    text.replace('line_ref', 'item'),
  ]) {
    assert.throws(() => matchReturns(b, e, invalid, at))
  }
  assert.throws(() => matchReturns(b, { ...e, id: '1' }, text, at))
  assert.throws(() => matchReturns(b, { ...e, currency: 'XLM' }, text, at))
  assert.throws(() => bindBatch({ ...b, terms: [...b.terms].reverse() }, e))
  e.order!.lines[0].status = 1
  assert.throws(() => matchReturns(b, e, text, at), /closed/)
  assert.deepEqual(matchReturns(b, e, returnFile(b, [1, 2, 3, 4]), at), [1, 2, 3, 4])
  assert.throws(() => matchReturns(b, sample as Entry, text, at), /closed/)
})
test('Private fee files enforce size, format, uniqueness, precision, amount and time bounds before signing', () => {
  const h = 'line_ref,fee_usdc,seconds\n'
  const lines = Array.from({ length: 16 }, (_, i) => 'row' + i + ',7.50,7776000').join('\r\n')
  assert.equal(parseFees('\uFEFF' + h + lines).terms.length, 16)
  for (const s of [
    '',
    lines + '\nQ,1,1',
    lines.replace('7.50', '7.51'),
    'Q,2,5\nQ,2,6',
    'Q,0,1',
    'Q,0.001,60',
    'Q,1,0',
    'Q,1,7776001',
    'Q,2,1,3',
    '=cmd,1,2',
    'Q,1,1e2',
    'a'.repeat(4100),
  ]) {
    assert.throws(() => parseFees(h + s))
  }
})
