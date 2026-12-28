/** Rebuild evidence in .tmp from a public order and its five successful transaction hashes. Read only. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { readPool } from '../src/joint/client.ts'
import { canonical, validateBinding } from '../src/bound/manifest.ts'
import { verifyMandate } from '../src/joint/mandate-proof.ts'
import deployment from '../src/bound/deployment.ts'
import type { Step } from '../src/joint/types.ts'
import { history } from '../src/offers/trail-rpc.ts'
const { contract, token } = deployment
const [id, ...hashes] = process.argv.slice(2)
assert.ok(
  /^[1-9]\d{0,19}$/.test(id) && hashes.length === 5 && hashes.every((h) => /^[0-9a-f]{64}$/.test(h)),
  'Supply order ID and five Testnet hashes.',
)
const kinds = ['nominate', 'reserve', 'approve', 'approve', 'release'] as const
const steps: Step[] = await Promise.all(
  hashes.map(async (hash, i) => {
    const response = await fetch('https://horizon-testnet.stellar.org/transactions/' + hash, {
      signal: AbortSignal.timeout(20000),
    })
    assert.ok(response.ok)
    const tx = await response.json()
    assert.ok(tx.hash === hash && tx.successful)
    return {
      hash,
      ledger: tx.ledger,
      at: Date.parse(tx.created_at) / 1000,
      kind: kinds[i],
      source: tx.source_account,
      mask: [0, 0, 63, 31, 32][i],
    }
  }),
)
const pool = await validateBinding(id, await readPool(contract, id, true))
const record = { id, pool, steps }
const proof = await verifyMandate(contract, record, pool.manifest)
console.log(
  id,
  steps.map((s) => s.ledger),
  pool.creator,
  proof.fees,
)
const dir = '.tmp/exit-' + id
await mkdir(dir + '/history', { recursive: true })
const save = (key: string, value: unknown) =>
  writeFile(dir + '/' + key + '.json', JSON.stringify(value, null, 2) + '\n')
await save('exit-order', record)
const { steps: rows } = await history(contract, token, steps)
const transactions = rows.map(({ tx, envelope, operationResult, events }) => ({
  ledger: tx.ledger,
  at: tx.at,
  envelopeXdr: envelope.toXdr(),
  operationResultXdr: operationResult.toXdr('base64'),
  eventsXdr: events.map((e) => e.toXdr('base64')),
}))

await save('history/exit', { id, transactions })

await writeFile(dir + '/exit-manifest.json', canonical(id))
