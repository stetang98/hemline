import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import {
  Account,
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  hash,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { checkMandateArchive, verifyMandate } from '../src/joint/mandate-proof.ts'
import { scenario, verifyJoint } from '../src/joint/proof.ts'
import type { RecordJoint } from '../src/joint/types.ts'

const contract = StrKey.encodeContract(new Uint8Array(32).fill(17))
const xlm = Asset.native().contractId(Networks.TESTNET)
const [artist, shop, agency, guest] = Array.from({ length: 4 }, () => Keypair.random())
const [creator, store, desk, visitor] = [artist, shop, agency, guest].map((key) => key.publicKey())
const id = '18446744073709551615'
const opened = 1_800_000_000
const fees = ['10000000', '12000000', '14000000', '16000000', '18000000', '20000000']
const windows = [300, 300, 300, 300, 300, 45]
const { scvSymbol: sym, scvU32: u32, scvU64: u64, scvVec: vec } = xdr.ScVal
const addr = (s: string) => new Address(s).toScVal()
const money = (n: string | bigint) => nativeToScVal(BigInt(n), { type: 'i128' })
const key = u64(BigInt(id))

function event(emitter: string, topics: xdr.ScVal[], data: xdr.ScVal) {
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(),
    type: xdr.ContractEventType.contract,
    contractId: new xdr.ContractId(StrKey.decodeContract(emitter)),
    body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics, data })),
  })
}

function nominated(expires: xdr.ScVal, chosen = desk) {
  return event(
    contract,
    [sym('nominated'), key],
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: sym('creator'), val: addr(creator) }),
      new xdr.ScMapEntry({ key: sym('desk'), val: addr(chosen) }),
      new xdr.ScMapEntry({ key: sym('expires'), val: expires }),
      new xdr.ScMapEntry({ key: sym('store'), val: addr(store) }),
    ]),
  )
}

function sample(age = 5) {
  const at = opened - age
  const r = {
    id,
    pool: {
      store,
      desk,
      creator,
      opened,
      fees: fees.slice(),
      cutoffs: windows.map((w) => opened + w),
      store_ok: 63,
      desk_ok: 31,
      voided: 31,
      paid: 32,
    },
    steps: ['nominate', 'reserve', 'approve', 'approve', 'release'].map((kind, i) => ({
      kind,
      source: [creator, store, store, desk, visitor][i],
      mask: [0, 0, 63, 31, 32][i],
      at: [at, opened, opened + 5, opened + 10, opened + 45][i],
      ledger: 100 + i,
      hash: String(i).repeat(64),
    })),
  } as RecordJoint

  // Reuse only the independently tested four-call fixture. Specify the creator's entire call here.
  const joint = scenario(contract, { ...r, steps: r.steps.slice(1) })
  const args = [key, addr(creator), addr(store), addr(desk), vec(fees.map(money)), vec(windows.map(u32))]
  const invocation = new xdr.InvokeContractArgs({
    contractAddress: new Address(contract).toScAddress(),
    functionName: 'nominate',
    args,
  })
  const root = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(invocation),
    subInvocations: [],
  })
  const signers = [artist, shop, shop, agency, guest]
  const calls = [{ invocation, root, events: [nominated(u64(BigInt(at + 3600)))] }, ...joint].map(
    ({ invocation, root, events }, i) => ({
      signer: signers[i],
      invocation,
      events,
      auth: root
        ? [
            new xdr.SorobanAuthorizationEntry({
              credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
              rootInvocation: root,
            }),
          ]
        : [],
    }),
  )

  // Re-sign and recompute the operation commitment after editing a call or event.
  const transactions = () =>
    calls.map(({ signer, invocation, events, auth }, i) => {
      const step = r.steps[i]
      const tx = new TransactionBuilder(new Account(signer.publicKey(), String(i)), {
        fee: '1000',
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          Operation.invokeContractFunction({
            contract,
            function: invocation.functionName.toString(),
            args: invocation.args,
            auth,
          }),
        )
        .setTimebounds(step.at - 5, step.at + 60)
        .build()
      tx.sign(signer)
      step.hash = new xdr.Hash(tx.hash()).toString()
      const preimage = new xdr.InvokeHostFunctionSuccessPreImage({ events, returnValue: xdr.ScVal.scvVoid() })
      const success = xdr.InvokeHostFunctionResult.invokeHostFunctionSuccess(hash(preimage.toXdr()))
      const result = xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(success))
      return {
        ledger: step.ledger,
        at: step.at,
        envelopeXdr: tx.toXdr(),
        operationResultXdr: result.toXdr('base64'),
        eventsXdr: events.map((e) => e.toXdr('base64')),
      }
    })
  const archive = () => ({ id, transactions: transactions() })
  return { r, calls, archive, check: () => checkMandateArchive(contract, r, archive()) }
}

test('the offline mandate requires five signed calls, three transfers and a creator nomination', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'))
  const { r, archive } = sample(3599)
  const history = archive()
  assert.deepEqual(await checkMandateArchive(contract, r, history), { calls: 5, transfers: 3 })
  await assert.rejects(verifyJoint(contract, r), /four/)
  for (const edit of [
    (r: RecordJoint) => r.steps.shift(),
    (r: RecordJoint) => (r.steps[0].kind = 'reserve'),
    (r: RecordJoint) => (r.steps[0].mask = 1),
    (r: RecordJoint) => (r.steps[0].source = store),
    (r: RecordJoint) => (r.steps[0].hash = r.steps[1].hash),
    (r: RecordJoint) => (r.pool.desk = visitor),
    (r: RecordJoint) => (r.pool.fees[5] = '20000001'),
    (r: RecordJoint) => r.pool.cutoffs[0]++,
    (r: RecordJoint) => (r.pool.desk_ok = 63),
    (r: RecordJoint) => (r.steps[2].mask = 31),
  ]) {
    const changed = structuredClone(r)
    edit(changed)
    await assert.rejects(checkMandateArchive(contract, changed, history))
  }
  await assert.rejects(checkMandateArchive(contract, r, { ...history, id: '1' }), /No saved/)
  history.transactions.shift()
  await assert.rejects(checkMandateArchive(contract, r, history), /transaction count/)
})

test('reject signed substitutions of the creator, desk, terms or authorization on either call', async () => {
  const {
    calls: [nomination, reserve],
    check,
  } = sample()
  nomination.signer = shop
  await assert.rejects(check(), /source/)
  nomination.signer = artist
  for (const [call, index, wrong] of [
    [nomination, 0, u64(1n)],
    [nomination, 1, addr(visitor)],
    [nomination, 2, addr(visitor)],
    [nomination, 3, addr(visitor)],
    [nomination, 4, vec(fees.map((f) => money(BigInt(f) + 1n)))],
    [nomination, 5, vec(windows.map(() => u32(300)))],
    [reserve, 2, addr(visitor)],
    [reserve, 3, addr(visitor)],
  ] as const) {
    const args = call.invocation.args
    const original = args[index]
    args[index] = wrong
    await assert.rejects(check(), /invocation/)
    args[index] = original
  }
  const auth = nomination.auth.pop()!
  await assert.rejects(check(), /authorization/)
  nomination.auth.push(auth)
  auth.rootInvocation.subInvocations.push(reserve.auth[0].rootInvocation.subInvocations[0])
  await assert.rejects(check(), /authorization/)
  auth.rootInvocation.subInvocations.pop()
  reserve.auth.push(auth)
  await assert.rejects(check(), /authorization/)
})

test('the only nomination event binds the desk and exact u64 expiry, without a debit', async () => {
  const {
    calls: [nomination, reserve],
    check,
  } = sample()
  const expires = opened - 5 + 3600
  for (const wrong of [
    nominated(u64(BigInt(expires + 1))),
    nominated(u32(expires)),
    nominated(u64(BigInt(expires)), visitor),
    reserve.events[1],
  ]) {
    nomination.events[0] = wrong
    await assert.rejects(check(), /event history/)
  }
  nomination.events = [reserve.events[0], nominated(u64(BigInt(expires)))]
  await assert.rejects(check(), /event history/)
})

test('funding precedes expiry, votes precede selected cutoffs and release includes equality', async () => {
  for (const age of [-1, 3600, 3601]) await assert.rejects(sample(age).check(), /validity/)
  const { r, check } = sample()
  await check()
  r.steps[4].at--
  await assert.rejects(check(), /cutoff/)
  r.steps[2].at = opened + 44
  r.steps[3].at = opened + 299
  r.steps[4].at = opened + 301
  await check()
  r.steps[2].at++
  await assert.rejects(check(), /cutoff/)
  r.steps[2].at--
  r.steps[3].at = opened + 300
  await assert.rejects(check(), /cutoff/)
})

test('archive checks time bounds, signature, operation commitment and ledger order independently', async () => {
  const { r, archive } = sample()
  const history = archive()
  const check = () => checkMandateArchive(contract, r, history)
  const [row, next] = history.transactions
  const bytes = Buffer.from(row.envelopeXdr, 'base64')
  bytes[bytes.length - 1] ^= 1
  const original = { ...row }
  row.envelopeXdr = bytes.toString('base64')
  await assert.rejects(check(), /signature/)
  Object.assign(row, original)
  row.operationResultXdr = next.operationResultXdr
  await assert.rejects(check(), /operation result/)
  Object.assign(row, original)
  row.ledger = next.ledger
  await assert.rejects(check(), /ledger or time/)
  r.steps[0].ledger = row.ledger
  await assert.rejects(check(), /order/)
  r.steps[0].ledger = row.ledger = original.ledger
  r.steps[0].at = row.at = original.at - 6
  await assert.rejects(check(), /time bounds/)
})

function fee(source: string, charge: bigint, emitter = xlm) {
  return new xdr.TransactionEvent({
    stage:
      charge > 0n
        ? xdr.TransactionEventStage.transactionEventStageBeforeAllTxs
        : xdr.TransactionEventStage.transactionEventStageAfterAllTxs,
    event: event(emitter, [sym('fee'), addr(source)], money(charge)),
  })
}

function live(t: TestContext, age = 5) {
  const { r, archive } = sample(age)
  const history = archive()
  const rows = history.transactions.map(({ ledger, at, envelopeXdr, operationResultXdr, eventsXdr }, i) => {
    const { hash, source } = r.steps[i]
    const events = eventsXdr.map((event) => xdr.ContractEvent.fromXdr(event, 'base64'))
    const results = [xdr.OperationResult.fromXdr(operationResultXdr, 'base64')]
    const returnValue = xdr.ScVal.scvVoid()
    const feeCharged = BigInt(500 + i)
    const charges = [fee(source, 1000n), fee(source, feeCharged - 1000n)]
    return {
      txHash: hash,
      ledger,
      createdAt: String(at),
      applicationOrder: i + 1,
      latestLedger: 110 - i,
      oldestLedger: 10,
      status: 'SUCCESS',
      feeBump: false,
      returnValue,
      envelopeXdr: xdr.TransactionEnvelope.fromXdr(envelopeXdr, 'base64'),
      resultXdr: { feeCharged, result: { type: 'txSuccess', results } },
      resultMetaXdr: {
        type: 'v4',
        v4: { operations: [{ events }], events: charges, sorobanMeta: { returnValue } },
      },
      events: { transactionEventsXdr: charges.slice(), contractEventsXdr: [events.slice()] },
    }
  })
  const network = { passphrase: String(Networks.TESTNET) }
  t.mock.method(Server.prototype, 'getNetwork', async () => network)
  const reads = t.mock.method(Server.prototype, 'getTransaction', async (hash: string) =>
    rows.find((row) => row.txHash === hash),
  )
  return { r, history, rows, network, reads, check: () => verifyMandate(contract, r) }
}

test('live proof reconciles all five actual XLM charges in call order and refuses the wrong network', async (t) => {
  const { check, network, reads, rows } = live(t)
  assert.deepEqual(await check(), { ledger: 110, fees: ['500', '501', '502', '503', '504'] })
  assert.equal(reads.mock.callCount(), 5)
  network.passphrase = 'wrong'
  await assert.rejects(check(), /network/)
  assert.equal(reads.mock.callCount(), 5)
  network.passphrase = Networks.TESTNET
  rows[0].events.contractEventsXdr[0] = rows[1].events.contractEventsXdr[0]
  await assert.rejects(check(), /event history/)
})

test('live nomination requires native XLM fees from the creator with matching stages and net charge', async (t) => {
  const {
    check,
    rows: [row],
  } = live(t)
  row.resultXdr.feeCharged++
  await assert.rejects(check(), /fee mismatch/)
  row.resultXdr.feeCharged--
  row.events.transactionEventsXdr.reverse()
  await assert.rejects(check(), /fee events/)
  for (const wrong of [
    [fee(store, 1000n), fee(store, -500n)],
    [fee(creator, 1000n, contract), fee(creator, -500n, contract)],
    [fee(creator, -500n), fee(creator, 1000n)],
    [fee(creator, 1001n), fee(creator, -501n)],
    [fee(creator, 1000n), fee(creator, -400n), fee(creator, -100n)],
  ]) {
    row.events.transactionEventsXdr = row.resultMetaXdr.v4.events = wrong
    await assert.rejects(check(), /fee events/)
  }
})

test('same-ledger funding needs RPC application order and cannot be proven by the archive', async (t) => {
  const { r, rows, history, check } = live(t, 0)
  rows[1].ledger = r.steps[1].ledger = history.transactions[1].ledger = rows[0].ledger
  await check()
  await assert.rejects(checkMandateArchive(contract, r, history), /order/)
  rows[0].applicationOrder = rows[1].applicationOrder
  await assert.rejects(check(), /order/)
})
