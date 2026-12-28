import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import {
  Account,
  Address,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  encodeMuxedContractAddress,
  hash,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { verifyJoint } from '../src/joint/proof.ts'
import type { RecordJoint, Step } from '../src/joint/types.ts'

const contract = StrKey.encodeContract(new Uint8Array(32).fill(8))
const token = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
const label = 'USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'
const [shop, agency, artist, guest] = Array.from({ length: 4 }, () => Keypair.random())
const [store, desk, creator, visitor] = [shop, agency, artist, guest].map((k) => k.publicKey())
const id = '18446744073709551615'
const opened = 1_800_000_000
const { scvSymbol: sym, scvU32: u32, scvU64: u64, scvVec: vec } = xdr.ScVal
const key = u64(BigInt(id))
const addr = (s: string) => new Address(s).toScVal()
const money = (n: number) => nativeToScVal(BigInt(n), { type: 'i128' })
const prices = [10000000, 12000000, 14000000, 16000000, 18000000, 20000000]
const windows = [300, 300, 300, 300, 300, 45]
const fields = (values: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(Object.entries(values).map(([k, val]) => new xdr.ScMapEntry({ key: sym(k), val })))

function event(emitter: string, topics: xdr.ScVal[], data: xdr.ScVal) {
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(),
    type: xdr.ContractEventType.contract,
    contractId: new xdr.ContractId(StrKey.decodeContract(emitter)),
    body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics, data })),
  })
}

const payment = (from: string, to: string, data: xdr.ScVal) =>
  event(token, [sym('transfer'), addr(from), addr(to), xdr.ScVal.scvString(label)], data)
const joint = (name: string, values: Record<string, xdr.ScVal>) =>
  event(contract, [sym(name), key], fields(values))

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

function operation(
  signer: Keypair,
  kind: Step['kind'],
  args: xdr.ScVal[],
  events: xdr.ContractEvent[],
  children: xdr.SorobanAuthorizedInvocation[] = [],
) {
  const auth =
    kind === 'release'
      ? []
      : [
          new xdr.SorobanAuthorizationEntry({
            credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
            rootInvocation: invocation(contract, kind, args, children),
          }),
        ]
  return { signer, kind, args, auth, events }
}

// Re-sign edited calls and recompute the operation's event commitment even in negative cases.
function response({ signer, kind, args, auth, events }: ReturnType<typeof operation>, i: number) {
  const source = signer.publicKey()
  const tx = new TransactionBuilder(new Account(source, String(i)), {
    fee: '1000',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.invokeContractFunction({ contract, function: kind, args, auth }))
    .setTimebounds(opened, opened + 600)
    .build()
  tx.sign(signer)
  const returnValue = xdr.ScVal.scvVoid()
  const preimage = new xdr.InvokeHostFunctionSuccessPreImage({ events, returnValue })
  const success = xdr.InvokeHostFunctionResult.invokeHostFunctionSuccess(hash(preimage.toXdr()))
  const results = [xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(success))]
  const feeCharged = BigInt(500 - i)
  const transactionEventsXdr = [1000, Number(feeCharged) - 1000].map(
    (n) =>
      new xdr.TransactionEvent({
        stage:
          n > 0
            ? xdr.TransactionEventStage.transactionEventStageBeforeAllTxs
            : xdr.TransactionEventStage.transactionEventStageAfterAllTxs,
        event: event(
          'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
          [sym('fee'), addr(source)],
          money(n),
        ),
      }),
  )
  return {
    txHash: new xdr.Hash(tx.hash()).toString(),
    ledger: 100 + i,
    createdAt: String(opened + [0, 5, 10, 45][i]),
    applicationOrder: i + 1,
    latestLedger: 110 - i,
    oldestLedger: 10,
    status: 'SUCCESS',
    feeBump: false,
    envelopeXdr: tx.toEnvelope(),
    resultXdr: { feeCharged, result: { type: 'txSuccess', results } },
    resultMetaXdr: {
      type: 'v4',
      v4: { operations: [{ events }], events: transactionEventsXdr, sorobanMeta: { returnValue } },
    },
    returnValue,
    events: { contractEventsXdr: [events.slice()], transactionEventsXdr: transactionEventsXdr.slice() },
  }
}

function offline(t: TestContext) {
  const total = money(90_000_000)
  const refund = money(70_000_000)
  const payout = money(20_000_000)
  const ops = [
    operation(
      shop,
      'reserve',
      [key, addr(store), addr(desk), addr(creator), vec(prices.map(money)), vec(windows.map(u32))],
      [
        payment(store, contract, total),
        joint('reserved', {
          creator: addr(creator),
          desk: addr(desk),
          opened: u64(BigInt(opened)),
          store: addr(store),
          total,
        }),
      ],
      [invocation(token, 'transfer', [addr(store), addr(contract), total])],
    ),
    operation(
      shop,
      'approve',
      [key, addr(store), u32(63)],
      [joint('approved', { amount: money(0), by: addr(store), mask: u32(63), voided: u32(0) })],
    ),
    operation(
      agency,
      'approve',
      [key, addr(desk), u32(31)],
      [
        payment(contract, store, refund),
        joint('approved', { amount: refund, by: addr(desk), mask: u32(31), voided: u32(31) }),
      ],
    ),
    operation(
      guest,
      'release',
      [key, u32(32)],
      [
        payment(contract, creator, payout),
        joint('released', { amount: payout, creator: addr(creator), mask: u32(32) }),
      ],
    ),
  ]
  const network = { passphrase: String(Networks.TESTNET) }
  t.mock.method(Server.prototype, 'getNetwork', async () => network)
  let index: Map<string, ReturnType<typeof response>>
  const reads = t.mock.method(Server.prototype, 'getTransaction', async (hash: string) => index.get(hash))
  function run(edit?: (record: RecordJoint, rows: ReturnType<typeof response>[]) => void) {
    const rows = ops.map(response)
    index = new Map(rows.map((r) => [r.txHash, r]))
    const record: RecordJoint = {
      id,
      pool: {
        store,
        desk,
        creator,
        opened,
        fees: prices.map(String),
        cutoffs: windows.map((w) => opened + w),
        store_ok: 63,
        desk_ok: 31,
        voided: 31,
        paid: 32,
      },
      steps: rows.map(({ txHash, ledger, createdAt }, i) => ({
        hash: txHash,
        ledger,
        at: Number(createdAt),
        kind: ops[i].kind,
        source: [store, store, desk, visitor][i],
        mask: [0, 63, 31, 32][i],
      })),
    }
    edit?.(record, rows)
    return verifyJoint(contract, record)
  }
  return { ops, run, network, reads }
}

test('four signed joint calls return net XLM stroops in order and the latest observed RPC ledger', async (t) => {
  const { run, reads } = offline(t)
  assert.deepEqual(await run(), { ledger: 110, fees: ['500', '499', '498', '497'] })
  assert.equal(reads.mock.callCount(), 4)
})

test('the recorded pool, roles, masks and steps must describe exactly the six-line sample', async (t) => {
  const { run, reads } = offline(t)
  for (const edit of [
    (r: RecordJoint) => (r.id = '0'),
    (r: RecordJoint) => (r.pool.fees[1] = '12000001'),
    (r: RecordJoint) => r.pool.cutoffs[5]++,
    (r: RecordJoint) => r.pool.opened++,
    (r: RecordJoint) => (r.pool.store_ok = 31),
    (r: RecordJoint) => (r.pool.desk_ok = 63),
    (r: RecordJoint) => (r.pool.voided = 0),
    (r: RecordJoint) => (r.pool.paid = 63),
    (r: RecordJoint) => (r.pool.creator = desk),
    (r: RecordJoint) => (r.pool.desk = contract),
    (r: RecordJoint) => (r.steps[3].source = creator),
    (r: RecordJoint) => (r.steps[1].source = desk),
    (r: RecordJoint) => (r.steps[2].kind = 'release'),
    (r: RecordJoint) => (r.steps[0].mask = 1),
    (r: RecordJoint) => (r.steps[2].hash = r.steps[1].hash),
    (r: RecordJoint) => r.steps.pop(),
  ])
    await assert.rejects(run(edit))
  assert.equal(reads.mock.callCount(), 0)
})

test('votes are strictly before each selected cutoff and release is inclusive', async (t) => {
  const { run } = offline(t)
  const at = (...times: number[]) =>
    run(({ steps }, rows) => {
      times.forEach((offset, i) => {
        steps[i + 1].at = opened + offset
        rows[i + 1].createdAt = String(opened + offset)
      })
    })
  await at(5, 10, 45)
  await at(44, 299, 300)
  await assert.rejects(at(45, 46, 47), /cutoff/)
  await assert.rejects(at(44, 300, 301), /cutoff/)
  await assert.rejects(at(5, 10, 44), /cutoff/)
  await assert.rejects(at(10, 5, 45), /order/)
  await assert.rejects(at(5, 10, 601), /time bounds/)
})

test('same-ledger approvals must share a close time and follow application order', async (t) => {
  const { run } = offline(t)
  const approvals = (order: number, delay: number) =>
    run(({ steps }, rows) => {
      rows[2].ledger = steps[2].ledger = steps[1].ledger
      steps[2].at = steps[1].at + delay
      rows[2].createdAt = String(steps[2].at)
      rows[2].applicationOrder = order
    })
  await approvals(3, 0)
  await assert.rejects(approvals(2, 0), /order/)
  await assert.rejects(approvals(3, 1), /order/)
})

test('reject even correctly signed substitutions of envelope sources, typed amounts, windows or masks', async (t) => {
  const { ops, run } = offline(t)
  for (const op of ops) {
    const signer = op.signer
    op.signer = artist
    await assert.rejects(run(), /source/)
    op.signer = signer
  }
  const [reserve, approve, , release] = ops
  for (const [op, i, wrong] of [
    [reserve, 0, u64(123n)],
    [reserve, 4, vec(prices.map((n) => u64(BigInt(n))))],
    [reserve, 5, vec(windows.map(() => u32(300)))],
    [approve, 1, addr(desk)],
    [approve, 2, u64(63n)],
    [release, 1, u32(31)],
  ] as const) {
    const original = op.args[i]
    op.args[i] = wrong
    await assert.rejects(run(), /invocation/)
    op.args[i] = original
  }
})

test('only reserve authorizes a direct, non-muxed USDC transfer and release is permissionless', async (t) => {
  const {
    ops: [reserve, vote, refund, release],
    run,
  } = offline(t)
  const children = reserve.auth[0].rootInvocation.subInvocations
  const debit = children.pop()!
  await assert.rejects(run(), /authorization/)
  children.push(
    invocation(token, 'transfer', [
      addr(store),
      addr(encodeMuxedContractAddress(contract, id)),
      money(90_000_000),
    ]),
  )
  await assert.rejects(run(), /authorization/)
  children[0] = debit
  vote.auth[0].rootInvocation.subInvocations.push(debit)
  await assert.rejects(run(), /authorization/)
  vote.auth[0].rootInvocation.subInvocations.pop()
  const saved = refund.auth
  refund.auth = vote.auth
  await assert.rejects(run(), /authorization/)
  refund.auth = saved
  release.auth = vote.auth
  await assert.rejects(run(), /authorization/)
})

test('event commitments cannot substitute reordered, extra, muxed or redirected SAC transfers', async (t) => {
  const {
    ops: [reserve, vote, refund, release],
    run,
  } = offline(t)
  const [credit] = reserve.events
  reserve.events[0] = payment(store, contract, fields({ amount: money(90_000_000), to_muxed_id: key }))
  await assert.rejects(run(), /event history/)
  reserve.events[0] = credit
  vote.events.unshift(credit)
  await assert.rejects(run(), /event history/)
  vote.events.shift()
  refund.events.reverse()
  await assert.rejects(run(), /event history/)
  refund.events.reverse()
  const [payout] = release.events
  for (const wrong of [
    payment(contract, visitor, money(20_000_000)),
    payment(contract, creator, money(19_999_999)),
    new xdr.ContractEvent({ ...payout, contractId: release.events[1].contractId }),
  ]) {
    release.events[0] = wrong
    await assert.rejects(run(), /event history/)
  }
})

test('check every custom event, including zero new voids and exact numeric widths', async (t) => {
  const { ops, run } = offline(t)
  const wrong = [
    joint('reserved', {
      creator: addr(creator),
      desk: addr(desk),
      opened: u64(BigInt(opened + 1)),
      store: addr(store),
      total: money(90_000_000),
    }),
    joint('approved', { amount: money(0), by: addr(store), mask: u32(63), voided: u32(63) }),
    joint('approved', { amount: money(70_000_000), by: addr(desk), mask: u32(31), voided: u64(31n) }),
    joint('released', { amount: money(20_000_000), creator: addr(visitor), mask: u32(32) }),
  ]
  for (const [i, op] of ops.entries()) {
    const original = op.events.pop()!
    op.events.push(wrong[i])
    await assert.rejects(run(), /event history/)
    op.events.pop()
    op.events.push(original)
  }
})

test('reject untrusted RPC metadata, signatures, event commitments and fee discrepancies', async (t) => {
  const { run, network } = offline(t)
  const reject = (
    edit: (row: ReturnType<typeof response>, other: ReturnType<typeof response>) => void,
    error: RegExp,
  ) =>
    assert.rejects(
      run((_, [row, other]) => edit(row, other)),
      error,
    )
  await reject((r) => (r.status = 'FAILED'), /Failed/)
  await reject((r) => {
    r.status = 'NOT_FOUND'
    r.oldestLedger = 101
  }, /retention/)
  await reject((r) => (r.txHash = '0'.repeat(64)), /hash/)
  await reject((r) => r.ledger++, /ledger/)
  await reject((r) => (r.createdAt = String(opened + 1)), /time/)
  await reject((r) => (r.latestLedger = 99), /ledger/)
  await reject((r) => (r.feeBump = true), /unsupported/)
  await reject((r, other) => (r.envelopeXdr = other.envelopeXdr), /envelope hash/)
  await reject((r) => {
    assert.equal(r.envelopeXdr.type, 'envelopeTypeTx')
    r.envelopeXdr.v1.signatures.length = 0
  }, /signature/)
  await reject((r, other) => (r.resultXdr = other.resultXdr), /operation result/)
  await reject((r) => r.events.contractEventsXdr[0].reverse(), /event history/)
  await reject((r) => r.events.transactionEventsXdr.reverse(), /fee events/)
  await reject((r) => r.resultXdr.feeCharged++, /fee mismatch/)
  network.passphrase = 'different chain'
  await assert.rejects(run(), /network/)
})
