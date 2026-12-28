/** Read-only Testnet comparison. Emit only after both complete histories reconcile. */
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { Address, Asset, Networks, StrKey, scValToBigInt, xdr } from '@stellar/stellar-sdk/base'
import { Api, Server } from '@stellar/stellar-sdk/rpc'
import saved from '../evidence/history/six.json' with { type: 'json' }
import jointDeployment from '../evidence/joint-deployment.json' with { type: 'json' }
import joint from '../evidence/joint-order.json' with { type: 'json' }
import six from '../evidence/six.json' with { type: 'json' }
import { attest } from '../src/attest.ts'
import { liveProof } from '../src/joint/check.ts'
import type { RecordJoint } from '../src/joint/types.ts'
import offers from '../src/offers/deployments.ts'
import type { Entry } from '../src/offers/model.ts'
import { checkSignature, checkStep } from '../src/offers/trail-replay.ts'
import { verifyTrail } from '../src/offers/trail.ts'
import type { Tx } from '../src/types.ts'
import { checkSix } from './verify-six.ts'

const xlm = new xdr.ContractId(StrKey.decodeContract(Asset.native().contractId(Networks.TESTNET)))
const usdc = new xdr.ContractId(StrKey.decodeContract(offers.USDC.token))
const { transactionEventStageBeforeAllTxs: before, transactionEventStageAfterAllTxs: after } =
  xdr.TransactionEventStage

type Call = Tx & { kind: string; source: string }

// The workflow verifiers don't expose the individual debits and refunds. Bind a second
// read to the same signed transaction, ledger, close time and payer before using them.
export async function readCharge(server: Server, tx: Call) {
  const r = await server.getTransaction(tx.hash)
  assert.equal(r.status, Api.GetTransactionStatus.SUCCESS, 'Missing or failed Testnet call ' + tx.hash)
  assert.equal(r.txHash, tx.hash)
  assert.equal(r.ledger, tx.ledger)
  assert.equal(String(r.createdAt), String(tx.at))
  assert.equal(r.feeBump, false)
  const { result, feeCharged } = r.resultXdr
  assert.equal(result.type, 'txSuccess')
  assert.equal(result.results.length, 1)
  const meta = r.resultMetaXdr
  assert.equal(meta.type, 'v4')
  assert.equal(meta.v4.operations.length, 1)
  const { events } = meta.v4.operations[0]
  const step = checkStep(tx, r.envelopeXdr, result.results[0], events)
  checkSignature(step)
  assert.equal(step.source, tx.source)
  assert.equal(step.call.functionName.toString(), tx.kind)
  const transfers = events.filter(
    (e) => e.contractId?.equals(usdc) && e.body.value.topics[0].equals(xdr.ScVal.scvSymbol('transfer')),
  )

  // All twelve recorded transactions have one native XLM debit and one resource refund.
  const fees = r.events.transactionEventsXdr
  assert.equal(fees.length, 2)
  assert.equal(meta.v4.events.length, fees.length)
  const [debit, refund] = fees.map((entry, i) => {
    assert.ok(entry.equals(meta.v4.events[i]), 'Fee event differs from metadata')
    assert.equal(entry.stage, i ? after : before)
    const { event } = entry
    assert.ok(event.type === xdr.ContractEventType.contract && event.contractId?.equals(xlm))
    const { topics, data } = event.body.value
    assert.equal(topics.length, 2)
    assert.ok(topics[0].equals(xdr.ScVal.scvSymbol('fee')))
    assert.ok(topics[1].equals(new Address(step.source).toScVal()), 'Wrong fee payer')
    assert.equal(data.type, 'scvI128')
    return scValToBigInt(data)
  })
  assert.ok(debit > 0n && debit <= BigInt(step.envelope.fee) && refund < 0n && feeCharged > 0n)
  assert.equal(feeCharged, debit + refund, 'Fee events do not reconcile')
  return {
    hash: tx.hash,
    ledger: tx.ledger,
    kind: tx.kind,
    source: tx.source,
    debit: String(debit),
    refund: String(-refund),
    feeCharged: String(feeCharged),
    usdcTransfers: transfers.length,
  }
}

type Charge = Awaited<ReturnType<typeof readCharge>>

export function summarize(charges: Charge[], store: string, visitor: string, desk?: string) {
  const byRole = { store: 0n, desk: 0n, visitor: 0n, creator: 0n }
  const calls = charges.map((charge) => {
    const { source } = charge
    const role = source === store ? 'store' : source === desk ? 'desk' : 'visitor'
    if (role === 'visitor') assert.equal(source, visitor)
    byRole[role] += BigInt(charge.feeCharged)
    return { ...charge, role }
  })
  return {
    total: String(byRole.store + byRole.desk + byRole.visitor),
    network: 'TESTNET',
    unit: 'XLM stroops',
    byRole: Object.fromEntries(Object.entries(byRole).map(([key, n]) => [key, String(n)])),
    usdcTransfers: calls.reduce((sum, c) => sum + c.usdcTransfers, 0),
    calls,
  }
}

export async function compareJoint() {
  const server = new Server('https://soroban-testnet.stellar.org', { timeout: 12000 })
  assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET, 'Wrong Stellar network')
  const legacy = checkSix(six as Entry, saved)
  const { contract } = offers.USDC
  const [trail, proof] = await Promise.all([
    verifyTrail(contract, six.id, 'USDC', six.transactions, six as Entry),
    liveProof(joint as RecordJoint),
    attest('USDC'),
  ])
  assert.deepEqual(trail.rows, legacy.rows)
  assert.equal(jointDeployment.token, offers.USDC.token)
  const read = (rows: Call[]) => Promise.all(rows.map((row) => readCharge(server, row)))
  const storeCalls = await read(trail.rows)
  const jointCalls = await read(joint.steps)
  assert.deepEqual(
    storeCalls.map((c) => c.usdcTransfers),
    trail.rows.map((r) => r.transfers.length),
  )
  assert.deepEqual(
    jointCalls.map((c) => c.feeCharged),
    proof.fees,
  )
  assert.deepEqual(
    jointCalls.map((c) => c.usdcTransfers),
    [1, 0, 1, 1],
  )
  return {
    storeOnly: summarize(storeCalls, six.order.seller, legacy.accounts[2]),
    joint: summarize(jointCalls, joint.pool.store, joint.steps[3].source, joint.pool.desk),
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await compareJoint(), null, 2))
