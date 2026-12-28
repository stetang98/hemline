/** Run with npx tsx scripts/capture-history.ts while Testnet RPC still retains these transactions. */
import { mkdir, writeFile } from 'node:fs/promises'
import { Networks } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import example from '../evidence/example.json' with { type: 'json' }
import capFirst from '../evidence/cap-first.json' with { type: 'json' }
import film from '../evidence/film.json' with { type: 'json' }
import { readStep } from '../src/audit.ts'
import { check, plan } from '../src/audit/plan.ts'
import type { Receipt } from '../src/types.ts'

const server = new Server('https://soroban-testnet.stellar.org', { timeout: 15000 })
check((await server.getNetwork()).passphrase === Networks.TESTNET, 'Wrong Stellar network.')

// Finish every read and consistency check before replacing any saved history.
const captures = []
for (const [name, receipt] of Object.entries({ example, 'cap-first': capFirst, film })) {
  const { id, steps } = plan(receipt as Receipt)
  const transactions = await Promise.all(
    steps.map(async (step, i) => {
      const row = await readStep(server, id, step, steps[i - 1])
      // Ledger numbers are in the writes and hashes derive from envelopes. Only close time needs RPC metadata.
      return {
        at: Number(row.createdAt),
        envelopeXdr: row.envelopeXdr.toXdr('base64'),
        operationResultXdr: row.operationResult.toXdr('base64'),
        changesXdr: row.changes
          .filter((c) => c.type !== 'ledgerEntryRemoved' && c.value.data.type !== 'ttl')
          .map((c) => c.toXdr('base64')),
        eventsXdr: row.events.map((event) => event.toXdr('base64')),
      }
    }),
  )
  captures.push({ name, data: { id: receipt.id, transactions } })
}

const directory = new URL('../evidence/history/', import.meta.url)
await mkdir(directory, { recursive: true })
for (const { name, data } of captures) {
  await writeFile(new URL(name + '.json', directory), JSON.stringify(data, null, 2) + '\n')
  console.log('Saved Testnet history for', name, '•', data.transactions.length, 'transactions')
}
