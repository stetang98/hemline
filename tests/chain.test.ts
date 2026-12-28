import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import {
  Account,
  Address,
  Keypair,
  Networks,
  SorobanDataBuilder,
  StrKey,
  nativeToScVal,
  scValToNative,
  Transaction,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { destination, read, start } from '../src/chain.ts'
import { decodeOrder, encodeTerms, orderId } from '../src/chain/codec.ts'
import { confirm, Unconfirmed } from '../src/chain/testnet.ts'
import type { Order } from '../src/types.ts'

const contract = 'CAAACAQDAQCQMBYIBEFAWDANBYHRAEISCMKBKFQXDAMRUGY4DUPB6N4O'
const id = '72623859790382856' // 0x0102030405060708
const muxed = 'WAAACAQDAQCQMBYIBEFAWDANBYHRAEISCMKBKFQXDAMRUGY4DUPB6AICAMCAKBQHBBNMA'
const basket = [
  { gross: '720000000', bps: 1500, window: 300 },
  { gross: '480000000', bps: 1000, window: 15 },
]
const opened = 1_800_000_000
const account = (byte: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(byte))
const order: Order = {
  buyer: account(1),
  seller: account(2),
  opened,
  lines: basket.map(({ gross, bps, window }, i) => ({
    gross,
    bps,
    unlock: opened + window,
    creator: account(i + 3),
    status: 0,
  })),
}

function wireOrder({ buyer, seller, opened, lines }: Order) {
  const vec = xdr.ScVal.scvVec(
    lines.map((line) =>
      nativeToScVal(line, {
        type: {
          creator: ['symbol', 'address'],
          gross: ['symbol', 'i128'],
          bps: ['symbol', 'u32'],
          unlock: ['symbol', 'u64'],
          status: ['symbol', 'u32'],
        },
      }),
    ),
  )
  return nativeToScVal(
    { buyer, seller, opened, lines: vec },
    {
      type: {
        buyer: ['symbol', 'address'],
        seller: ['symbol', 'address'],
        opened: ['symbol', 'u64'],
        lines: ['symbol'],
      },
    },
  )
}

function roundtrip(value: xdr.ScVal) {
  return xdr.ScVal.fromXdr(value.toXdr('base64'), 'base64')
}

test('CAP-84 W payload is the contract followed by a big-endian u64', () => {
  assert.equal(destination(contract, id), muxed)
  assert.deepEqual(
    [...StrKey.decodeMuxedContract(muxed)],
    [...StrKey.decodeContract(contract), 1, 2, 3, 4, 5, 6, 7, 8],
  )
  const max = '18446744073709551615'
  const addr = roundtrip(new Address(destination(contract, max)).toScVal())
  assert.ok(addr.type === 'scvAddress' && addr.address.type === 'scAddressTypeMuxedContract')
  assert.equal(addr.address.value.id, BigInt(max))
  assert.equal(scValToNative(roundtrip(orderId(max))), BigInt(max))
  for (const bad of ['', '0', '-1', '1.2', '1e3', '18446744073709551616']) {
    assert.throws(() => destination(contract, bad))
  }
  assert.throws(() => destination(order.buyer, id))
})

test('Soroban term and order XDR preserve symbols, integer widths, exact stroops and statuses', () => {
  const gross = '900719925474099312345'
  const terms = [{ ...basket[0], creator: order.lines[0].creator, gross }]
  const encoded = roundtrip(encodeTerms(terms))
  assert.ok(encoded.type === 'scvVec' && encoded.vec?.[0].type === 'scvMap')
  assert.deepEqual(
    encoded.vec[0].map?.map(({ key, val }) => [key.type, scValToNative(key), val.type]),
    [
      ['scvSymbol', 'bps', 'scvU32'],
      ['scvSymbol', 'creator', 'scvAddress'],
      ['scvSymbol', 'gross', 'scvI128'],
      ['scvSymbol', 'window', 'scvU32'],
    ],
  )
  assert.deepEqual(scValToNative(encoded), [{ ...terms[0], gross: BigInt(gross) }])
  const paid = structuredClone(order)
  paid.lines[0].gross = gross
  paid.lines[0].status = 1
  paid.lines[1].status = 2
  assert.deepEqual(decodeOrder(roundtrip(wireOrder(paid))), paid)
  assert.throws(() => decodeOrder(wireOrder({ ...paid, opened: 2 ** 53 })))
  assert.throws(() => decodeOrder(encoded))
  assert.throws(() => encodeTerms([{ ...terms[0], gross: '1.01' }]))
})

function call(tx: Transaction) {
  const op = tx.operations[0]
  assert.ok(op.type === 'invokeHostFunction' && op.func.type === 'hostFunctionTypeInvokeContract')
  return op.func.invokeContract
}

test('a polling timeout keeps the hash pending until Testnet confirms or passes the time bound', async (t) => {
  const pending = { hash: 'a'.repeat(64), maxTime: opened }
  let clock = 0
  t.mock.method(Date, 'now', () => (clock += 40_000))
  let closeTime = opened
  let found = false
  t.mock.method(Server.prototype, 'getTransaction', async () =>
    found
      ? { status: 'SUCCESS', ledger: 7, createdAt: String(opened) }
      : { status: 'NOT_FOUND', latestLedgerCloseTime: String(closeTime) },
  )
  await assert.rejects(confirm(pending), Unconfirmed)
  found = true
  assert.deepEqual(await confirm(pending), { hash: pending.hash, ledger: 7, at: opened })
  found = false
  closeTime++
  await assert.rejects(confirm({ hash: 'b'.repeat(64), maxTime: opened }), /expired/)
})

test('offline checkout signs Testnet envelopes, recovers missing responses and coalesces duplicate actions', async (t) => {
  const sent: Transaction[] = []
  const faucets: string[] = []
  const current = structuredClone(order)
  let unavailable = 3
  let early = true
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    faucets.push(url)
    return new Response('{}')
  })
  t.mock.method(
    Server.prototype,
    'getAccount',
    async (key: string) => new Account(key, String(10 + sent.length)),
  )
  t.mock.method(Server.prototype, 'simulateTransaction', async (tx: Transaction) => {
    const method = call(tx).functionName.toString()
    if (method === 'get' && unavailable > 0) {
      unavailable--
      throw new Error('offline')
    }
    if (method === 'settle' && early) return { error: 'Error(Contract, #5)' }
    return {
      _parsed: true,
      latestLedger: sent.length,
      transactionData: new SorobanDataBuilder().setResourceFee(500),
      minResourceFee: '500',
      result: { auth: [], retval: method === 'get' ? wireOrder(current) : xdr.ScVal.scvVoid() },
    }
  })
  t.mock.method(Server.prototype, 'sendTransaction', async (tx: Transaction) => {
    sent.push(tx)
    if (sent.length === 2) {
      const args = call(tx).args.map(scValToNative)
      current.buyer = args[2]
      current.seller = args[3]
      current.lines.forEach((line, i) => {
        line.creator = args[4][i].creator
      })
      throw new Error('Lost response after acceptance')
    }
    if (sent.length === 3) current.lines[0].status = 1
    if (sent.length === 4) current.lines[1].status = 2
    return { status: 'PENDING', hash: Buffer.from(tx.hash()).toString('hex') }
  })
  const polled: string[] = []
  t.mock.method(Server.prototype, 'getTransaction', async (hash: string) => {
    polled.push(hash)
    return {
      status: 'SUCCESS',
      ledger: sent.length,
      createdAt: String(opened + (sent.length === 4 ? 16 : 0)),
    }
  })

  await assert.rejects(start(contract, basket), /Retry to refresh/)
  const [session, double] = await Promise.all([start(contract, basket), start(contract, basket)])
  assert.equal(double, session)
  assert.equal(sent.length, 2)
  assert.deepEqual(faucets, [`https://friendbot.stellar.org/?addr=${current.buyer}`])
  assert.equal(sent[0].source, current.buyer)
  const created = sent[0].operations.map((op) => {
    assert.ok(op.type === 'createAccount' && Number(op.startingBalance) >= 2)
    return op.destination
  })
  assert.equal(new Set(created).size, 4)
  assert.deepEqual(created, [current.seller, created[1], ...current.lines.map((l) => l.creator)])
  const fund = call(sent[1])
  assert.equal(fund.functionName.toString(), 'fund')
  assert.equal(sent[1].source, current.buyer)
  assert.equal(sent[1].fee, '10500')
  assert.equal(session.receipt.funding.at, opened)
  assert.equal(session.receipt.destination, destination(contract, session.receipt.id))
  assert.deepEqual(fund.args.map(scValToNative), [
    BigInt(session.receipt.id),
    session.receipt.destination,
    current.buyer,
    current.seller,
    basket.map((t, i) => ({ ...t, gross: BigInt(t.gross), creator: current.lines[i].creator })),
  ])
  await assert.rejects(session.settle(1), /cutoff/)
  assert.equal(sent.length, 2)
  const a = session.refund(0)
  const b = session.refund(0)
  await assert.rejects(session.settle(1), /Wait/)
  assert.equal(await a, await b)
  assert.equal(await session.refund(0), session.receipt)
  assert.equal(sent.length, 3)
  assert.equal(sent[2].source, current.seller)
  assert.equal(session.receipt.order.lines[0].status, 1)
  early = false
  unavailable = 3
  await assert.rejects(session.settle(1), /Retry to refresh/)
  assert.equal(session.receipt.order.lines[1].status, 0)
  assert.equal(session.receipt.actions.length, 1)
  const receipt = await session.settle(1)
  assert.equal(sent.length, 4)
  assert.equal(sent[3].source, created[1])
  assert.equal(receipt, session.receipt)
  for (const [offset, method] of ['refund', 'settle'].entries()) {
    const action = call(sent[2 + offset])
    assert.equal(action.functionName.toString(), method)
    assert.deepEqual(action.args.map(scValToNative), [BigInt(receipt.id), offset])
  }
  assert.deepEqual(receipt.order, current)
  assert.deepEqual(await read(contract, receipt.id), current)
  assert.deepEqual(
    receipt.actions.map(({ kind, index, ledger, at }) => [kind, index, ledger, at]),
    [
      ['refund', 0, 3, opened],
      ['settle', 1, 4, opened + 16],
    ],
  )
  assert.deepEqual(
    polled,
    sent.map((tx) => Buffer.from(tx.hash()).toString('hex')),
  )
  for (const tx of sent) {
    assert.equal(tx.networkPassphrase, Networks.TESTNET)
    assert.equal(tx.signatures.length, 1)
    assert.ok(Keypair.fromPublicKey(tx.source).verify(tx.hash(), tx.signatures[0].signature.toBytes()))
  }
})

test('Vite bundle reads orders and signs a Testnet envelope in the browser without Node globals', async (t) => {
  const { build } = await import('vite')
  const { chromium } = await import('@playwright/test')
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      target: 'es2022',
      write: false,
      lib: { entry: 'src/chain.ts', formats: ['iife'], name: 'Hemline' },
    },
  })
  const output = Array.isArray(built) ? built[0] : built
  assert.ok('output' in output)
  const chunk = output.output[0]
  assert.equal(chunk.type, 'chunk')
  const browser = await chromium
    .launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
    .catch((error) => {
      if (/executable doesn't exist|distribution .* is not found/i.test(error.message)) return undefined
      throw error
    })
  if (!browser) return t.skip('Install Playwright Chromium or Chrome to run the browser check.')
  t.after(() => browser.close())
  const page = await browser.newPage()
  const methods: string[] = []
  const transactions: Transaction[] = []
  let buyer = ''
  await page.route('**/*', async (route) => {
    const request = route.request()
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
    }
    const url = new URL(request.url())
    if (url.origin === 'https://friendbot.stellar.org') {
      buyer = url.searchParams.get('addr') ?? ''
      return route.fulfill({ headers, json: {} })
    }
    if (url.origin !== 'https://soroban-testnet.stellar.org') return route.abort()
    if (request.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const body = request.postDataJSON()
    methods.push(body.method)
    const reply = (result: unknown) =>
      route.fulfill({ headers, json: { jsonrpc: '2.0', id: body.id, result } })
    if (body.method === 'getLedgerEntries') {
      const entry = xdr.LedgerEntryData.account(
        new xdr.AccountEntry({
          accountId: Keypair.fromPublicKey(buyer).xdrPublicKey(),
          balance: 100_000_000_000n,
          seqNum: 5n,
          numSubEntries: 0,
          inflationDest: null,
          flags: 0,
          homeDomain: '',
          thresholds: Uint8Array.of(1, 0, 0, 0),
          signers: [],
          ext: xdr.AccountEntryExt.v0(),
        }),
      )
      return reply({ latestLedger: 5, entries: [{ key: body.params.keys[0], xdr: entry.toXdr('base64') }] })
    }
    if (body.method === 'sendTransaction') {
      transactions.push(new Transaction(body.params.transaction, Networks.TESTNET))
      return reply({ status: 'TRY_AGAIN_LATER' })
    }
    return reply({
      latestLedger: 5,
      transactionData: new SorobanDataBuilder().build().toXdr('base64'),
      minResourceFee: '0',
      results: [{ xdr: wireOrder(order).toXdr('base64'), auth: [] }],
    })
  })
  await page.addScriptTag({ content: chunk.code })
  const result = await page.evaluate(
    async ({ contract, id, basket }) => {
      const api = (globalThis as typeof globalThis & { Hemline: typeof import('../src/chain.ts') }).Hemline
      const address = api.destination(contract, id)
      const data = await api.read(contract, id)
      const error = await api.start(contract, basket).then(
        () => '',
        (e) => e.message,
      )
      return { address, data, error }
    },
    { contract, id, basket },
  )
  assert.equal(result.address, muxed)
  assert.deepEqual(result.data, order)
  assert.match(result.error, /TRY_AGAIN_LATER/)
  assert.deepEqual(methods, ['simulateTransaction', 'getLedgerEntries', 'sendTransaction'])
  const [setup] = transactions
  assert.equal(setup.source, buyer)
  assert.ok(Keypair.fromPublicKey(buyer).verify(setup.hash(), setup.signatures[0].signature.toBytes()))
})
