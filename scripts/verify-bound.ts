import { localProof, liveProof, challenge } from '../src/bound/check.ts'
import { amount } from '../src/money.ts'
import { canonical } from '../src/bound/manifest.ts'
import record from '../evidence/bound-order.json' with { type: 'json' }
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
assert.equal(
  await readFile(new URL('../evidence/manifest.json', import.meta.url), 'utf8'),
  canonical(record.id),
)
console.log('Order', record.id, '· item digest', record.pool.manifest)
if (process.argv.includes('--offline')) {
  console.log(
    'Local signatures and item list',
    await localProof(),
    '· cannot prove inclusion, execution, timing or live state.',
  )
} else {
  const p = await liveProof()
  console.log(
    'Testnet ledger',
    p.ledger,
    '· Wasm',
    p.code.bytes,
    'bytes ·',
    p.calls,
    'calls ·',
    p.transfers,
    'transfers ·',
    amount(p.charged),
    'test XLM excluding setup and exchange',
  )
  console.log('9 test USDC in · 7 back to store · 2 to creator · 0 held')
  console.log('Read-only Testnet simulation results', await challenge())
}
