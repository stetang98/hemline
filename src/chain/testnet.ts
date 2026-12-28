import {
  Account,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  type Keypair,
  type Transaction,
  type xdr,
} from '@stellar/stellar-sdk/base'
import { Api, assembleTransaction, Server } from '@stellar/stellar-sdk/rpc'
import type { Order, Tx } from '../types.ts'
import { decodeOrder, orderId } from './codec.ts'

const rpc = new Server('https://soroban-testnet.stellar.org', { timeout: 12_000 })
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function builder(account: Account) {
  return new TransactionBuilder(account, { networkPassphrase: Networks.TESTNET, fee: '10000' }).setTimeout(60)
}

export async function airdrop(buyer: string) {
  const response = await fetch(`https://friendbot.stellar.org/?addr=${buyer}`, {
    signal: AbortSignal.timeout(30_000),
  }).catch(() => undefined)
  if (!response?.ok) throw new Error('Testnet Friendbot could not fund the demo buyer. Please retry.')
}

export async function source(key: Keypair) {
  // Friendbot success can precede ingestion by the RPC node.
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await sleep(500 * attempt)
    const result = await rpc.getAccount(key.publicKey()).catch(() => undefined)
    if (result) return builder(result)
  }
  throw new Error('Could not load the funded Testnet account. Please retry.')
}

type Method = 'fund' | 'refund' | 'settle'

async function simulate(tx: Transaction, method: Method | 'get') {
  const sim = await rpc.simulateTransaction(tx).catch(() => undefined)
  if (!sim) throw new Error(`Testnet RPC could not simulate ${method}. Please retry.`)
  if (Api.isSimulationError(sim)) {
    const code = sim.error.match(/Error\(Contract, #\d+\)/)?.[0]
    const hint = method === 'settle' ? ' Check the ledger cutoff and line status.' : ''
    throw new Error(`Testnet ${method} simulation failed${code ? ' · ' + code : ''}.${hint}`)
  }
  if (Api.isSimulationRestore(sim)) throw new Error('This Testnet contract requires a ledger restore.')
  if (!sim.result) throw new Error('Missing Testnet simulation result.')
  return { ...sim, result: sim.result }
}

export async function invoke(signer: Keypair, contract: string, method: Method, ...args: xdr.ScVal[]) {
  const operation = new Contract(contract).call(method, ...args)
  const raw = (await source(signer)).addOperation(operation).build()
  const simulated = await simulate(raw, method)
  return submit(assembleTransaction(raw, simulated).build(), signer)
}

export async function getOrder(contract: string, id: string, minLedger = 0): Promise<Order> {
  // This unsigned simulation needs neither a funded source nor any session keys.
  if (!StrKey.isValidContract(contract)) throw new Error('Expected a Stellar contract address.')
  const reader = new Account(StrKey.encodeEd25519PublicKey(new Uint8Array(32)), '0')
  const call = new Contract(contract).call('get', orderId(id))
  const sim = await simulate(builder(reader).addOperation(call).build(), 'get')
  if (sim.latestLedger < minLedger) throw new Error('Testnet RPC is still catching up.')
  return decodeOrder(sim.result.retval)
}

export type Submission = { hash: string; maxTime: number; confirmed?: Tx }

// Retain the hash even when the POST times out. The network may have accepted it.
export async function submit(tx: Transaction, signer: Keypair): Promise<Submission> {
  const maxTime = Number(tx.timeBounds?.maxTime)
  if (
    tx.networkPassphrase !== Networks.TESTNET ||
    tx.source !== signer.publicKey() ||
    !Number.isSafeInteger(maxTime) ||
    maxTime <= 0
  ) {
    throw new Error('Unexpected Testnet signing request.')
  }
  tx.sign(signer)
  const hash = Array.from(tx.hash(), (byte) => byte.toString(16).padStart(2, '0')).join('')
  const sent = await rpc.sendTransaction(tx).catch(() => undefined)
  if (sent?.status === 'ERROR' || sent?.status === 'TRY_AGAIN_LATER') {
    throw new Error(
      `Testnet rejected the transaction (${sent.errorResult?.result.type ?? sent.status}). Please retry.`,
    )
  }
  return { hash, maxTime }
}

export class Unconfirmed extends Error {}

export async function confirm(submission: Submission): Promise<Tx> {
  if (submission.confirmed) return submission.confirmed
  const { hash, maxTime } = submission
  const until = Date.now() + 35_000
  do {
    const result = await rpc.getTransaction(hash).catch(() => undefined)
    if (result?.status === Api.GetTransactionStatus.SUCCESS) {
      // RPC may serialize createdAt as a decimal string even when typed number.
      const at = Number(result.createdAt)
      if (Number.isSafeInteger(at) && at > 0 && result.ledger > 0) {
        submission.confirmed = { hash, ledger: result.ledger, at }
        return submission.confirmed
      }
    }
    if (result?.status === Api.GetTransactionStatus.FAILED) {
      throw new Error(
        `Transaction failed in Testnet ledger ${result.ledger} (${result.resultXdr.result.type}).`,
      )
    }
    if (
      result?.status === Api.GetTransactionStatus.NOT_FOUND &&
      Number(result.latestLedgerCloseTime) > maxTime
    ) {
      throw new Error('The Testnet transaction expired. Please retry.')
    }
    await sleep(1_200)
  } while (Date.now() < until)
  throw new Unconfirmed(`Testnet confirmation pending for ${hash}. Retry to check its status.`)
}

export async function confirmedOrder(contract: string, id: string, tx: Tx): Promise<Order> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(600 * attempt)
    const order = await getOrder(contract, id, tx.ledger).catch(() => undefined)
    if (order) return order
  }
  throw new Unconfirmed(`Confirmed in ledger ${tx.ledger}. Retry to refresh order ${id}.`)
}
