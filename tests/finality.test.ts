import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import {
  Address,
  Contract,
  hash,
  nativeToScVal,
  Networks,
  StrKey,
  type Transaction,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import usdc from '../evidence/usdc-order.json' with { type: 'json' }
import xlm from '../evidence/xlm-order.json' with { type: 'json' }
import deployments from '../src/offers/deployments.ts'
import { checkClosure } from '../src/offers/finality.ts'
import type { Entry } from '../src/offers/model.ts'

const ledger = 7_000_000
const closed = { latestLedger: ledger + 2, error: 'HostError: Error(Contract, #12)' }
const wire = (v: unknown) =>
  nativeToScVal(v, {
    type: {
      seller: ['symbol', 'address'],
      buyer: ['symbol', 'address'],
      creator: ['symbol', 'address'],
      opened: ['symbol', 'u64'],
      expires: ['symbol', 'u64'],
      unlock: ['symbol', 'u64'],
      terms: ['symbol'],
      lines: ['symbol'],
      funded: ['symbol'],
      gross: ['symbol', 'i128'],
      bps: ['symbol', 'u32'],
      status: ['symbol', 'u32'],
      window: ['symbol', 'u32'],
    },
  })

function offline(t: TestContext, e: Entry = usdc as Entry) {
  const meta = deployments[e.currency]
  const network = { passphrase: String(Networks.TESTNET), protocolVersion: String(meta.protocolVersion) }
  t.mock.method(Server.prototype, 'getNetwork', async () => network)
  // Exercise attest with a test-only pin and a minimal Wasm module.
  const code = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)
  const digest = new xdr.Hash(hash(code))
  const original = meta.wasmSha256
  meta.wasmSha256 = digest.toString()
  t.after(() => {
    meta.wasmSha256 = original
  })
  const contract = new Contract(meta.contract)
  const key = contract.getFootprint()
  assert.equal(key.type, 'contractData')
  const token = new xdr.ScMapEntry({
    key: xdr.ScVal.scvSymbol('token'),
    val: new Address(meta.token).toScVal(),
  })
  const val = xdr.ScVal.scvContractInstance(
    new xdr.ScContractInstance({
      executable: xdr.ContractExecutable.contractExecutableWasm(digest),
      storage: [token],
    }),
  )
  const instance = { type: 'contractData', contractData: { ...key.contractData, val } }
  const wasm = { type: 'contractCode', contractCode: { hash: digest, code } }
  const liveUntilLedgerSeq = ledger + 100
  t.mock.method(Server.prototype, 'getLedgerEntries', async (_: xdr.LedgerKey, wasmKey: xdr.LedgerKey) => ({
    latestLedger: ledger,
    entries: [
      { key, val: instance, liveUntilLedgerSeq },
      { key: wasmKey, val: wasm, liveUntilLedgerSeq },
    ],
  }))

  const read = (retval: xdr.ScVal) => ({ latestLedger: ledger + 1, result: { retval, auth: [] } })
  const replies: Record<string, unknown> = {
    get_quote: read(wire({ ...e.quote, terms: wire(e.quote.terms) })),
    get: read(wire({ ...e.order, lines: wire(e.order!.lines) })),
  }
  const calls: string[] = []
  const send = t.mock.method(Server.prototype, 'sendTransaction', () => assert.fail('Unexpected submission'))
  t.mock.method(Server.prototype, 'getAccount', () => assert.fail('Unexpected account lookup'))
  t.mock.method(Server.prototype, 'simulateTransaction', async (tx: Transaction) => {
    assert.equal(tx.networkPassphrase, Networks.TESTNET)
    assert.equal(tx.source, StrKey.encodeEd25519PublicKey(new Uint8Array(32)))
    assert.equal(tx.signatures.length, 0)
    assert.equal(tx.operations.length, 1)
    const [op] = tx.operations
    assert.ok(op.type === 'invokeHostFunction' && op.func.type === 'hostFunctionTypeInvokeContract')
    assert.deepEqual(op.auth, [])
    const { contractAddress, functionName, args } = op.func.invokeContract
    assert.ok(contractAddress.equals(contract.address().toScAddress()))
    const method = functionName.toString()
    const index = args[1]?.type === 'scvU32' ? args[1].u32 : undefined
    assert.deepEqual(args, [
      xdr.ScVal.scvU64(BigInt(e.id)),
      ...(index === undefined ? [] : [xdr.ScVal.scvU32(index)]),
    ])
    const call = method + (index ?? '')
    calls.push(call)
    const reply = replies[call] ?? closed
    if (reply instanceof Error) throw reply
    return reply
  })
  t.after(() => assert.equal(send.mock.callCount(), 0))
  return { replies, calls, network, code }
}

for (const entry of [usdc, xlm] as Entry[]) {
  test(entry.currency + ' checks both actions on each closed line without signing or history', async (t) => {
    const { calls, replies } = offline(t, entry)
    replies.refund1 = { ...closed, latestLedger: ledger + 3 }
    assert.deepEqual(await checkClosure({ ...entry, transactions: [] }), {
      ledger,
      checks: [
        { index: 0, method: 'settle', code: 12, ledger: ledger + 2 },
        { index: 0, method: 'refund', code: 12, ledger: ledger + 2 },
        { index: 1, method: 'settle', code: 12, ledger: ledger + 2 },
        { index: 1, method: 'refund', code: 12, ledger: ledger + 3 },
      ],
    })
    assert.deepEqual(calls, ['get_quote', 'get', 'settle0', 'refund0', 'settle1', 'refund1'])
  })
}

test('open orders, wrong network and different Wasm stop before simulation', async (t) => {
  const { calls, network, code } = offline(t)
  const e = structuredClone(usdc) as Entry
  await assert.rejects(checkClosure({ ...e, order: undefined }), /closed/)
  e.order!.lines[1].status = 0
  await assert.rejects(checkClosure(e), /closed/)
  network.passphrase = 'Other network'
  await assert.rejects(checkClosure(usdc as Entry), /network/)
  network.passphrase = Networks.TESTNET
  code[0] ^= 1
  await assert.rejects(checkClosure(usdc as Entry), /Wasm bytes/)
  assert.deepEqual(calls, [])
})

test('a changed quote or order stops before probing either action', async (t) => {
  const { calls, replies } = offline(t)
  const edits: ((e: Entry) => void)[] = [
    (e) => e.quote.expires++,
    (e) => e.quote.terms[0].window++,
    (e) => (e.quote.seller = e.order!.seller = xlm.quote.seller),
    (e) => (e.quote.terms[0].gross = e.order!.lines[0].gross = '72000001'),
    (e) => (e.order!.buyer = e.quote.seller),
    (e) => (e.order!.lines[1].creator = e.quote.seller),
    (e) => e.order!.lines[0].bps++,
    (e) => e.order!.opened++,
    (e) => e.order!.lines[1].unlock++,
    (e) => (e.order!.lines[0].status = 2),
    (e) => e.order!.lines.pop(),
  ]
  for (const edit of edits) {
    const e = structuredClone(usdc) as Entry
    edit(e)
    await assert.rejects(checkClosure(e), /differs/)
  }
  replies.get = closed
  await assert.rejects(checkClosure(usdc as Entry), /current Testnet/)
  assert.ok(calls.every((name) => name === 'get_quote' || name === 'get'))
})

test('held, stale and archived Testnet state cannot confirm a saved closed order', async (t) => {
  const live = structuredClone(usdc) as Entry
  live.order!.lines[0].status = 0
  const { calls, replies } = offline(t, live)
  await assert.rejects(checkClosure(usdc as Entry), /differs/)
  replies.get = { ...closed, latestLedger: ledger - 1 }
  await assert.rejects(checkClosure(usdc as Entry), /ledger/)
  replies.get_quote = { ...closed, restorePreamble: {} }
  replies.get = closed
  await assert.rejects(checkClosure(usdc as Entry), /restore/)
  assert.ok(calls.every((name) => name === 'get_quote' || name === 'get'))
})

test('one offline, successful, restored, stale or ambiguous probe invalidates the whole check', async (t) => {
  const { replies } = offline(t)
  const success = { latestLedger: ledger + 2, transactionData: {}, result: { retval: xdr.ScVal.scvVoid() } }
  for (const bad of [
    new Error(closed.error),
    success,
    { ...success, restorePreamble: { transactionData: {} } },
    { ...closed, restorePreamble: {} },
    { ...closed, ...success },
    { ...closed, latestLedger: ledger },
    { ...closed, latestLedger: NaN },
    { ...closed, error: 'unavailable' },
    { ...closed, error: 'HostError: Error(Contract, #120)' },
    { ...closed, error: 'Error(Contract, #14)\n' + closed.error },
  ]) {
    replies.refund1 = bad
    await assert.rejects(checkClosure(usdc as Entry), /RPC unavailable|restore|refund on item 2|ledger/)
  }
})
