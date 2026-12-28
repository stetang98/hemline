import assert from 'node:assert/strict'
import { verifyTrail } from '../src/offers/trail.ts'
import { attest } from '../src/attest.ts'
import { checkEntry, type Entry } from '../src/offers/model.ts'
import { load } from '../src/offers/read.ts'
import offers from '../evidence/offers.json' with { type: 'json' }
import usdc from '../evidence/usdc-order.json' with { type: 'json' }
import xlm from '../evidence/xlm-order.json' with { type: 'json' }

for (const snapshot of [usdc, xlm] as Entry[]) {
  const { currency, id, transactions } = checkEntry(snapshot)
  const { contract } = offers[currency]
  console.log(currency, id, contract)
  if (process.argv.includes('--offline')) {
    const { checkSignedArchive } = await import('../src/offers/archive.ts')
    const result = await checkSignedArchive(snapshot)
    assert.deepEqual(result, { calls: 4, transfers: 4 })
    console.log(
      'Saved signed files consistent. No proof of inclusion, execution, close times or current state.',
      result,
    )
    continue
  }
  const code = await attest(currency)
  console.log('Wasm matches', code.sha256, 'Ledger', code.ledger)
  const fresh = await load(currency, id, transactions)
  assert.deepEqual(fresh, snapshot)
  const { ledger, rows } = await verifyTrail(contract, id, currency, transactions)
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['quote', 'fund', 'settle', 'refund'],
  )
  assert.equal(rows[0].source, rows[3].source)
  assert.equal(new Set(rows.map((r) => r.source)).size, 3)
  assert.equal(rows.flatMap((r) => r.transfers).length, 4)
  assert.equal(rows[2].index, 1)
  assert.equal(rows[3].index, 0)
  assert.ok(rows[2].at < fresh.order!.lines[0].unlock)
  for (const r of rows) console.log(r.kind, r.ledger, r.source, r.hash)
  console.log('Verified quote, roles, calls and token events. Testnet ledger', ledger)
}
