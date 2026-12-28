import { Keypair, xdr } from '@stellar/stellar-sdk/base'
import example from '../evidence/history/example.json' with { type: 'json' }
import capFirst from '../evidence/history/cap-first.json' with { type: 'json' }
import film from '../evidence/history/film.json' with { type: 'json' }
import { checkEnvelope, checkResult } from './audit.ts'
import { checkChanges } from './audit/ledger.ts'
import { check, plan, type Transfer } from './audit/plan.ts'
import type { Receipt } from './types.ts'

/** Local consistency only. Ledger inclusion, exact close times and current state require independent evidence. */
export async function checkArchive(receipt: Receipt): Promise<{ transfers: Transfer[] }> {
  const archive = [example, capFirst, film].find((a) => a.id === receipt.id)
  check(archive, 'No saved Testnet history for this order.')
  const { id, steps } = plan(receipt)
  check(archive.transactions.length === steps.length, 'Saved transaction count differs from the receipt.')
  steps.forEach((step, i) => {
    const row = archive.transactions[i]
    check(row.at === step.tx.at, 'Saved transaction time differs from the receipt.')
    const tx = checkEnvelope(step, xdr.TransactionEnvelope.fromXdr(row.envelopeXdr, 'base64'))
    const bounds = tx.timeBounds
    check(
      bounds && BigInt(bounds.minTime) <= row.at && row.at <= BigInt(bounds.maxTime),
      'Saved transaction time outside signed time bounds.',
    )
    // These nine calls each have one direct source signature. The envelope hash excludes signatures.
    const source = Keypair.fromPublicKey(tx.source)
    const [signature] = tx.signatures
    check(
      tx.signatures.length === 1 &&
        signature.hint.equals(new xdr.SignatureHint(source.signatureHint())) &&
        source.verify(tx.hash(), signature.signature),
      'Invalid saved Testnet signature.',
    )
    const events = row.eventsXdr.map((s) => xdr.ContractEvent.fromXdr(s, 'base64'))
    checkResult(step, events, xdr.OperationResult.fromXdr(row.operationResultXdr, 'base64'))
    const changes = row.changesXdr.map((s) => xdr.LedgerEntryChange.fromXdr(s, 'base64'))
    checkChanges(changes, id, step, steps[i - 1])
  })
  return { transfers: steps.flatMap((s) => s.transfers) }
}
