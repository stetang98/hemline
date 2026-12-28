import bound from './bound/deployment.ts'
import { Address, Asset, Contract, hash, Networks, xdr } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import mandate from './mandate/deployment.ts'
import joint from './joint/deployment.ts'
import original from './deployment.ts'
import offers from './offers/deployments.ts'
import { issuer, type Currency } from './offers/model.ts'

function unavailable(): never {
  throw new Error('Testnet RPC unavailable. Please retry.')
}

/** Check the current deployment without reading orders or transaction history. */
export async function attest(currency?: Currency | 'joint' | 'mandate' | 'bound'): Promise<{
  ledger: number
  bytes: number
  sha256: string
  liveUntil: number
}> {
  const deployment =
    currency === 'bound'
      ? bound
      : currency === 'mandate'
        ? mandate
        : currency === 'joint'
          ? joint
          : currency
            ? offers[currency]
            : original
  const server = new Server('https://soroban-testnet.stellar.org', { timeout: 12000 })
  const network = await server.getNetwork().catch(unavailable)
  if (deployment.network !== 'TESTNET' || network.passphrase !== Networks.TESTNET)
    throw new Error('Wrong Stellar network. Expected Testnet.')
  const protocol = Number(network.protocolVersion)
  if (!Number.isSafeInteger(protocol) || protocol < deployment.protocolVersion)
    throw new Error('Testnet RPC reports an invalid or outdated protocol version.')

  // Request the pinned code alongside the instance so both come from one ledger.
  const instanceKey = new Contract(deployment.contract).getFootprint()
  const wasmKey = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: deployment.wasmSha256 }))
  const { entries, latestLedger: ledger } = await server
    .getLedgerEntries(instanceKey, wasmKey)
    .catch(unavailable)
  if (!Number.isSafeInteger(ledger) || ledger < deployment.deploy.ledger)
    throw new Error('Testnet RPC returned a stale ledger. Please retry.')

  function live(key: xdr.LedgerKey, name: string) {
    const entry = entries.find((e) => e.key.equals(key))
    const liveUntil = entry?.liveUntilLedgerSeq
    if (!entry || liveUntil === undefined || !Number.isSafeInteger(liveUntil) || liveUntil < ledger)
      throw new Error(`${name} unavailable or archived on Testnet.`)
    return { val: entry.val, liveUntil }
  }

  const instance = live(instanceKey, 'Contract')
  const wasm = live(wasmKey, 'Wasm code')
  if (entries.length !== 2 || instance.val.type !== 'contractData')
    throw new Error('Unexpected Testnet contract entries.')
  const data = instance.val.contractData
  const embeddedKey = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(data))
  if (!embeddedKey.equals(instanceKey) || data.val.type !== 'scvContractInstance')
    throw new Error('Testnet contract instance does not match the Hemline address and storage key.')

  const { executable, storage } = data.val.instance
  if (
    executable.type !== 'contractExecutableWasm' ||
    executable.wasmHash.toString() !== deployment.wasmSha256
  )
    throw new Error('The active contract does not run the pinned Hemline Wasm.')
  const expected = (
    currency === 'bound' || currency === 'USDC' || currency === 'joint' || currency === 'mandate'
      ? new Asset('USDC', issuer)
      : Asset.native()
  ).contractId(Networks.TESTNET)
  const token = new xdr.ScMapEntry({
    key: xdr.ScVal.scvSymbol('token'),
    val: new Address(expected).toScVal(),
  })
  if (deployment.token !== expected || storage?.length !== 1 || !storage[0].equals(token))
    throw new Error(
      currency === 'bound' || currency === 'USDC' || currency === 'joint' || currency === 'mandate'
        ? 'Contract does not hold the expected Testnet USDC configuration.'
        : 'Contract storage must contain only the native Testnet XLM token.',
    )

  if (wasm.val.type !== 'contractCode' || wasm.val.contractCode.hash.toString() !== deployment.wasmSha256)
    throw new Error('Testnet returned a different Wasm code entry.')
  const { code } = wasm.val.contractCode
  const sha256 = new xdr.Hash(hash(code)).toString()
  if (sha256 !== deployment.wasmSha256)
    throw new Error('Downloaded Wasm bytes do not match the pinned Hemline SHA-256.')
  return { ledger, bytes: code.byteLength, sha256, liveUntil: Math.min(instance.liveUntil, wasm.liveUntil) }
}
