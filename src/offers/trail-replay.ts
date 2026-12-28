import {
  Address,
  Asset,
  hash,
  Keypair,
  Networks,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk/base'
import { destination, orderId } from '../chain/codec.ts'
import { fee } from '../money.ts'
import type { Tx } from '../types.ts'
import { encodeTerms } from './codec.ts'
import { issuer, type Currency, type Entry } from './model.ts'

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const assets = { XLM: Asset.native(), USDC: new Asset('USDC', issuer) }
export function assetFor(currency: Currency) {
  check(currency === 'USDC' || currency === 'XLM', 'Unsupported Testnet currency.')
  return assets[currency]
}

export function references(transactions: Tx[]) {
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
  return refs
}

export function checkStep(
  tx: Tx,
  envelopeXdr: xdr.TransactionEnvelope,
  operationResult: xdr.OperationResult,
  events: xdr.ContractEvent[],
) {
  check(envelopeXdr.type === 'envelopeTypeTx', 'Unsupported Testnet envelope.')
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

  // The successful operation commits to the void return value and ordered contract events.
  const preimage = new xdr.InvokeHostFunctionSuccessPreImage({ returnValue: xdr.ScVal.scvVoid(), events })
  const success = xdr.InvokeHostFunctionResult.invokeHostFunctionSuccess(hash(preimage.toXdr()))
  check(
    operationResult.equals(xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(success))),
    'Testnet operation result does not match its events.',
  )
  return { tx, source, call: op.func.invokeContract, auth: op.auth, events, envelope, operationResult }
}

export type Step = ReturnType<typeof checkStep>

// The saved examples each use one direct source signature. Transaction hashes exclude signatures.
export function checkSignature({ envelope, tx }: Step) {
  const bounds = envelope.timeBounds
  check(
    bounds && BigInt(bounds.minTime) <= tx.at && tx.at <= BigInt(bounds.maxTime),
    'Saved transaction time outside signed time bounds.',
  )
  const key = Keypair.fromPublicKey(envelope.source)
  const [sig] = envelope.signatures
  check(
    envelope.signatures.length === 1 &&
      sig.hint.equals(new xdr.SignatureHint(key.signatureHint())) &&
      key.verify(envelope.hash(), sig.signature),
    'Invalid saved Testnet source signature.',
  )
}

const eventNames = { quote: 'quoted', fund: 'funded', refund: 'refunded', settle: 'settled' }
type Transfer = { from: string; to: string; stroops: string }
type Row = Tx & { kind: keyof typeof eventNames; source: string; index?: number; transfers: Transfer[] }
const { scvSymbol: symbol, scvU32: u32, scvU64: u64 } = xdr.ScVal
const address = (s: string) => new Address(s).toScVal()
const amount = (n: bigint) => nativeToScVal(n, { type: 'i128' })
const transfer = (from: string, to: string, n: bigint): Transfer => ({ from, to, stroops: n.toString() })

function fields(values: Record<string, xdr.ScVal>) {
  return xdr.ScVal.scvMap(
    Object.keys(values)
      .sort()
      .map((key) => new xdr.ScMapEntry({ key: symbol(key), val: values[key] })),
  )
}

function event(emitter: string, topics: xdr.ScVal[], data: xdr.ScVal) {
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(),
    contractId: new xdr.ContractId(StrKey.decodeContract(emitter)),
    type: xdr.ContractEventType.contract,
    body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics, data })),
  })
}

function call(contract: string, functionName: string, ...args: xdr.ScVal[]) {
  return new xdr.InvokeContractArgs({
    contractAddress: new Address(contract).toScAddress(),
    functionName,
    args,
  })
}

function authorization(call: xdr.InvokeContractArgs, subInvocations: xdr.SorobanAuthorizedInvocation[] = []) {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations,
  })
}

export function replay(contract: string, entry: Omit<Entry, 'transactions'>, steps: Step[]) {
  const { id, currency, order } = entry
  const key = orderId(id)
  const asset = assetFor(currency)
  const token = asset.contractId(Networks.TESTNET)
  const [quote, fund, ...actions] = steps
  const { seller, terms, expires, funded } = entry.quote
  const validFor = expires - quote.tx.at
  check(funded === !!fund && funded === !!order, 'Funding history differs from the Testnet quote.')
  check(Number.isSafeInteger(expires) && validFor >= 60 && validFor <= 86_400, 'Invalid quote expiry.')
  check(
    terms.every((t) => t.creator !== contract),
    'The escrow cannot be a creator.',
  )
  const total = terms.reduce((sum, t) => sum + BigInt(t.gross), 0n)
  check(total <= 10_000_000_000_000n, 'Quote exceeds the Testnet cart limit.')
  const sellerAddr = address(seller)
  const route = address(destination(contract, id))
  const rows: Row[] = []

  function record(
    step: Step,
    kind: Row['kind'],
    args: xdr.ScVal[],
    data: xdr.ScVal,
    transfers: Transfer[] = [],
    index?: number,
  ) {
    const { source, auth, events } = step
    const invocation = call(contract, kind, key, ...args)
    check(step.call.equals(invocation), 'Incorrect ' + kind + ' invocation or arguments.')
    if (kind === 'settle') {
      check(auth.length === 0, 'Unexpected authorization for permissionless settlement.')
    } else {
      const debit =
        kind === 'fund' ? [authorization(call(token, 'transfer', address(source), route, amount(total)))] : []
      check(
        source === (kind === 'fund' ? order?.buyer : seller) &&
          auth.length === 1 &&
          auth[0].credentials.type === 'sorobanCredentialsSourceAccount' &&
          auth[0].rootInvocation.equals(authorization(invocation, debit)),
        'Incorrect ' + kind + ' source or authorization.',
      )
    }
    check(events.length === transfers.length + 1, 'Missing or extra Testnet events.')
    transfers.forEach(({ from, to, stroops }, i) => {
      const value = amount(BigInt(stroops))
      const payment = kind === 'fund' ? fields({ amount: value, to_muxed_id: key }) : value
      const topics = [symbol('transfer'), address(from), address(to), xdr.ScVal.scvString(asset.toString())]
      check(events[i].equals(event(token, topics, payment)), 'Incorrect SAC transfer, amount or muxed ID.')
    })
    const eventTopics: xdr.ScVal[] = [symbol(eventNames[kind]), key]
    if (index !== undefined) eventTopics.push(u32(index))
    check(events.at(-1)!.equals(event(contract, eventTopics, data)), 'Incorrect Hemline ' + kind + ' event.')
    rows.push({ ...step.tx, kind, source, ...(index !== undefined && { index }), transfers })
  }

  record(
    quote,
    'quote',
    [sellerAddr, encodeTerms(terms), u32(validFor)],
    fields({ seller: sellerAddr, total: amount(total), expires: u64(BigInt(expires)) }),
  )
  if (!order) return rows

  const { buyer, opened, lines } = order
  check(opened === fund.tx.at && opened < expires, 'Funding time differs from order or quote expired.')
  check(
    order.seller === seller &&
      lines.length === terms.length &&
      terms.every((term, i) => {
        const line = lines[i]
        return (
          line.creator === term.creator &&
          line.gross === term.gross &&
          line.bps === term.bps &&
          line.unlock === opened + term.window
        )
      }),
    'Order differs from the seller’s quote.',
  )
  record(
    fund,
    'fund',
    [route, address(buyer)],
    fields({ buyer: address(buyer), seller: sellerAddr, total: amount(total), opened: u64(BigInt(opened)) }),
    [transfer(buyer, contract, total)],
  )

  const statuses = lines.map(() => 0)
  for (const action of actions) {
    const kind = action.call.functionName.toString()
    const arg = action.call.args[1]
    check((kind === 'refund' || kind === 'settle') && arg?.type === 'scvU32', 'Unexpected line action.')
    const index = arg.u32
    check(statuses[index] === 0, 'Invalid or already closed line.')
    const line = lines[index]
    check(
      kind === 'refund' ? action.tx.at < line.unlock : action.tx.at >= line.unlock,
      'Transaction violates the line cutoff.',
    )
    const gross = BigInt(line.gross)
    if (kind === 'refund') {
      statuses[index] = 1
      record(
        action,
        kind,
        [arg],
        fields({ buyer: address(buyer), gross: amount(gross) }),
        [transfer(contract, buyer, gross)],
        index,
      )
    } else {
      statuses[index] = 2
      const commission = fee(line)
      const proceeds = gross - commission
      record(
        action,
        kind,
        [arg],
        fields({
          seller: sellerAddr,
          seller_amount: amount(proceeds),
          creator: address(line.creator),
          creator_amount: amount(commission),
        }),
        [transfer(contract, seller, proceeds), transfer(contract, line.creator, commission)].filter(
          (t) => t.stroops !== '0',
        ),
        index,
      )
    }
  }
  check(
    lines.every((l, i) => l.status === statuses[i]),
    'Incomplete or inconsistent Testnet line history.',
  )
  return rows
}
