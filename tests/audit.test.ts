import assert from 'node:assert/strict'
import test from 'node:test'
import { Address, encodeMuxedContractAddress, rpc, scValToNative, xdr } from '@stellar/stellar-sdk'
import meta from '../evidence/deployment.json' with { type: 'json' }
import receipt from '../evidence/example.json' with { type: 'json' }
import snapshot from '../evidence/events.json' with { type: 'json' }
import { checkCapture, expectations } from '../scripts/audit/recording.ts'
import { checkState, lookup } from '../scripts/audit/live.ts'

const plan = expectations(meta, receipt)

test('offline snapshot decodes all three calls, four native transfers and three Hemline events', () => {
  checkCapture(plan, snapshot)
  const events = snapshot.flatMap((row) =>
    row.contractEventsXdr.map((encoded) => xdr.ContractEvent.fromXdr(encoded, 'base64').body.value),
  )
  assert.deepEqual(
    events.map((e) => scValToNative(e.topics[0])),
    ['transfer', 'funded', 'transfer', 'refunded', 'transfer', 'transfer', 'settled'],
  )
  assert.deepEqual(scValToNative(events[0].data), { amount: 1_200_000_000n, to_muxed_id: BigInt(receipt.id) })
  assert.deepEqual(
    [2, 4, 5].map((i) => scValToNative(events[i].data)),
    [720_000_000n, 432_000_000n, 48_000_000n],
  )
  assert.deepEqual(plan.totals, {
    total: 1_200_000_000n,
    returned: 720_000_000n,
    proceeds: 432_000_000n,
    commission: 48_000_000n,
  })
})

test('refund cutoff is exclusive and release cutoff is inclusive', () => {
  const copy = structuredClone(receipt)
  const [tote, cap] = copy.order.lines
  const [refund, settle] = copy.actions
  settle.at = cap.unlock - 1
  assert.throws(() => expectations(meta, copy), /Settlement/)
  settle.at = cap.unlock
  expectations(meta, copy)
  settle.at = tote.unlock + 1
  refund.at = tote.unlock
  assert.throws(() => expectations(meta, copy), /Refund/)
  refund.at--
  expectations(meta, copy)
})

test('routing must agree across the W address, invocation and SAC muxed ID', () => {
  const other = encodeMuxedContractAddress(meta.contract, (BigInt(receipt.id) + 1n).toString())
  assert.throws(() => expectations(meta, { ...receipt, destination: other }), /W must/)
  const rows = structuredClone(snapshot)
  const call = xdr.InvokeContractArgs.fromXdr(rows[0].invokeContractXdr, 'base64')
  call.args[1] = new Address(other).toScVal()
  rows[0].invokeContractXdr = call.toXdr('base64')
  assert.throws(() => checkCapture(plan, rows), /fund arguments/)
  rows[0].invokeContractXdr = snapshot[0].invokeContractXdr
  // The last field in the transfer map is the u64 to_muxed_id.
  const bytes = Buffer.from(rows[0].contractEventsXdr[0], 'base64')
  bytes[bytes.length - 1] ^= 1
  rows[0].contractEventsXdr[0] = bytes.toString('base64')
  assert.throws(() => checkCapture(plan, rows), /fund event 0 data/)
})

test('reject altered amounts, emitters, recipients, excess and missing events', () => {
  const rows = structuredClone(snapshot)
  const payouts = rows[2].contractEventsXdr
  const seller = xdr.ContractEvent.fromXdr(payouts[0], 'base64')
  const creator = xdr.ContractEvent.fromXdr(payouts[1], 'base64')
  const hemline = xdr.ContractEvent.fromXdr(payouts[2], 'base64')
  payouts[0] = new xdr.ContractEvent({ ...seller, contractId: hemline.contractId }).toXdr('base64')
  assert.throws(() => checkCapture(plan, rows), /emitter/)
  payouts[0] = creator.toXdr('base64')
  assert.throws(() => checkCapture(plan, rows), /topics/)
  seller.body.value.topics[2] = creator.body.value.topics[2]
  payouts[0] = snapshot[2].contractEventsXdr[0]
  payouts[1] = seller.toXdr('base64')
  assert.throws(() => checkCapture(plan, rows), /settle event 1 data/)
  payouts.push(payouts[0])
  assert.throws(() => checkCapture(plan, rows), /count/)
  payouts.splice(2)
  assert.throws(() => checkCapture(plan, rows), /count/)
})

test('reject reassigned sources, stale transaction data and changed cart terms', () => {
  const rows = structuredClone(snapshot)
  rows[1].source = receipt.order.buyer
  assert.throws(() => checkCapture(plan, rows), /refund source/)
  rows[1].source = snapshot[1].source
  rows[2].source = receipt.order.seller
  assert.throws(() => checkCapture(plan, rows), /independent/)
  rows[2].source = snapshot[2].source
  rows[1].ledger++
  assert.throws(() => checkCapture(plan, rows), /metadata/)
  const changed = structuredClone(receipt)
  changed.order.lines[0].bps++
  assert.throws(() => expectations(meta, changed), /cart/)
  assert.throws(() => expectations({ ...meta, token: meta.contract }, receipt), /XLM/)
})

test('an unavailable ledger or expired transaction never passes as live evidence', async (t) => {
  const server = new rpc.Server('https://soroban-testnet.stellar.org')
  t.mock.method(server, 'getLedgerEntries', async () => ({ entries: [], latestLedger: 7_000_000 }))
  await assert.rejects(checkState(server, plan), /archived/)
  let oldestLedger = receipt.funding.ledger + 1
  t.mock.method(server, 'getTransaction', async () => ({ status: 'NOT_FOUND', oldestLedger }))
  await assert.rejects(lookup(server, receipt.funding), /outside RPC retention/)
  oldestLedger--
  await assert.rejects(lookup(server, receipt.funding), /missing from RPC/)
})
