import { Address, Networks, StrKey, nativeToScVal, scValToBigInt, xdr } from '@stellar/stellar-sdk/base'
import { Api, Server } from '@stellar/stellar-sdk/rpc'
import { orderId } from '../chain/codec.ts'
import { assetFor, check, checkSignature, checkStep, references } from '../offers/trail-replay.ts'
import type { RecordJoint, Step } from './types.ts'

const usdc = assetFor('USDC')
const token = usdc.contractId(Networks.TESTNET)
const prices = [10_000_000n, 12_000_000n, 14_000_000n, 16_000_000n, 18_000_000n, 20_000_000n]
const windows = [300, 300, 300, 300, 300, 45]
const { scvSymbol: symbol, scvU32: u32, scvU64: u64, scvVec: vec } = xdr.ScVal
const address = (s: string) => new Address(s).toScVal()
const amount = (n: bigint) => nativeToScVal(n, { type: 'i128' })

function call(contract: string, functionName: string, ...args: xdr.ScVal[]) {
  return new xdr.InvokeContractArgs({
    contractAddress: new Address(contract).toScAddress(),
    functionName,
    args,
  })
}

function authorize(call: xdr.InvokeContractArgs, subInvocations: xdr.SorobanAuthorizedInvocation[] = []) {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations,
  })
}

function event(emitter: string, topics: xdr.ScVal[], data: xdr.ScVal) {
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(),
    contractId: new xdr.ContractId(StrKey.decodeContract(emitter)),
    type: xdr.ContractEventType.contract,
    body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics, data })),
  })
}

function transfer(from: xdr.ScVal, to: xdr.ScVal, value: xdr.ScVal) {
  return event(token, [symbol('transfer'), from, to, xdr.ScVal.scvString(usdc.toString())], value)
}

// Fix the entire sample independently of the RPC response, including the one-sided sixth vote.
export function scenario(contract: string, { id, pool, steps }: RecordJoint) {
  const key = orderId(id)
  check(StrKey.isValidContract(contract) && contract !== token, 'Invalid joint contract.')
  check(Array.isArray(steps) && steps.length === 4, 'Expected four joint transactions.')
  const refs = references(steps)
  const visitor = steps[3].source
  const parties = [pool.store, pool.desk, pool.creator, visitor]
  check(
    new Set(parties).size === 4 && parties.every((s) => StrKey.isValidEd25519PublicKey(s)),
    'Expected distinct store, desk, creator and visitor accounts.',
  )
  const { opened, fees, cutoffs } = pool
  check(
    Array.isArray(fees) && fees.length === prices.length && prices.every((n, i) => fees[i] === String(n)),
    'Unexpected joint fees.',
  )
  check(
    opened === refs[0].at &&
      Array.isArray(cutoffs) &&
      cutoffs.length === windows.length &&
      windows.every((w, i) => Number.isSafeInteger(cutoffs[i]) && cutoffs[i] === opened + w),
    'Unexpected joint opening time or cutoffs.',
  )
  check(
    refs[1].at < cutoffs[5] && refs[2].at < cutoffs[0] && refs[3].at >= cutoffs[5],
    'Joint approval or release violates its cutoff.',
  )
  check(
    pool.store_ok === 63 && pool.desk_ok === 31 && pool.voided === 31 && pool.paid === 32,
    'Unexpected final joint approvals or outcomes.',
  )

  const [store, desk, creator] = parties.map(address)
  const escrow = address(contract)
  const total = amount(90_000_000n)
  const refund = amount(70_000_000n)
  const payout = amount(20_000_000n)
  const names = { reserve: 'reserved', approve: 'approved', release: 'released' }

  function expected(
    kind: Step['kind'],
    source: string,
    mask: number,
    args: xdr.ScVal[],
    fields: Record<string, xdr.ScVal>,
    payment?: xdr.ContractEvent,
  ) {
    const invocation = call(contract, kind, key, ...args)
    // Only funding requires a nested source authorization. Outgoing transfers use the escrow.
    const children = kind === 'reserve' ? [authorize(call(token, 'transfer', store, escrow, total))] : []
    const root = kind === 'release' ? undefined : authorize(invocation, children)
    const data = xdr.ScVal.scvMap(
      Object.keys(fields)
        .sort()
        .map((k) => new xdr.ScMapEntry({ key: symbol(k), val: fields[k] })),
    )
    const custom = event(contract, [symbol(names[kind]), key], data)
    return { kind, source, mask, invocation, root, events: payment ? [payment, custom] : [custom] }
  }

  return [
    expected(
      'reserve',
      pool.store,
      0,
      [store, desk, creator, vec(prices.map(amount)), vec(windows.map(u32))],
      { store, desk, creator, total, opened: u64(BigInt(opened)) },
      transfer(store, escrow, total),
    ),
    expected('approve', pool.store, 63, [store, u32(63)], {
      by: store,
      mask: u32(63),
      voided: u32(0),
      amount: amount(0n),
    }),
    expected(
      'approve',
      pool.desk,
      31,
      [desk, u32(31)],
      { by: desk, mask: u32(31), voided: u32(31), amount: refund },
      transfer(escrow, store, refund),
    ),
    expected(
      'release',
      visitor,
      32,
      [u32(32)],
      { mask: u32(32), amount: payout, creator },
      transfer(escrow, creator, payout),
    ),
  ].map((expected, i) => {
    const { kind, source, mask } = steps[i]
    check(
      kind === expected.kind && source === expected.source && mask === expected.mask,
      'Incorrect joint step, source or mask.',
    )
    return { ...expected, tx: refs[i] }
  })
}

function unavailable(): never {
  throw new Error('Testnet RPC unavailable. Please retry.')
}

type Expected = ReturnType<typeof scenario>[number]

// Both live RPC and saved XDR must satisfy the same signed calls and ordered event commitments.
export function checkJointStep(
  expected: Expected,
  envelope: xdr.TransactionEnvelope,
  result: xdr.OperationResult,
  actual: xdr.ContractEvent[],
) {
  const { tx, kind, source, invocation, root, events } = expected
  const step = checkStep(tx, envelope, result, actual)
  check(step.source === source, 'Incorrect joint ' + kind + ' source.')
  checkSignature(step)
  check(step.call.equals(invocation), 'Incorrect joint ' + kind + ' invocation or arguments.')
  const { auth } = step
  check(
    root
      ? auth.length === 1 &&
          auth[0].credentials.type === 'sorobanCredentialsSourceAccount' &&
          auth[0].rootInvocation.equals(root)
      : auth.length === 0,
    'Incorrect joint ' + kind + ' authorization.',
  )
  check(
    actual.length === events.length && events.every((e, i) => e.equals(actual[i])),
    'Incorrect USDC transfer or joint ' + kind + ' event history.',
  )
  return step
}

async function lookup(server: Server, expected: Expected) {
  const { tx, kind, source } = expected
  const r = await server.getTransaction(tx.hash).catch(unavailable)
  if (r.status === Api.GetTransactionStatus.NOT_FOUND)
    throw new Error(
      tx.ledger < r.oldestLedger
        ? 'Transaction outside Testnet RPC retention.'
        : 'Missing Testnet transaction.',
    )
  check(
    r.status === Api.GetTransactionStatus.SUCCESS &&
      r.resultXdr.result.type === 'txSuccess' &&
      r.feeBump === false,
    'Failed or unsupported Testnet transaction.',
  )
  const { ledger, latestLedger, oldestLedger, applicationOrder, resultMetaXdr: meta } = r
  check(
    r.txHash === tx.hash &&
      ledger === tx.ledger &&
      String(r.createdAt) === String(tx.at) &&
      Number.isSafeInteger(applicationOrder) &&
      applicationOrder >= 0 &&
      Number.isSafeInteger(latestLedger) &&
      latestLedger >= ledger &&
      Number.isSafeInteger(oldestLedger) &&
      oldestLedger <= ledger,
    'Testnet transaction hash, ledger or time mismatch.',
  )
  const { results } = r.resultXdr.result
  check(
    results.length === 1 &&
      meta.type === 'v4' &&
      meta.v4.operations.length === 1 &&
      meta.v4.sorobanMeta?.returnValue?.type === 'scvVoid' &&
      r.returnValue?.type === 'scvVoid',
    'Unexpected Testnet operation metadata.',
  )
  const actual = meta.v4.operations[0].events
  const step = checkJointStep(expected, r.envelopeXdr, results[0], actual)
  const { contractEventsXdr, transactionEventsXdr } = r.events
  check(
    contractEventsXdr.length === 1 &&
      contractEventsXdr[0].length === actual.length &&
      actual.every((e, i) => e.equals(contractEventsXdr[0][i])),
    'Incorrect USDC transfer or joint ' + kind + ' event history.',
  )

  // XLM fees are transaction-level debits less refunds, separate from the USDC contract events.
  const { feeCharged } = r.resultXdr
  const net = transactionEventsXdr.reduce((sum, entry, i) => {
    const { topics, data } = entry.event.body.value
    check(
      entry.equals(meta.v4.events[i]) &&
        topics.length === 2 &&
        topics[0].equals(symbol('fee')) &&
        topics[1].equals(address(source)) &&
        data.type === 'scvI128',
      'Incorrect Testnet fee events.',
    )
    return sum + scValToBigInt(data)
  }, 0n)
  check(
    meta.v4.events.length === transactionEventsXdr.length &&
      feeCharged > 0n &&
      feeCharged <= BigInt(step.envelope.fee) &&
      feeCharged === net,
    'Testnet fee mismatch.',
  )
  return { ...step, latestLedger, applicationOrder, fee: feeCharged.toString() }
}

export async function readJointHistory(contract: string, record: RecordJoint) {
  const plan = scenario(contract, record)
  const server = new Server('https://soroban-testnet.stellar.org', { timeout: 12_000 })
  check(
    (await server.getNetwork().catch(unavailable)).passphrase === Networks.TESTNET,
    'Wrong Stellar network.',
  )
  const rows = await Promise.all(plan.map((step) => lookup(server, step)))
  rows.forEach(({ tx, applicationOrder }, i) => {
    if (!i) return
    const prior = rows[i - 1]
    check(
      tx.ledger === prior.tx.ledger
        ? tx.at === prior.tx.at && applicationOrder > prior.applicationOrder
        : tx.ledger > prior.tx.ledger && tx.at > prior.tx.at,
      'Incorrect Testnet transaction order.',
    )
  })
  return rows
}

/** Check only this sample's transaction history. The caller verifies the deployment and current pool. */
export async function verifyJoint(
  contract: string,
  record: RecordJoint,
): Promise<{ ledger: number; fees: string[] }> {
  const rows = await readJointHistory(contract, record)
  return { ledger: Math.max(...rows.map((r) => r.latestLedger)), fees: rows.map((r) => r.fee) }
}
