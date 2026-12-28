import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { canonical } from '../src/bound/manifest.ts'
import record from '../evidence/exit-order.json' with { type: 'json' }
import { localExit, liveExit, swapTest, checkPayout } from '../src/bound/exit.ts'
import { amount } from '../src/money.ts'
assert.equal(
  await readFile(new URL('../evidence/exit-manifest.json', import.meta.url), 'utf8'),
  canonical(record.id),
)
if (process.argv.includes('--offline')) {
  const v = await localExit()
  console.log(
    'Saved payout ·',
    v.calls,
    'signed calls and',
    v.transfers,
    'transfers match. Files cannot prove ledger inclusion, execution, timing or current state.',
  )
} else {
  const v = await liveExit()
  const credit = await checkPayout(v.fees)
  console.log(
    'Stellar Testnet ·',
    v.code.bytes,
    'Wasm bytes ·',
    v.calls,
    'calls ·',
    v.transfers,
    'transfers ·',
    amount(v.charged),
    'test XLM excluding setup and exchange',
  )
  console.log(
    'Horizon confirmed 2 test USDC to the signed creator at ledger',
    credit.ledger,
    '· release caller paid',
    credit.fee,
    'stroops.',
  )
  console.log('Unsigned simulations', await swapTest())
}
