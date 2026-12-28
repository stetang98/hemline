import assert from 'node:assert/strict'
import { Address, Asset, Networks, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk'
import type deployment from '../../evidence/deployment.json'
import type example from '../../evidence/example.json'

export type Capture = {
  hash: string
  ledger: number
  at: number
  source: string
  invokeContractXdr: string
  contractEventsXdr: string[]
}

// Compare typed XDR, including widths, symbol keys and address discriminants.
// A decoded string or bigint alone would lose those distinctions.
const { scvSymbol: symbol, scvU32: u32, scvU64: u64, scvVec: vec } = xdr.ScVal
const address = (s: string) => new Address(s).toScVal()
const amount = (n: bigint) => nativeToScVal(n, { type: 'i128' })
function fields(record: Record<string, xdr.ScVal>) {
  return xdr.ScVal.scvMap(
    Object.keys(record)
      .sort()
      .map((key) => new xdr.ScMapEntry({ key: symbol(key), val: record[key] })),
  )
}

// This verifier is deliberately specific to the recorded two-item demo.
export function expectations(meta: typeof deployment, receipt: typeof example) {
  const { contract, token, upload, deploy } = meta
  const { destination, funding, actions, order } = receipt
  const { buyer, seller, opened, lines } = order
  assert.equal(meta.network, 'TESTNET')
  assert.equal(meta.protocolVersion, 30)
  assert.equal(token, Asset.native().contractId(Networks.TESTNET), 'Wrong Testnet XLM contract')
  assert.match(meta.wasmSha256, /^[0-9a-f]{64}$/)
  assert.equal(receipt.contract, contract)
  assert.notEqual(contract, token)
  assert.equal(typeof receipt.id, 'string')
  assert.match(receipt.id, /^[1-9]\d{0,19}$/)
  const id = BigInt(receipt.id)
  const suffix = Buffer.alloc(8)
  suffix.writeBigUInt64BE(id)
  assert.deepEqual(
    Buffer.from(StrKey.decodeMuxedContract(destination)),
    Buffer.concat([StrKey.decodeContract(contract), suffix]),
    'W must contain the escrow and order ID',
  )

  const txs = [upload, deploy, funding, ...actions]
  assert.equal(new Set(txs.map((t) => t.hash)).size, 5)
  txs.forEach(({ hash, ledger, at }, i) => {
    assert.match(hash, /^[0-9a-f]{64}$/)
    assert.ok(Number.isSafeInteger(ledger) && ledger > 0)
    assert.ok(Number.isSafeInteger(Number(at)) && Number(at) > 0)
    if (i) {
      assert.ok(ledger > txs[i - 1].ledger && Number(at) > Number(txs[i - 1].at), 'Invalid chronology')
    }
  })
  assert.equal(opened, funding.at)
  assert.ok(Number.isSafeInteger(opened))
  assert.deepEqual(
    actions.map((a) => [a.kind, a.index]),
    [
      ['refund', 0],
      ['settle', 1],
    ],
  )
  const [refund, settle] = actions
  assert.ok(Number.isSafeInteger(refund.at) && Number.isSafeInteger(settle.at))
  const parties = [buyer, seller, ...lines.map((line) => line.creator)]
  assert.ok(parties.every((a) => StrKey.isValidEd25519PublicKey(a)))
  assert.equal(new Set(parties).size, 4, 'Expected four distinct participants')
  assert.deepEqual(
    lines.map((l) => [l.gross, l.bps, l.unlock, l.status]),
    [
      ['720000000', 1500, opened + 300, 1],
      ['480000000', 1000, opened + 15, 2],
    ],
    'Unexpected cart, cutoff or final line status',
  )
  const [tote, cap] = lines
  assert.ok(refund.at < tote.unlock, 'Refund must be before cutoff')
  assert.ok(settle.at >= cap.unlock, 'Settlement must be at or after cutoff')

  const returned = BigInt(tote.gross)
  const released = BigInt(cap.gross)
  const total = returned + released
  const commission = (released * BigInt(cap.bps)) / 10_000n
  const proceeds = released - commission
  assert.equal(returned + proceeds + commission, 1_200_000_000n)

  const common = (line: typeof tote) => ({
    creator: address(line.creator),
    bps: u32(line.bps),
    gross: amount(BigInt(line.gross)),
  })
  const terms = vec(lines.map((l) => fields({ ...common(l), window: u32(l.unlock - opened) })))
  const buyerAddr = address(buyer),
    sellerAddr = address(seller),
    orderId = u64(id)
  function state(statuses: number[]) {
    return fields({
      buyer: buyerAddr,
      seller: sellerAddr,
      opened: u64(BigInt(opened)),
      lines: vec(
        lines.map((l, i) =>
          fields({
            ...common(l),
            unlock: u64(BigInt(l.unlock)),
            status: u32(statuses[i]),
          }),
        ),
      ),
    })
  }
  const transfer = (from: string, to: string, data: xdr.ScVal) => ({
    emitter: token,
    topics: [symbol('transfer'), address(from), address(to), xdr.ScVal.scvString('native')],
    data,
  })
  const steps = [
    {
      method: 'fund',
      tx: funding,
      source: buyer,
      state: state([0, 0]),
      args: [orderId, address(destination), buyerAddr, sellerAddr, terms],
      events: [
        transfer(buyer, contract, fields({ amount: amount(total), to_muxed_id: orderId })),
        {
          emitter: contract,
          topics: [symbol('funded'), orderId],
          data: fields({
            buyer: buyerAddr,
            seller: sellerAddr,
            total: amount(total),
            opened: u64(BigInt(opened)),
          }),
        },
      ],
    },
    {
      method: 'refund',
      tx: refund,
      source: seller,
      state: state([1, 0]),
      args: [orderId, u32(0)],
      events: [
        transfer(contract, buyer, amount(returned)),
        {
          emitter: contract,
          topics: [symbol('refunded'), orderId, u32(0)],
          data: fields({ buyer: buyerAddr, gross: amount(returned) }),
        },
      ],
    },
    {
      method: 'settle',
      tx: settle,
      source: undefined,
      state: state([1, 2]),
      args: [orderId, u32(1)],
      events: [
        transfer(contract, seller, amount(proceeds)),
        transfer(contract, cap.creator, amount(commission)),
        {
          emitter: contract,
          topics: [symbol('settled'), orderId, u32(1)],
          data: fields({
            seller: sellerAddr,
            seller_amount: amount(proceeds),
            creator: address(cap.creator),
            creator_amount: amount(commission),
          }),
        },
      ],
    },
  ]
  return { orderId, steps, parties, contract, totals: { total, returned, proceeds, commission } }
}

export function checkCapture(plan: ReturnType<typeof expectations>, rows: Capture[]) {
  assert.equal(rows.length, plan.steps.length, 'Expected three transactions')
  plan.steps.forEach(({ method, tx, source, args, events }, i) => {
    const row = rows[i]
    assert.deepEqual([row.hash, row.ledger, row.at], [tx.hash, tx.ledger, tx.at], method + ' metadata')
    if (source) assert.equal(row.source, source, method + ' source')
    else
      assert.ok(
        StrKey.isValidEd25519PublicKey(row.source) && !plan.parties.includes(row.source),
        'Expected an independent settlement account',
      )
    const call = xdr.InvokeContractArgs.fromXdr(row.invokeContractXdr, 'base64')
    assert.equal(call.toXdr('base64'), row.invokeContractXdr)
    assert.equal(Address.fromScAddress(call.contractAddress).toString(), plan.contract)
    assert.equal(call.functionName.toString(), method)
    assert.deepEqual(call.args, args, method + ' arguments')

    assert.equal(row.contractEventsXdr.length, events.length, method + ' event count')
    events.forEach(({ emitter, topics, data }, j) => {
      const encoded = row.contractEventsXdr[j]
      const event = xdr.ContractEvent.fromXdr(encoded, 'base64')
      const label = method + ' event ' + j
      assert.equal(event.toXdr('base64'), encoded, label + ' encoding')
      assert.equal(event.type.name, 'contract', label + ' type')
      assert.ok(event.contractId)
      assert.equal(StrKey.encodeContract(event.contractId.value), emitter, label + ' emitter')
      assert.deepEqual(event.body.value.topics, topics, label + ' topics')
      assert.deepEqual(event.body.value.data, data, label + ' data')
    })
  })
}
