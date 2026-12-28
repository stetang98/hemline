import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import order from '../evidence/bound-order.json' with { type: 'json' }
import { checkCredit } from '../src/bound/credit.ts'

// Selected fields from the public Testnet Horizon release, including its empty next page.
const { creator, store } = order.pool
const { hash, ledger, source } = order.steps[4]
const horizon = 'https://horizon-testnet.stellar.org'
const url = `${horizon}/transactions/${hash}`
const first = url + '/effects?cursor=&limit=3&order=asc'
const after = url + '/effects?cursor=27865326909767681-2&limit=3&order=asc'
const tx = {
  hash,
  id: hash,
  successful: true,
  ledger,
  paging_token: '27865326909767680',
  operation_count: 1,
  source_account: source,
  fee_account: source,
  fee_charged: '8609',
  max_fee: '23480',
}
const transfer = {
  _links: { operation: { href: horizon + '/operations/27865326909767681' } },
  asset_type: 'credit_alphanum4',
  asset_code: 'USDC',
  asset_issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
  amount: '2.0000000',
}
const debit = {
  ...transfer,
  paging_token: '27865326909767681-1',
  type: 'contract_debited',
  type_i: 97,
  account: source,
  contract: 'CCM47ZOG3QBX4SHOJLDOK5FVBIHDDLIDUXDE7AFSGTVQ5SIUXCT2MWIA',
}
const credit = {
  ...transfer,
  paging_token: '27865326909767681-2',
  type: 'account_credited',
  type_i: 2,
  account: creator,
}
function page(self: string, records: unknown[], next = after) {
  return { _links: { self: { href: self }, next: { href: next } }, _embedded: { records } }
}

function mockHorizon(t: TestContext) {
  const replies = new Map<string, unknown>([
    [url, tx],
    [first, page(first, [debit, credit])],
    [after, page(after, [])],
  ])
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (path: string, options: RequestInit) => {
    requests.push(path)
    assert.equal(options.method ?? 'GET', 'GET')
    assert.equal(options.redirect, 'error')
    assert.equal(options.cache, 'no-store')
    assert.ok(replies.has(path), 'Unexpected Horizon URL')
    const reply = replies.get(path)
    return reply instanceof Response ? reply : Response.json(reply)
  })
  return { replies, requests }
}

const verify = () => checkCredit(hash, creator, '20000000')
const expected = { ledger, source, fee: '8609' }

test('reconciles the bound payout and the visitor fee only after checking the next page', async (t) => {
  const { requests } = mockHorizon(t)
  assert.deepEqual(await verify(), expected)
  assert.notEqual(source, creator)
  assert.deepEqual(requests, [url, first, after])
})

test('keeps one stroop and values above Number.MAX_SAFE_INTEGER exact', async (t) => {
  const { replies } = mockHorizon(t)
  for (const [stroops, amount] of [
    ['1', '0.0000001'],
    ['9007199254740993', '900719925.4740993'],
  ]) {
    replies.set(
      first,
      page(first, [
        { ...debit, amount },
        { ...credit, amount },
      ]),
    )
    assert.deepEqual(await checkCredit(hash, creator, stroops), expected)
    await assert.rejects(checkCredit(hash, creator, String(BigInt(stroops) + 1n)), /amount/)
  }
})

test('rejects malformed input before making a request', async (t) => {
  const { requests } = mockHorizon(t)
  for (const bad of [hash.toUpperCase(), hash.slice(1), hash + '/effects', [hash]]) {
    await assert.rejects(checkCredit(bad as string, creator, '1'), /hash/)
  }
  for (const bad of [debit.contract, creator.slice(0, -1) + 'A', '', [creator]]) {
    await assert.rejects(checkCredit(hash, bad as string, '1'), /creator/)
  }
  for (const bad of ['0', '01', '-1', '2.0', '1e7', ' 1', '9223372036854775808', 1, ['1']]) {
    await assert.rejects(checkCredit(hash, creator, bad as string), /stroops/)
  }
  assert.deepEqual(requests, [])
})

test('requires the exact successful transaction, ledger, independent source and charged fee', async (t) => {
  const { replies } = mockHorizon(t)
  for (const change of [
    { successful: false },
    { successful: 'true' },
    { hash: order.steps[3].hash },
    { id: order.steps[3].hash },
    { operation_count: 2 },
    { ledger: -1 },
    { ledger: ledger + 1 },
    { ledger: String(ledger) },
    { paging_token: Number(tx.paging_token) },
    { source_account: creator, fee_account: creator },
    { source_account: 'bad', fee_account: 'bad' },
    { fee_account: creator },
    { fee_bump_transaction: {} },
    ...[undefined, 8609, '0', '-1', '1.0', '01', '1e4', '9223372036854775808'].map((fee_charged) => ({
      fee_charged,
    })),
  ]) {
    replies.set(url, { ...tx, ...change })
    await assert.rejects(verify(), /transaction|source/)
  }
})

test('both effects must belong to this operation and match the exact Testnet USDC amount', async (t) => {
  const { replies } = mockHorizon(t)
  for (const change of [
    { asset_type: 'native' },
    { asset_code: 'USDT' },
    { asset_issuer: store },
    { amount: '1.9999999' },
    { amount: '2.00000001' },
    { amount: '2e0' },
    { amount: 2 },
    { paging_token: '27865326909767682-1' },
    { _links: { operation: { href: horizon + '/operations/1' } } },
  ]) {
    for (const pair of [
      [{ ...debit, ...change }, credit],
      [debit, { ...credit, ...change }],
    ]) {
      replies.set(first, page(first, pair))
      await assert.rejects(verify(), /operation, asset or amount/)
    }
  }
})

test('rejects wrong parties, mixed effect types and extra or missing transfers', async (t) => {
  const { replies } = mockHorizon(t)
  for (const records of [
    [credit],
    [debit],
    [debit, credit, credit],
    [debit, credit, { ...credit, account: store }],
    [credit, debit],
    [debit, debit],
    [debit, { ...credit, account: store }],
    [{ ...debit, contract: undefined }, credit],
    [{ ...debit, account: store }, credit],
    [{ ...debit, contract: debit.contract.slice(0, -1) + 'B' }, credit],
    [{ ...debit, type: 'account_debited' }, credit],
    [debit, { ...credit, type_i: 96 }],
    [debit, { ...credit, type: 'contract_credited' }],
    [debit, { ...credit, contract: debit.contract }],
  ]) {
    replies.set(first, page(first, records))
    await assert.rejects(verify(), /effects|operation|debit/)
  }
})

test('rejects unrelated, missing or extra pages and never follows server-provided links', async (t) => {
  const { replies, requests } = mockHorizon(t)
  const pair = [debit, credit]
  const foreign = first.replace(hash, order.steps[3].hash)
  for (const bad of [
    page(foreign, pair),
    page(first, pair, foreign),
    page(first, pair, first),
    { _embedded: { records: pair } },
  ]) {
    replies.set(first, bad)
    await assert.rejects(verify(), /Incomplete/)
  }
  assert.deepEqual([...new Set(requests)], [url, first])
  replies.set(first, page(first, pair))
  for (const bad of [
    page(after, [{ ...credit, account: store }]),
    page(first, []),
    page(after, [], foreign),
    { _links: page(after, [])._links, _embedded: {} },
    null,
  ]) {
    replies.set(after, bad)
    await assert.rejects(verify(), /Incomplete|additional/)
  }
})

test('fails closed on HTTP errors, partial responses and broken JSON', async (t) => {
  const { replies } = mockHorizon(t)
  for (const [path, original] of replies) {
    for (const status of [404, 503, 206]) {
      replies.set(path, Response.json(original, { status }))
      await assert.rejects(verify(), /Horizon/)
    }
    replies.set(path, new Response('{'))
    await assert.rejects(verify(), SyntaxError)
    replies.set(path, original)
  }
})
