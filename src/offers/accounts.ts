import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk/base'
import type { Horizon } from '@stellar/stellar-sdk'

const networkPassphrase = Networks.TESTNET
const horizon = 'https://horizon-testnet.stellar.org'
const usdc = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5')

export interface Signer {
  address: string
  sign(tx: Transaction): Promise<Transaction>
}

function checkSource(tx: Transaction, address: string) {
  if (tx.networkPassphrase !== networkPassphrase || tx.source !== address)
    throw new Error('Expected a Testnet transaction from the selected account.')
}

export async function connectWallet(): Promise<Signer> {
  const { default: wallet } = await import('@stellar/varial-sdk')
  const connection = await wallet.isConnected()
  if (connection.error || !connection.isConnected) throw new Error('Connect your Varial wallet.')
  const { address, error } = await wallet.requestAccess()
  if (error || !StrKey.isValidEd25519PublicKey(address))
    throw new Error('Wallet access declined or invalid account.')
  const key = Keypair.fromPublicKey(address)

  async function checkWallet() {
    const current = await wallet.getAddress()
    if (current.error || current.address !== address) throw new Error('Wallet account changed. Reconnect.')
    const permission = await wallet.isAllowed()
    if (permission.error || !permission.isAllowed) throw new Error('Wallet permission required. Reconnect.')
    const net = await wallet.getNetwork()
    if (net.error || net.network !== 'TESTNET' || net.networkPassphrase !== networkPassphrase)
      throw new Error('Switch your wallet to Stellar Testnet.')
  }

  await checkWallet()
  return {
    address,
    async sign(tx) {
      checkSource(tx, address)
      await checkWallet()
      const original = tx.toXdr()
      const result = await wallet.signTransaction(original, { address, networkPassphrase })
      if (result.error || !result.signedTxXdr) throw new Error('Wallet signing cancelled or failed.')
      if (result.signerAddress !== address) throw new Error('Unexpected wallet signer.')
      const signed = new Transaction(result.signedTxXdr, networkPassphrase)
      // Only an appended signature may differ, even on an already co-signed envelope.
      const added = signed.signatures.pop()
      if (!added || signed.toXdr() !== original)
        throw new Error('Wallet changed or did not sign the transaction.')
      const hint = added.hint.toBytes()
      if (
        !key.signatureHint().every((b, i) => b === hint[i]) ||
        !key.verify(signed.hash(), added.signature.toBytes())
      )
        throw new Error('Invalid wallet signature.')
      signed.addDecoratedSignature(added)
      return signed
    },
  }
}

function local(key: Keypair): Signer {
  const address = key.publicKey()
  return {
    address,
    async sign(tx) {
      checkSource(tx, address)
      tx.sign(key)
      return tx
    },
  }
}

export function temporary(): Signer {
  return local(Keypair.random())
}

function stroops(value: string) {
  if (typeof value !== 'string' || !/^\d+(\.\d{1,7})?$/.test(value))
    throw new Error('Invalid Testnet balance.')
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole + fraction.padEnd(7, '0')).toString()
}

async function account(address: string) {
  if (!StrKey.isValidEd25519PublicKey(address)) throw new Error('Invalid Stellar account.')
  const read = () =>
    fetch(`${horizon}/accounts/${address}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
    })
  // Retry an interrupted read only. Never infer absence from a transport failure.
  const response = await read().catch(async (error) => {
    if (!(error instanceof TypeError)) throw error
    await new Promise((resolve) => setTimeout(resolve, 400))
    return read()
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error('Could not read the Testnet account.')
  const data: Horizon.HorizonApi.AccountResponse = await response.json()
  const native = data.balances.find((b) => b.asset_type === 'native')
  const line = data.balances.find(
    (b) =>
      b.asset_type === 'credit_alphanum4' && b.asset_code === usdc.code && b.asset_issuer === usdc.issuer,
  )
  if (data.account_id !== address || !native) throw new Error('Invalid Testnet account response.')
  return {
    source: new Account(address, data.sequence),
    balances: { xlm: stroops(native.balance), usdc: line ? stroops(line.balance) : null },
  }
}

/** Both balances are integer stroops. A zero trustline differs from a missing one. */
export async function balances(address: string): Promise<{ xlm: string; usdc: string | null }> {
  return (await account(address))?.balances ?? { xlm: '0', usdc: null }
}

async function fund(address: string) {
  const response = await fetch(`https://friendbot.stellar.org/?addr=${address}`, {
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null)
  // A lost faucet response may still have funded this exact address. Poll without resubmitting.
  if (response && !response.ok) throw new Error('Friendbot could not fund the Testnet account.')
  // Horizon may briefly lag the ledger that Friendbot just confirmed.
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 500 * attempt))
    const funded = await account(address)
    if (funded) return funded.source
  }
  if (!response) throw new Error('Could not confirm Friendbot funding on Testnet. Retry setup in this tab.')
  throw new Error('Horizon has not found the funded Testnet account yet.')
}

export async function provision({ address }: Signer): Promise<void> {
  if (!(await account(address))) await fund(address)
}

function builder(source: Account) {
  return new TransactionBuilder(source, { fee: '10000', networkPassphrase }).setTimeout(120)
}

async function submit(tx: Transaction) {
  const response = await fetch(`${horizon}/transactions`, {
    method: 'POST',
    body: new URLSearchParams({ tx: tx.toXdr() }),
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok || (await response.json()).successful !== true)
    throw new Error('Testnet account setup was not confirmed. Check the account and retry.')
}

export async function trustUSDC(signer: Signer): Promise<void> {
  const current = await account(signer.address)
  if (!current) throw new Error('Fund this Testnet account before adding a trustline.')
  if (current.balances.usdc !== null) return
  const tx = builder(current.source)
    .addOperation(Operation.changeTrust({ asset: usdc }))
    .build()
  await submit(await signer.sign(tx))
}

export async function prepareDemo(currency: 'XLM' | 'USDC'): Promise<{
  seller: Signer
  buyer: Signer
  creators: [Signer, Signer]
  visitor: Signer
}> {
  const buyer = Keypair.random()
  const others = [Keypair.random(), Keypair.random(), Keypair.random(), Keypair.random()]
  const setup = builder(await fund(buyer.publicKey()))
  for (const key of others) {
    setup.addOperation(Operation.createAccount({ destination: key.publicKey(), startingBalance: '10' }))
  }
  // Each trustline needs its own account's signature, after the create operations.
  const signers = [buyer]
  if (currency === 'USDC') {
    signers.push(...others)
    for (const key of signers)
      setup.addOperation(Operation.changeTrust({ asset: usdc, source: key.publicKey() }))
  }
  const tx = setup.build()
  tx.sign(...signers)
  await submit(tx)
  const [seller, first, second, visitor] = others.map(local)
  return { seller, buyer: local(buyer), creators: [first, second], visitor }
}
