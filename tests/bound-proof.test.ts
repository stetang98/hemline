import assert from 'node:assert/strict'
import test from 'node:test'
import {
  Account,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  hash,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import saved from '../evidence/history/mandate.json' with { type: 'json' }
import deployment from '../evidence/mandate-deployment.json' with { type: 'json' }
import order from '../evidence/mandate-order.json' with { type: 'json' }
import { checkMandateArchive, verifyMandate } from '../src/joint/mandate-proof.ts'
import { scenario } from '../src/joint/proof.ts'
import type { RecordJoint } from '../src/joint/types.ts'

const legacy = order as RecordJoint
const manifest = '0123456789abcdef'.repeat(4)
const digest = xdr.ScVal.scvBytes(Buffer.from(manifest, 'hex'))
const other = xdr.ScVal.scvBytes(new Uint8Array(32).fill(1))

function withManifest(r: RecordJoint, manifest: string) {
  return { ...r, pool: { ...r.pool, manifest } }
}

test('a legacy mandate cannot be presented as bound, even with a new pool field', async (t) => {
  const { contract } = deployment
  const network = t.mock.method(Server.prototype, 'getNetwork', () => assert.fail('Unexpected RPC'))
  const changed = withManifest(legacy, manifest)
  assert.deepEqual(await checkMandateArchive(contract, legacy, saved), { calls: 5, transfers: 3 })
  await assert.rejects(checkMandateArchive(contract, legacy, saved, manifest), /pool manifest/)
  await assert.rejects(checkMandateArchive(contract, changed, saved, manifest), /nominate invocation/)
  await assert.rejects(checkMandateArchive(contract, changed, saved), /manifest/)
  await assert.rejects(verifyMandate(contract, legacy, manifest), /pool manifest/)
  await assert.rejects(verifyMandate(contract, changed, '1'.repeat(64)), /pool manifest/)
  await assert.rejects(verifyMandate(contract, changed), /manifest/)
  assert.equal(network.mock.callCount(), 0)
})

test('the expected digest must be a nonzero, lowercase 32-byte hex string even when the pool agrees', async (t) => {
  const { contract } = deployment
  const network = t.mock.method(Server.prototype, 'getNetwork', () => assert.fail('Unexpected RPC'))
  for (const invalid of [
    '',
    '0'.repeat(64),
    manifest.toUpperCase(),
    manifest.slice(1),
    manifest + '0',
    manifest.slice(1) + 'g',
    manifest + '\n',
    [manifest] as unknown as string,
  ]) {
    const r = withManifest(legacy, invalid)
    await assert.rejects(checkMandateArchive(contract, r, saved, invalid), /Invalid mandate manifest/)
    await assert.rejects(verifyMandate(contract, r, invalid), /Invalid mandate manifest/)
  }
  assert.equal(network.mock.callCount(), 0)
})

// Use the legacy call plan for the unchanged arguments, transfers and events. Sign each edit locally.
function sample() {
  const contract = StrKey.encodeContract(new Uint8Array(32).fill(19))
  const [creator, store, desk, visitor] = Array.from({ length: 4 }, () => Keypair.random())
  const signers = [creator, store, store, desk, visitor]
  const r = structuredClone(legacy)
  r.pool.creator = creator.publicKey()
  r.pool.store = store.publicKey()
  r.pool.desk = desk.publicKey()
  r.steps.forEach((step, i) => (step.source = signers[i].publicKey()))
  const calls = scenario(contract, r, 'mandate').map(({ kind, invocation, root, events }) => {
    const args = invocation.args.slice()
    const auth: xdr.SorobanAuthorizationEntry[] = []
    if (kind !== 'release') args.push(digest)
    if (root) {
      assert.equal(root.function.type, 'sorobanAuthorizedFunctionTypeContractFn')
      root.function.contractFn.args.push(digest)
      auth.push(
        new xdr.SorobanAuthorizationEntry({
          credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
          rootInvocation: root,
        }),
      )
    }
    return { kind, args, auth, events }
  })
  function check() {
    const transactions = calls.map(({ kind, args, auth, events }, i) => {
      const step = r.steps[i]
      const tx = new TransactionBuilder(new Account(step.source, String(i)), {
        fee: '1000',
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(Operation.invokeContractFunction({ contract, function: kind, args, auth }))
        .setTimebounds(step.at - 5, step.at + 60)
        .build()
      tx.sign(signers[i])
      step.hash = new xdr.Hash(tx.hash()).toString()
      const preimage = new xdr.InvokeHostFunctionSuccessPreImage({ events, returnValue: xdr.ScVal.scvVoid() })
      const success = xdr.InvokeHostFunctionResult.invokeHostFunctionSuccess(hash(preimage.toXdr()))
      const result = xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(success))
      return {
        ledger: step.ledger,
        at: step.at,
        envelopeXdr: tx.toXdr(),
        operationResultXdr: result.toXdr('base64'),
        eventsXdr: events.map((e) => e.toXdr('base64')),
      }
    })
    return checkMandateArchive(contract, withManifest(r, manifest), { id: r.id, transactions }, manifest)
  }
  return { calls, check }
}

test('only nomination, funding and both approvals bind the final BytesN<32> argument and authorization', async () => {
  const { calls, check } = sample()
  assert.deepEqual(await check(), { calls: 5, transfers: 3 })
  for (const { args, auth } of calls.slice(0, 4)) {
    args.pop()
    await assert.rejects(check(), /invocation/)
    args.push(other)
    await assert.rejects(check(), /invocation/)
    args[args.length - 1] = digest
    const fn = auth[0].rootInvocation.function
    assert.equal(fn.type, 'sorobanAuthorizedFunctionTypeContractFn')
    fn.contractFn.args.pop()
    await assert.rejects(check(), /authorization/)
    fn.contractFn.args.push(digest)
  }
  calls[4].args.push(digest)
  await assert.rejects(check(), /release invocation/)
})
