import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { Contract, nativeToScVal, type Transaction, xdr } from '@stellar/stellar-sdk/base'
import { type Api, Server } from '@stellar/stellar-sdk/rpc'
import sample from '../evidence/usdc-order.json' with { type: 'json' }
import { orderId } from '../src/chain/codec.ts'
import { encodeTerms } from '../src/offers/codec.ts'
import deployments from '../src/offers/deployments.ts'
import { history, load } from '../src/offers/read.ts'

const { id, quote, order, transactions } = sample
const { contract, deploy } = deployments.USDC
const key = orderId(id)
const events = transactions.map(({ hash, ledger, at }, i) => ({
  contractId: new Contract(contract),
  topic: [
    xdr.ScVal.scvSymbol(['quoted', 'funded', 'settled', 'refunded'][i]),
    key,
    ...(i < 2 ? [] : [xdr.ScVal.scvU32(3 - i)]),
  ],
  txHash: hash,
  ledger,
  ledgerClosedAt: new Date(at * 1000).toISOString(),
  transactionIndex: i + 1,
}))

function offline(t: TestContext, latestLedger: number, oldestLedger = deploy.ledger) {
  const head = { oldestLedger, latestLedger, oldestLedgerCloseTime: String(transactions[0].at - 1) }
  const health = t.mock.method(Server.prototype, 'getHealth', async () => head)
  const pages = t.mock.method(Server.prototype, 'getEvents', async (req: Api.GetEventsRequest) => ({
    ...head,
    events: events.filter((e) => e.ledger >= req.startLedger! && e.ledger < req.endLedger!),
  }))
  const ranges = () => pages.mock.calls.map(({ arguments: [r] }) => [r.startLedger, r.endLedger])
  return { head, health, pages, ranges }
}

function state(t: TestContext, funded = true) {
  const q = nativeToScVal(
    { ...quote, funded, terms: encodeTerms(quote.terms) },
    {
      type: {
        seller: ['symbol', 'address'],
        expires: ['symbol', 'u64'],
        funded: ['symbol'],
        terms: ['symbol'],
      },
    },
  )
  const lines = nativeToScVal(order.lines, {
    type: {
      creator: ['symbol', 'address'],
      gross: ['symbol', 'i128'],
      bps: ['symbol', 'u32'],
      unlock: ['symbol', 'u64'],
      status: ['symbol', 'u32'],
    },
  })
  const o = nativeToScVal(
    { ...order, lines },
    {
      type: {
        buyer: ['symbol', 'address'],
        seller: ['symbol', 'address'],
        opened: ['symbol', 'u64'],
        lines: ['symbol'],
      },
    },
  )
  return t.mock.method(Server.prototype, 'simulateTransaction', async (tx: Transaction) => {
    const [op] = tx.operations
    assert.ok(op.type === 'invokeHostFunction' && op.func.type === 'hostFunctionTypeInvokeContract')
    const method = op.func.invokeContract.functionName.toString()
    return { _parsed: true, result: { retval: method === 'get_quote' ? q : o } }
  })
}

test('a cold link finds retained calls across 10,000-ledger boundaries, including the oldest ledger', async (t) => {
  const end = transactions[1].ledger + 20_000
  const oldest = transactions[0].ledger
  const { ranges, pages } = offline(t, end - 1, oldest)
  state(t)
  assert.deepEqual(await load('USDC', id), sample)
  assert.deepEqual(ranges(), [
    [end - 10_000, end],
    [end - 20_000, end - 10_000],
    [oldest, end - 20_000],
  ])
  const topic = key.toXdr('base64')
  const topics = [
    ['*', topic],
    ['*', topic, '*'],
  ]
  for (const call of pages.mock.calls)
    assert.deepEqual(call.arguments[0].filters, [{ type: 'contract', contractIds: [contract], topics }])
})

test('a recent quote stops discovery after the first window, preserving the latest ledger', async (t) => {
  const latest = deploy.ledger + 40_000
  const { head, pages, ranges } = offline(t, latest)
  const recent = events.map((event) => ({
    ...event,
    ledger: latest,
    ledgerClosedAt: events[0].ledgerClosedAt,
  }))
  pages.mock.mockImplementation(async () => ({
    ...head,
    events: [recent[3], recent[0], recent[2], recent[2], recent[1]],
  }))
  assert.deepEqual(
    await history('USDC', id),
    transactions.map((tx) => ({
      ...tx,
      ledger: latest,
      at: transactions[0].at,
    })),
  )
  assert.deepEqual(ranges(), [[latest - 9999, latest + 1]])
})

test('unrelated or failed quotes cannot stop paging, and missing history stays partial', async (t) => {
  const oldest = transactions[1].ledger
  const latest = oldest + 10_005
  const { pages, head, ranges } = offline(t, latest, oldest)
  const wrong = { ...events[0], ledger: latest }
  pages.mock.mockImplementationOnce(async () => ({
    ...head,
    events: [
      ...events.slice(2),
      { ...wrong, inSuccessfulContractCall: false },
      { ...wrong, contractId: new Contract(deployments.XLM.contract) },
      { ...wrong, topic: [wrong.topic[0], orderId('1')] },
    ],
  }))
  assert.deepEqual(await history('USDC', id), transactions.slice(1))
  assert.deepEqual(ranges(), [
    [oldest + 6, latest + 1],
    [oldest, oldest + 6],
  ])
})

test('load skips discovery for complete known receipts and quotes outside RPC retention', async (t) => {
  const { head, health, pages } = offline(t, deploy.ledger + 130_000)
  state(t)
  assert.deepEqual(await load('USDC', id, transactions), sample)
  assert.equal(health.mock.callCount(), 0)
  head.oldestLedgerCloseTime = String(order.opened + 1)
  assert.deepEqual(await load('USDC', id), { ...sample, transactions: [] })
  assert.equal(health.mock.callCount(), 1)
  assert.equal(pages.mock.callCount(), 0)
})

test('a refresh stops when new and known hashes together complete the order', async (t) => {
  const { pages } = offline(t, transactions[2].ledger + 9999)
  state(t)
  assert.deepEqual(await load('USDC', id, transactions.slice(0, 3)), sample)
  assert.equal(pages.mock.callCount(), 1)
})

test('a stalled older page preserves recent and known transactions without delaying order reads', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const { pages } = offline(t, transactions[2].ledger + 9999)
  const reads = state(t)
  pages.mock.mockImplementationOnce(() => new Promise<never>(() => {}), 1)
  const result = load('USDC', id, [transactions[0], transactions[2]])
  await setImmediate()
  assert.equal(reads.mock.callCount(), 2)
  assert.equal(pages.mock.callCount(), 2)
  t.mock.timers.tick(2500)
  assert.deepEqual(await result, { ...sample, transactions: [transactions[0], ...transactions.slice(2)] })
  assert.equal(pages.mock.callCount(), 2)
})

test('slow empty pages share a single history deadline and never fan out', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const { pages, head } = offline(t, deploy.ledger + 120_959)
  pages.mock.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 2100))
    return { ...head, events: [] }
  })
  const result = history('USDC', id)
  for (const ms of [2100, 2100, 1800]) {
    await setImmediate()
    t.mock.timers.tick(ms)
  }
  assert.deepEqual(await result, [])
  assert.equal(pages.mock.callCount(), 3)
  t.mock.timers.tick(5000)
  await setImmediate()
  assert.equal(pages.mock.callCount(), 3)
})

test('an unpaid quote can be shown within one timeout even if history is slow', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const { pages, head } = offline(t, deploy.ledger + 30_000)
  const reads = state(t, false)
  pages.mock.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    return { ...head, events: [] }
  })
  const result = load('USDC', id)
  await setImmediate()
  t.mock.timers.tick(1500)
  await setImmediate()
  t.mock.timers.tick(1000)
  assert.deepEqual(await result, {
    currency: 'USDC',
    id,
    quote: { ...quote, funded: false },
    order: undefined,
    transactions: [],
  })
  assert.equal(reads.mock.callCount(), 1)
  assert.equal(pages.mock.callCount(), 2)
})
