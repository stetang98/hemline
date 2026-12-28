import { hash, Networks, StrKey, Transaction, TransactionBuilder, xdr } from '@stellar/stellar-sdk/base'
import { Api, Server } from '@stellar/stellar-sdk/rpc'
import type { Receipt } from './types.ts'
import { checkChanges, currentOrder } from './audit/ledger.ts'
import { check, checkEvents, plan, type Step, type Transfer } from './audit/plan.ts'

function authorization(call: xdr.InvokeContractArgs, subInvocations: xdr.SorobanAuthorizedInvocation[] = []) {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations,
  })
}

export function checkEnvelope(step: Step, envelope: xdr.TransactionEnvelope) {
  check(envelope.type === 'envelopeTypeTx', 'Unsupported Testnet envelope.')
  const tx = TransactionBuilder.fromXDR(envelope, Networks.TESTNET)
  check(
    tx instanceof Transaction && new xdr.Hash(tx.hash()).toString() === step.tx.hash,
    'Testnet envelope hash mismatch.',
  )
  const [op] = tx.operations
  check(
    tx.operations.length === 1 &&
      op.type === 'invokeHostFunction' &&
      op.func.type === 'hostFunctionTypeInvokeContract' &&
      (!op.source || op.source === tx.source) &&
      StrKey.isValidEd25519PublicKey(tx.source),
    'Unsupported Testnet transaction shape.',
  )
  check(op.func.invokeContract.equals(step.call), 'Wrong Hemline invocation or arguments.')
  const auth = op.auth
  if (step.source) {
    const children = step.authorizedTransfer ? [authorization(step.authorizedTransfer)] : []
    check(
      tx.source === step.source &&
        auth?.length === 1 &&
        auth[0].credentials.type === 'sorobanCredentialsSourceAccount' &&
        auth[0].rootInvocation.equals(authorization(step.call, children)),
      'Unexpected payment or refund authorization.',
    )
  } else {
    check(auth?.length === 0, 'Unexpected authorization for permissionless settlement.')
  }
  return tx
}

export function checkResult(step: Step, events: xdr.ContractEvent[], result: xdr.OperationResult) {
  checkEvents(step, events)
  const preimage = new xdr.InvokeHostFunctionSuccessPreImage({ returnValue: xdr.ScVal.scvVoid(), events })
  const success = xdr.InvokeHostFunctionResult.invokeHostFunctionSuccess(hash(preimage.toXdr()))
  check(
    result.equals(xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(success))),
    'Testnet operation result does not match its events.',
  )
}

export async function readStep(server: Server, id: xdr.ScVal, step: Step, previous?: Step) {
  const { tx } = step
  const result = await server.getTransaction(tx.hash).catch(() => {
    throw new Error('Testnet transaction history unavailable. Please retry.')
  })
  if (result.status === Api.GetTransactionStatus.NOT_FOUND) {
    throw new Error(
      tx.ledger < result.oldestLedger
        ? 'Transaction history unavailable outside Testnet RPC retention.'
        : 'Transaction history unavailable. Transaction missing from Testnet RPC.',
    )
  }
  check(
    result.status === Api.GetTransactionStatus.SUCCESS && result.resultXdr.result.type === 'txSuccess',
    'Transaction failed on Testnet.',
  )
  check(
    result.txHash === tx.hash &&
      result.ledger === tx.ledger &&
      String(result.createdAt) === String(tx.at) &&
      result.latestLedger >= tx.ledger &&
      result.oldestLedger <= tx.ledger,
    'Testnet transaction hash, ledger or time mismatch.',
  )
  check(result.feeBump === false, 'Unsupported Testnet envelope.')
  checkEnvelope(step, result.envelopeXdr)
  const meta = result.resultMetaXdr
  check(
    meta.type === 'v4' &&
      meta.v4.operations.length === 1 &&
      meta.v4.sorobanMeta?.returnValue?.type === 'scvVoid' &&
      result.returnValue?.type === 'scvVoid',
    'Unsupported Testnet transaction metadata.',
  )
  // Transaction-level fees are separate from the operation's contract transfers.
  const fees = result.events?.transactionEventsXdr
  check(
    fees?.length === meta.v4.events.length &&
      meta.v4.events.every(
        (entry, i) =>
          entry.equals(fees[i]) && entry.event.body.value.topics[0]?.equals(xdr.ScVal.scvSymbol('fee')),
      ),
    'Unexpected Testnet transaction events.',
  )
  const [{ changes, events }] = meta.v4.operations
  const reported = result.events?.contractEventsXdr
  check(
    reported?.length === 1 &&
      reported[0].length === events.length &&
      events.every((event, i) => event.equals(reported[0][i])),
    'Testnet events differ from transaction metadata.',
  )
  const results = result.resultXdr.result.results
  check(results.length === 1, 'Unexpected number of Testnet operation results.')
  checkResult(step, events, results[0])
  checkChanges(changes, id, step, previous)
  const { ledger, latestLedger, applicationOrder, createdAt, envelopeXdr } = result
  return {
    ledger,
    latestLedger,
    applicationOrder,
    createdAt,
    envelopeXdr,
    operationResult: results[0],
    changes,
    events,
  }
}

/** Verify one receipt against public Testnet RPC. No wallet, simulations or writes. */
export async function audit(r: Receipt): Promise<{ ledger: number; transfers: Transfer[] }> {
  const { id, steps } = plan(structuredClone(r))
  const server = new Server('https://soroban-testnet.stellar.org', { timeout: 12000 })
  const network = await server.getNetwork().catch(() => {
    throw new Error('Testnet RPC unavailable. Please retry.')
  })
  check(network.passphrase === Networks.TESTNET, 'Wrong Stellar network.')
  const results = await Promise.all(steps.map((step, i) => readStep(server, id, step, steps[i - 1])))
  results.forEach((result, i) => {
    const prior = results[i - 1]
    if (prior?.ledger === result.ledger)
      check(prior.applicationOrder < result.applicationOrder, 'Incorrect transaction order within a ledger.')
  })
  // Read state last, so a newer action during verification invalidates the receipt.
  const ledger = await currentOrder(
    server,
    id,
    steps.at(-1)!,
    Math.max(...results.map((r) => r.latestLedger)),
  )
  return { ledger, transfers: steps.flatMap((s) => s.transfers) }
}
