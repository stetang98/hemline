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
import { nominate, probeDesk, probeDuplicate, readMandate, reserve } from '../src/joint/client.ts'
import type { Mandate } from '../src/joint/types.ts'
import { temporary } from '../src/offers/accounts.ts'

const creator = temporary()
const store = temporary()
const desk = temporary().address
const substitute = temporary().address
const contract = StrKey.encodeContract(crypto.getRandomValues(new Uint8Array(32)))
const usdc = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
const id = '18446744073709551615'
const fees = ['9999999999999', '1']
const windows = [7_776_000, 1]
const at = 1_700_000_000
const m: Mandate = { creator: creator.address, store: store.address, desk, fees, windows, expires: at + 3600 }
const { scvU32, scvU64, scvSymbol, scvVec, scvMap, scvVoid } = xdr.ScVal
const address = (s: string) => new Address(s).toScVal()
const amount = (v: string) => nativeToScVal(v, { type: 'i128' })
const key = scvU64(BigInt(id))
const lines = [scvVec(fees.map(amount)), scvVec(windows.map(scvU32))]
const nomination = [key, address(m.creator), address(m.store), address(desk), ...lines]
const reservation = (by: string) => [key, address(m.store), address(by), address(m.creator), ...lines]
const issue = () => nominate(creator, contract, id, m.store, desk, fees, windows)
const fund = () => reserve(store, contract, id, desk, m.creator, fees, windows)
const probe = () => probeDesk(contract, id, m, substitute)
const mismatch = { latestLedger: 101, error: 'HostError: Error(Contract, #17)' }

function mandate(changes: Record<string, xdr.ScVal> = {}) {
  const fields = {
    creator: address(m.creator),
    desk: address(desk),
    expires: scvU64(BigInt(m.expires)),
    fees: lines[0],
    store: address(m.store),
    windows: lines[1],
    ...changes,
  }
  return scvMap(
    Object.entries(fields).map(([name, val]) => new xdr.ScMapEntry({ key: scvSymbol(name), val })),
  )
}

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

function auth(rootInvocation: xdr.SorobanAuthorizedInvocation) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation,
  })
}

const nominationAuth = auth(invocation(contract, 'nominate', nomination))
const transfer = invocation(usdc, 'transfer', [address(m.store), address(contract), amount('10000000000000')])
const reserveAuth = auth(invocation(contract, 'reserve', reservation(desk), [transfer]))

function success(retval: xdr.ScVal, auth: xdr.SorobanAuthorizationEntry[] = []) {
  return {
    _parsed: true,
    latestLedger: 101,
    transactionData: new SorobanDataBuilder().setResourceFee(500),
    minResourceFee: '500',
    result: { retval, auth },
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
  const entry = { key: footprint, val: instance, liveUntilLedgerSeq: 120 }
  const lookup = t.mock.method(Server.prototype, 'getLedgerEntries', async () => ({
    latestLedger: 100,
    entries: [entry],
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
  const submitted = () => {
    const tx = send.mock.calls.at(-1)?.arguments[0]
    assert.ok(tx instanceof Transaction)
    return tx
  }
  t.mock.method(Server.prototype, 'getTransaction', async (txHash: string) => ({
    status: 'SUCCESS',
    txHash,
    ledger: 102,
    createdAt: at,
    envelopeXdr: submitted().toEnvelope(),
  }))
  const sign = t.mock.method(creator, 'sign')
  const pay = t.mock.method(store, 'sign')
  return { lookup, load, simulate, send, submitted, sign, pay, storage }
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

test('only the creator nominates, only the store funds, and the mandate remains publicly readable', async (t) => {
  const { simulate, load, send, sign, pay, submitted } = offline(t)
  simulate.mock.mockImplementationOnce(async () => success(scvVoid(), [nominationAuth]))
  const step = await issue()
  checkCall(simulate.mock.calls[0].arguments[0], m.creator, 'nominate', nomination)
  checkCall(submitted(), m.creator, 'nominate', nomination, [nominationAuth])
  assert.deepEqual(step, {
    kind: 'nominate',
    source: m.creator,
    mask: 0,
    hash: new xdr.Hash(submitted().hash()).toString(),
    ledger: 102,
    at,
  })
  assert.equal(pay.mock.callCount(), 0)
  simulate.mock.mockImplementationOnce(async () => success(scvVoid(), [reserveAuth]))
  await fund()
  checkCall(submitted(), m.store, 'reserve', reservation(desk), [reserveAuth])
  simulate.mock.mockImplementationOnce(async () => success(mandate()))
  const read = await readMandate(contract, id)
  assert.deepEqual(read, m)
  checkCall(
    simulate.mock.calls[2].arguments[0],
    StrKey.encodeEd25519PublicKey(new Uint8Array(32)),
    'get_mandate',
    [key],
  )
  assert.deepEqual(await probeDesk(contract, id, read, substitute), { ledger: 101, code: 17 })
  checkCall(simulate.mock.calls[3].arguments[0], m.store, 'reserve', reservation(substitute))
  assert.equal(sign.mock.callCount(), 1)
  assert.equal(pay.mock.callCount(), 1)
  assert.equal(load.mock.callCount(), 2)
  assert.equal(send.mock.callCount(), 2)
})

test('nomination rejects changed arguments, missing or extra authority, transfers and nonvoid results before signing', async (t) => {
  const { simulate, sign, send } = offline(t)
  const changed = nomination.with(3, address(substitute))
  for (const entries of [
    [],
    [nominationAuth, nominationAuth],
    [auth(invocation(contract, 'nominate', changed))],
    [auth(invocation(contract, 'nominate', nomination, [transfer]))],
    [reserveAuth],
  ]) {
    simulate.mock.mockImplementationOnce(async () => success(scvVoid(), entries))
    await assert.rejects(issue(), /nominate authorization/)
  }
  simulate.mock.mockImplementationOnce(async () => success(scvU32(1), [nominationAuth]))
  await assert.rejects(issue(), /result/)
  assert.equal(sign.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('get_mandate requires an exact public struct with canonical parties, amounts, windows and expiry', async (t) => {
  const { simulate, send } = offline(t)
  const fields = mandate().map!
  for (const bad of [
    scvVoid(),
    scvMap([...fields].reverse()),
    scvMap([...fields.slice(0, -1), fields[0]]),
    mandate({ extra: scvU32(0) }),
    mandate({ creator: address(contract) }),
    mandate({ desk: address(m.store) }),
    mandate({ fees: scvVec([scvU64(1n), scvU64(2n)]) }),
    mandate({ fees: scvVec([amount('0'), amount('1')]) }),
    mandate({ fees: scvVec([amount('10000000000000'), amount('1')]) }),
    mandate({ windows: scvVec([scvU64(1n), scvU64(2n)]) }),
    mandate({ windows: scvVec([scvU32(1)]) }),
    mandate({ windows: scvVec([scvU32(0), scvU32(7_776_001)]) }),
    mandate({ expires: scvU32(at) }),
    mandate({ expires: scvU64(0n) }),
    mandate({ expires: scvU64(2n ** 53n) }),
  ]) {
    simulate.mock.mockImplementationOnce(async () => success(bad))
    await assert.rejects(readMandate(contract, id))
  }
  simulate.mock.mockImplementationOnce(async () => success(mandate(), [nominationAuth]))
  await assert.rejects(readMandate(contract, id), /authorization/)
  assert.equal(send.mock.callCount(), 0)
})

test('only an unambiguous contract error 17 on a live ledger confirms an unsigned replacement desk probe', async (t) => {
  const { simulate, load, send } = offline(t)
  simulate.mock.mockImplementationOnce(async () => ({ error: 'Error(Contract, #17)', latestLedger: 120 }))
  assert.deepEqual(await probe(), { ledger: 120, code: 17 })
  for (const bad of [
    success(scvVoid(), [reserveAuth]),
    { ...mismatch, transactionData: {} },
    { ...mismatch, result: {} },
    { ...mismatch, restorePreamble: {} },
    { error: mismatch.error },
    ...[0, NaN, 99, 100.5, 121].map((latestLedger) => ({ ...mismatch, latestLedger })),
    ...[
      '#17',
      'Error(Auth, #17)',
      'Error(Contract, #170)',
      'Error(Contract, #4)\n' + mismatch.error,
      'Error(Contract, #16)',
      'Error(Contract, #4)',
      'Error(Contract, #18)',
    ].map((error) => ({ ...mismatch, error })),
  ]) {
    simulate.mock.mockImplementationOnce(async () => bad)
    await assert.rejects(probe())
  }
  simulate.mock.mockImplementationOnce(async () => {
    throw Error(mismatch.error)
  })
  await assert.rejects(probe(), /could not simulate/)
  assert.equal(load.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('invalid parties and terms fail locally, and all three mandate operations require Testnet USDC', async (t) => {
  const { lookup, load, simulate, storage, send, sign } = offline(t)
  for (const other of [desk, m.store, m.creator, contract, 'bad'])
    await assert.rejects(probeDesk(contract, id, m, other))
  await assert.rejects(readMandate(contract, '0'), /u64/)
  for (const changes of [{ store: desk }, { desk: contract }, { fees: ['0', '1'] }, { windows: [0, 1] }]) {
    const bad = { ...m, ...changes }
    await assert.rejects(nominate(creator, contract, id, bad.store, bad.desk, bad.fees, bad.windows))
    await assert.rejects(probeDesk(contract, id, bad, substitute))
  }
  assert.equal(load.mock.callCount(), 0)
  assert.equal(lookup.mock.callCount(), 0)
  assert.equal(simulate.mock.callCount(), 0)
  storage[0] = new xdr.ScMapEntry({ key: scvSymbol('token'), val: address(contract) })
  await assert.rejects(issue(), /USDC/)
  await assert.rejects(readMandate(contract, id), /USDC/)
  await assert.rejects(probe(), /USDC/)
  assert.equal(sign.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('missing, mismatched, used or expired mandate errors never reach the store signer', async (t) => {
  const { simulate, pay, send } = offline(t)
  for (const code of [16, 17, 4, 18]) {
    simulate.mock.mockImplementationOnce(async () => ({ error: 'Error(Contract, #' + code + ')' }))
    await assert.rejects(fund(), new RegExp('#' + code))
  }
  assert.equal(pay.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('an identical funded reserve reports only duplicate #4 and never passes for mismatch #17', async (t) => {
  const { simulate, send, sign, pay } = offline(t)
  simulate.mock.mockImplementationOnce(async () => ({
    latestLedger: 101,
    error: 'HostError: Error(Contract, #4)',
  }))
  assert.deepEqual(await probeDuplicate(contract, id, m), { ledger: 101, code: 4 })
  checkCall(simulate.mock.calls[0].arguments[0], m.store, 'reserve', reservation(m.desk))
  await assert.rejects(probeDuplicate(contract, id, m))
  assert.equal(send.mock.callCount() + sign.mock.callCount() + pay.mock.callCount(), 0)
})
