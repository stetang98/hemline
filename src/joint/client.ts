import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  scValToBigInt,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Api, assembleTransaction, Server } from '@stellar/stellar-sdk/rpc'
import { orderId } from '../chain/codec.ts'
import { readSimulation } from '../chain/read-simulation.ts'
import { unit } from '../money.ts'
import type { Signer } from '../offers/accounts.ts'
import { issuer } from '../offers/model.ts'
import type { Pool, Step } from './types.ts'

const timeout = 12_000
const rpc = new Server('https://soroban-testnet.stellar.org', { timeout })
const reader = StrKey.encodeEd25519PublicKey(new Uint8Array(32))
const usdc = new Asset('USDC', issuer).contractId(Networks.TESTNET)
const address = (s: string) => new Address(s).toScVal()
const amount = (n: string | bigint) => nativeToScVal(n, { type: 'i128' })

function checkParties(store: string, desk: string, creator: string) {
  const parties = [store, desk, creator]
  if (new Set(parties).size !== 3 || !parties.every((s) => StrKey.isValidEd25519PublicKey(s)))
    throw new Error('Expected three distinct classic Stellar accounts for store, desk and creator.')
}

function checkLines(fees: string[], windows: number[]) {
  if (
    !Array.isArray(fees) ||
    !Array.isArray(windows) ||
    !fees.length ||
    fees.length > 16 ||
    fees.length !== windows.length
  )
    throw new Error('Expected 1 to 16 fees with one window per fee.')
  let total = 0n
  for (let i = 0; i < fees.length; i++) {
    const fee = fees[i]
    if (typeof fee !== 'string' || !/^[1-9]\d{0,13}$/.test(fee))
      throw new Error('Expected a positive integer fee in stroops.')
    total += BigInt(fee)
    if (!Number.isInteger(windows[i]) || windows[i] < 1 || windows[i] > 7_776_000)
      throw new Error('Expected a window of 1 second to 90 days.')
  }
  if (total > 1_000_000n * unit) throw new Error('Total fees exceed 1,000,000 Testnet USDC.')
  return total
}

function invalid(): never {
  throw new Error('Unexpected joint pool data from Testnet.')
}

function decodePool(value: xdr.ScVal): Pool {
  // Soroban struct fields are sorted by symbol. Check the widths before converting to JS.
  const names = [
    'creator',
    'cutoffs',
    'desk',
    'desk_ok',
    'fees',
    'opened',
    'paid',
    'store',
    'store_ok',
    'voided',
  ]
  if (value.type !== 'scvMap' || value.map?.length !== names.length) invalid()
  const fields = Object.fromEntries(
    value.map.map(({ key, val }, i) => {
      if (key.type !== 'scvSymbol' || key.sym.toString() !== names[i]) invalid()
      return [names[i], val] as const
    }),
  )
  function account(v: xdr.ScVal) {
    if (v.type !== 'scvAddress') invalid()
    return Address.fromScVal(v).toString()
  }
  function seconds(v: xdr.ScVal) {
    if (v.type !== 'scvU64' || !Number.isSafeInteger(Number(v.u64))) invalid()
    return Number(v.u64)
  }
  function vector(v: xdr.ScVal) {
    if (v.type !== 'scvVec' || !v.vec?.length || v.vec.length > 16) invalid()
    return v.vec
  }
  const creator = account(fields.creator)
  const desk = account(fields.desk)
  const store = account(fields.store)
  checkParties(store, desk, creator)
  const opened = seconds(fields.opened)
  const cutoffs = vector(fields.cutoffs).map(seconds)
  const fees = vector(fields.fees).map((v) => {
    if (v.type !== 'scvI128') invalid()
    return scValToBigInt(v).toString()
  })
  checkLines(
    fees,
    cutoffs.map((at) => at - opened),
  )
  function bits(v: xdr.ScVal) {
    if (v.type !== 'scvU32' || v.u32 >= 2 ** fees.length) invalid()
    return v.u32
  }
  const store_ok = bits(fields.store_ok)
  const desk_ok = bits(fields.desk_ok)
  const voided = bits(fields.voided)
  const paid = bits(fields.paid)
  // A paid line can retain either party's vote. Only the intersection is void.
  if ((store_ok & desk_ok) !== voided || (voided & paid) !== 0) invalid()
  return { store, desk, creator, fees, cutoffs, opened, store_ok, desk_ok, voided, paid }
}

async function request<T>(promise: Promise<T>, ms = timeout): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  try {
    return await Promise.race([promise, deadline])
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

// Reads, approvals and releases carry no store transfer authorization to identify the asset.
async function checkToken(contract: Contract) {
  const key = contract.getFootprint()
  const state = await request(rpc.getLedgerEntries(key))
  if (!state) throw new Error('Could not read the joint contract on Testnet.')
  const [entry] = state.entries
  if (
    state.entries.length !== 1 ||
    !entry.key.equals(key) ||
    entry.val.type !== 'contractData' ||
    !Number.isSafeInteger(state.latestLedger) ||
    state.latestLedger <= 0 ||
    entry.liveUntilLedgerSeq === undefined ||
    !Number.isSafeInteger(entry.liveUntilLedgerSeq) ||
    entry.liveUntilLedgerSeq < state.latestLedger
  )
    throw new Error('Missing or archived joint contract on Testnet.')
  const data = entry.val.contractData
  if (
    !xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(data)).equals(key) ||
    data.val.type !== 'scvContractInstance' ||
    data.val.instance.executable.type !== 'contractExecutableWasm'
  )
    throw new Error('Unexpected Testnet contract instance.')
  const { storage } = data.val.instance
  const token = new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('token'), val: address(usdc) })
  if (storage?.length !== 1 || !token.equals(storage[0])) throw new Error('Expected a Testnet USDC contract.')
  return entry.liveUntilLedgerSeq
}

function targetContract(contract: string) {
  if (!StrKey.isValidContract(contract)) throw new Error('Expected a Stellar contract address.')
  return new Contract(contract)
}

async function simulate(target: Contract, method: Step['kind'] | 'get', args: xdr.ScVal[], source?: string) {
  const account = source ? await request(rpc.getAccount(source)) : new Account(reader, '0')
  if (!account) throw new Error('Could not load the funded Testnet account.')
  if (source && account.accountId() !== source) throw new Error('Unexpected Testnet source account.')
  const tx = new TransactionBuilder(account, { fee: '10000', networkPassphrase: Networks.TESTNET })
    .addOperation(target.call(method, ...args))
    .setTimeout(120)
    .build()
  const [sim, liveUntil] = await Promise.all([
    method === 'get' ? readSimulation(rpc, tx) : request(rpc.simulateTransaction(tx)),
    checkToken(target),
  ])
  if (!sim) throw new Error(`Testnet RPC could not simulate ${method}.`)
  if (Api.isSimulationError(sim)) {
    const error = sim.error.match(/Error\(Contract, #(\d+)\)/)
    const hints: Record<string, string> = {
      '12': 'A selected line is closed.',
      '13': 'Approve strictly before every selected cutoff.',
      '14': 'Release at or after every selected cutoff.',
    }
    const reason = error ? ` · ${error[0]}. ${hints[error[1]] ?? ''}`.trimEnd() : '.'
    throw new Error(`Testnet ${method} simulation failed${reason}`)
  }
  if ('restorePreamble' in sim) throw new Error('The Testnet contract requires a ledger restore.')
  if (!Number.isSafeInteger(sim.latestLedger) || sim.latestLedger <= 0 || sim.latestLedger > liveUntil)
    throw new Error('Unexpected Testnet simulation ledger.')
  if (!sim.result || !Array.isArray(sim.result.auth)) throw new Error('Missing Testnet simulation result.')
  return { tx, sim, result: sim.result }
}

export async function readPool(contract: string, id: string): Promise<Pool> {
  const { result } = await simulate(targetContract(contract), 'get', [orderId(id)])
  if (result.auth.length) throw new Error('Unexpected authorization for a public pool read.')
  return decodePool(result.retval)
}

function invocation(
  contract: string,
  functionName: string,
  args: xdr.ScVal[],
  subInvocations: xdr.SorobanAuthorizedInvocation[] = [],
) {
  const call = new xdr.InvokeContractArgs({
    contractAddress: new Address(contract).toScAddress(),
    functionName,
    args,
  })
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations,
  })
}

async function submit(signed: Transaction, hash: string) {
  // A timeout or lost response may mean acceptance. Only poll the locally computed hash.
  const sent = await request(rpc.sendTransaction(signed))
  if (sent?.status === 'ERROR' || sent?.status === 'TRY_AGAIN_LATER')
    throw new Error(`Testnet rejected the transaction (${sent.errorResult?.result.type ?? sent.status}).`)
  const until = Date.now() + 35_000
  while (Date.now() < until) {
    const result = await request(rpc.getTransaction(hash), Math.min(timeout, until - Date.now()))
    if (result?.status === Api.GetTransactionStatus.SUCCESS) {
      const { ledger, createdAt, txHash, envelopeXdr } = result
      const at = Number(createdAt)
      // The SDK echoes the lookup hash, so match the actual ledger transaction as well.
      if (
        txHash !== hash ||
        envelopeXdr?.type !== 'envelopeTypeTx' ||
        !envelopeXdr.v1.tx.equals(signed.tx) ||
        (result.returnValue !== undefined && result.returnValue.type !== 'scvVoid') ||
        !Number.isSafeInteger(ledger) ||
        ledger <= 0 ||
        ledger > 0xffff_ffff ||
        (typeof createdAt !== 'number' && typeof createdAt !== 'string') ||
        !Number.isSafeInteger(at) ||
        at <= 0 ||
        String(at) !== String(createdAt)
      )
        throw new Error(`Invalid Testnet confirmation for ${hash}.`)
      return { hash, ledger, at }
    }
    if (result?.status === Api.GetTransactionStatus.FAILED)
      throw new Error(`Transaction ${hash} failed in Testnet ledger ${result.ledger}.`)
    if (
      result?.status === Api.GetTransactionStatus.NOT_FOUND &&
      Number(result.latestLedgerCloseTime) > Number(signed.timeBounds?.maxTime)
    )
      throw new Error(`Testnet transaction ${hash} expired.`)
    const delay = Math.min(1200, until - Date.now())
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
  }
  throw new Error(`Testnet confirmation pending for ${hash}. Check its status before retrying.`)
}

type Action =
  | { kind: 'reserve'; desk: string; creator: string; fees: string[]; windows: number[] }
  | { kind: 'approve' | 'release'; mask: number }

async function invoke(signer: Signer, contract: string, id: string, action: Action): Promise<Step> {
  const source = signer.address
  if (!StrKey.isValidEd25519PublicKey(source)) throw new Error('Expected a classic Stellar signer account.')
  const target = targetContract(contract)
  const { kind } = action
  const args: xdr.ScVal[] = [orderId(id)]
  const children: xdr.SorobanAuthorizedInvocation[] = []
  const mask = kind === 'reserve' ? 0 : action.mask
  if (kind === 'reserve') {
    const { desk, creator, fees, windows } = action
    checkParties(source, desk, creator)
    const total = checkLines(fees, windows)
    args.push(
      address(source),
      address(desk),
      address(creator),
      xdr.ScVal.scvVec(fees.map(amount)),
      xdr.ScVal.scvVec(windows.map(xdr.ScVal.scvU32)),
    )
    children.push(invocation(usdc, 'transfer', [address(source), address(contract), amount(total)]))
  } else {
    if (!Number.isInteger(mask) || mask < 1 || mask > 0xffff)
      throw new Error('Expected a nonempty 16-bit line mask.')
    if (kind === 'approve') args.push(address(source))
    args.push(xdr.ScVal.scvU32(mask))
  }
  // Only reserve may ask the signer to authorize a transfer. Bind the exact
  // amount, ordinary C destination and entire operation before simulation.
  const auth: xdr.SorobanAuthorizationEntry[] = []
  if (kind !== 'release') {
    auth.push(
      new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
        rootInvocation: invocation(contract, kind, args, children),
      }),
    )
  }
  const expectedOp = Operation.invokeContractFunction({ contract, function: kind, args, auth })
  const { tx, sim, result } = await simulate(target, kind, args, source)
  if (result.retval.type !== 'scvVoid') throw new Error(`Unexpected Testnet ${kind} result.`)
  const prepared = assembleTransaction(tx, sim).build()
  if (
    prepared.networkPassphrase !== Networks.TESTNET ||
    prepared.source !== source ||
    prepared.tx.operations.length !== 1 ||
    !expectedOp.equals(prepared.tx.operations[0])
  )
    throw new Error(`Unexpected Testnet ${kind} authorization or arguments.`)
  const hash = new xdr.Hash(prepared.hash())
  const returned = await signer.sign(prepared)
  const signed = new Transaction(returned.toXdr(), Networks.TESTNET)
  if (
    returned.networkPassphrase !== Networks.TESTNET ||
    signed.source !== source ||
    !hash.equals(new xdr.Hash(signed.hash()))
  )
    throw new Error('The signer changed the Testnet transaction.')
  const key = Keypair.fromPublicKey(source)
  const expected = new xdr.SignatureHint(key.signatureHint())
  if (
    !signed.signatures.some(
      ({ hint, signature }) => hint.equals(expected) && key.verify(hash.toBytes(), signature.toBytes()),
    )
  )
    throw new Error('Missing or invalid Testnet source signature.')
  return { ...(await submit(signed, hash.toString())), kind, source, mask }
}

export function reserve(
  signer: Signer,
  contract: string,
  id: string,
  desk: string,
  creator: string,
  fees: string[],
  windows: number[],
): Promise<Step> {
  return invoke(signer, contract, id, { kind: 'reserve', desk, creator, fees, windows })
}

export function approve(signer: Signer, contract: string, id: string, mask: number): Promise<Step> {
  return invoke(signer, contract, id, { kind: 'approve', mask })
}

export function release(signer: Signer, contract: string, id: string, mask: number): Promise<Step> {
  return invoke(signer, contract, id, { kind: 'release', mask })
}
