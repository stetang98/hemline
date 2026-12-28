/** Read the eight published transactions from Testnet. Print only a complete report. */
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { Networks, scValToNative } from '@stellar/stellar-sdk/base'
import { Api, Server } from '@stellar/stellar-sdk/rpc'
import usdc from '../evidence/usdc-order.json' with { type: 'json' }
import xlm from '../evidence/xlm-order.json' with { type: 'json' }
import deployments from '../src/offers/deployments.ts'
import type { Entry } from '../src/offers/model.ts'
import { checkSignature, checkStep, references, replay } from '../src/offers/trail-replay.ts'
import type { Tx } from '../src/types.ts'

async function readFee(server: Server, tx: Tx) {
  const r = await server.getTransaction(tx.hash)
  if (r.status === Api.GetTransactionStatus.NOT_FOUND)
    throw Error(
      tx.hash + (tx.ledger < r.oldestLedger ? ' outside Testnet RPC retention' : ' missing from RPC'),
    )
  assert.equal(r.status, Api.GetTransactionStatus.SUCCESS)
  assert.equal(r.txHash, tx.hash)
  assert.equal(r.ledger, tx.ledger)
  assert.equal(String(r.createdAt), String(tx.at))
  assert.equal(r.feeBump, false)
  const { result, feeCharged } = r.resultXdr
  assert.equal(result.type, 'txSuccess')
  assert.equal(result.results.length, 1)
  const step = checkStep(tx, r.envelopeXdr, result.results[0], r.events.contractEventsXdr[0])
  checkSignature(step)

  // The transaction-level fee events include negative adjustments for unused resources.
  const net = r.events.transactionEventsXdr.reduce((sum, { event }) => {
    const { topics, data } = event.body.value
    assert.deepEqual(topics.map(scValToNative), ['fee', step.source])
    return sum + scValToNative(data)
  }, 0n)
  assert.ok(feeCharged > 0n && feeCharged <= BigInt(step.envelope.fee))
  assert.equal(feeCharged, net)
  return { ...step, feeCharged }
}

async function orderFees(server: Server, entry: Entry) {
  const { currency, id, transactions } = entry
  const { network, contract } = deployments[currency]
  assert.equal(network, 'TESTNET')
  const steps = await Promise.all(references(transactions).map((tx) => readFee(server, tx)))
  const rows = replay(contract, entry, steps)
  assert.deepEqual(
    rows.map((row) => row.kind),
    ['quote', 'fund', 'settle', 'refund'],
  )

  const paid = new Map<string, bigint>()
  const calls = rows.map(({ kind, source, hash, ledger, at }, i) => {
    const fee = steps[i].feeCharged
    paid.set(source, (paid.get(source) ?? 0n) + fee)
    return { kind, source, hash, ledger, at, feeChargedStroops: fee.toString() }
  })
  assert.equal(paid.size, 3)
  const bySource = Array.from(paid, ([source, fee]) => ({
    source,
    role: source === entry.quote.seller ? 'seller' : source === entry.order?.buyer ? 'buyer' : 'visitor',
    stroops: fee.toString(),
  }))
  const total = steps.reduce((sum, step) => sum + step.feeCharged, 0n)
  return { currency, id, calls, bySource, totalStroops: total.toString() }
}

export async function measureFees() {
  const server = new Server('https://soroban-testnet.stellar.org', { timeout: 12000 })
  assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET, 'Wrong Stellar network')
  const orders = await Promise.all(([usdc, xlm] as Entry[]).map((entry) => orderFees(server, entry)))
  return { network: 'TESTNET', feeAsset: 'XLM', orders }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await measureFees(), null, 2))
