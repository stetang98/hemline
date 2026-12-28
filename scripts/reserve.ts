/** One fresh Testnet rehearsal. Only public receipt data is written, always under .tmp/. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { attest } from '../src/attest.ts'
import { randomId } from '../src/chain/codec.ts'
import { totals } from '../src/money.ts'
import { compare, parseOrders } from '../src/policy.ts'
import { prepareDemo } from '../src/offers/accounts.ts'
import { fund, quote, readOrder, readQuote, refund } from '../src/offers/client.ts'
import deployments from '../src/offers/deployments.ts'
import { act } from '../src/offers/flow.ts'
import { loadTestUSDC } from '../src/offers/liquidity.ts'
import { total, type Entry } from '../src/offers/model.ts'
import { isReserve, reserveTerms } from '../src/offers/reserve.ts'
import { checkSignature, replay } from '../src/offers/trail-replay.ts'
import { history } from '../src/offers/trail-rpc.ts'

const csv = await readFile(new URL('../src/orders.csv', import.meta.url), 'utf8')
const rows = parseOrders(csv).filter((r) => r.order === 'A104')
assert.deepEqual(
  rows.map((r) => [r.line, r.gross, r.bps, r.days, r.returned]),
  [
    ['Tote', 7200, 1500, 30, 12],
    ['Cap', 4800, 1000, 7, null],
  ],
)
// Apply the planner's 11-day floor first. Rehearse one day in four seconds (30 → 120, 11 → 44).
// The planner reports whole cents. Compute commissions from the original prices at seven decimals.
const { details } = compare(rows, 11)
const currency = 'USDC'
const { contract, token } = deployments[currency]
const id = randomId()
console.log('Testnet USDC', contract, id, await attest(currency))
const { buyer: store, creators, visitor } = await prepareDemo(currency)
assert.equal(new Set([store, visitor, ...creators].map((s) => s.address)).size, 4)
const terms = reserveTerms(
  details.map(({ row, deadline }, i) => ({
    creator: creators[i].address,
    gross: (BigInt(row.gross) * 100_000n).toString(),
    bps: row.bps,
    window: deadline * 4,
  })),
)
assert.equal(total(terms), 156_000_000n)
await loadTestUSDC(store, total(terms))

const signed = await quote(store, contract, id, terms, 3600)
console.log('Quoted', signed)
const expected = { seller: store.address, terms, expires: signed.at + 3600, funded: false }
assert.deepEqual(await readQuote(contract, id), expected)
const payment = await fund(store, contract, id)
console.log('Funded', payment)
const transactions = [signed, payment]
const funded = await readQuote(contract, id)
assert.deepEqual(funded, { ...expected, funded: true })

async function state(held: bigint) {
  const order = await readOrder(contract, id)
  const entry = { currency, id, quote: funded, order, transactions } satisfies Entry
  assert.ok(isReserve(entry), 'The signing store must be the actual funder.')
  assert.equal(order.opened, payment.at)
  assert.equal(totals(order).held, held)
  return entry
}

const initial = await state(total(terms))
// The close time on Stellar decides eligibility. act retries only an unsigned TooEarly simulation.
await sleep(Math.max(0, (initial.order.lines[1].unlock + 2) * 1000 - Date.now()))
const released = await act(initial, 'release', 1, visitor, console.log)
transactions.push(released)
console.log('Cap settled', released)
await state(108_000_000n)
const returned = await refund(store, contract, id, 0)
transactions.push(returned)
console.log('Tote fee returned', returned)

const entry = await state(0n)
const { steps } = await history(contract, token, transactions)
steps.forEach(checkSignature)
const calls = replay(contract, entry, steps)
assert.equal(calls[2].source, visitor.address)
assert.equal(calls.flatMap((r) => r.transfers).length, 3)
const saved = steps.map(({ tx, envelope, operationResult, events }) => ({
  ledger: tx.ledger,
  at: tx.at,
  envelopeXdr: envelope.toXdr(),
  operationResultXdr: operationResult.toXdr('base64'),
  eventsXdr: events.map((event) => event.toXdr('base64')),
}))
const dir = '.tmp/reserve-' + id
await mkdir(dir + '/history', { recursive: true })
const save = (name: string, value: unknown) =>
  writeFile(dir + '/' + name, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' })
await save('reserve.json', entry)
await save('history/reserve.json', { currency, id, transactions: saved })
console.log('Saved public Testnet receipt and history in', dir)
