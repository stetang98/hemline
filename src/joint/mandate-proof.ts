import { xdr } from '@stellar/stellar-sdk/base'
import { check } from '../offers/trail-replay.ts'
import { checkJointStep, readJointHistory, scenario } from './proof.ts'
import type { RecordJoint } from './types.ts'

/** Check the five calls and actual Testnet charges. The caller verifies deployment and public state. */
export async function verifyMandate(
  contract: string,
  r: RecordJoint,
  manifest?: string,
): Promise<{ ledger: number; fees: string[] }> {
  const rows = await readJointHistory(contract, r, 'mandate', manifest)
  return { ledger: Math.max(...rows.map((row) => row.latestLedger)), fees: rows.map((row) => row.fee) }
}

/** Local consistency only. The archive cannot establish inclusion, close times or XLM charges. */
export async function checkMandateArchive(
  contract: string,
  r: RecordJoint,
  history: typeof import('../../evidence/history/joint.json'),
  manifest?: string,
): Promise<{ calls: number; transfers: number }> {
  check(r.id === history.id, 'No saved Testnet history for this mandate.')
  const plan = scenario(contract, r, 'mandate', manifest)
  check(
    Array.isArray(history.transactions) && history.transactions.length === plan.length,
    'Saved mandate transaction count mismatch.',
  )
  let transfers = 0
  for (const [i, expected] of plan.entries()) {
    const { tx } = expected
    const row = history.transactions[i]
    check(row.ledger === tx.ledger && row.at === tx.at, 'Saved Testnet ledger or time mismatch.')
    // The archive lacks RPC application order. Each call must close in a distinct ledger.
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
    // Exactly one application event ends each verified list. Only USDC transfers precede it.
    transfers += step.events.length - 1
  }
  return { calls: plan.length, transfers }
}
