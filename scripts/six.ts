/** npx tsx scripts/six.ts creates one new disposable Testnet order under .tmp/. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { attest } from '../src/attest.ts'
import { randomId } from '../src/chain/codec.ts'
import { unit } from '../src/money.ts'
import { prepareDemo } from '../src/offers/accounts.ts'
import { fund, quote, readOrder, readQuote, refund, settle } from '../src/offers/client.ts'
import offers from '../src/offers/deployments.ts'
import { loadTestUSDC } from '../src/offers/liquidity.ts'
import { total, type Entry } from '../src/offers/model.ts'
import { history } from '../src/offers/trail-rpc.ts'
import { sixTerms, verifySix } from './verify-six.ts'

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
for (let i = 0; i < 5; i++) {
  const tx = await refund(store, contract, id, i)
  transactions.push(tx)
  console.log('Refund', i, tx)
}
const unlock = funding.at + terms[5].window
if (transactions.at(-1)!.at < unlock) await wait(Math.max(0, (unlock + 6) * 1000 - Date.now()))
const payout = await settle(visitor, contract, id, 5)
transactions.push(payout)
console.log('Settle', 5, payout)

const entry: Entry = {
  currency,
  id,
  quote: await readQuote(contract, id),
  order: await readOrder(contract, id),
  transactions,
}
const save = (file: string, data: unknown) =>
  writeFile(dir + '/' + file, JSON.stringify(data, null, 2) + '\n')
await save('six.json', entry)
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
await save('history/six.json', saved)
await verifySix(entry, saved)
console.log('Verified', dir)
