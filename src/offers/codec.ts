import {
  Address,
  StrKey,
  nativeToScVal,
  scValToBigInt,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk/base'
import { decodeOrder as decodeStoredOrder } from '../chain/codec.ts'
import type { Terms } from '../types.ts'

function participant(address: string) {
  return StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address)
}

function checkTerms(terms: Terms[]) {
  if (!Array.isArray(terms) || !terms.length || terms.length > 16) throw new Error('Expected 1 to 16 items.')
  for (const { creator, gross, bps, window } of terms) {
    if (!participant(creator)) throw new Error('Expected a Stellar creator address.')
    if (typeof gross !== 'string' || !/^[1-9]\d{0,38}$/.test(gross) || BigInt(gross) >= 1n << 127n)
      throw new Error('Expected a positive integer amount in stroops.')
    if (!Number.isInteger(bps) || bps < 1 || bps > 10_000)
      throw new Error('Expected 1 to 10,000 basis points.')
    if (!Number.isInteger(window) || window < 1 || window > 7_776_000)
      throw new Error('Expected a return window of 1 second to 90 days.')
  }
}

export function encodeTerms(terms: Terms[]) {
  checkTerms(terms)
  const items = terms.map(({ creator, gross, bps, window }) => ({ creator, gross, bps, window }))
  return nativeToScVal(items, {
    type: {
      creator: ['symbol', 'address'],
      gross: ['symbol', 'i128'],
      bps: ['symbol', 'u32'],
      window: ['symbol', 'u32'],
    },
  })
}

function invalid(): never {
  throw new Error('Unexpected quote data from the Testnet contract.')
}

// Soroban structs are maps with sorted symbol keys.
function fields(value: xdr.ScVal, ...names: string[]) {
  if (value.type !== 'scvMap' || value.map?.length !== names.length) invalid()
  return value.map.map(({ key, val }, i) => {
    if (key.type !== 'scvSymbol' || key.sym.toString() !== names[i]) invalid()
    return val
  })
}

function address(value: xdr.ScVal) {
  if (value.type !== 'scvAddress') invalid()
  return Address.fromScVal(value).toString()
}

export function decodeQuote(value: xdr.ScVal) {
  const [expires, funded, seller, items] = fields(value, 'expires', 'funded', 'seller', 'terms')
  if (
    expires.type !== 'scvU64' ||
    expires.u64 === 0n ||
    !Number.isSafeInteger(Number(expires.u64)) ||
    funded.type !== 'scvBool'
  )
    invalid()
  if (items.type !== 'scvVec' || !items.vec || items.vec.length > 16) invalid()
  const merchant = address(seller)
  if (!participant(merchant)) invalid()
  const terms = items.vec.map((item) => {
    const [bps, creator, gross, window] = fields(item, 'bps', 'creator', 'gross', 'window')
    if (bps.type !== 'scvU32' || window.type !== 'scvU32' || gross.type !== 'scvI128') invalid()
    return {
      creator: address(creator),
      gross: scValToBigInt(gross).toString(),
      bps: bps.u32,
      window: window.u32,
    }
  })
  checkTerms(terms)
  return { seller: merchant, terms, expires: Number(expires.u64), funded: funded.b }
}

export function decodeOrder(value: xdr.ScVal) {
  const order = decodeStoredOrder(value)
  checkTerms(order.lines.map((line) => ({ ...line, window: line.unlock - order.opened })))
  return order
}

const tokens = new Set([
  'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC', // Testnet XLM
  'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA', // Testnet USDC
])

// A recording simulation can succeed even when refund needs a different account's signature.
export function checkAuth(tx: Transaction, auth: xdr.SorobanAuthorizationEntry[]) {
  const [op] = tx.operations
  if (op.type !== 'invokeHostFunction' || op.func.type !== 'hostFunctionTypeInvokeContract')
    throw new Error('Expected a Testnet contract invocation.')
  const call = op.func.invokeContract
  const method = call.functionName.toString()
  if (method === 'settle') {
    if (auth.length) throw new Error('Unexpected authorization for permissionless settlement.')
    return
  }
  const root = auth[0]?.rootInvocation
  if (
    auth.length !== 1 ||
    auth[0].credentials.type !== 'sorobanCredentialsSourceAccount' ||
    root.function.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
    !root.function.contractFn.equals(call)
  ) {
    throw new Error(
      method === 'refund' ? 'Only the seller can approve a refund.' : 'Unexpected Testnet authorization.',
    )
  }
  const children = root.subInvocations
  if (method !== 'fund') {
    if (children.length) throw new Error('Unexpected nested authorization on Testnet.')
    return
  }
  // The only additional buyer authorization is the transfer to this order's W address.
  const [child] = children
  const unexpected = new Error('Unexpected Testnet payment authorization.')
  if (
    children.length !== 1 ||
    child.subInvocations.length ||
    child.function.type !== 'sorobanAuthorizedFunctionTypeContractFn'
  )
    throw unexpected
  const { contractAddress, functionName, args } = child.function.contractFn
  const [buyer, dest, amount] = args
  if (
    !tokens.has(Address.fromScAddress(contractAddress).toString()) ||
    functionName.toString() !== 'transfer' ||
    args.length !== 3 ||
    !buyer.equals(call.args[2]) ||
    !dest.equals(call.args[1]) ||
    amount.type !== 'scvI128' ||
    scValToBigInt(amount) <= 0n
  )
    throw unexpected
}
