import { Networks, xdr } from '@stellar/stellar-sdk/base'
import archive from '../../evidence/history/joint.json' with { type: 'json' }
import deployment from '../../evidence/joint-deployment.json' with { type: 'json' }
import { assetFor, check } from '../offers/trail-replay.ts'
import { checkJointStep, scenario } from './proof.ts'
import type { RecordJoint } from './types.ts'

/** Local consistency only. Source signatures do not prove inclusion, close times or execution results. */
export async function checkArchive(record: RecordJoint): Promise<{ calls: number; transfers: number }> {
  const { network, currency, contract, token } = deployment
  check(
    network === 'TESTNET' && currency === 'USDC' && token === assetFor('USDC').contractId(Networks.TESTNET),
    'Unexpected joint deployment.',
  )
  check(record.id === archive.id, 'No saved Testnet history for this joint order.')
  const plan = scenario(contract, record)
  check(archive.transactions.length === plan.length, 'Saved joint transaction count mismatch.')
  let transfers = 0
  for (const [i, expected] of plan.entries()) {
    const { tx } = expected
    const row = archive.transactions[i]
    check(row.ledger === tx.ledger && row.at === tx.at, 'Saved Testnet ledger or time mismatch.')
    // Each archived call closed in a distinct ledger. No application order is saved.
    if (i) {
      const prior = plan[i - 1].tx
      check(tx.ledger > prior.ledger && tx.at > prior.at, 'Incorrect Testnet transaction order.')
    }
    const step = checkJointStep(
      expected,
      xdr.TransactionEnvelope.fromXdr(row.envelopeXdr, 'base64'),
      xdr.OperationResult.fromXdr(row.operationResultXdr, 'base64'),
      row.eventsXdr.map((event) => xdr.ContractEvent.fromXdr(event, 'base64')),
    )
    // Every matched list ends with exactly one joint event, preceded only by USDC transfers.
    transfers += step.events.length - 1
  }
  return { calls: plan.length, transfers }
}
