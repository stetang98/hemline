import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Address, Contract, Networks, Transaction, TransactionBuilder, rpc, xdr } from '@stellar/stellar-sdk'
import meta from '../../evidence/deployment.json' with { type: 'json' }
import { checkCapture, type Capture, type expectations } from './recording.ts'

type Plan = ReturnType<typeof expectations>
type Reader = Pick<rpc.Server, 'getLedgerEntries' | 'getTransaction'>
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex')
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const contract = new Contract(meta.contract)
const token = new Address(meta.token).toScVal()

function checkExecutable(executable: xdr.ContractExecutable) {
  assert.equal(executable.type, 'contractExecutableWasm')
  assert.equal(hex(executable.wasmHash.value), meta.wasmSha256, 'Wrong executable hash')
}

function checkData(entry: xdr.ContractDataEntry, key: xdr.ScVal) {
  assert.deepEqual(entry.contract, contract.address().toScAddress())
  assert.equal(entry.durability.name, 'persistent')
  assert.deepEqual(entry.key, key)
  return entry.val
}

// Read all three entries together. No wallet, simulation or TTL extension.
export async function checkState(server: Reader, plan: Plan) {
  const instanceKey = contract.getFootprint()
  const wasmKey = xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({
      hash: Buffer.from(meta.wasmSha256, 'hex'),
    }),
  )
  const orderKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: contract.address().toScAddress(),
      key: plan.orderId,
      durability: xdr.ContractDataDurability.persistent,
    }),
  )
  const { entries, latestLedger } = await server.getLedgerEntries(instanceKey, wasmKey, orderKey)
  const last = plan.steps[2]
  assert.ok(latestLedger >= last.tx.ledger, 'Testnet ledger predates the recorded settlement')
  function find(key: xdr.LedgerKey, name: string) {
    const entry = entries.find((e) => e.key.toXdr('base64') === key.toXdr('base64'))
    assert.ok(
      entry && entry.liveUntilLedgerSeq && entry.liveUntilLedgerSeq >= latestLedger,
      name + ' unavailable or archived on Testnet',
    )
    return entry
  }

  const instance = find(instanceKey, 'Contract').val
  assert.equal(instance.type, 'contractData')
  const value = checkData(instance.contractData, xdr.ScVal.scvLedgerKeyContractInstance())
  assert.equal(value.type, 'scvContractInstance')
  checkExecutable(value.instance.executable)
  assert.deepEqual(
    value.instance.storage,
    [
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('token'),
        val: token,
      }),
    ],
    'Unexpected asset in contract storage',
  )
  const wasm = find(wasmKey, 'Wasm').val
  assert.equal(wasm.type, 'contractCode')
  assert.equal(hex(wasm.contractCode.hash.value), meta.wasmSha256)
  assert.equal(digest(wasm.contractCode.code), meta.wasmSha256, 'Deployed Wasm digest mismatch')
  const order = find(orderKey, 'Order')
  assert.equal(order.lastModifiedLedgerSeq, last.tx.ledger, 'Unexpected last order write')
  assert.equal(order.val.type, 'contractData')
  assert.deepEqual(checkData(order.val.contractData, plan.orderId), last.state, 'Live order mismatch')
  return latestLedger
}

type Reference = { hash: string; ledger: number; at: string | number }

export async function lookup(server: Reader, ref: Reference) {
  const result = await server.getTransaction(ref.hash)
  if (result.status === 'NOT_FOUND') {
    const reason = ref.ledger < result.oldestLedger ? 'outside RPC retention' : 'missing from RPC'
    throw new Error(ref.hash + ' ' + reason + ' (oldest ledger ' + result.oldestLedger + ')')
  }
  assert.equal(result.status, rpc.Api.GetTransactionStatus.SUCCESS, 'Failed transaction ' + ref.hash)
  assert.equal(result.resultXdr.result.type, 'txSuccess')
  assert.equal(result.txHash, ref.hash)
  assert.equal(result.ledger, ref.ledger)
  assert.equal(String(result.createdAt), String(ref.at))
  const tx = TransactionBuilder.fromXDR(result.envelopeXdr, Networks.TESTNET)
  assert.ok(tx instanceof Transaction)
  assert.equal(hex(tx.hash()), ref.hash, 'Testnet envelope hash mismatch')
  assert.equal(tx.operations.length, 1)
  const op = tx.operations[0]
  assert.equal(op.type, 'invokeHostFunction')
  assert.equal(op.source ?? tx.source, tx.source)
  return { result, source: tx.source, func: op.func, auth: op.auth }
}

type Lookup = Awaited<ReturnType<typeof lookup>>

function checkDeployment(upload: Lookup, deploy: Lookup) {
  assert.equal(upload.func.type, 'hostFunctionTypeUploadContractWasm')
  assert.equal(digest(upload.func.wasm), meta.wasmSha256, 'Uploaded Wasm digest mismatch')
  assert.equal(upload.result.returnValue?.type, 'scvBytes')
  assert.equal(hex(upload.result.returnValue.bytes.value), meta.wasmSha256)
  assert.equal(deploy.source, upload.source)
  assert.equal(deploy.func.type, 'hostFunctionTypeCreateContractV2')
  const args = deploy.func.createContractV2
  checkExecutable(args.executable)
  assert.deepEqual(args.constructorArgs, [token], 'Unexpected constructor asset')
  assert.deepEqual(deploy.result.returnValue, contract.address().toScVal(), 'Wrong deployment address')
}

function capture({ source, result, func, auth }: Lookup, plan: Plan, i: number): Capture {
  const step = plan.steps[i]
  assert.equal(func.type, 'hostFunctionTypeInvokeContract')
  assert.equal(result.returnValue?.type, 'scvVoid')
  if (step.source) {
    assert.ok(auth?.length === 1 && auth[0].credentials.type === 'sorobanCredentialsSourceAccount')
    const root = auth[0].rootInvocation.function
    assert.equal(root.type, 'sorobanAuthorizedFunctionTypeContractFn')
    assert.deepEqual(root.contractFn, func.invokeContract, step.method + ' authorization')
  } else {
    assert.deepEqual(auth, [], 'Settlement unexpectedly required contract authorization')
  }
  assert.equal(result.resultMetaXdr.type, 'v4')
  const { operations } = result.resultMetaXdr.v4
  assert.equal(operations.length, 1)
  const { changes, events } = operations[0]
  assert.deepEqual(result.events.contractEventsXdr, [events], step.method + ' events differ from metadata')

  // Cross-check the order before and after each operation against its ledger changes.
  const states = changes.flatMap((change) => {
    const data = change.type === 'ledgerEntryRemoved' ? change.removed : change.value.data
    if (data.type !== 'contractData') return []
    if (Address.fromScAddress(data.contractData.contract).toString() !== plan.contract) return []
    assert.ok('val' in data.contractData, 'Order removed')
    return [[change.type, checkData(data.contractData, plan.orderId)]]
  })
  assert.deepEqual(
    states,
    i === 0
      ? [['ledgerEntryCreated', step.state]]
      : [
          ['ledgerEntryState', plan.steps[i - 1].state],
          ['ledgerEntryUpdated', step.state],
        ],
    step.method + ' order changes',
  )
  return {
    hash: result.txHash,
    ledger: result.ledger,
    at: Number(result.createdAt),
    source,
    invokeContractXdr: func.invokeContract.toXdr('base64'),
    contractEventsXdr: events.map((event) => event.toXdr('base64')),
  }
}

export async function checkHistory(server: Reader, plan: Plan) {
  const refs = [meta.upload, meta.deploy, ...plan.steps.map((step) => step.tx)]
  const [upload, deploy, ...orders] = await Promise.all(refs.map((ref) => lookup(server, ref)))
  checkDeployment(upload, deploy)
  const rows = orders.map((tx, i) => capture(tx, plan, i))
  checkCapture(plan, rows)
  return rows
}
