import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  SorobanDataBuilder,
  StrKey,
  Transaction,
  TransactionBuilder,
  encodeMuxedContractAddress,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { approve, readPool, release, reserve } from '../src/joint/client.ts'
import { temporary, type Signer } from '../src/offers/accounts.ts'

const store = temporary()
const desk = temporary()
const creator = temporary().address
const visitor = temporary()
const contract = StrKey.encodeContract(crypto.getRandomValues(new Uint8Array(32)))
const id = '18446744073709551615'
const muxed = encodeMuxedContractAddress(contract, id)
const usdc = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
const xlm = Asset.native().contractId(Networks.TESTNET)
const opened = 1_800_000_000
const fees = ['10000000', '12000000', '14000000', '16000000', '18000000', '20000000']
const windows = [300, 300, 300, 300, 300, 45]
const { scvU32, scvU64, scvVec, scvVoid, scvSymbol, scvMap } = xdr.ScVal
const address = (s: string) => new Address(s).toScVal()
const i128 = (value: string) => nativeToScVal(value, { type: 'i128' })
const u64 = (n: number | string) => scvU64(BigInt(n))
const fund = () => reserve(store, contract, id, desk.address, creator, fees, windows)

function pool(changes: Record<string, xdr.ScVal> = {}) {
  const fields = {
    store: address(store.address),
    desk: address(desk.address),
    creator: address(creator),
    fees: scvVec(fees.map(i128)),
    opened: u64(opened),
    cutoffs: scvVec(windows.map((w) => u64(opened + w))),
    store_ok: scvU32(63),
    desk_ok: scvU32(31),
    voided: scvU32(31),
    paid: scvU32(32),
    ...changes,
  }
  return scvMap(
    Object.entries(fields)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, val]) => new xdr.ScMapEntry({ key: scvSymbol(name), val })),
  )
}

function call(tx: Transaction) {
  assert.equal(tx.operations.length, 1)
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

const payment = [address(store.address), address(contract), i128('90000000')]
function transfer(args = payment, token = usdc, functionName = 'transfer') {
  return invocation(
    new xdr.InvokeContractArgs({
      contractAddress: new Address(token).toScAddress(),
      functionName,
      args,
    }),
  )
}

function auth(
  fn: xdr.InvokeContractArgs,
  children: xdr.SorobanAuthorizedInvocation[] = [],
  credentials: xdr.SorobanCredentials = xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
) {
  return new xdr.SorobanAuthorizationEntry({ credentials, rootInvocation: invocation(fn, children) })
}

function simulation(retval: xdr.ScVal = scvVoid(), entries: xdr.SorobanAuthorizationEntry[] = []) {
  return {
    _parsed: true,
    latestLedger: 6,
    minResourceFee: '500',
    transactionData: new SorobanDataBuilder().setResourceFee(500),
    result: {
      auth: entries.map((e) => xdr.SorobanAuthorizationEntry.fromXdr(e.toXdr())),
      retval: xdr.ScVal.fromXdr(retval.toXdr()),
    },
  }
}

function instance(token = usdc, target = contract) {
  const data = new xdr.ContractDataEntry({
    ext: xdr.ExtensionPoint.v0(),
    contract: new Address(target).toScAddress(),
    key: xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: xdr.ContractDataDurability.persistent,
    val: xdr.ScVal.scvContractInstance(
      new xdr.ScContractInstance({
        executable: xdr.ContractExecutable.contractExecutableWasm('a'.repeat(64)),
        storage: [new xdr.ScMapEntry({ key: scvSymbol('token'), val: address(token) })],
      }),
    ),
  })
  return {
    key: new Contract(contract).getFootprint(),
    val: xdr.LedgerEntryData.contractData(data),
    liveUntilLedgerSeq: 50,
  }
}

function offline(t: TestContext) {
  const load = t.mock.method(
    Server.prototype,
    'getAccount',
    async (source: string) => new Account(source, '9007199254740993'),
  )
  const state = { latestLedger: 6, entries: [instance()] }
  const lookup = t.mock.method(Server.prototype, 'getLedgerEntries', async () => state)
  const simulate = t.mock.method(
    Server.prototype,
    'simulateTransaction',
    async (tx: Transaction): Promise<unknown> => {
      const fn = call(tx)
      switch (fn.functionName.toString()) {
        case 'get':
          return simulation(pool())
        case 'reserve':
          return simulation(scvVoid(), [auth(fn, [transfer()])])
        case 'approve':
          return simulation(scvVoid(), [auth(fn)])
        case 'release':
          return simulation()
        default:
          throw new Error('Unexpected invocation')
      }
    },
  )
  const send = t.mock.method(
    Server.prototype,
    'sendTransaction',
    async (tx: Transaction): Promise<unknown> => ({
      status: 'PENDING',
      hash: new xdr.Hash(tx.hash()).toString(),
    }),
  )
  const last = () => {
    const tx = send.mock.calls.at(-1)?.arguments[0]
    assert.ok(tx instanceof Transaction)
    return tx
  }
  const confirm = (txHash: string) => ({
    status: 'SUCCESS',
    txHash,
    envelopeXdr: last().toEnvelope(),
    ledger: 6 + send.mock.callCount(),
    createdAt: String(opened + ([0, 5, 10, 45][send.mock.callCount() - 1] ?? 0)),
  })
  const poll = t.mock.method(Server.prototype, 'getTransaction', async (hash: string): Promise<unknown> =>
    confirm(hash),
  )
  return { load, lookup, state, simulate, send, poll, last, confirm }
}

test('one ordinary USDC transfer, two independent approvals, permissionless release and an unsigned get', async (t) => {
  const { load, lookup, simulate, send, poll } = offline(t)
  const steps = [
    await fund(),
    await approve(store, contract, id, 63),
    await approve(desk, contract, id, 31),
    await release(visitor, contract, id, 32),
  ]
  const calls = [
    [
      u64(id),
      address(store.address),
      address(desk.address),
      address(creator),
      scvVec(fees.map(i128)),
      scvVec(windows.map(scvU32)),
    ],
    [u64(id), address(store.address), scvU32(63)],
    [u64(id), address(desk.address), scvU32(31)],
    [u64(id), scvU32(32)],
    [u64(id)],
  ]
  const sources = [store.address, store.address, desk.address, visitor.address]
  const methods = ['reserve', 'approve', 'approve', 'release', 'get']
  assert.deepEqual(await readPool(contract, id), {
    store: store.address,
    desk: desk.address,
    creator,
    fees,
    opened,
    cutoffs: windows.map((w) => opened + w),
    store_ok: 63,
    desk_ok: 31,
    voided: 31,
    paid: 32,
  })
  assert.equal(simulate.mock.callCount(), 5)
  assert.equal(send.mock.callCount(), 4)
  assert.equal(load.mock.callCount(), 4)
  assert.equal(poll.mock.callCount(), 4)
  for (const [i, request] of simulate.mock.calls.entries()) {
    const [raw] = request.arguments
    assert.ok(raw instanceof Transaction)
    assert.equal(raw.networkPassphrase, Networks.TESTNET)
    assert.equal(raw.signatures.length, 0)
    const fn = call(raw)
    assert.equal(Address.fromScAddress(fn.contractAddress).toString(), contract)
    assert.equal(fn.functionName.toString(), methods[i])
    assert.deepEqual(fn.args, calls[i])
    assert.deepEqual(lookup.mock.calls[i].arguments, [new Contract(contract).getFootprint()])
    if (i === 4) continue
    const [tx] = send.mock.calls[i].arguments
    assert.ok(tx instanceof Transaction)
    assert.equal(raw.source, sources[i])
    assert.equal(tx.source, sources[i])
    assert.equal(tx.networkPassphrase, Networks.TESTNET)
    assert.equal(tx.sequence, '9007199254740994')
    assert.equal(tx.fee, '10500')
    assert.ok(fn.equals(call(tx)))
    const [op] = tx.operations
    assert.ok(op.type === 'invokeHostFunction')
    assert.deepEqual(op.auth, i === 3 ? [] : [auth(fn, i === 0 ? [transfer()] : [])])
    assert.ok(Keypair.fromPublicKey(tx.source).verify(tx.hash(), tx.signatures[0].signature.toBytes()))
    const hash = Buffer.from(tx.hash()).toString('hex')
    assert.deepEqual(poll.mock.calls[i].arguments, [hash])
    assert.deepEqual(steps[i], {
      hash,
      source: sources[i],
      ledger: 7 + i,
      at: opened + [0, 5, 10, 45][i],
      kind: methods[i],
      mask: [0, 63, 31, 32][i],
    })
  }
})

test('one and sixteen lines, full fee limit, unsorted windows and high bits survive the wire', async (t) => {
  const { simulate, last } = offline(t)
  for (const n of [1, 16]) {
    const big = '10000000000000'
    const charges = Array<string>(n).fill('1')
    charges[0] = (BigInt(big) - BigInt(n - 1)).toString()
    const spans = charges.map((_, i) => (i % 2 ? 1 : 7_776_000))
    const paid = 1 << (n - 1)
    const all = 2 ** n - 1
    const since = 2 ** 33
    const cutoffs = spans.map((w) => since + w)
    simulate.mock.mockImplementationOnce(async (tx: Transaction) =>
      simulation(scvVoid(), [
        auth(call(tx), [transfer([address(store.address), address(contract), i128(big)])]),
      ]),
    )
    await reserve(store, contract, '1', desk.address, creator, charges, spans)
    assert.deepEqual(call(last()).args.slice(-2), [scvVec(charges.map(i128)), scvVec(spans.map(scvU32))])
    assert.equal((await approve(desk, contract, '1', all)).mask, all)
    assert.equal((await release(desk, contract, '1', paid)).mask, paid)
    simulate.mock.mockImplementationOnce(async () =>
      simulation(
        pool({
          fees: scvVec(charges.map(i128)),
          cutoffs: scvVec(cutoffs.map(u64)),
          opened: u64(since),
          store_ok: scvU32(0),
          desk_ok: scvU32(all),
          voided: scvU32(0),
          paid: scvU32(paid),
        }),
      ),
    )
    assert.deepEqual(await readPool(contract, '1'), {
      store: store.address,
      desk: desk.address,
      creator,
      fees: charges,
      cutoffs,
      opened: since,
      store_ok: 0,
      desk_ok: all,
      voided: 0,
      paid,
    })
  }
})

test('invalid accounts, IDs, fees, windows and masks fail before any RPC', async (t) => {
  const { load, simulate, lookup } = offline(t)
  for (const bad of ['0', '01', '-1', '18446744073709551616', '1.0']) {
    await assert.rejects(readPool(contract, bad), /u64/)
    await assert.rejects(approve(store, contract, bad, 1), /u64/)
  }
  for (const bad of [store.address, muxed, 'bad']) await assert.rejects(readPool(bad, id), /contract/)
  for (const [by, to] of [
    [store.address, creator],
    [creator, creator],
    [desk.address, store.address],
    [contract, creator],
    [desk.address, muxed],
  ]) {
    await assert.rejects(reserve(store, contract, id, by, to, fees, windows), /distinct classic/)
  }
  await assert.rejects(approve({ ...store, address: contract }, contract, id, 1), /signer/)
  for (const bad of ['0', '01', '-1', '1e1', '1.00', ' 1', '10000000000001', 1 as unknown as string]) {
    await assert.rejects(reserve(store, contract, id, desk.address, creator, [bad], [1]), /fee/)
  }
  const invalid: [string[], number[]][] = [
    [[], []],
    [fees, [1]],
    [
      ['10000000000000', '1'],
      [1, 1],
    ],
    [Array(17).fill('1'), Array(17).fill(1)],
    [new Array(1), [1]],
    [['1'], new Array(1)],
  ]
  for (const [bad, spans] of invalid)
    await assert.rejects(reserve(store, contract, id, desk.address, creator, bad, spans))
  for (const w of [0, -1, 1.5, 7_776_001, NaN])
    await assert.rejects(reserve(store, contract, id, desk.address, creator, ['1'], [w]), /window/)
  for (const mask of [0, -1, 0x10000, 2 ** 32 + 1, NaN, 1.5]) {
    await assert.rejects(approve(store, contract, id, mask), /mask/)
    await assert.rejects(release(visitor, contract, id, mask), /mask/)
  }
  assert.equal(load.mock.callCount(), 0)
  assert.equal(simulate.mock.callCount(), 0)
  assert.equal(lookup.mock.callCount(), 0)
})

test('get rejects malformed maps, unsafe times, invalid fees, parties and impossible closed or vote bits', async (t) => {
  const { simulate } = offline(t)
  const fields = pool().map!
  const bad: xdr.ScVal[] = [
    scvVoid(),
    scvMap(null),
    scvMap([...fields].reverse()),
    scvMap([...fields.slice(0, -1), fields[0]]),
    pool({ extra: scvU32(0) }),
    pool({ desk: address(store.address) }),
    pool({ creator: address(contract) }),
    pool({ store: address(muxed) }),
    pool({ fees: scvVec(null) }),
    pool({ fees: scvVec([]) }),
    pool({ fees: scvVec([i128('1')]) }),
    pool({ fees: scvVec(fees.map(u64)) }),
    pool({ fees: scvVec(fees.map(() => i128('-1'))) }),
    pool({ fees: scvVec(fees.map(() => i128('10000000000000'))) }),
    pool({ opened: scvU32(opened) }),
    pool({ opened: u64(2 ** 53) }),
    pool({ cutoffs: scvVec(windows.map(() => u64(opened))) }),
    pool({ cutoffs: scvVec(windows.map(() => u64(opened + 7_776_001))) }),
    pool({ cutoffs: scvVec(windows.map(() => u64(2 ** 53))) }),
    pool({ voided: u64(31) }),
    pool({ voided: scvU32(15) }),
    pool({ store_ok: scvU32(127) }),
    pool({ desk_ok: scvU32(0) }),
    pool({ paid: scvU32(33) }),
    pool({ paid: scvU32(64) }),
  ]
  for (const value of bad) {
    simulate.mock.mockImplementationOnce(async () => simulation(value))
    await assert.rejects(readPool(contract, id))
  }
})

test('the instance must belong to this contract and pin Testnet USDC even on reads or releases', async (t) => {
  const { state, send } = offline(t)
  const sign = t.mock.method(store, 'sign')
  state.entries = [instance(xlm)]
  await assert.rejects(fund(), /USDC/)
  await assert.rejects(readPool(contract, id), /USDC/)
  await assert.rejects(approve(store, contract, id, 1), /USDC/)
  await assert.rejects(release(store, contract, id, 1), /USDC/)
  state.entries = [instance(usdc, xlm)]
  await assert.rejects(fund(), /instance/)
  state.entries = [{ ...instance(), liveUntilLedgerSeq: 5 }]
  await assert.rejects(fund(), /archived/)
  assert.equal(sign.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('reserve refuses any payment other than one exact USDC transfer from store to ordinary escrow', async (t) => {
  const { simulate, send } = offline(t)
  const sign = t.mock.method(store, 'sign')
  const [from, to, total] = payment
  const nested = new xdr.SorobanAuthorizedInvocation({
    function: transfer().function,
    subInvocations: [transfer()],
  })
  for (const children of [
    [],
    [transfer(), transfer()],
    [nested],
    [transfer(payment, xlm)],
    [transfer(payment, usdc, 'burn')],
    [transfer([address(desk.address), to, total])],
    [transfer([from, address(muxed), total])],
    [transfer([from, address(usdc), total])],
    [transfer([from, to, i128('90000001')])],
    [transfer([from, to, i128('89999999')])],
    [transfer([from, to, u64('90000000')])],
    [transfer([...payment, total])],
  ]) {
    simulate.mock.mockImplementationOnce(async (tx: Transaction) =>
      simulation(scvVoid(), [auth(call(tx), children)]),
    )
    await assert.rejects(fund(), /reserve authorization/)
  }
  assert.equal(sign.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('require the exact signer root, no nested approvals and no authorization at all for release or get', async (t) => {
  const { simulate, send } = offline(t)
  const sign = t.mock.method(store, 'sign')
  const vote = () => approve(store, contract, id, 1)
  const credentials = xdr.SorobanCredentials.sorobanCredentialsAddress(
    new xdr.SorobanAddressCredentials({
      address: new Address(desk.address).toScAddress(),
      nonce: 1n,
      signatureExpirationLedger: 10,
      signature: scvVoid(),
    }),
  )
  const changed = new xdr.InvokeContractArgs({
    contractAddress: new Address(contract).toScAddress(),
    functionName: 'approve',
    args: [u64(id), address(store.address), scvU32(2)],
  })
  for (const make of [
    () => [],
    () => [auth(changed)],
    (fn: xdr.InvokeContractArgs) => [auth(fn, [], credentials)],
    (fn: xdr.InvokeContractArgs) => [auth(fn), auth(fn)],
    (fn: xdr.InvokeContractArgs) => [auth(fn, [transfer()])],
  ]) {
    simulate.mock.mockImplementationOnce(async (tx: Transaction) => simulation(scvVoid(), make(call(tx))))
    await assert.rejects(vote(), /approve authorization/)
  }
  simulate.mock.mockImplementationOnce(async () => simulation(scvVoid(), [auth(changed)]))
  await assert.rejects(release(store, contract, id, 1), /release authorization/)
  simulate.mock.mockImplementationOnce(async (tx: Transaction) => {
    call(tx).args[1] = scvU32(2)
    return simulation()
  })
  await assert.rejects(release(store, contract, id, 1), /arguments/)
  simulate.mock.mockImplementationOnce(async () => simulation(pool(), [auth(changed)]))
  await assert.rejects(readPool(contract, id), /authorization/)
  assert.equal(sign.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('simulation errors, restore and nonvoid results stop before signing', async (t) => {
  const { simulate, send } = offline(t)
  const sign = t.mock.method(store, 'sign')
  simulate.mock.mockImplementationOnce(async () => ({ error: 'HostError: Error(Contract, #12)' }))
  await assert.rejects(approve(store, contract, id, 2), /#12.*closed/)
  simulate.mock.mockImplementationOnce(async () => ({ error: 'HostError: Error(Contract, #13)' }))
  await assert.rejects(approve(store, contract, id, 3), /#13.*strictly before/)
  simulate.mock.mockImplementationOnce(async () => ({ error: 'Error(Contract, #14)' }))
  await assert.rejects(release(store, contract, id, 4), /#14.*at or after/)
  simulate.mock.mockImplementationOnce(async () => ({ ...simulation(), restorePreamble: simulation() }))
  await assert.rejects(release(store, contract, id, 4), /restore/)
  simulate.mock.mockImplementationOnce(async () => ({ ...simulation(), latestLedger: 51 }))
  await assert.rejects(release(store, contract, id, 4), /ledger/)
  simulate.mock.mockImplementationOnce(async () => simulation(scvU32(1)))
  await assert.rejects(release(store, contract, id, 4), /result/)
  assert.equal(sign.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('the account, Testnet envelope and source signature must all match', async (t) => {
  const { load, simulate, send } = offline(t)
  load.mock.mockImplementationOnce(async () => new Account(visitor.address, '123'))
  await assert.rejects(fund(), /source/)
  assert.equal(simulate.mock.callCount(), 0)
  const vote = (sign: Signer['sign']) => approve({ address: store.address, sign }, contract, id, 1)
  await assert.rejects(
    vote(async (tx) => new Transaction(tx.toXdr(), 'wrong network')),
    /changed/,
  )
  await assert.rejects(
    vote(async (tx) => store.sign(TransactionBuilder.cloneFrom(tx, { fee: '20000' }).build())),
    /changed/,
  )
  await assert.rejects(
    vote(async (tx) => {
      const changed = TransactionBuilder.cloneFrom(tx)
        .clearOperations()
        .addOperation(new Contract(contract).call('approve', u64(id), address(store.address), scvU32(2)))
        .build()
      return store.sign(changed)
    }),
    /changed/,
  )
  await assert.rejects(
    vote(async (tx) => tx),
    /signature/,
  )
  await assert.rejects(
    vote(async (tx) => {
      tx.sign(Keypair.random())
      return tx
    }),
    /signature/,
  )
  assert.equal(send.mock.callCount(), 0)
})

test('a lost POST is resolved by local hash with no resubmission', async (t) => {
  const { send, poll, last } = offline(t)
  send.mock.mockImplementationOnce(async () => {
    throw new Error('connection reset')
  })
  const step = await fund()
  const hash = Buffer.from(last().hash()).toString('hex')
  assert.equal(step.hash, hash)
  assert.deepEqual(poll.mock.calls[0].arguments, [hash])
  assert.equal(send.mock.callCount(), 1)
  send.mock.mockImplementationOnce(async () => ({ status: 'DUPLICATE', hash: 'a'.repeat(64) }))
  const vote = await approve(store, contract, id, 1)
  assert.equal(vote.hash, Buffer.from(last().hash()).toString('hex'))
  assert.equal(send.mock.callCount(), 2)
})

test('rejection, failure, expiry and mismatched ledger responses never produce a step', async (t) => {
  const { send, poll, last, confirm } = offline(t)
  for (const status of ['TRY_AGAIN_LATER', 'ERROR']) {
    send.mock.mockImplementationOnce(async () => ({ status }))
    await assert.rejects(fund(), new RegExp(status))
  }
  assert.equal(poll.mock.callCount(), 0)
  poll.mock.mockImplementationOnce(async () => ({ status: 'FAILED', ledger: 10 }))
  await assert.rejects(fund(), /failed.*ledger 10/)
  const other = last().toEnvelope()
  poll.mock.mockImplementationOnce(async () => ({
    status: 'NOT_FOUND',
    latestLedgerCloseTime: Number(last().timeBounds!.maxTime) + 1,
  }))
  await assert.rejects(fund(), /expired/)
  for (const bad of [
    { txHash: '0'.repeat(64) },
    { envelopeXdr: other },
    { ledger: 0 },
    { ledger: 2 ** 32 },
    { returnValue: scvU32(1) },
    { createdAt: [opened] },
    { createdAt: '1e3' },
    { createdAt: 2 ** 53 },
  ]) {
    poll.mock.mockImplementationOnce(async (hash: string) => ({ ...confirm(hash), ...bad }))
    await assert.rejects(approve(store, contract, id, 1), /Invalid Testnet confirmation/)
  }
})

test('a stalled simulation cannot sign, a stalled submission only polls and reports its pending hash', async (t) => {
  const { simulate, send, poll, last } = offline(t)
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: opened * 1000 })
  const stall = () => new Promise<never>(() => {})
  simulate.mock.mockImplementationOnce(stall)
  const stopped = assert.rejects(fund(), /could not simulate/)
  await setImmediate()
  t.mock.timers.tick(12000)
  await stopped
  assert.equal(send.mock.callCount(), 0)
  send.mock.mockImplementationOnce(stall)
  poll.mock.mockImplementation(stall)
  const pending = assert.rejects(fund(), (err: Error) =>
    err.message.includes('pending for ' + Buffer.from(last().hash()).toString('hex')),
  )
  await setImmediate()
  t.mock.timers.tick(12000)
  await setImmediate()
  assert.equal(poll.mock.callCount(), 1)
  t.mock.timers.tick(35000)
  await pending
  assert.equal(send.mock.callCount(), 1)
})
