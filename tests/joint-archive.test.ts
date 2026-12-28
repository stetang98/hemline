import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { Account, Keypair, Networks, Operation, TransactionBuilder, xdr } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import saved from '../evidence/history/joint.json' with { type: 'json' }
import deployment from '../evidence/joint-deployment.json' with { type: 'json' }
import order from '../evidence/joint-order.json' with { type: 'json' }
import { checkArchive } from '../src/joint/archive.ts'
import type { RecordJoint } from '../src/joint/types.ts'

const record = order as RecordJoint

test('the archived joint order replays four signed calls and three USDC transfers offline', async (t) => {
  const offline = () => assert.fail('Unexpected network request')
  t.mock.method(globalThis, 'fetch', offline)
  for (const method of ['getNetwork', 'getTransaction', 'getLedgerEntries', 'simulateTransaction'] as const)
    t.mock.method(Server.prototype, method, offline)
  assert.deepEqual(await checkArchive(record), { calls: 4, transfers: 3 })
})

test('rejects altered joint references, roles, terms, masks and final allocation', async () => {
  const edits: ((r: RecordJoint) => void)[] = [
    (r) => (r.id = '1'),
    (r) => r.steps.pop(),
    (r) => (r.steps[0].hash = 'a'.repeat(64)),
    (r) => r.steps[1].at++,
    (r) => r.steps[2].ledger++,
    (r) => (r.steps[3].source = r.pool.creator),
    (r) => (r.steps[1].mask = 31),
    (r) => (r.pool.fees[5] = '20000001'),
    (r) => r.pool.cutoffs[5]++,
    (r) => (r.pool.voided = 63),
    (r) => (r.pool.paid = 0),
  ]
  for (const edit of edits) {
    const changed = structuredClone(record)
    edit(changed)
    await assert.rejects(checkArchive(changed))
  }
})

function tamper(t: TestContext) {
  const original = saved.transactions
  t.after(() => {
    saved.transactions = original
  })
  return async (edit: (rows: typeof original, r: RecordJoint) => void, reason: RegExp) => {
    saved.transactions = structuredClone(original)
    const changed = structuredClone(record)
    edit(saved.transactions, changed)
    await assert.rejects(checkArchive(changed), reason)
  }
}

test('rejects matching edits to ledger order, deadlines or signed time bounds', async (t) => {
  const reject = tamper(t)
  await reject((rows, r) => (rows[2].ledger = r.steps[2].ledger = rows[1].ledger), /order/)
  await reject((rows, r) => (rows[2].at = r.steps[2].at = rows[1].at), /order/)
  await reject((rows, r) => (rows[1].at = r.steps[1].at = r.pool.cutoffs[5]), /cutoff/)
  await reject((rows, r) => (rows[3].at = r.steps[3].at = r.pool.cutoffs[5] - 1), /cutoff/)
  await reject((rows, r) => (rows[3].at = r.steps[3].at += 600), /time bounds/)
})

test('checks signatures, operation results and ordered transfer and joint events independently', async (t) => {
  const reject = tamper(t)
  await reject((rows) => rows.pop(), /transaction count/)
  await reject(([row]) => {
    const bytes = Buffer.from(row.envelopeXdr, 'base64')
    bytes[bytes.length - 1] ^= 1 // Signature bytes are outside the transaction hash.
    row.envelopeXdr = bytes.toString('base64')
  }, /signature/)
  await reject(([a, b]) => (a.operationResultXdr = b.operationResultXdr), /operation result/)
  await reject(([, , row]) => row.eventsXdr.reverse(), /operation result/)
  // Matching result/event pairs must also describe the exact signed invocation.
  for (const [to, from] of [
    [2, 3],
    [1, 2],
  ]) {
    await reject((rows) => {
      rows[to].eventsXdr = rows[from].eventsXdr
      rows[to].operationResultXdr = rows[from].operationResultXdr
    }, /event history/)
  }
})

test('even a valid visitor signature cannot substitute another mask or add release authorization', async (t) => {
  const reject = tamper(t)
  const visitor = Keypair.random()
  const source = visitor.publicKey()
  const funding = TransactionBuilder.fromXDR(saved.transactions[0].envelopeXdr, Networks.TESTNET)
    .operations[0]
  assert.equal(funding.type, 'invokeHostFunction')
  for (const mask of [31, 32]) {
    await reject(
      (rows, r) => {
        const tx = new TransactionBuilder(new Account(source, '0'), {
          networkPassphrase: Networks.TESTNET,
          fee: '1000',
        })
          .addOperation(
            Operation.invokeContractFunction({
              contract: deployment.contract,
              function: 'release',
              args: [xdr.ScVal.scvU64(BigInt(r.id)), xdr.ScVal.scvU32(mask)],
              auth: mask === 32 ? funding.auth : [],
            }),
          )
          .setTimebounds(r.pool.opened, r.pool.opened + 300)
          .build()
        tx.sign(visitor)
        r.steps[3].source = source
        r.steps[3].hash = new xdr.Hash(tx.hash()).toString()
        rows[3].envelopeXdr = tx.toXdr()
      },
      mask === 32 ? /authorization/ : /invocation/,
    )
  }
})
