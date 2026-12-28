import {
  Address,
  Contract,
  hash,
  Networks,
  StrKey,
  Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Api, Server } from '@stellar/stellar-sdk/rpc'
import type { Tx } from '../types.ts'

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

async function lookup(server: Server, tx: Tx) {
  const result = await server.getTransaction(tx.hash).catch(() => {
    throw new Error('Testnet transaction history unavailable. Please retry.')
  })
  if (result.status === Api.GetTransactionStatus.NOT_FOUND) {
    throw new Error(
      tx.ledger < result.oldestLedger
        ? 'Transaction history outside Testnet RPC retention.'
        : 'Transaction missing from Testnet RPC.',
    )
  }
  check(
    result.status === Api.GetTransactionStatus.SUCCESS && result.resultXdr.result.type === 'txSuccess',
    'Transaction failed on Testnet.',
  )
  const { ledger, latestLedger, applicationOrder, envelopeXdr, resultMetaXdr: meta, returnValue } = result
  check(
    result.txHash === tx.hash &&
      ledger === tx.ledger &&
      String(result.createdAt) === String(tx.at) &&
      Number.isSafeInteger(applicationOrder) &&
      Number.isSafeInteger(latestLedger) &&
      latestLedger >= ledger &&
      result.oldestLedger <= ledger,
    'Testnet transaction hash, ledger or time mismatch.',
  )
  check(result.feeBump === false && envelopeXdr.type === 'envelopeTypeTx', 'Unsupported Testnet envelope.')
  const envelope = TransactionBuilder.fromXDR(envelopeXdr, Networks.TESTNET)
  check(
    envelope instanceof Transaction && new xdr.Hash(envelope.hash()).toString() === tx.hash,
    'Testnet envelope hash mismatch.',
  )
  const [op] = envelope.operations
  const source = envelope.source
  check(
    envelope.operations.length === 1 &&
      op.type === 'invokeHostFunction' &&
      op.func.type === 'hostFunctionTypeInvokeContract' &&
      (!op.source || op.source === source) &&
      StrKey.isValidEd25519PublicKey(source) &&
      op.auth,
    'Unsupported Testnet operation or source.',
  )

  // The operation result commits to its return value and ordered contract events.
  check(
    meta.type === 'v4' &&
      meta.v4.operations.length === 1 &&
      meta.v4.sorobanMeta?.returnValue?.type === 'scvVoid' &&
      returnValue?.type === 'scvVoid',
    'Unexpected Testnet operation metadata.',
  )
  const [{ events }] = meta.v4.operations
  const reported = result.events.contractEventsXdr
  check(
    reported.length === 1 &&
      reported[0].length === events.length &&
      events.every((event, i) => event.equals(reported[0][i])),
    'Inconsistent Testnet event history.',
  )
  const preimage = new xdr.InvokeHostFunctionSuccessPreImage({ returnValue, events })
  const success = xdr.InvokeHostFunctionResult.invokeHostFunctionSuccess(hash(preimage.toXdr()))
  const { results } = result.resultXdr.result
  check(
    results.length === 1 &&
      results[0].equals(xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(success))),
    'Testnet operation result does not match its events.',
  )
  return { tx, source, call: op.func.invokeContract, auth: op.auth, events, latestLedger, applicationOrder }
}

export type Step = Awaited<ReturnType<typeof lookup>>

export async function history(contract: string, token: string, transactions: Tx[]) {
  const instance = new Contract(contract).getFootprint()
  check(
    Array.isArray(transactions) && transactions.length >= 1 && transactions.length <= 18,
    'Expected a quote, optional funding and up to 16 line actions.',
  )
  const refs = transactions.map(({ hash, ledger, at }) => {
    check(
      typeof hash === 'string' &&
        /^[0-9a-f]{64}$/.test(hash) &&
        Number.isSafeInteger(ledger) &&
        ledger > 0 &&
        Number.isSafeInteger(at) &&
        at > 0,
      'Invalid Testnet transaction reference.',
    )
    return { hash, ledger, at }
  })
  check(new Set(refs.map((t) => t.hash)).size === refs.length, 'Duplicate Testnet transaction.')
  const server = new Server('https://soroban-testnet.stellar.org', { timeout: 12000 })
  check((await server.getNetwork()).passphrase === Networks.TESTNET, 'Wrong Stellar network.')
  const steps = await Promise.all(refs.map((tx) => lookup(server, tx)))
  steps.forEach(({ tx, applicationOrder }, i) => {
    if (!i) return
    const prev = steps[i - 1]
    check(
      tx.ledger === prev.tx.ledger
        ? tx.at === prev.tx.at && applicationOrder > prev.applicationOrder
        : tx.ledger > prev.tx.ledger && tx.at > prev.tx.at,
      'Incorrect Testnet transaction order.',
    )
  })

  // An unpaid quote has no SAC event. Check its currency against the instance too.
  const { entries, latestLedger: ledger } = await server.getLedgerEntries(instance)
  check(
    Number.isSafeInteger(ledger) && steps.every((s) => ledger >= s.latestLedger),
    'Testnet RPC returned a stale ledger. Please retry.',
  )
  const [entry] = entries
  check(
    entries.length === 1 && entry.key.equals(instance) && entry.val.type === 'contractData',
    'Testnet contract instance unavailable.',
  )
  const data = entry.val.contractData
  const expected = new xdr.ScMapEntry({
    key: xdr.ScVal.scvSymbol('token'),
    val: new Address(token).toScVal(),
  })
  check(
    xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(data)).equals(instance) &&
      data.val.type === 'scvContractInstance' &&
      data.val.instance.storage?.length === 1 &&
      data.val.instance.storage[0].equals(expected),
    'Wrong Testnet contract or currency.',
  )
  return { ledger, steps }
}
