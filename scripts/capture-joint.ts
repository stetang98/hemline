/** Read only the four published Testnet transactions while RPC still retains them. */
import { writeFile } from 'node:fs/promises'
import deployment from '../evidence/joint-deployment.json' with { type: 'json' }
import record from '../evidence/joint-order.json' with { type: 'json' }
import { readJointHistory } from '../src/joint/proof.ts'
import type { RecordJoint } from '../src/joint/types.ts'

const rows = await readJointHistory(deployment.contract, record as RecordJoint)
const transactions = rows.map(({ tx, envelope, operationResult, events }) => ({
  ledger: tx.ledger,
  at: tx.at,
  envelopeXdr: envelope.toXdr(),
  operationResultXdr: operationResult.toXdr('base64'),
  eventsXdr: events.map((event) => event.toXdr('base64')),
}))
await writeFile(
  new URL('../evidence/history/joint.json', import.meta.url),
  JSON.stringify({ id: record.id, transactions }, null, 2) + '\n',
)
console.log('Saved Testnet history for joint order', record.id)
