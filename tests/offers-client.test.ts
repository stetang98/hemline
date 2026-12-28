import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import {
  Account,
  Address,
  Asset,
  Keypair,
  Networks,
  SorobanDataBuilder,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { fund, quote, readOrder, readQuote, refund, settle, type Signer } from '../src/offers/client.ts'

function signer(): Signer {
  const key = Keypair.random()
  return {
    address: key.publicKey(),
    async sign(tx) {
      tx.sign(key)
      return tx
    },
  }
}

const seller = signer(),
  buyer = signer(),
  keeper = signer()
const contract = StrKey.encodeContract(crypto.getRandomValues(new Uint8Array(32)))
const id = '18446744073709551615'
const opened = 1_800_000_000
const terms = [
  { creator: Keypair.random().publicKey(), gross: '9007199254740993', bps: 1250, window: 7_776_000 },
]
const xlm = Asset.native().contractId(Networks.TESTNET)
const usdc = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5').contractId(
  Networks.TESTNET,
)
const { scvBool, scvU32, scvU64, scvVec, scvVoid, scvSymbol } = xdr.ScVal
const address = (s: string) => new Address(s).toScVal()
const gross = nativeToScVal(terms[0].gross, { type: 'i128' })
const item = { bps: scvU32(terms[0].bps), creator: address(terms[0].creator), gross }

function struct(values: Record<string, xdr.ScVal>) {
  return xdr.ScVal.scvMap(
    Object.keys(values)
      .sort()
      .map((k) => new xdr.ScMapEntry({ key: scvSymbol(k), val: values[k] })),
  )
}

function call(tx: Transaction) {
  const [op] = tx.operations
  assert.ok(op.type === 'invokeHostFunction' && op.func.type === 'hostFunctionTypeInvokeContract')
  return op.func.invokeContract
}

function invocation(fn: xdr.InvokeContractArgs, subInvocations: xdr.SorobanAuthorizedInvocation[] = []) {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(fn),
    subInvocations,
  })
}

function auth(tx: Transaction, token = xlm) {
  const fn = call(tx)
  const method = fn.functionName.toString()
  if (method === 'settle') return []
  const children = []
  if (method === 'fund') {
    children.push(
      invocation(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(token).toScAddress(),
          functionName: 'transfer',
          args: [fn.args[2], fn.args[1], gross],
        }),
      ),
    )
  }
  return [
    new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
      rootInvocation: invocation(fn, children),
    }),
  ]
}

function simulation(retval: xdr.ScVal = scvVoid(), auth: xdr.SorobanAuthorizationEntry[] = []) {
  return {
    _parsed: true,
    latestLedger: 6,
    minResourceFee: '500',
    transactionData: new SorobanDataBuilder().setResourceFee(500),
    result: { auth, retval: xdr.ScVal.fromXdr(retval.toXdr()) },
  }
}

function offline(t: TestContext) {
  const load = t.mock.method(
    Server.prototype,
    'getAccount',
    async (s: string) => new Account(s, '9007199254740993'),
  )
  const simulate = t.mock.method(
    Server.prototype,
    'simulateTransaction',
    async (tx: Transaction): Promise<unknown> => simulation(scvVoid(), auth(tx)),
  )
  const send = t.mock.method(
    Server.prototype,
    'sendTransaction',
    async (tx: Transaction): Promise<unknown> => ({
      status: 'PENDING',
      hash: new xdr.Hash(tx.hash()).toString(),
    }),
  )
  const poll = t.mock.method(
    Server.prototype,
    'getTransaction',
    async (txHash: string): Promise<unknown> => ({
      status: 'SUCCESS',
      txHash,
      envelopeXdr: send.mock.calls.at(-1)?.arguments[0].toEnvelope(),
      ledger: 7,
      createdAt: String(opened),
    }),
  )
  return { load, simulate, send, poll }
}

test('public reads simulate get_quote before and after payment, and get only returns a funded order', async (t) => {
  const { load, simulate, send } = offline(t)
  const expires = opened + 60
  let unlock = opened + terms[0].window
  const wireTerms = scvVec([struct({ ...item, window: scvU32(terms[0].window) })])
  let funded = false
  simulate.mock.mockImplementation(async (tx: Transaction) => {
    if (call(tx).functionName.toString() === 'get_quote') {
      return simulation(
        struct({
          expires: scvU64(BigInt(expires)),
          funded: scvBool(funded),
          seller: address(seller.address),
          terms: wireTerms,
        }),
      )
    }
    if (!funded) return { error: 'HostError: Error(Contract, #10)' }
    return simulation(
      struct({
        buyer: address(buyer.address),
        seller: address(seller.address),
        opened: scvU64(BigInt(opened)),
        lines: scvVec([struct({ ...item, unlock: scvU64(BigInt(unlock)), status: scvU32(2) })]),
      }),
    )
  })
  const expected = { seller: seller.address, terms, expires }
  assert.deepEqual(await readQuote(contract, id), { ...expected, funded: false })
  await assert.rejects(readOrder(contract, id), /#10.*funded/)
  funded = true
  assert.deepEqual(await readQuote(contract, id), { ...expected, funded: true })
  const { creator, gross, bps } = terms[0]
  assert.deepEqual(await readOrder(contract, id), {
    buyer: buyer.address,
    seller: seller.address,
    opened,
    lines: [{ creator, gross, bps, unlock, status: 2 }],
  })
  unlock++
  await assert.rejects(readOrder(contract, id), /90 days/)
  for (const request of simulate.mock.calls) {
    const [tx] = request.arguments
    assert.ok(tx instanceof Transaction)
    assert.equal(tx.networkPassphrase, Networks.TESTNET)
    assert.equal(tx.signatures.length, 0)
    assert.deepEqual(call(tx).args.map(scValToNative), [BigInt(id)])
  }
  assert.equal(load.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('signed Testnet writes preserve ABI widths, source, W routing and simulated authorizations for both assets', async (t) => {
  const { simulate, send, poll } = offline(t)
  const receipts = [
    await quote(seller, contract, id, terms, 60),
    await fund(buyer, contract, id),
    await refund(seller, contract, id, 0),
    await settle(keeper, contract, id, 15),
  ]
  simulate.mock.mockImplementation(async (tx: Transaction) => simulation(scvVoid(), auth(tx, usdc)))
  receipts.push(await quote(seller, contract, '1', terms, 86_400), await fund(buyer, contract, '1'))
  const sent = send.mock.calls.map((request) => {
    const [tx] = request.arguments
    assert.ok(tx instanceof Transaction)
    return tx
  })
  assert.deepEqual(
    sent.map((tx) => call(tx).functionName.toString()),
    ['quote', 'fund', 'refund', 'settle', 'quote', 'fund'],
  )
  assert.deepEqual(
    sent.map((tx) => tx.source),
    [seller, buyer, seller, keeper, seller, buyer].map((s) => s.address),
  )
  const route = StrKey.encodeMuxedContract(
    Uint8Array.from([...StrKey.decodeContract(contract), ...new Uint8Array(8).fill(255)]),
  )
  assert.deepEqual(call(sent[0]).args, [
    scvU64(BigInt(id)),
    address(seller.address),
    scvVec([struct({ ...item, window: scvU32(7_776_000) })]),
    scvU32(60),
  ])
  assert.deepEqual(call(sent[1]).args, [scvU64(BigInt(id)), address(route), address(buyer.address)])
  assert.deepEqual(call(sent[2]).args, [scvU64(BigInt(id)), scvU32(0)])
  assert.deepEqual(call(sent[3]).args, [scvU64(BigInt(id)), scvU32(15)])
  for (const [i, tx] of sent.entries()) {
    const raw = simulate.mock.calls[i].arguments[0]
    assert.ok(raw instanceof Transaction)
    assert.equal(raw.signatures.length, 0)
    assert.equal(raw.networkPassphrase, Networks.TESTNET)
    assert.ok(call(raw).equals(call(tx)))
    assert.equal(tx.operations.length, 1)
    assert.equal(tx.networkPassphrase, Networks.TESTNET)
    assert.equal(tx.fee, '10500')
    assert.equal(tx.sequence, '9007199254740994')
    const [op] = tx.operations
    assert.ok(op.type === 'invokeHostFunction')
    assert.deepEqual(op.auth, auth(tx, i < 4 ? xlm : usdc))
    assert.ok(Keypair.fromPublicKey(tx.source).verify(tx.hash(), tx.signatures[0].signature.toBytes()))
    const hash = Buffer.from(tx.hash()).toString('hex')
    assert.equal(poll.mock.calls[i].arguments[0], hash)
    assert.deepEqual(receipts[i], { hash, ledger: 7, at: opened })
  }
})

test('reject invalid arguments before loading an account or simulating', async (t) => {
  const { load, simulate } = offline(t)
  for (const validFor of [59, 60.5, 86_401])
    await assert.rejects(quote(seller, contract, id, terms, validFor), /lifetime/)
  for (const bad of [
    { window: 0 },
    { window: 7_776_001 },
    { gross: '0.1' },
    { gross: (1n << 127n).toString() },
    { bps: 10_001 },
    { creator: 'bad' },
  ]) {
    await assert.rejects(quote(seller, contract, id, [{ ...terms[0], ...bad }], 60))
  }
  for (const index of [-1, 1.5, 16]) await assert.rejects(refund(seller, contract, id, index), /index/)
  await assert.rejects(fund(buyer, contract, '18446744073709551616'), /u64/)
  await assert.rejects(readOrder(contract, '0'), /u64/)
  await assert.rejects(readQuote(buyer.address, id), /contract/)
  assert.equal(load.mock.callCount(), 0)
  assert.equal(simulate.mock.callCount(), 0)
})

test('malformed quote fields, an unexpected transfer, missing seller auth and early settlement fail before signing', async (t) => {
  const { simulate, send } = offline(t)
  const sign = t.mock.method(buyer, 'sign')
  const fields = {
    expires: scvU64(BigInt(opened)),
    funded: scvBool(false),
    seller: address(seller.address),
    terms: scvVec([struct({ ...item, window: scvU32(1) })]),
  }
  for (const bad of [
    { expires: scvU64(1n << 53n) },
    { funded: scvU32(1) },
    { terms: scvVec([struct({ ...item, window: scvU64(1n) })]) },
  ]) {
    simulate.mock.mockImplementation(async () => simulation(struct({ ...fields, ...bad })))
    await assert.rejects(readQuote(contract, id), /quote data/)
  }
  simulate.mock.mockImplementation(async (tx: Transaction) => simulation(scvVoid(), auth(tx, contract)))
  await assert.rejects(fund(buyer, contract, id), /payment authorization/)
  simulate.mock.mockImplementation(async (tx: Transaction) => simulation(scvU32(1), auth(tx)))
  await assert.rejects(fund(buyer, contract, id), /Unexpected Testnet fund result/)
  simulate.mock.mockImplementation(async () => simulation())
  await assert.rejects(refund(buyer, contract, id, 0), /seller/)
  simulate.mock.mockImplementation(async () => ({ ...simulation(), restorePreamble: simulation() }))
  await assert.rejects(settle(buyer, contract, id, 0), /restore/)
  simulate.mock.mockImplementation(async () => ({ error: 'Error(Contract, #14)' }))
  await assert.rejects(settle(buyer, contract, id, 0), /#14.*at or after/)
  assert.equal(sign.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('decline a different account, changed envelope, wrong network, absent or unrelated signature', async (t) => {
  const { load, send } = offline(t)
  load.mock.mockImplementationOnce(async () => new Account(keeper.address, '1'))
  await assert.rejects(fund(buyer, contract, id), /source/)
  const pay = (sign: Signer['sign']) => fund({ address: buyer.address, sign }, contract, id)
  await assert.rejects(
    pay(async (tx) => buyer.sign(TransactionBuilder.cloneFrom(tx, { fee: '20000' }).build())),
    /changed/,
  )
  await assert.rejects(
    pay(async (tx) => new Transaction(tx.toXdr(), 'wrong network')),
    /changed/,
  )
  await assert.rejects(
    pay(async (tx) => tx),
    /signature/,
  )
  await assert.rejects(pay(keeper.sign), /signature/)
  assert.equal(send.mock.callCount(), 0)
})

test('recover a lost submission by local hash, never treat rejection, failure or a different hash as success', async (t) => {
  const { send, poll } = offline(t)
  const pay = () => fund(buyer, contract, id)
  send.mock.mockImplementationOnce(async () => {
    throw new Error('response lost')
  })
  const paid = await pay()
  assert.equal(send.mock.callCount(), 1)
  assert.equal(paid.hash, Buffer.from(send.mock.calls[0].arguments[0].hash()).toString('hex'))
  send.mock.mockImplementation(async () => ({ status: 'DUPLICATE' }))
  poll.mock.mockImplementation(async () => ({ status: 'FAILED', ledger: 8 }))
  await assert.rejects(pay(), /failed.*ledger 8/)
  poll.mock.mockImplementation(async () => ({
    status: 'SUCCESS',
    txHash: '0'.repeat(64),
    ledger: 8,
    createdAt: opened,
  }))
  await assert.rejects(pay(), /Invalid Testnet confirmation/)
  poll.mock.mockImplementation(async (txHash: string) => ({
    status: 'SUCCESS',
    txHash,
    envelopeXdr: send.mock.calls[0].arguments[0].toEnvelope(),
    ledger: 9,
    createdAt: opened,
  }))
  await assert.rejects(fund(buyer, contract, '1'), /Invalid Testnet confirmation/)
  send.mock.mockImplementation(async () => ({ status: 'TRY_AGAIN_LATER' }))
  await assert.rejects(pay(), /TRY_AGAIN_LATER/)
  assert.equal(poll.mock.callCount(), 4)
})

test('stalled RPCs stop before signing or report the pending local hash after submission', async (t) => {
  const { simulate, send, poll } = offline(t)
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: opened * 1000 })
  const stalled = () => new Promise<never>(() => {})
  simulate.mock.mockImplementationOnce(stalled)
  const failed = assert.rejects(quote(seller, contract, id, terms, 60), /could not simulate/)
  await setImmediate()
  t.mock.timers.tick(12_000)
  await failed
  assert.equal(send.mock.callCount(), 0)
  poll.mock.mockImplementation(stalled)
  const pending = assert.rejects(fund(buyer, contract, id), /pending for [a-f0-9]{64}/)
  await setImmediate()
  t.mock.timers.tick(35_000)
  await pending
  assert.equal(send.mock.callCount(), 1)
})

test('Missing read responses retry within a single time budget and never sign', async (t) => {
  const { simulate, send } = offline(t)
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1800000000000 })
  simulate.mock.mockImplementation(() => new Promise<never>(() => {}))
  const read = assert.rejects(readQuote(contract, id), /could not simulate/)
  t.mock.timers.tick(12000)
  await read
  assert.equal(simulate.mock.callCount(), 1)
  assert.equal(send.mock.callCount(), 0)
})
