import { Networks, xdr } from '@stellar/stellar-sdk/base'
import usdc from '../../evidence/history/signed-usdc.json' with { type: 'json' }
import xlm from '../../evidence/history/signed-xlm.json' with { type: 'json' }
import deployments from './deployments.ts'
import type { Entry } from './model.ts'
import { assetFor, check, checkSignature, checkStep, references, replay } from './trail-replay.ts'

/** Local consistency only. Source signatures do not attest to ledger inclusion, close times or results. */
export async function checkSignedArchive(e: Entry): Promise<{ calls: number; transfers: number }> {
  const archive = [usdc, xlm].find((a) => a.currency === e.currency && a.id === e.id)
  check(archive, 'No saved Testnet history for this signed order.')
  const { network, currency, contract, token } = deployments[e.currency]
  check(
    network === 'TESTNET' &&
      currency === e.currency &&
      token === assetFor(e.currency).contractId(Networks.TESTNET),
    'Unexpected signed order deployment.',
  )
  const refs = references(e.transactions)
  check(archive.transactions.length === refs.length, 'Saved transaction count differs from the signed order.')
  const steps = refs.map((tx, i) => {
    const row = archive.transactions[i]
    check(row.ledger === tx.ledger && row.at === tx.at, 'Saved Testnet ledger or time mismatch.')
    // In both examples each transaction closed in a separate ledger.
    if (i)
      check(tx.ledger > refs[i - 1].ledger && tx.at > refs[i - 1].at, 'Incorrect Testnet transaction order.')
    const step = checkStep(
      tx,
      xdr.TransactionEnvelope.fromXdr(row.envelopeXdr, 'base64'),
      xdr.OperationResult.fromXdr(row.operationResultXdr, 'base64'),
      row.eventsXdr.map((event) => xdr.ContractEvent.fromXdr(event, 'base64')),
    )
    checkSignature(step)
    return step
  })
  const rows = replay(contract, e, steps)
  return { calls: rows.length, transfers: rows.flatMap((r) => r.transfers).length }
}
