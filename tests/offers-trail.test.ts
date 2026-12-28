import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import {
  Account,
  Address,
  Contract,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  encodeMuxedContractAddress,
  hash,
  nativeToScVal,
  type Transaction,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { verifyTrail } from '../src/offers/trail.ts'

const contract = StrKey.encodeContract(new Uint8Array(32).fill(9))
const account = (byte: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(byte))
const [seller, buyer, creator, keeper] = [1, 2, 3, 4].map(account)
const id = '18446744073709551615'
const opened = 1800000000
const { scvSymbol: sym, scvU32: u32, scvU64: u64, scvVec: vec, scvBool: bool } = xdr.ScVal
const addr = (s: string) => new Address(s).toScVal()
const money = (n: number) => nativeToScVal(BigInt(n), { type: 'i128' })
const key = u64(BigInt(id))
const route = addr(encodeMuxedContractAddress(contract, id))
const struct = (obj: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(
    Object.keys(obj)
      .sort()
      .map((k) => new xdr.ScMapEntry({ key: sym(k), val: obj[k] })),
  )

function event(emitter: string, topics: xdr.ScVal[], data: xdr.ScVal) {
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(),
    type: xdr.ContractEventType.contract,
    contractId: new xdr.ContractId(StrKey.decodeContract(emitter)),
    body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics, data })),
  })
}

function invocation(
  contract: string,
  functionName: string,
  args: xdr.ScVal[],
  subInvocations: xdr.SorobanAuthorizedInvocation[] = [],
) {
  const call = new xdr.InvokeContractArgs({
    contractAddress: new Address(contract).toScAddress(),
    functionName,
    args,
  })
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations,
  })
}

// Rebuild each envelope and result after edits so negative cases exercise the contract checks too.
function operation(
  source: string,
  method: string,
  at: number,
  args: xdr.ScVal[],
  events: xdr.ContractEvent[],
  children: xdr.SorobanAuthorizedInvocation[] = [],
) {
  const auth =
    method === 'settle'
      ? []
      : [
          new xdr.SorobanAuthorizationEntry({
            credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
            rootInvocation: invocation(contract, method, [key, ...args], children),
          }),
        ]
  return { source, method, at, args: [key, ...args], auth, events }
}

function result(op: ReturnType<typeof operation>, i: number) {
  const { source, method, args, auth, events } = op
  const tx = new TransactionBuilder(new Account(source, String(i)), {
    fee: '1000',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.invokeContractFunction({ contract, function: method, args, auth }))
    .setTimeout(0)
    .build()
  const returnValue = xdr.ScVal.scvVoid()
  const data = new xdr.InvokeHostFunctionSuccessPreImage({ events, returnValue })
  const success = xdr.InvokeHostFunctionResult.invokeHostFunctionSuccess(hash(data.toXdr()))
  const results = [xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(success))]
  return {
    txHash: new xdr.Hash(tx.hash()).toString(),
    ledger: 100 + i,
    createdAt: String(op.at),
    oldestLedger: 10,
    latestLedger: 110,
    applicationOrder: i + 1,
    status: 'SUCCESS',
    feeBump: false,
    envelopeXdr: tx.toEnvelope(),
    resultXdr: { result: { type: 'txSuccess', results } },
    resultMetaXdr: { type: 'v4', v4: { sorobanMeta: { returnValue }, operations: [{ events }] } },
    returnValue,
    events: { contractEventsXdr: [events] },
  }
}

function offline(t: TestContext, currency: 'XLM' | 'USDC' = 'XLM', bps = 5000) {
  const [token, label] =
    currency === 'XLM'
      ? ['CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC', 'native']
      : [
          'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
          'USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
        ]
  const payment = (from: string, to: string, data: xdr.ScVal) =>
    event(token, [sym('transfer'), addr(from), addr(to), xdr.ScVal.scvString(label)], data)
  const terms = [12, 12, 7_776_000].map((window) => ({
    creator: addr(creator),
    gross: money(3),
    bps: u32(bps),
    window: u32(window),
  }))
  const lines = terms.map(({ window, ...term }, i) => ({
    ...term,
    unlock: u64(BigInt(opened + window.u32)),
    status: u32([1, 2, 0][i]),
  }))
  const quote = { seller: addr(seller), expires: u64(BigInt(opened + 1)), funded: bool(true) }
  const order = { seller: addr(seller), buyer: addr(buyer), opened: u64(BigInt(opened)) }
  const total = money(9)
  const share = Number((3n * BigInt(bps)) / 10_000n)
  const ops = [
    operation(
      seller,
      'quote',
      opened - 59,
      [addr(seller), vec(terms.map(struct)), u32(60)],
      [
        event(
          contract,
          [sym('quoted'), key],
          struct({ seller: addr(seller), expires: quote.expires, total }),
        ),
      ],
    ),
    operation(
      buyer,
      'fund',
      opened,
      [route, addr(buyer)],
      [
        payment(buyer, contract, struct({ amount: total, to_muxed_id: key })),
        event(contract, [sym('funded'), key], struct({ ...order, total })),
      ],
      [invocation(token, 'transfer', [addr(buyer), route, total])],
    ),
    operation(
      seller,
      'refund',
      opened + 11,
      [u32(0)],
      [
        payment(contract, buyer, money(3)),
        event(contract, [sym('refunded'), key, u32(0)], struct({ buyer: addr(buyer), gross: money(3) })),
      ],
    ),
    operation(
      keeper,
      'settle',
      opened + 12,
      [u32(1)],
      [
        ...(share < 3 ? [payment(contract, seller, money(3 - share))] : []),
        ...(share ? [payment(contract, creator, money(share))] : []),
        event(
          contract,
          [sym('settled'), key, u32(1)],
          struct({
            seller: addr(seller),
            seller_amount: money(3 - share),
            creator: addr(creator),
            creator_amount: money(share),
          }),
        ),
      ],
    ),
  ]
  const network = { passphrase: String(Networks.TESTNET) }
  t.mock.method(Server.prototype, 'getNetwork', async () => network)
  const instance = new Contract(contract).getFootprint()
  assert.equal(instance.type, 'contractData')
  const val = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ...instance.value,
      ext: xdr.ExtensionPoint.v0(),
      val: xdr.ScVal.scvContractInstance(
        new xdr.ScContractInstance({
          executable: xdr.ContractExecutable.contractExecutableWasm('0'.repeat(64)),
          storage: [new xdr.ScMapEntry({ key: sym('token'), val: addr(token) })],
        }),
      ),
    }),
  )
  t.mock.method(Server.prototype, 'getLedgerEntries', async () => ({
    latestLedger: 112,
    entries: [{ key: instance, val }],
  }))
  const reads = t.mock.method(Server.prototype, 'simulateTransaction', async (tx: Transaction) => {
    const [op] = tx.operations
    assert.ok(op.type === 'invokeHostFunction' && op.func.type === 'hostFunctionTypeInvokeContract')
    const call = op.func.invokeContract
    const method = call.functionName.toString()
    assert.ok(call.args[0].equals(key) && (method === 'get_quote' || method === 'get'))
    const retval =
      method === 'get_quote'
        ? struct({ ...quote, terms: vec(terms.map(struct)) })
        : struct({ ...order, lines: vec(lines.map(struct)) })
    return { _parsed: true, latestLedger: 112, result: { auth: [], retval } }
  })
  let history: ReturnType<typeof result>[]
  t.mock.method(Server.prototype, 'getTransaction', async (hash: string) =>
    history.find((r) => r.txHash === hash),
  )
  function run(n = 4, change?: (rows: typeof history) => void, unit = currency) {
    history = ops.slice(0, n).map(result)
    change?.(history)
    const refs = history.map(({ txHash, ledger, createdAt }) => ({
      hash: txHash,
      ledger,
      at: Number(createdAt),
    }))
    return verifyTrail(contract, id, unit, refs)
  }
  return { ops, quote, order, terms, lines, run, reads, network, payment }
}

for (const currency of ['USDC', 'XLM'] as const)
  test(currency + ' verifies quote, payment, seller refund and permissionless settlement', async (t) => {
    const { run, ops } = offline(t, currency)
    const { rows, ledger } = await run()
    assert.equal(ledger, 112)
    assert.deepEqual(
      rows.map((r) => [r.kind, r.index, r.source]),
      [
        ['quote', undefined, seller],
        ['fund', undefined, buyer],
        ['refund', 0, seller],
        ['settle', 1, keeper],
      ],
    )
    assert.deepEqual(
      rows.flatMap((r) => r.transfers),
      [
        { from: buyer, to: contract, stroops: '9' },
        { from: contract, to: buyer, stroops: '3' },
        { from: contract, to: seller, stroops: '2' },
        { from: contract, to: creator, stroops: '1' },
      ],
    )
    assert.deepEqual(
      rows.map((r) => r.at),
      ops.map((o) => o.at),
    )
    ops[3].source = buyer
    assert.equal((await run()).rows[3].source, buyer)
  })

test('unpaid and partly closed trails must match the public state, including the currency', async (t) => {
  const { run, quote, lines, reads } = offline(t)
  quote.funded = bool(false)
  assert.deepEqual((await run(1)).rows[0].transfers, [])
  assert.equal(reads.mock.callCount(), 1)
  await assert.rejects(run(1, undefined, 'USDC'), /currency/)
  await assert.rejects(run(2), /Funding history/)
  quote.funded = bool(true)
  await assert.rejects(run(1), /Funding history/)
  await assert.rejects(run(3), /line history/)
  lines[1].status = u32(0)
  assert.equal((await run(3)).rows.length, 3)
  lines[0].status = u32(0)
  assert.equal((await run(2)).rows.length, 2)
})

for (const bps of [1, 10000])
  test('skips the zero payment at ' + bps + ' bps', async (t) => {
    const { run } = offline(t, 'XLM', bps)
    assert.deepEqual((await run()).rows[3].transfers, [
      { from: contract, to: bps === 1 ? seller : creator, stroops: '3' },
    ])
  })

test('quote expiry and refund are exclusive, settlement is inclusive', async (t) => {
  const { run, ops, order } = offline(t)
  const [, fund, refund, settle] = ops
  await run()
  refund.at++
  await assert.rejects(run(3), /cutoff/)
  refund.at = opened + 10
  settle.at = opened + 11
  await assert.rejects(run(), /cutoff/)
  order.opened = u64(BigInt(++fund.at))
  await assert.rejects(run(), /expired/)
})

test('rejects mismatched quote ID, substituted methods and repeated line numbers', async (t) => {
  const { ops, run } = offline(t)
  const [quote, , , settle] = ops
  quote.args[0] = u64(123n)
  await assert.rejects(run(), /quote invocation/)
  quote.args[0] = key
  settle.method = 'get'
  await assert.rejects(run(), /line action/)
  settle.method = 'settle'
  settle.args[1] = u32(0)
  await assert.rejects(run(), /already closed/)
})

test('rejects a different seller, price, deadline, commission, creator or closing status', async (t) => {
  const { run, terms, lines, order } = offline(t)
  terms[0].bps = u32(1)
  await assert.rejects(run(), /quote invocation/)
  terms[0].bps = u32(5000)
  const line = { ...lines[0] }
  for (const change of [
    { creator: addr(buyer) },
    { gross: money(4) },
    { bps: u32(1) },
    { unlock: u64(BigInt(opened + 13)) },
    { status: u32(2) },
  ]) {
    lines[0] = { ...line, ...change }
    await assert.rejects(run(), /quote|line history/)
  }
  lines[0] = line
  order.seller = addr(keeper)
  await assert.rejects(run(), /quote/)
})

test('source and full authorization tree must match even with a valid hash', async (t) => {
  const { ops, run } = offline(t)
  for (const op of ops.slice(0, 3)) {
    const source = op.source
    op.source = keeper
    await assert.rejects(run(), /source/)
    op.source = source
  }
  ops[3].auth = ops[0].auth
  await assert.rejects(run(), /permissionless/)
  ops[3].auth = []
  ops[1].auth[0].rootInvocation.subInvocations.length = 0
  await assert.rejects(run(), /authorization/)
})

test('rejects a different W destination, muxed ID, amount, recipient, token or extra transfer', async (t) => {
  const { ops, run, payment } = offline(t, 'USDC')
  const [, fund, refund, settle] = ops
  fund.args[1] = addr(encodeMuxedContractAddress(contract, '42'))
  await assert.rejects(run(), /fund invocation/)
  fund.args[1] = route
  const [credit] = fund.events
  fund.events[0] = payment(buyer, contract, struct({ amount: money(9), to_muxed_id: u64(42n) }))
  await assert.rejects(run(), /SAC/)
  fund.events[0] = credit
  const [debit] = refund.events
  for (const wrong of [
    payment(contract, buyer, money(4)),
    payment(contract, creator, money(3)),
    new xdr.ContractEvent({ ...debit, contractId: refund.events[1].contractId }),
  ]) {
    refund.events[0] = wrong
    await assert.rejects(run(), /SAC/)
  }
  refund.events[0] = debit
  settle.events.push(debit)
  await assert.rejects(run(), /extra/)
})

test('same-ledger actions must be in application order', async (t) => {
  const { run, ops } = offline(t)
  ops[2].at = opened
  await run(4, (r) => (r[2].ledger = r[1].ledger))
  await assert.rejects(
    run(4, (r) => {
      r[2].ledger = r[1].ledger
      r[2].applicationOrder = 1
    }),
    /transaction order/,
  )
})

test('rejects failed or stale RPC results, altered envelopes, out of order calls and wrong network', async (t) => {
  const { run, network } = offline(t)
  const reject = (edit: Parameters<typeof run>[1], message: RegExp) => assert.rejects(run(4, edit), message)
  await reject((r) => (r[2].status = 'FAILED'), /failed/)
  await reject((r) => (r[0].status = 'NOT_FOUND'), /missing/)
  await reject((r) => (r[0].latestLedger = 115), /stale/)
  await reject((r) => (r[0].txHash = '0'.repeat(64)), /hash/)
  await reject((r) => (r[2].resultXdr = r[1].resultXdr), /operation result/)
  await reject((r) => (r[2].events = r[1].events), /event history/)
  await reject((r) => r.reverse(), /order/)
  await reject((r) => (r[1].txHash = r[0].txHash), /Duplicate/)
  network.passphrase = 'Wrong chain'
  await assert.rejects(run(), /network/)
})
