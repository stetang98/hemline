/** Rehearse the complete signed flow with fresh, disposable Testnet accounts only. */
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { attest } from '../src/attest.ts'
import { randomId } from '../src/chain/codec.ts'
import { prepareDemo, balances } from '../src/offers/accounts.ts'
import { loadTestUSDC } from '../src/offers/liquidity.ts'
import { quote, readQuote, fund, readOrder, refund, settle } from '../src/offers/client.ts'
import { checkEntry, verifyTerms } from '../src/offers/model.ts'
import { load } from '../src/offers/read.ts'
import offers from '../evidence/offers.json' with { type: 'json' }
const currency = process.argv[2] ?? 'USDC'
if (currency !== 'USDC' && currency !== 'XLM') throw Error('Use XLM or USDC.')
const { contract } = offers[currency]
console.log('Checking deployment', contract, await attest(currency))
const id = randomId()
const { seller, buyer, creators, visitor } = await prepareDemo(currency)
const terms = creators.map((c, i) => ({
  creator: c.address,
  gross: i ? '48000000' : '72000000',
  bps: i ? 1000 : 1500,
  window: i ? 15 : 300,
}))
console.log('Ready', currency, id)
const transactions = [await quote(seller, contract, id, terms, 3600)]
console.log('Quote', transactions[0])
const agreed = await readQuote(contract, id)
assert.equal(agreed.seller, seller.address)
assert.equal(agreed.funded, false)
verifyTerms(terms, agreed.terms)
if (currency === 'USDC') console.log('Testnet exchange', await loadTestUSDC(buyer, 120000000n))
transactions.push(await fund(buyer, contract, id))
console.log('Payment', transactions[1])
const opened = await readOrder(contract, id)
assert.ok(opened.lines.every((l) => l.status === 0))
await wait(Math.max(0, (opened.lines[1].unlock + 6) * 1000 - Date.now()))
transactions.push(await settle(visitor, contract, id, 1))
const paid = await readOrder(contract, id)
console.log('Visitor', transactions[2])
assert.deepEqual(
  paid.lines.map((l) => l.status),
  [0, 2],
)
transactions.push(await refund(seller, contract, id, 0))
console.log('Refund', transactions[3])
const snapshot = checkEntry(await load(currency, id, transactions))
assert.deepEqual(
  snapshot.order?.lines.map((l) => l.status),
  [1, 2],
)
assert.equal(snapshot.transactions.length, 4)
if (currency === 'USDC') {
  await wait(2200)
  const received = await Promise.all(
    [buyer, seller, ...creators].map(async (role) => Number((await balances(role.address)).usdc) / 1e7),
  )
  console.log('Test USDC balances', received)
  assert.deepEqual(received, [7.2, 4.32, 0, 0.48])
}
await mkdir('.tmp', { recursive: true })
await writeFile('.tmp/' + currency + '-' + id + '.json', JSON.stringify(snapshot, null, 2) + '\n')
console.log('Saved', id)
