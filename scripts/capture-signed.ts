/** Run with npx tsx scripts/capture-signed.ts while Testnet RPC retains both signed orders. */
import { writeFile } from 'node:fs/promises'
import { Networks } from '@stellar/stellar-sdk/base'
import usdc from '../evidence/usdc-order.json' with { type: 'json' }
import xlm from '../evidence/xlm-order.json' with { type: 'json' }
import deployments from '../src/offers/deployments.ts'
import type { Entry } from '../src/offers/model.ts'
import { assetFor, checkSignature, replay } from '../src/offers/trail-replay.ts'
import { history } from '../src/offers/trail-rpc.ts'

async function capture(entry: Entry) {
  const { currency, id } = entry
  const { contract } = deployments[currency]
  const token = assetFor(currency).contractId(Networks.TESTNET)
  const { steps } = await history(contract, token, entry.transactions)
  replay(contract, entry, steps)
  steps.forEach(checkSignature)
  const transactions = steps.map(({ tx, envelope, operationResult, events }) => ({
    ledger: tx.ledger,
    at: tx.at,
    envelopeXdr: envelope.toXdr(),
    operationResultXdr: operationResult.toXdr('base64'),
    eventsXdr: events.map((event) => event.toXdr('base64')),
  }))
  return { currency, id, transactions }
}

// Check both histories before replacing either file.
const captures = await Promise.all(([usdc, xlm] as Entry[]).map(capture))
for (const data of captures) {
  const name = 'signed-' + data.currency.toLowerCase() + '.json'
  await writeFile(
    new URL('../evidence/history/' + name, import.meta.url),
    JSON.stringify(data, null, 2) + '\n',
  )
  console.log('Saved Testnet history for', data.currency, data.id)
}
