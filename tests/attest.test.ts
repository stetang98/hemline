import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test, { type TestContext } from 'node:test'
import { Address, Contract, Networks, xdr } from '@stellar/stellar-sdk/base'
import { type Api, Server } from '@stellar/stellar-sdk/rpc'
import deployment from '../evidence/deployment.json' with { type: 'json' }
import { attest } from '../src/attest.ts'

const ledger = deployment.deploy.ledger + 100
const contract = new Contract(deployment.contract)
const token = new xdr.ScMapEntry({
  key: xdr.ScVal.scvSymbol('token'),
  val: new Address(deployment.token).toScVal(),
})

function instanceValue(overrides: Partial<xdr.ScContractInstance> = {}) {
  return xdr.ScVal.scvContractInstance(
    new xdr.ScContractInstance({
      executable: xdr.ContractExecutable.contractExecutableWasm(deployment.wasmSha256),
      storage: [token],
      ...overrides,
    }),
  )
}

function data(overrides: Partial<xdr.ContractDataEntry> = {}) {
  return xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: contract.address().toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
      val: instanceValue(),
      ...overrides,
    }),
  )
}

function offline(t: TestContext) {
  const network = {
    passphrase: String(Networks.TESTNET),
    protocolVersion: String(deployment.protocolVersion),
  }
  t.mock.method(Server.prototype, 'getNetwork', async () => network)
  const instance: Api.LedgerEntryResult = {
    key: contract.getFootprint(),
    val: data(),
    liveUntilLedgerSeq: ledger + 10,
  }
  const hash = deployment.wasmSha256
  const wasm: Api.LedgerEntryResult = {
    key: xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash })),
    val: xdr.LedgerEntryData.contractCode(
      new xdr.ContractCodeEntry({ ext: xdr.ContractCodeEntryExt.v0(), hash, code: bytes.slice() }),
    ),
    liveUntilLedgerSeq: ledger + 5,
  }
  const state = { latestLedger: ledger, entries: [wasm, instance] }
  const read = t.mock.method(Server.prototype, 'getLedgerEntries', async () => state)
  return { network, state, read, wasm, instance }
}

// Use an empty Wasm module for the offline digest check. Scope its pin to this test.
const bytes = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)
test('reads both keys once, accepts reversed results and returns the earlier inclusive expiry', async (t) => {
  const original = deployment.wasmSha256
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  deployment.wasmSha256 = sha256
  t.after(() => {
    deployment.wasmSha256 = original
  })
  const { read, instance, wasm } = offline(t)
  assert.deepEqual(await attest(), { ledger, bytes: bytes.length, sha256, liveUntil: ledger + 5 })
  assert.equal(read.mock.callCount(), 1)
  assert.deepEqual(read.mock.calls[0].arguments, [instance.key, wasm.key])
  instance.liveUntilLedgerSeq = ledger
  assert.equal((await attest()).liveUntil, ledger)
  assert.equal(wasm.val.type, 'contractCode')
  wasm.val.contractCode.code[0] ^= 1
  await assert.rejects(attest(), /Wasm bytes/)
})

test('wrong network or old protocol stops the read and RPC failures are explained', async (t) => {
  const { network, read } = offline(t)
  network.passphrase = 'Other network'
  await assert.rejects(attest(), /network/)
  network.passphrase = Networks.TESTNET
  network.protocolVersion = String(deployment.protocolVersion - 1)
  await assert.rejects(attest(), /protocol/)
  network.protocolVersion = 'unknown'
  await assert.rejects(attest(), /protocol/)
  assert.equal(read.mock.callCount(), 0)
  network.protocolVersion = String(deployment.protocolVersion + 1)
  read.mock.mockImplementation(async () => {
    throw new Error('offline')
  })
  await assert.rejects(attest(), /RPC unavailable/)
})

test('rejects stale, missing, duplicated, expired or unconfirmed entries', async (t) => {
  const { state, instance, wasm } = offline(t)
  state.latestLedger = deployment.deploy.ledger - 1
  await assert.rejects(attest(), /stale/)
  state.latestLedger = ledger
  state.entries = [instance]
  await assert.rejects(attest(), /Wasm code unavailable/)
  state.entries = [wasm, wasm]
  await assert.rejects(attest(), /Contract unavailable/)
  state.entries = [instance, wasm, wasm]
  await assert.rejects(attest(), /Unexpected Testnet contract entries/)
  state.entries = [instance, wasm]
  for (const entry of state.entries) {
    entry.liveUntilLedgerSeq = ledger - 1
    await assert.rejects(attest(), /archived/)
    delete entry.liveUntilLedgerSeq
    await assert.rejects(attest(), /archived/)
    entry.liveUntilLedgerSeq = ledger + 1
  }
})

test('a matching RPC key cannot substitute a different contract, storage key or durability', async (t) => {
  const { instance } = offline(t)
  for (const change of [
    { contract: new Address(deployment.token).toScAddress() },
    { key: xdr.ScVal.scvSymbol('other') },
    { durability: xdr.ContractDataDurability.temporary },
    { val: xdr.ScVal.scvVoid() },
  ]) {
    instance.val = data(change)
    await assert.rejects(attest(), /contract instance/)
  }
})

test('requires the pinned active executable and exactly one native XLM storage entry', async (t) => {
  const { instance } = offline(t)
  for (const executable of [
    xdr.ContractExecutable.contractExecutableStellarAsset(),
    xdr.ContractExecutable.contractExecutableWasm('0'.repeat(64)),
  ]) {
    instance.val = data({ val: instanceValue({ executable }) })
    await assert.rejects(attest(), /active contract/)
  }
  const other = new xdr.ScMapEntry({ key: token.key, val: contract.address().toScVal() })
  for (const storage of [null, [], [other], [token, other]]) {
    instance.val = data({ val: instanceValue({ storage }) })
    await assert.rejects(attest(), /native Testnet XLM/)
  }
})

test('validates the returned code hash independently of its key', async (t) => {
  const { wasm } = offline(t)
  assert.equal(wasm.val.type, 'contractCode')
  wasm.val.contractCode.hash.value[0] ^= 1
  await assert.rejects(attest(), /Wasm code entry/)
})
