/** Permissionless deploy for a fresh instance, never signs on any other network. */
import { Address, Asset, Keypair, Networks, Operation, TransactionBuilder, rpc } from '@stellar/stellar-sdk'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

const wasm = await readFile(process.argv[2] ?? 'contract/target/wasm32v1-none/release/hemline.wasm')
const server = new rpc.Server('https://soroban-testnet.stellar.org')
const { passphrase, protocolVersion } = await server.getNetwork()
assert.equal(passphrase, Networks.TESTNET)
assert.ok(Number(protocolVersion) >= 30)
const currency = process.argv[3] ?? 'XLM'
assert.ok(currency === 'XLM' || currency === 'USDC', 'Use XLM or USDC')
const token = (
  currency === 'USDC'
    ? new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5')
    : Asset.native()
).contractId(passphrase)
const signer = Keypair.random()
const address = new Address(signer.publicKey())
const account = signer.publicKey()
console.log('Requesting test XLM for temporary deployer', account)
const faucet = await fetch('https://friendbot.stellar.org/?addr=' + account, {
  method: 'POST',
  signal: AbortSignal.timeout(60000),
})
if (!faucet.ok) throw new Error(`Faucet HTTP ${faucet.status} ${(await faucet.text()).slice(0, 180)}`)
async function submit(op: ReturnType<typeof Operation.uploadContractWasm>) {
  const source = await server.getAccount(account)
  const tx = new TransactionBuilder(source, { networkPassphrase: Networks.TESTNET, fee: '10000' })
    .addOperation(op)
    .setTimeout(180)
    .build()
  const prepared = await server.prepareTransaction(tx)
  prepared.sign(signer)
  const sent = await server.sendTransaction(prepared)
  console.log(sent.status, sent.hash)
  assert.ok(['PENDING', 'DUPLICATE'].includes(sent.status), sent.errorResult?.toXDR('base64') ?? sent.status)
  for (let n = 0; n < 50; n++) {
    await wait(1600)
    const tx = await server.getTransaction(sent.hash)
    if (tx.status === 'FAILED') throw new Error('Testnet rejected ' + sent.hash)
    if (tx.status === 'SUCCESS')
      return { hash: sent.hash, ledger: tx.ledger, at: tx.createdAt, returned: tx.returnValue }
  }
  throw new Error('Unconfirmed, inspect ' + sent.hash)
}
await wait(2300)
const { returned: _, ...upload } = await submit(Operation.uploadContractWasm({ wasm }))
const wasmHash = createHash('sha256').update(wasm).digest()
const { returned, ...deploy } = await submit(
  Operation.createCustomContract({ wasmHash, address, constructorArgs: [new Address(token).toScVal()] }),
)
assert.ok(returned)
const contract = Address.fromScVal(returned).toString()
console.log('Contract', contract)
const meta = {
  network: 'TESTNET',
  currency,
  protocolVersion,
  token,
  contract,
  wasmSha256: wasmHash.toString('hex'),
  upload,
  deploy,
}
const onChain = await server.getContractWasmByContractId(contract)
assert.equal(createHash('sha256').update(onChain).digest('hex'), meta.wasmSha256)
await mkdir('.tmp', { recursive: true })
const path = '.tmp/deployment-' + contract + '.json'
console.log('New deployment metadata:', path)
await writeFile(path, JSON.stringify(meta, null, 2) + '\n')
console.log('Verified deployed WASM', meta.wasmSha256)
