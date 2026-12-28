/** npx tsx scripts/verify-six.ts [--offline] [directory containing six.json and history/six.json] */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { Networks, xdr } from '@stellar/stellar-sdk/base'
import { attest } from '../src/attest.ts'
import { amount, fee, totals, unit } from '../src/money.ts'
import { balances } from '../src/offers/accounts.ts'
import offers from '../src/offers/deployments.ts'
import type { Entry } from '../src/offers/model.ts'
import { assetFor, checkSignature, checkStep, references, replay } from '../src/offers/trail-replay.ts'
import { verifyTrail } from '../src/offers/trail.ts'

const { contract, token, network } = offers.USDC
type History = typeof import('../evidence/history/signed-usdc.json')

// Invented prices. Only the 10% fees enter escrow. Each surviving fee goes entirely to one creator.
export function sixTerms(creator: string) {
  return [10n, 12n, 14n, 16n, 18n, 20n].map((price, index) => ({
    creator,
    gross: fee({ gross: (price * unit).toString(), bps: 1000 }).toString(),
    bps: 10_000,
    window: index < 5 ? 300 : 15,
  }))
}

export function checkSix(entry: Entry, saved: History) {
  assert.equal(network, 'TESTNET')
  assert.equal(token, assetFor('USDC').contractId(Networks.TESTNET))
  assert.equal(entry.currency, 'USDC')
  assert.equal(saved.currency, entry.currency)
  assert.equal(saved.id, entry.id)
  const refs = references(entry.transactions)
  assert.equal(refs.length, 8)
  assert.equal(saved.transactions.length, refs.length)
  const steps = refs.map((tx, i) => {
    const row = saved.transactions[i]
    assert.equal(row.ledger, tx.ledger)
    assert.equal(row.at, tx.at)
    if (i) assert.ok(tx.ledger > refs[i - 1].ledger && tx.at > refs[i - 1].at)
    const step = checkStep(
      tx,
      xdr.TransactionEnvelope.fromXdr(row.envelopeXdr, 'base64'),
      xdr.OperationResult.fromXdr(row.operationResultXdr, 'base64'),
      row.eventsXdr.map((event) => xdr.ContractEvent.fromXdr(event, 'base64')),
    )
    checkSignature(step)
    return step
  })
  const rows = replay(contract, entry, steps)
  const { order } = entry
  assert.ok(order)
  const creator = order.lines[0].creator
  assert.deepEqual(entry.quote.terms, sixTerms(creator))
  assert.equal(order.buyer, order.seller)
  assert.deepEqual(
    order.lines.map((line) => line.status),
    [1, 1, 1, 1, 1, 2],
  )
  const visitor = rows.find((row) => row.kind === 'settle')!.source
  assert.equal(new Set([order.seller, creator, visitor]).size, 3)
  const transfers = rows.flatMap((row) => row.transfers).length
  assert.equal(transfers, 7)
  const result = totals(order)
  assert.deepEqual(result, {
    paid: 9n * unit,
    returned: 7n * unit,
    creators: 2n * unit,
    seller: 0n,
    held: 0n,
  })
  return { rows, transfers, result, accounts: [order.seller, creator, visitor] }
}

export async function verifySix(entry: Entry, saved: History, offline = false) {
  const { rows, transfers, result, accounts } = checkSix(entry, saved)
  console.log('Test USDC', entry.id, rows.length, 'calls,', transfers, 'transfers')
  console.log(
    'Reserved',
    amount(result.paid),
    'voided',
    amount(result.returned),
    'creator',
    amount(result.creators),
    'held',
    amount(result.held),
  )
  if (offline) {
    console.log(
      'Saved signatures and replay agree. No proof of inclusion, execution, times or current balances.',
    )
    return
  }
  await attest('USDC')
  const live = await verifyTrail(contract, entry.id, 'USDC', entry.transactions, entry)
  assert.deepEqual(live.rows, rows)
  console.log('Reconciled with Testnet at ledger', live.ledger)
  // Horizon can lag the last RPC confirmation.
  const expected = [result.returned, result.creators, 0n].map(String)
  for (let attempt = 0; ; attempt++) {
    const current = await Promise.all(accounts.map(async (address) => (await balances(address)).usdc))
    if (attempt < 4 && current.some((value, i) => value !== expected[i])) {
      await wait(1500)
      continue
    }
    assert.deepEqual(current, expected)
    console.log('Store, creator and visitor balances in USDC stroops', current)
    return
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const dir = args.find((arg) => arg !== '--offline') ?? 'evidence'
  const load = async (file: string) => JSON.parse(await readFile(join(dir, file), 'utf8'))
  await verifySix(await load('six.json'), await load('history/six.json'), args.includes('--offline'))
}
