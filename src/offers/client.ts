import { readSimulation } from '../chain/read-simulation.ts'
import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  StrKey,
  Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Api, assembleTransaction, Server } from '@stellar/stellar-sdk/rpc'
import { destination, orderId } from '../chain/codec.ts'
import type { Terms, Order, Tx } from '../types.ts'
import { checkAuth, decodeOrder, decodeQuote, encodeTerms } from './codec.ts'

export interface Signer {
  address: string
  sign(tx: Transaction): Promise<Transaction>
}

export interface Quote {
  seller: string
  terms: Terms[]
  expires: number
  funded: boolean
}

const timeout = 12_000
const rpc = new Server('https://soroban-testnet.stellar.org', { timeout })
const reader = StrKey.encodeEd25519PublicKey(new Uint8Array(32))
const hints = {
  get_quote: 'Check the quote ID and asset.',
  get: 'Check that the quote has been funded.',
  quote: 'Check the terms and use a fresh quote ID.',
  fund: 'Check quote expiry, funding status, balance and any required trustline.',
  refund: 'Only the seller can refund a held item before its cutoff.',
  settle: 'A held item can settle at or after its ledger cutoff.',
}

// Bound each RPC separately. A late account lookup or simulation must never trigger signing.
async function request<T>(promise: Promise<T>, ms = timeout): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  try {
    return await Promise.race([promise, expired])
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

async function simulate(method: keyof typeof hints, contract: string, args: xdr.ScVal[], source?: string) {
  if (!StrKey.isValidContract(contract)) throw new Error('Expected a Stellar contract address.')
  const operation = new Contract(contract).call(method, ...args)
  const account = source ? await request(rpc.getAccount(source)) : new Account(reader, '0')
  if (!account) throw new Error('Could not load the funded Testnet account. Please retry.')
  if (source && account.accountId() !== source) throw new Error('Unexpected Testnet source account.')
  const tx = new TransactionBuilder(account, { fee: '10000', networkPassphrase: Networks.TESTNET })
    .addOperation(operation)
    .setTimeout(120)
    .build()
  const sim =
    method === 'get' || method === 'get_quote'
      ? await readSimulation(rpc, tx)
      : await request(rpc.simulateTransaction(tx))
  if (!sim) throw new Error(`Testnet RPC could not simulate ${method}. Please retry.`)
  if (Api.isSimulationError(sim)) {
    const code = sim.error.match(/Error\(Contract, #\d+\)/)?.[0]
    throw new Error(`Testnet ${method} simulation failed${code ? ' · ' + code : ''}. ${hints[method]}`)
  }
  if (Api.isSimulationRestore(sim)) throw new Error('This Testnet contract requires a ledger restore.')
  if (!sim.result) throw new Error('Missing Testnet simulation result.')
  return { tx, sim, result: sim.result }
}

export async function readQuote(contract: string, id: string): Promise<Quote> {
  const { result } = await simulate('get_quote', contract, [orderId(id)])
  return decodeQuote(result.retval)
}

export async function readOrder(contract: string, id: string): Promise<Order> {
  const { result } = await simulate('get', contract, [orderId(id)])
  return decodeOrder(result.retval)
}

async function submit(signed: Transaction, hash: string): Promise<Tx> {
  // A lost POST response is ambiguous. Poll the local hash without sending a second payment.
  const sent = await request(rpc.sendTransaction(signed))
  if (sent?.status === 'ERROR' || sent?.status === 'TRY_AGAIN_LATER') {
    throw new Error(`Testnet rejected the transaction (${sent.errorResult?.result.type ?? sent.status}).`)
  }
  const until = Date.now() + 35_000
  while (Date.now() < until) {
    const result = await request(rpc.getTransaction(hash), Math.min(timeout, until - Date.now()))
    if (result?.status === Api.GetTransactionStatus.SUCCESS) {
      const { ledger, txHash, createdAt, envelopeXdr } = result
      const at = Number(createdAt)
      // The SDK echoes the lookup hash in txHash. Also match the transaction in the ledger response.
      if (
        txHash !== hash ||
        envelopeXdr?.type !== 'envelopeTypeTx' ||
        !envelopeXdr.v1.tx.equals(signed.tx) ||
        !Number.isSafeInteger(at) ||
        at <= 0 ||
        !Number.isSafeInteger(ledger) ||
        ledger <= 0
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
      throw new Error(`Testnet transaction ${hash} expired. Please retry.`)
    const delay = Math.min(1_200, until - Date.now())
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
  }
  throw new Error(`Testnet confirmation pending for ${hash}. Check its status before retrying.`)
}

async function invoke(
  signer: Signer,
  contract: string,
  id: string,
  method: 'quote' | 'fund' | 'refund' | 'settle',
  params: (account: xdr.ScVal) => xdr.ScVal[],
) {
  const source = signer.address
  if (!StrKey.isValidEd25519PublicKey(source)) throw new Error('Expected a Stellar signer account.')
  const args = [orderId(id), ...params(new Address(source).toScVal())]
  const { tx, sim, result } = await simulate(method, contract, args, source)
  if (result.retval.type !== 'scvVoid') throw new Error(`Unexpected Testnet ${method} result.`)
  checkAuth(tx, result.auth)
  const prepared = assembleTransaction(tx, sim).build()
  const hash = new xdr.Hash(prepared.hash())
  const returned = await signer.sign(prepared)
  // Verify the exact envelope that will go over the wire, even if the signer mutated its input.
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
    throw new Error('Missing or invalid signature from the expected Testnet account.')
  return submit(signed, hash.toString())
}

export async function quote(
  signer: Signer,
  contract: string,
  id: string,
  terms: Terms[],
  validFor: number,
): Promise<Tx> {
  if (!Number.isInteger(validFor) || validFor < 60 || validFor > 86_400)
    throw new Error('Expected a quote lifetime of 60 to 86,400 seconds.')
  return invoke(signer, contract, id, 'quote', (seller) => [
    seller,
    encodeTerms(terms),
    xdr.ScVal.scvU32(validFor),
  ])
}

export async function fund(signer: Signer, contract: string, id: string): Promise<Tx> {
  return invoke(signer, contract, id, 'fund', (buyer) => [
    new Address(destination(contract, id)).toScVal(),
    buyer,
  ])
}

function line(index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= 16)
    throw new Error('Expected an item index from 0 to 15.')
  return xdr.ScVal.scvU32(index)
}

export async function refund(signer: Signer, contract: string, id: string, index: number): Promise<Tx> {
  return invoke(signer, contract, id, 'refund', () => [line(index)])
}

export async function settle(signer: Signer, contract: string, id: string, index: number): Promise<Tx> {
  return invoke(signer, contract, id, 'settle', () => [line(index)])
}
