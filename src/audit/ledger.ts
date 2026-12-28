import { Address, StrKey, scValToBigInt, xdr } from '@stellar/stellar-sdk/base'
import type { Server } from '@stellar/stellar-sdk/rpc'
import { check, escrow, native, type Step } from './plan.ts'

const contract = new Address(escrow).toScAddress()
const durability = xdr.ContractDataDurability.persistent

function orderValue(data: xdr.ContractDataEntry, id: xdr.ScVal) {
  check(
    data.contract.equals(contract) && data.key.equals(id) && data.durability.equals(durability),
    'Incorrect Testnet order key.',
  )
  return data.val
}

export async function currentOrder(server: Server, id: xdr.ScVal, last: Step, minLedger: number) {
  const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract, key: id, durability }))
  const { entries, latestLedger } = await server.getLedgerEntries(key).catch(() => {
    throw new Error('Live order unavailable from Testnet RPC. Please retry.')
  })
  check(
    Number.isSafeInteger(latestLedger) && latestLedger >= minLedger,
    'Testnet RPC returned a stale ledger. Please retry.',
  )
  const [entry] = entries
  check(
    entries.length === 1 &&
      entry.key.equals(key) &&
      entry.liveUntilLedgerSeq &&
      entry.liveUntilLedgerSeq >= latestLedger &&
      entry.val.type === 'contractData',
    'Order unavailable or archived on Testnet.',
  )
  check(
    entry.lastModifiedLedgerSeq === last.tx.ledger &&
      orderValue(entry.val.contractData, id).equals(last.state),
    'Receipt differs from the live Testnet order. Refresh the receipt.',
  )
  return latestLedger
}

function balance(data: xdr.LedgerEntryData): [string, bigint] {
  if (data.type === 'account')
    return [StrKey.encodeEd25519PublicKey(data.account.accountId.ed25519.value), data.account.balance]
  check(data.type === 'contractData', 'Unsupported Testnet ledger change.')
  const { contract, key, val } = data.contractData
  check(
    Address.fromScAddress(contract).toString() === native &&
      data.contractData.durability.equals(durability) &&
      key.type === 'scvVec' &&
      key.vec?.length === 2 &&
      key.vec[0].equals(xdr.ScVal.scvSymbol('Balance')) &&
      key.vec[1].type === 'scvAddress' &&
      key.vec[1].address.type === 'scAddressTypeContract' &&
      val.type === 'scvMap',
    'Unexpected native balance key.',
  )
  const amounts = val.map?.filter((e) => e.key.equals(xdr.ScVal.scvSymbol('amount')))
  check(amounts?.length === 1 && amounts[0].val.type === 'scvI128', 'Unexpected native balance amount.')
  return [Address.fromScVal(key.vec[1]).toString(), scValToBigInt(amounts[0].val)]
}

// Only the operation's balance changes count. Fee debits/refunds live outside it.
// Compare deltas even for the pooled escrow and combine coincident recipients.
export function checkChanges(changes: xdr.LedgerEntryChange[], id: xdr.ScVal, step: Step, previous?: Step) {
  const expected = new Map<string, bigint>()
  for (const { from, to, stroops } of step.transfers) {
    expected.set(from, (expected.get(from) ?? 0n) - BigInt(stroops))
    expected.set(to, (expected.get(to) ?? 0n) + BigInt(stroops))
  }
  const before = new Map<string, bigint>()
  const writes = previous ? [previous, step] : [step]
  for (const change of changes) {
    check(
      change.type !== 'ledgerEntryRemoved' && change.type !== 'ledgerEntryRestored',
      'Unsupported Testnet ledger change.',
    )
    const { data, lastModifiedLedgerSeq } = change.value
    if (data.type === 'ttl') continue
    if (data.type === 'contractData' && data.contractData.contract.equals(contract)) {
      const write = writes.shift()
      const kind = !previous
        ? 'ledgerEntryCreated'
        : write === previous
          ? 'ledgerEntryState'
          : 'ledgerEntryUpdated'
      check(
        write &&
          change.type === kind &&
          write.tx.ledger === lastModifiedLedgerSeq &&
          orderValue(data.contractData, id).equals(write.state),
        'Order history differs from the Testnet ledger changes.',
      )
      continue
    }
    const [address, amount] = balance(data)
    check(expected.has(address), 'Unexpected native XLM balance change.')
    if (change.type === 'ledgerEntryState') {
      check(!before.has(address), 'Duplicate native XLM balance.')
      before.set(address, amount)
    } else {
      const created = change.type === 'ledgerEntryCreated'
      const prior = created ? 0n : before.get(address)
      check(
        (!created || (data.type === 'contractData' && !before.has(address))) &&
          lastModifiedLedgerSeq === step.tx.ledger &&
          prior !== undefined &&
          amount - prior === expected.get(address),
        'Incorrect native XLM balance change.',
      )
      expected.delete(address)
    }
  }
  check(!expected.size && !writes.length, 'Incomplete Testnet ledger changes.')
}
