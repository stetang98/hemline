import {
  Address,
  encodeMuxedContractAddress,
  nativeToScVal,
  scValToBigInt,
  xdr,
} from '@stellar/stellar-sdk/base'
import type { Line, Order, Terms } from '../types.ts'

export function randomId(): string {
  const bytes = new Uint8Array(8)
  let id: bigint
  do {
    crypto.getRandomValues(bytes)
    id = new DataView(bytes.buffer).getBigUint64(0)
  } while (id === 0n)
  return id.toString()
}

export function orderId(id: string) {
  if (typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id) || BigInt(id) > 0xffff_ffff_ffff_ffffn) {
    throw new Error('Expected a nonzero decimal u64 order ID.')
  }
  return xdr.ScVal.scvU64(BigInt(id))
}

export function destination(contract: string, id: string): string {
  orderId(id)
  return encodeMuxedContractAddress(contract, id)
}

export function encodeTerms(terms: Terms[]) {
  if (!terms.length || terms.length > 16) throw new Error('Expected 1 to 16 items.')
  return xdr.ScVal.scvVec(
    terms.map(({ creator, gross, bps, window }) => {
      if (
        typeof gross !== 'string' ||
        !/^[1-9]\d{0,38}$/.test(gross) ||
        BigInt(gross) >= 1n << 127n ||
        !Number.isInteger(bps) ||
        bps < 1 ||
        bps > 10_000 ||
        !Number.isInteger(window) ||
        window <= 0 ||
        window > 86_400
      ) {
        throw new Error('Invalid basket amount, commission or return window.')
      }
      // Soroban structs use sorted symbol keys, with an explicit integer width per field.
      return nativeToScVal(
        { creator, gross, bps, window },
        {
          type: {
            creator: ['symbol', 'address'],
            gross: ['symbol', 'i128'],
            bps: ['symbol', 'u32'],
            window: ['symbol', 'u32'],
          },
        },
      )
    }),
  )
}

function invalid(): never {
  throw new Error('Unexpected order data from the Testnet contract.')
}

function struct(value: xdr.ScVal): Record<string, xdr.ScVal> {
  if (value.type !== 'scvMap' || !value.map) invalid()
  const fields: Record<string, xdr.ScVal> = Object.create(null)
  for (const { key, val } of value.map) {
    if (key.type !== 'scvSymbol' || key.sym.toString() in fields) invalid()
    fields[key.sym.toString()] = val
  }
  return fields
}

function address(value: xdr.ScVal): string {
  if (value?.type !== 'scvAddress') invalid()
  const addr = Address.fromScVal(value)
  if (addr.type !== 'account' && addr.type !== 'contract') invalid()
  return addr.toString()
}

function seconds(value: xdr.ScVal): number {
  if (value?.type !== 'scvU64' || !Number.isSafeInteger(Number(value.u64))) invalid()
  return Number(value.u64)
}

function decodeLine(value: xdr.ScVal): Line {
  const { creator, gross, bps, unlock, status } = struct(value)
  if (
    gross?.type !== 'scvI128' ||
    bps?.type !== 'scvU32' ||
    bps.u32 < 1 ||
    bps.u32 > 10_000 ||
    status?.type !== 'scvU32'
  )
    invalid()
  const amount = scValToBigInt(gross)
  const state = status.u32
  if (amount <= 0n || (state !== 0 && state !== 1 && state !== 2)) invalid()
  return {
    creator: address(creator),
    gross: amount.toString(),
    bps: bps.u32,
    unlock: seconds(unlock),
    status: state,
  }
}

export function decodeOrder(value: xdr.ScVal): Order {
  const { buyer, seller, opened, lines } = struct(value)
  if (lines?.type !== 'scvVec' || !lines.vec?.length) invalid()
  return {
    buyer: address(buyer),
    seller: address(seller),
    opened: seconds(opened),
    lines: lines.vec.map(decodeLine),
  }
}
