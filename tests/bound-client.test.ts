import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import {
  Account,
  Address,
  Contract,
  Networks,
  Operation,
  SorobanDataBuilder,
  StrKey,
  Transaction,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import {
  approve,
  nominate,
  probeDesk,
  probeManifest,
  readMandate,
  readPool,
  release,
  reserve,
} from '../src/joint/client.ts'
import { temporary } from '../src/offers/accounts.ts'

const creator = temporary()
const store = temporary()
const desk = temporary()
const contract = StrKey.encodeContract(crypto.getRandomValues(new Uint8Array(32)))
const usdc = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
const id = '18446744073709551615'
const manifest = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1eff'
const changed = manifest.slice(0, -1) + 'e'
const fees = ['10000001', '2']
const windows = [300, 45]
const opened = 1_800_000_000
const parties = { creator: creator.address, store: store.address, desk: desk.address }
const mandate = { ...parties, fees, windows, expires: opened + 3600, manifest }
const { scvBytes, scvMap, scvSymbol, scvU32, scvU64, scvVec, scvVoid } = xdr.ScVal
const address = (s: string) => new Address(s).toScVal()
const amount = (s: string) => nativeToScVal(s, { type: 'i128' })
const digest = (s: string) => scvBytes(Buffer.from(s, 'hex'))
const key = scvU64(BigInt(id))
const lines = [scvVec(fees.map(amount)), scvVec(windows.map(scvU32))]
const nomination = [key, address(creator.address), address(store.address), address(desk.address), ...lines]
const reservation = [key, address(store.address), address(desk.address), address(creator.address), ...lines]
const approval = [key, address(desk.address), scvU32(1)]
const issue = (hash: string) =>
  nominate(creator, contract, id, store.address, desk.address, fees, windows, hash)
const fund = (hash: string) =>
  reserve(store, contract, id, desk.address, creator.address, fees, windows, hash)
const vote = (hash: string) => approve(desk, contract, id, 1, hash)
const probe = (mode: 'reserve' | 'approve' | 'control') => probeManifest(contract, id, mandate, changed, mode)
const mismatch = { latestLedger: 101, error: 'HostError: Error(Contract, #19)' }

function invocation(
  target: string,
  functionName: string,
  args: xdr.ScVal[],
  subInvocations: xdr.SorobanAuthorizedInvocation[] = [],
) {
  const call = new xdr.InvokeContractArgs({
    contractAddress: new Address(target).toScAddress(),
    functionName,
    args,
  })
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations,
  })
}

function authorization(method: string, args: xdr.ScVal[]) {
  const transfer = invocation(usdc, 'transfer', [
    address(store.address),
    address(contract),
    amount('10000003'),
  ])
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: invocation(contract, method, args, method === 'reserve' ? [transfer] : []),
  })
}

function success(retval: xdr.ScVal, auth: xdr.SorobanAuthorizationEntry[] = []) {
  return {
    _parsed: true,
    latestLedger: 101,
    transactionData: new SorobanDataBuilder().setResourceFee(500),
    minResourceFee: '500',
    result: { retval: xdr.ScVal.fromXdr(retval.toXdr()), auth },
  }
}

function offline(t: TestContext) {
  const footprint = new Contract(contract).getFootprint()
  assert.equal(footprint.type, 'contractData')
  const storage = [new xdr.ScMapEntry({ key: scvSymbol('token'), val: address(usdc) })]
  const val = xdr.ScVal.scvContractInstance(
    new xdr.ScContractInstance({
      executable: xdr.ContractExecutable.contractExecutableWasm('a'.repeat(64)),
      storage,
    }),
  )
  const instance = { type: 'contractData', contractData: { ...footprint.contractData, val } }
  const lookup = t.mock.method(Server.prototype, 'getLedgerEntries', async () => ({
    latestLedger: 100,
    entries: [{ key: footprint, val: instance, liveUntilLedgerSeq: 120 }],
  }))
  const load = t.mock.method(
    Server.prototype,
    'getAccount',
    async (source: string) => new Account(source, '10'),
  )
  const simulate = t.mock.method(
    Server.prototype,
    'simulateTransaction',
    async (_tx: Transaction): Promise<unknown> => mismatch,
  )
  const send = t.mock.method(Server.prototype, 'sendTransaction', async (_tx: Transaction) => ({
    status: 'PENDING',
  }))
  function submitted() {
    const tx = send.mock.calls.at(-1)?.arguments[0]
    assert.ok(tx instanceof Transaction)
    return tx
  }
  t.mock.method(Server.prototype, 'getTransaction', async (txHash: string) => ({
    status: 'SUCCESS',
    txHash,
    ledger: 102,
    createdAt: opened,
    envelopeXdr: submitted().toEnvelope(),
  }))
  const signs = [creator, store, desk].map((signer) => t.mock.method(signer, 'sign'))
  function assertUnsigned() {
    assert.equal(load.mock.callCount(), 0)
    assert.equal(send.mock.callCount(), 0)
    for (const sign of signs) assert.equal(sign.mock.callCount(), 0)
  }
  function simulated() {
    return simulate.mock.calls.at(-1)?.arguments[0]
  }
  return { lookup, simulate, simulated, send, submitted, signs, assertUnsigned, storage }
}

function checkCall(
  tx: unknown,
  source: string,
  method: string,
  args: xdr.ScVal[],
  auth: xdr.SorobanAuthorizationEntry[] = [],
) {
  assert.ok(tx instanceof Transaction)
  assert.equal(tx.networkPassphrase, Networks.TESTNET)
  assert.equal(tx.source, source)
  assert.equal(tx.signatures.length, auth.length)
  assert.equal(tx.tx.operations.length, 1)
  assert.ok(
    tx.tx.operations[0].equals(Operation.invokeContractFunction({ contract, function: method, args, auth })),
  )
}

const actions = [
  { call: issue, source: creator.address, method: 'nominate', args: nomination },
  { call: fund, source: store.address, method: 'reserve', args: reservation },
  { call: vote, source: desk.address, method: 'approve', args: approval },
]

test('bound calls append exactly 32 bytes to the operation and signer authorization', async (t) => {
  const { simulate, simulated, submitted } = offline(t)
  for (const { call, source, method, args } of actions) {
    const expected = [...args, digest(manifest)]
    const auth = [authorization(method, expected)]
    simulate.mock.mockImplementationOnce(async () => success(scvVoid(), auth))
    assert.equal((await call(manifest)).kind, method)
    checkCall(simulated(), source, method, expected)
    checkCall(submitted(), source, method, expected, auth)
  }
  simulate.mock.mockImplementationOnce(async () => success(scvVoid()))
  await release(desk, contract, id, 2)
  checkCall(simulated(), desk.address, 'release', [key, scvU32(2)])
})

test('no signer sees a changed or omitted digest, or a manifest error', async (t) => {
  const { simulate, send, signs } = offline(t)
  for (const { call, method, args } of actions) {
    for (const wrong of [args, [...args, digest(changed)]]) {
      simulate.mock.mockImplementationOnce(async () => success(scvVoid(), [authorization(method, wrong)]))
      await assert.rejects(call(manifest), /authorization/)
    }
    await assert.rejects(call(manifest), /#19.*manifest/)
  }
  for (const sign of signs) assert.equal(sign.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('invalid digests and unchanged substitutions fail locally', async (t) => {
  const { lookup, simulate, assertUnsigned } = offline(t)
  for (const bad of [
    '',
    '0'.repeat(64),
    manifest.toUpperCase(),
    manifest.slice(1),
    manifest + '0',
    manifest + '\n',
    'g' + manifest.slice(1),
    null,
    [manifest],
  ]) {
    const hash = bad as string
    for (const { call } of actions) await assert.rejects(call(hash), /manifest/)
    await assert.rejects(probeManifest(contract, id, mandate, hash, 'reserve'), /manifest/)
    await assert.rejects(
      probeManifest(contract, id, { ...mandate, manifest: hash }, changed, 'approve'),
      /manifest/,
    )
  }
  for (const mode of ['reserve', 'approve'] as const)
    await assert.rejects(probeManifest(contract, id, mandate, manifest, mode), /different/)
  await assert.rejects(probeManifest(contract, id, mandate, changed, 'unknown' as 'control'))
  assert.equal(lookup.mock.callCount() + simulate.mock.callCount(), 0)
  assertUnsigned()
})

function struct(pool: boolean, hash?: xdr.ScVal) {
  const fields = {
    creator: address(creator.address),
    desk: address(desk.address),
    store: address(store.address),
    fees: lines[0],
    ...(hash ? { manifest: hash } : {}),
    ...(pool
      ? {
          opened: scvU64(BigInt(opened)),
          cutoffs: scvVec(windows.map((w) => scvU64(BigInt(opened + w)))),
          store_ok: scvU32(1),
          desk_ok: scvU32(1),
          voided: scvU32(1),
          paid: scvU32(2),
        }
      : { expires: scvU64(BigInt(mandate.expires)), windows: lines[1] }),
  }
  return scvMap(
    Object.entries(fields)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, val]) => new xdr.ScMapEntry({ key: scvSymbol(name), val })),
  )
}

test('bound reads keep the public ID-only request and return the exact digest with the original fields', async (t) => {
  const { simulate, simulated, assertUnsigned } = offline(t)
  const reader = StrKey.encodeEd25519PublicKey(new Uint8Array(32))
  simulate.mock.mockImplementationOnce(async () => success(struct(false, digest(manifest))))
  const m = await readMandate(contract, id, true)
  assert.deepEqual(m, mandate)
  checkCall(simulated(), reader, 'get_mandate', [key])
  simulate.mock.mockImplementationOnce(async () => success(struct(true, digest(manifest))))
  const pool = await readPool(contract, id, true)
  assert.equal(pool.manifest, m.manifest)
  assert.deepEqual(pool, {
    ...parties,
    fees,
    manifest,
    opened,
    cutoffs: windows.map((w) => opened + w),
    store_ok: 1,
    desk_ok: 1,
    voided: 1,
    paid: 2,
  })
  checkCall(simulated(), reader, 'get', [key])
  assertUnsigned()
})

test('readers reject the other ABI, malformed manifests, reordered fields and unexpected auth', async (t) => {
  const { simulate, assertUnsigned } = offline(t)
  for (const read of [readMandate, readPool]) {
    const pool = read === readPool
    const bound = struct(pool, digest(manifest))
    simulate.mock.mockImplementationOnce(async () => success(bound))
    await assert.rejects(read(contract, id))
    for (const bad of [
      struct(pool),
      struct(pool, xdr.ScVal.scvString(manifest)),
      struct(pool, scvBytes(new Uint8Array(32))),
      struct(pool, scvBytes(new Uint8Array(31).fill(1))),
      struct(pool, scvBytes(new Uint8Array(33).fill(1))),
      scvMap([...bound.map!].reverse()),
      scvMap([...bound.map!, bound.map![0]]),
    ]) {
      simulate.mock.mockImplementationOnce(async () => success(bad))
      await assert.rejects(read(contract, id, true))
    }
    simulate.mock.mockImplementationOnce(async () => success(bound, [authorization('approve', approval)]))
    await assert.rejects(read(contract, id, true), /authorization/)
  }
  assertUnsigned()
})

test('unsigned probes use the store for reserve, desk for mask 1, and original digest for controls and desk swaps', async (t) => {
  const { simulate, simulated, assertUnsigned } = offline(t)
  assert.deepEqual(await probe('reserve'), { code: 19, ledger: 101 })
  checkCall(simulated(), store.address, 'reserve', [...reservation, digest(changed)])
  simulate.mock.mockImplementationOnce(async () => ({ latestLedger: 120, error: 'Error(Contract, #19)' }))
  assert.deepEqual(await probe('approve'), { code: 19, ledger: 120 })
  checkCall(simulated(), desk.address, 'approve', [...approval, digest(changed)])
  simulate.mock.mockImplementationOnce(async () => ({ latestLedger: 100, error: 'Error(Contract, #4)' }))
  assert.deepEqual(await probe('control'), { code: 4, ledger: 100 })
  checkCall(simulated(), store.address, 'reserve', [...reservation, digest(manifest)])
  const substitute = temporary().address
  simulate.mock.mockImplementationOnce(async () => ({ latestLedger: 101, error: 'Error(Contract, #17)' }))
  assert.deepEqual(await probeDesk(contract, id, mandate, substitute), { code: 17, ledger: 101 })
  checkCall(simulated(), store.address, 'reserve', [
    ...reservation.with(2, address(substitute)),
    digest(manifest),
  ])
  assertUnsigned()
})

test('only exact error codes on a live Testnet USDC contract confirm a manifest probe', async (t) => {
  const { simulate, storage, assertUnsigned } = offline(t)
  for (const bad of [
    success(scvVoid()),
    { ...mismatch, transactionData: {} },
    { ...mismatch, result: {} },
    { ...mismatch, restorePreamble: {} },
    { error: mismatch.error },
    ...[99, 100.5, 121].map((latestLedger) => ({ ...mismatch, latestLedger })),
    ...[4, 12, 13, 16, 17, 18, 190].map((code) => ({
      latestLedger: 101,
      error: 'Error(Contract, #' + code + ')',
    })),
    { ...mismatch, error: 'Error(Auth, #19)' },
    { ...mismatch, error: mismatch.error + '\nError(Contract, #4)' },
  ]) {
    simulate.mock.mockImplementationOnce(async () => bad)
    await assert.rejects(probe('approve'))
  }
  await assert.rejects(probe('control'), /#4/)
  simulate.mock.mockImplementationOnce(async () => {
    throw Error(mismatch.error)
  })
  await assert.rejects(probe('reserve'), /could not simulate/)
  storage[0] = new xdr.ScMapEntry({ key: scvSymbol('token'), val: address(contract) })
  await assert.rejects(probe('approve'), /USDC/)
  assertUnsigned()
})
