import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { Address, Networks, Transaction, nativeToScVal, xdr } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import report from '../evidence/fees.json' with { type: 'json' }
import usdc from '../evidence/history/signed-usdc.json' with { type: 'json' }
import xlm from '../evidence/history/signed-xlm.json' with { type: 'json' }
import { measureFees } from '../scripts/fees.ts'

// Observed transaction-level fee debits and refunds, in signed archive order.
const fees = [
  [2359197n, -311228n],
  [2756374n, -362387n],
  [16861n, -5097n],
  [13712n, -4966n],
  [2346501n, -309572n],
  [2900662n, -381219n],
  [16373n, -5055n],
  [13468n, -4946n],
]

function offline(t: TestContext) {
  const network = { passphrase: String(Networks.TESTNET) }
  const rows = [...usdc.transactions, ...xlm.transactions].map((row, i) => {
    const envelopeXdr = xdr.TransactionEnvelope.fromXdr(row.envelopeXdr, 'base64')
    const tx = new Transaction(envelopeXdr, Networks.TESTNET)
    const topics = [xdr.ScVal.scvSymbol('fee'), new Address(tx.source).toScVal()]
    const transactionEventsXdr = fees[i].map((amount) => ({
      event: { body: { value: { topics, data: nativeToScVal(amount, { type: 'i128' }) } } },
    }))
    const results = [xdr.OperationResult.fromXdr(row.operationResultXdr, 'base64')]
    const events = row.eventsXdr.map((v) => xdr.ContractEvent.fromXdr(v, 'base64'))
    return {
      txHash: new xdr.Hash(tx.hash()).toString(),
      status: 'SUCCESS',
      feeBump: false,
      ledger: row.ledger,
      createdAt: String(row.at),
      envelopeXdr,
      resultXdr: { result: { type: 'txSuccess', results }, feeCharged: fees[i][0] + fees[i][1] },
      events: { transactionEventsXdr, contractEventsXdr: [events] },
    }
  })
  const index = new Map(rows.map((r) => [r.txHash, r]))
  t.mock.method(Server.prototype, 'getNetwork', async () => network)
  const reads = t.mock.method(Server.prototype, 'getTransaction', async (hash: string) => index.get(hash))
  return { network, reads, rows }
}

test('net charges from eight signed calls reproduce both reports including payer totals', async (t) => {
  const { reads } = offline(t)
  assert.deepEqual(await measureFees(), report)
  assert.equal(reads.mock.callCount(), 8)
})

test('wrong network stops before any transaction lookup', async (t) => {
  const { network, reads } = offline(t)
  network.passphrase = 'other network'
  await assert.rejects(measureFees(), /Wrong Stellar network/)
  assert.equal(reads.mock.callCount(), 0)
})

test('missing, failed, substituted or inconsistent results cannot produce a report', async (t) => {
  const {
    rows: [quote, fund],
  } = offline(t)
  const original = { ...quote }
  for (const patch of [
    { status: 'NOT_FOUND' },
    { status: 'FAILED' },
    { feeBump: true },
    { txHash: fund.txHash },
    { envelopeXdr: fund.envelopeXdr },
    { ledger: fund.ledger },
    { createdAt: fund.createdAt },
    { resultXdr: { ...quote.resultXdr, feeCharged: quote.resultXdr.feeCharged + 1n } },
  ]) {
    Object.assign(quote, original, patch)
    await assert.rejects(measureFees())
  }
})
