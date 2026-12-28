/** npx tsx scripts/six.ts creates one new disposable Testnet order under .tmp/. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { attest } from '../src/attest.ts'
import { randomId } from '../src/chain/codec.ts'
import { unit } from '../src/money.ts'
import { balances, prepareDemo } from '../src/offers/accounts.ts'
import { fund, quote, readOrder, readQuote, refund, settle } from '../src/offers/client.ts'
import offers from '../src/offers/deployments.ts'
import { loadTestUSDC } from '../src/offers/liquidity.ts'
import { total, type Entry } from '../src/offers/model.ts'
import { history } from '../src/offers/trail-rpc.ts'
import { verifyTrail } from '../src/offers/trail.ts'
import { windows } from '../src/joint/model.ts'
import { sixTerms, verifySix } from './verify-six.ts'

// Compare with the joint receipt by claiming every fee before its own cutoff.
const everyFee = process.argv.includes('--claim-all')
const filename = everyFee ? 'store-all.json' : 'six.json'
const currency = 'USDC'
const { contract, token } = offers[currency]
const id = randomId()
const dir = '.tmp/six-' + id
await mkdir(dir + '/history', { recursive: true })
console.log('Testnet', contract, id, await attest(currency))
const {
  buyer: store,
  creators: [creator],
  visitor,
} = await prepareDemo(currency)
const terms = sixTerms(creator.address)
if (everyFee)
  terms.forEach((t, i) => {
    t.window = windows[i]
  })
const reserve = total(terms)
assert.equal(reserve, 9n * unit)
await loadTestUSDC(store, reserve)
const transactions = [await quote(store, contract, id, terms, 3600)]
console.log('Quote', transactions[0])
assert.deepEqual(await readQuote(contract, id), {
  seller: store.address,
  terms,
  funded: false,
  expires: transactions[0].at + 3600,
})
const funding = await fund(store, contract, id)
transactions.push(funding)
console.log('Fund', funding)
// Submit the shortest deadline first. Each line is a separate invocation.
for (const i of everyFee ? [5, 0, 1, 2, 3, 4] : [0, 1, 2, 3, 4]) {
  const tx = await refund(store, contract, id, i)
  transactions.push(tx)
  console.log('Refund', i, tx)
}
if (!everyFee) {
  const unlock = funding.at + terms[5].window
  if (transactions.at(-1)!.at < unlock) await wait(Math.max(0, (unlock + 6) * 1000 - Date.now()))
  const payout = await settle(visitor, contract, id, 5)
  transactions.push(payout)
  console.log('Settle', 5, payout)
}

const entry: Entry = {
  currency,
  id,
  quote: await readQuote(contract, id),
  order: await readOrder(contract, id),
  transactions,
}
const save = (file: string, data: unknown) =>
  writeFile(dir + '/' + file, JSON.stringify(data, null, 2) + '\n')
await save(filename, entry)
const { steps } = await history(contract, token, transactions)
const saved = {
  currency,
  id,
  transactions: steps.map(({ tx, envelope, operationResult, events }) => ({
    ledger: tx.ledger,
    at: tx.at,
    envelopeXdr: envelope.toXdr(),
    operationResultXdr: operationResult.toXdr('base64'),
    eventsXdr: events.map((event) => event.toXdr('base64')),
  })),
}
await save('history/' + filename, saved)
if (everyFee) {
  const { rows, ledger } = await verifyTrail(contract, id, currency, transactions, entry)
  assert.equal(rows.filter((r) => r.kind === 'refund').length, 6)
  assert.equal(rows.flatMap((r) => r.transfers).length, 7)
  assert.deepEqual(
    entry.order?.lines.map((l) => l.status),
    [1, 1, 1, 1, 1, 1],
  )
  await wait(2500)
  const amounts = await Promise.all([store, creator].map(async (a) => (await balances(a.address)).usdc))
  console.log('All six claims', ledger, amounts)
  assert.deepEqual(amounts, ['90000000', '0'])
} else await verifySix(entry, saved)
console.log('Verified', dir)
