import assert from 'node:assert/strict'
import saved from '../evidence/reserve.json' with { type: 'json' }
import { attest } from '../src/attest.ts'
import { replaySignedArchive } from '../src/offers/archive.ts'
import deployments from '../src/offers/deployments.ts'
import { checkEntry, type Entry } from '../src/offers/model.ts'
import { load } from '../src/offers/read.ts'
import { isReserve } from '../src/offers/reserve.ts'
import { checkSignature, replay } from '../src/offers/trail-replay.ts'
import { history } from '../src/offers/trail-rpc.ts'

const entry = checkEntry(saved as Entry)
const { currency, id, quote, transactions } = entry
assert.equal(currency, 'USDC')
assert.ok(isReserve(entry), 'Expected the store to fund creator-only terms.')
assert.deepEqual(
  quote.terms.map(({ gross, window }) => [gross, window]),
  [
    ['108000000', 120],
    ['48000000', 44],
  ],
)
const { contract, token } = deployments[currency]
const rows = replaySignedArchive(entry)
const store = quote.seller
const visitor = rows[2].source
assert.equal(new Set([store, visitor, ...quote.terms.map((t) => t.creator)]).size, 4)
assert.deepEqual(
  rows.map((r) => [r.kind, r.source, r.index]),
  [
    ['quote', store, undefined],
    ['fund', store, undefined],
    ['settle', visitor, 1],
    ['refund', store, 0],
  ],
)
assert.deepEqual(
  rows.flatMap((r) => r.transfers),
  [
    { from: store, to: contract, stroops: '156000000' },
    { from: contract, to: quote.terms[1].creator, stroops: '48000000' },
    { from: contract, to: store, stroops: '108000000' },
  ],
)
console.log('Testnet USDC reserve', id, contract)
for (const r of rows) console.log(r.kind, r.ledger, r.source, r.hash)
if (process.argv.includes('--offline')) {
  console.log(
    '4 signed calls and 3 recorded transfers agree locally. No proof of inclusion, execution, close times or current state.',
  )
} else {
  const code = await attest(currency)
  const { steps, ledger } = await history(contract, token, transactions)
  steps.forEach(checkSignature)
  const fresh = await load(currency, id, transactions)
  assert.deepEqual(fresh, entry)
  assert.deepEqual(replay(contract, fresh, steps), rows)
  console.log('Verified 4 signed calls and 3 transfers on Testnet at ledger', ledger, 'Wasm', code.sha256)
}
