import assert from 'node:assert/strict'
import test from 'node:test'
import { Address, Asset, Networks, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import saved from '../evidence/history/six.json' with { type: 'json' }
import report from '../evidence/joint-cost.json' with { type: 'json' }
import joint from '../evidence/joint-order.json' with { type: 'json' }
import six from '../evidence/six.json' with { type: 'json' }
import { compareJoint, readCharge, summarize } from '../scripts/compare-joint.ts'
import { checkSix } from '../scripts/verify-six.ts'
import { frames } from '../src/joint/model.ts'
import type { RecordJoint } from '../src/joint/types.ts'
import type { Entry } from '../src/offers/model.ts'

const { rows, accounts } = checkSix(six as Entry, saved)
const xlm = new xdr.ContractId(StrKey.decodeContract(Asset.native().contractId(Networks.TESTNET)))

function fee(source: string, n: bigint) {
  const topics = [xdr.ScVal.scvSymbol('fee'), new Address(source).toScVal()]
  const data = nativeToScVal(n, { type: 'i128' })
  return new xdr.TransactionEvent({
    stage:
      n > 0n
        ? xdr.TransactionEventStage.transactionEventStageBeforeAllTxs
        : xdr.TransactionEventStage.transactionEventStageAfterAllTxs,
    event: new xdr.ContractEvent({
      ext: xdr.ExtensionPoint.v0(),
      contractId: xlm,
      type: xdr.ContractEventType.contract,
      body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics, data })),
    }),
  })
}

// The saved order includes signed calls and operation events. Supply transaction fees separately.
function response(i: number) {
  const row = rows[i]
  const { envelopeXdr, operationResultXdr, eventsXdr } = saved.transactions[i]
  const { debit, refund } = report.storeOnly.calls[i]
  const events = eventsXdr.map((event) => xdr.ContractEvent.fromXdr(event, 'base64'))
  const results = [xdr.OperationResult.fromXdr(operationResultXdr, 'base64')]
  const transactionEventsXdr = [fee(row.source, BigInt(debit)), fee(row.source, -BigInt(refund))]
  return {
    txHash: row.hash,
    ledger: row.ledger,
    createdAt: String(row.at),
    status: 'SUCCESS',
    feeBump: false,
    envelopeXdr: xdr.TransactionEnvelope.fromXdr(envelopeXdr, 'base64'),
    resultXdr: { result: { type: 'txSuccess', results }, feeCharged: BigInt(debit) - BigInt(refund) },
    resultMetaXdr: { type: 'v4', v4: { operations: [{ events }], events: transactionEventsXdr.slice() } },
    events: { transactionEventsXdr },
  }
}

test('signed store calls and recorded fee events reproduce seven transfers and both payers', async (t) => {
  const rpc = new Server('https://soroban-testnet.stellar.org')
  t.mock.method(rpc, 'getTransaction', async (hash: string) =>
    response(rows.findIndex((r) => r.hash === hash)),
  )
  const charges = await Promise.all(rows.map((r) => readCharge(rpc, r)))
  assert.deepEqual(summarize(charges, accounts[0], accounts[2]), report.storeOnly)
  assert.equal(report.storeOnly.total, '9536550')
  assert.equal(report.storeOnly.usdcTransfers, 7)
  assert.deepEqual(report.storeOnly.byRole, { store: '9527381', desk: '0', visitor: '9169', creator: '0' })
})

test('joint charges follow the four recorded calls and the desk triggers one combined return', () => {
  frames(joint as RecordJoint)
  const charges = joint.steps.map(({ hash, ledger, kind, source }, i) => {
    const { debit, refund } = report.joint.calls[i]
    const feeCharged = String(BigInt(debit) - BigInt(refund))
    const usdcTransfers = [1, 0, 1, 1][i]
    return { hash, ledger, kind, source, debit, refund, feeCharged, usdcTransfers }
  })
  assert.deepEqual(summarize(charges, joint.pool.store, joint.steps[3].source, joint.pool.desk), report.joint)
  assert.equal(report.joint.total, '2580991')
  assert.equal(report.joint.usdcTransfers, 3)
  assert.deepEqual(report.joint.byRole, { store: '2563401', desk: '9012', visitor: '8578', creator: '0' })
})

test('stop before looking up any transaction on a different network', async (t) => {
  t.mock.method(Server.prototype, 'getNetwork', async () => ({ passphrase: 'other' }))
  const reads = t.mock.method(Server.prototype, 'getTransaction', () => assert.fail())
  await assert.rejects(compareJoint(), /Wrong Stellar network/)
  assert.equal(reads.mock.callCount(), 0)
})

test('reject substituted calls, failure, fee bumps and inconsistent charges or payers', async (t) => {
  const rpc = new Server('https://soroban-testnet.stellar.org')
  let r = response(0)
  t.mock.method(rpc, 'getTransaction', async () => r)
  const read = () => readCharge(rpc, rows[0])
  for (const patch of [
    { feeBump: true },
    { status: 'NOT_FOUND' },
    { status: 'FAILED' },
    { ledger: rows[1].ledger },
    { envelopeXdr: response(1).envelopeXdr },
  ]) {
    r = { ...response(0), ...patch }
    await assert.rejects(read())
  }
  r = response(0)
  r.resultXdr.feeCharged++
  await assert.rejects(read(), /do not reconcile/)
  r = response(0)
  r.events.transactionEventsXdr[1] = fee(accounts[2], -657140n)
  await assert.rejects(read(), /differs from metadata/)
  r.resultMetaXdr.v4.events = r.events.transactionEventsXdr
  await assert.rejects(read(), /Wrong fee payer/)
  r.events.transactionEventsXdr.pop()
  await assert.rejects(read())
})
