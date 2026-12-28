import { Address, Asset, Networks, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk/base'
import deployment from '../../evidence/deployment.json' with { type: 'json' }
import { destination, encodeTerms, orderId } from '../chain/codec.ts'
import { fee, totals } from '../money.ts'
import type { Receipt, Tx } from '../types.ts'

export type Transfer = Omit<Tx, 'at'> & {
  kind: 'fund' | 'refund' | 'seller' | 'creator'
  index: number
  from: string
  to: string
  stroops: string
}

export type Step = {
  tx: Tx
  source?: string
  call: xdr.InvokeContractArgs
  authorizedTransfer?: xdr.InvokeContractArgs
  events: xdr.ContractEvent[]
  state: xdr.ScVal
  transfers: Transfer[]
}

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export const escrow = deployment.contract
export const native = Asset.native().contractId(Networks.TESTNET)
const { scvSymbol: symbol, scvU32: u32, scvU64: u64, scvVec: vec } = xdr.ScVal
const address = (s: string) => new Address(s).toScVal()
const amount = (n: bigint) => nativeToScVal(n, { type: 'i128' })

// Compare full XDR so widths, address types, map keys and topic order all matter.
function fields(values: Record<string, xdr.ScVal>) {
  return xdr.ScVal.scvMap(
    Object.keys(values)
      .sort()
      .map((key) => new xdr.ScMapEntry({ key: symbol(key), val: values[key] })),
  )
}

function call(contract: string, functionName: string, ...args: xdr.ScVal[]) {
  return new xdr.InvokeContractArgs({
    contractAddress: new Address(contract).toScAddress(),
    functionName,
    args,
  })
}

function event(emitter: string, topics: xdr.ScVal[], data: xdr.ScVal) {
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(),
    contractId: new xdr.ContractId(StrKey.decodeContract(emitter)),
    type: xdr.ContractEventType.contract,
    body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics, data })),
  })
}

function validTx(tx: Tx) {
  return (
    typeof tx?.hash === 'string' &&
    /^[0-9a-f]{64}$/.test(tx.hash) &&
    Number.isSafeInteger(tx.ledger) &&
    tx.ledger > 0 &&
    Number.isSafeInteger(tx.at) &&
    tx.at > 0
  )
}

export function plan(r: Receipt) {
  check(r.contract === escrow && deployment.token === native, 'Unexpected Testnet deployment.')
  const id = orderId(r.id)
  check(r.destination === destination(escrow, r.id), 'Incorrect muxed payment destination.')
  const { funding, actions, order } = r
  const { buyer, seller, opened, lines } = order
  check(validTx(funding), 'Funding history unavailable. Refresh this receipt from Testnet.')
  check(opened === funding.at, 'Funding time differs from the order.')
  check(Array.isArray(lines) && lines.length > 0 && lines.length <= 16, 'Invalid item count.')
  check(Array.isArray(actions) && actions.length <= lines.length, 'Invalid action history.')
  const recipients = [seller, ...lines.map((l) => l.creator)]
  check(
    StrKey.isValidEd25519PublicKey(buyer) &&
      recipients.every(
        (s) => s !== escrow && (StrKey.isValidEd25519PublicKey(s) || StrKey.isValidContract(s)),
      ),
    'Invalid order participant.',
  )
  const terms = encodeTerms(
    lines.map(({ creator, gross, bps, unlock }) => {
      check(Number.isSafeInteger(unlock), 'Invalid item cutoff.')
      return { creator, gross, bps, window: unlock - opened }
    }),
  )
  const { paid } = totals(order)
  check(paid <= 10_000_000_000_000n, 'Order exceeds the Testnet cart limit.')
  const buyerAddr = address(buyer),
    sellerAddr = address(seller),
    route = address(r.destination)
  const statuses = lines.map(() => 0)
  function state() {
    return fields({
      buyer: buyerAddr,
      seller: sellerAddr,
      opened: u64(BigInt(opened)),
      lines: vec(
        lines.map((l, i) =>
          fields({
            creator: address(l.creator),
            gross: amount(BigInt(l.gross)),
            bps: u32(l.bps),
            unlock: u64(BigInt(l.unlock)),
            status: u32(statuses[i]),
          }),
        ),
      ),
    })
  }

  function step(tx: Tx, method: string, args: xdr.ScVal[], source?: string): Step {
    return { tx, source, call: call(escrow, method, id, ...args), state: state(), events: [], transfers: [] }
  }
  function transfer(s: Step, kind: Transfer['kind'], index: number, from: string, to: string, value: bigint) {
    if (value === 0n) return
    const { hash, ledger } = s.tx
    s.transfers.push({ kind, index, from, to, stroops: value.toString(), hash, ledger })
    const data = kind === 'fund' ? fields({ amount: amount(value), to_muxed_id: id }) : amount(value)
    s.events.push(
      event(native, [symbol('transfer'), address(from), address(to), xdr.ScVal.scvString('native')], data),
    )
  }

  const fund = step(funding, 'fund', [route, buyerAddr, sellerAddr, terms], buyer)
  fund.authorizedTransfer = call(native, 'transfer', buyerAddr, route, amount(paid))
  transfer(fund, 'fund', -1, buyer, escrow, paid)
  fund.events.push(
    event(
      escrow,
      [symbol('funded'), id],
      fields({ buyer: buyerAddr, seller: sellerAddr, total: amount(paid), opened: u64(BigInt(opened)) }),
    ),
  )

  const steps = [fund]
  const hashes = new Set([funding.hash])
  for (const action of actions) {
    check(validTx(action), 'Transaction history unavailable. Refresh this receipt from Testnet.')
    const { kind, index, hash, at, ledger } = action
    const last = steps.at(-1)!.tx
    check(!hashes.has(hash), 'Duplicate transaction hash.')
    hashes.add(hash)
    check(
      ledger === last.ledger ? at === last.at : ledger > last.ledger && at > last.at,
      'Incorrect transaction chronology.',
    )
    check(Number.isInteger(index) && statuses[index] === 0, 'Duplicate or invalid item index.')
    check(kind === 'refund' || kind === 'settle', 'Unknown item action.')
    const line = lines[index]
    const refund = kind === 'refund'
    check(refund ? at < line.unlock : at >= line.unlock, 'Transaction violates the item cutoff.')
    statuses[index] = refund ? 1 : 2
    const s = step(action, kind, [u32(index)], refund ? seller : undefined)
    const gross = BigInt(line.gross)
    if (refund) {
      transfer(s, 'refund', index, escrow, buyer, gross)
      s.events.push(
        event(
          escrow,
          [symbol('refunded'), id, u32(index)],
          fields({ buyer: buyerAddr, gross: amount(gross) }),
        ),
      )
    } else {
      const commission = fee(line)
      transfer(s, 'seller', index, escrow, seller, gross - commission)
      transfer(s, 'creator', index, escrow, line.creator, commission)
      s.events.push(
        event(
          escrow,
          [symbol('settled'), id, u32(index)],
          fields({
            seller: sellerAddr,
            seller_amount: amount(gross - commission),
            creator: address(line.creator),
            creator_amount: amount(commission),
          }),
        ),
      )
    }
    steps.push(s)
  }
  check(
    lines.every((line, i) => line.status === statuses[i]),
    'Missing or inconsistent item history. Refresh this receipt from Testnet.',
  )
  return { id, steps }
}

export function checkEvents(step: Step, events: xdr.ContractEvent[]) {
  check(events.length === step.events.length, 'Missing or extra Testnet transfer events.')
  step.events.forEach((expected, i) => {
    check(
      expected.equals(events[i]),
      i === events.length - 1
        ? 'Hemline event does not match the order or item.'
        : 'Native XLM transfer does not match the route, parties or amount.',
    )
  })
}
