import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { canonical, items, swapped, commitment, validateBinding, fileDigest } from '../src/bound/manifest.ts'
import { fees, windows } from '../src/joint/model.ts'
const id = '18446744073709551615'
test('Canonical list round trips, preserves u64 and binds SKU order even when totals match', async () => {
  const raw = canonical(id),
    manifest = await commitment(id)
  assert.equal(manifest, createHash('sha256').update(raw).digest('hex'))
  assert.equal(await fileDigest(id, raw), manifest)
  for (let i = 0; i < 5; i++)
    for (let j = i + 1; j < 6; j++) assert.notEqual(await commitment(id, swapped(id, i, j)), manifest)
  assert.notEqual(await commitment('12'), manifest)
  await assert.rejects(fileDigest('12', raw))
  await assert.rejects(fileDigest(id, raw + ' '))
})
test('Reject changed quantities, duplicate units, reordered lines and private extra fields', () => {
  for (const k of ['0', '01', '18446744073709551616']) assert.throws(() => canonical(k))
  for (const field of [0, 1, 2, 3, 4, 5]) {
    const x = items(id)
    x[1][field] = [x[0][0], 'not allowed', 2, '12', 30, 'note'][field]
    assert.throws(() => canonical(id, x))
  }
  assert.throws(() => canonical(id, items(id).reverse()))
})
test('Check the signed commitment AND surrounding terms before offering a signature', async () => {
  const m = { fees, windows, manifest: await commitment(id) }
  await validateBinding(id, m)
  await validateBinding(id, { fees, manifest: m.manifest, cutoffs: windows.map((n) => 100 + n), opened: 100 })
  for (const input of [
    { ...m, windows: [10, ...windows.slice(1)] },
    { ...m, fees: [...fees].reverse() },
    { ...m, manifest: await commitment(id, swapped(id)) },
  ])
    await assert.rejects(validateBinding(id, input))
})
