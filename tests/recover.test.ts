import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  Operation,
  SorobanDataBuilder,
  StrKey,
  Transaction,
  hash,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { recover } from '../scripts/recover.ts'
import deployment from '../src/bound/deployment.ts'
import { commitment, swapped } from '../src/bound/manifest.ts'
import { fees, windows } from '../src/joint/model.ts'

const id = '18446744073709551615'
const account = (n: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(n))
const creator = account(1)
const args = [id, creator, '--release']
const opened = Number(deployment.deploy.at) + 100
const sequence = deployment.deploy.ledger + 100
const sc = xdr.ScVal

function ledger(at: number, seq = sequence) {
  return {
    sequence: seq,
    closeTime: String(at),
    headerXdr: { ledgerSeq: seq, scpValue: { closeTime: BigInt(at) } },
  }
}

// Exercise the real attester, bound client and disposable signer with offline transports.
async function offline(t: TestContext) {
  const pool = {
    creator,
    store: account(2),
    desk: account(3),
    opened,
    fees: [...fees],
    cutoffs: windows.map((w) => opened + w),
    manifest: Buffer.from(await commitment(id), 'hex'),
    store_ok: 63,
    desk_ok: 15,
    voided: 15,
    paid: 0,
  }
  const state = { at: opened + 45, seq: sequence, updatePaid: true }
  const rpc = Server.prototype
  const network = t.mock.method(rpc, 'getNetwork', async () => ({
    passphrase: String(Networks.TESTNET),
    protocolVersion: String(deployment.protocolVersion),
  }))
  const latest = t.mock.method(rpc, 'getLatestLedger', async () => ledger(state.at, state.seq))
  const code = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)
  const pin = deployment.wasmSha256
  deployment.wasmSha256 = new xdr.Hash(hash(code)).toString()
  t.after(() => {
    deployment.wasmSha256 = pin
  })
  const key = new Contract(deployment.contract).getFootprint()
  assert.equal(key.type, 'contractData')
  const val = sc.scvContractInstance(
    new xdr.ScContractInstance({
      executable: xdr.ContractExecutable.contractExecutableWasm(deployment.wasmSha256),
      storage: [
        new xdr.ScMapEntry({ key: sc.scvSymbol('token'), val: new Address(deployment.token).toScVal() }),
      ],
    }),
  )
  const instance = { type: 'contractData', contractData: { ...key.contractData, val } }
  const wasm = { type: 'contractCode', contractCode: { hash: new xdr.Hash(deployment.wasmSha256), code } }
  t.mock.method(rpc, 'getLedgerEntries', async (...keys: xdr.LedgerKey[]) => ({
    latestLedger: state.seq,
    entries: keys.map((k) => ({
      key: k,
      val: k.equals(key) ? instance : wasm,
      liveUntilLedgerSeq: sequence + 500,
    })),
  }))
  t.mock.method(rpc, 'simulateTransaction', async (tx: Transaction) => {
    const read = tx.tx.operations[0].equals(
      new Contract(deployment.contract).call('get', sc.scvU64(BigInt(id))),
    )
    const retval = read
      ? nativeToScVal(pool, {
          type: {
            creator: ['symbol', 'address'],
            store: ['symbol', 'address'],
            desk: ['symbol', 'address'],
            opened: ['symbol', 'u64'],
            fees: ['symbol', 'i128'],
            cutoffs: ['symbol', 'u64'],
            manifest: ['symbol', 'bytes'],
            store_ok: ['symbol', 'u32'],
            desk_ok: ['symbol', 'u32'],
            voided: ['symbol', 'u32'],
            paid: ['symbol', 'u32'],
          },
        })
      : sc.scvVoid()
    return {
      _parsed: true,
      latestLedger: state.seq,
      minResourceFee: '500',
      transactionData: new SorobanDataBuilder().setResourceFee(500),
      result: { retval, auth: [] },
    }
  })
  const keys = t.mock.method(Keypair, 'random')
  const provision = t.mock.method(globalThis, 'fetch', async (url: string) => {
    const address = keys.mock.calls[0].result!.publicKey()
    assert.equal(url, 'https://horizon-testnet.stellar.org/accounts/' + address)
    return Response.json({
      account_id: address,
      sequence: '1',
      balances: [{ asset_type: 'native', balance: '10' }],
    })
  })
  t.mock.method(rpc, 'getAccount', async (address: string) => new Account(address, '1'))
  const send = t.mock.method(rpc, 'sendTransaction', async (_tx: Transaction) => ({ status: 'PENDING' }))
  t.mock.method(rpc, 'getTransaction', async (txHash: string) => {
    const tx = send.mock.calls[0].arguments[0]
    assert.ok(tx instanceof Transaction)
    if (state.updatePaid) pool.paid |= state.at >= opened + 300 ? 48 : 32
    return {
      status: 'SUCCESS',
      txHash,
      envelopeXdr: tx.toEnvelope(),
      ledger: ++state.seq,
      createdAt: ++state.at,
    }
  })
  const output: string[] = []
  t.mock.method(console, 'log', (...words: unknown[]) => output.push(words.join(' ')))
  const unsigned = () => {
    for (const method of [keys, provision, send]) assert.equal(method.mock.callCount(), 0)
  }
  return {
    pool,
    state,
    code,
    network,
    latest,
    provision,
    keys,
    send,
    unsigned,
    output: () => output.join('\n'),
  }
}

test('rejects malformed IDs, invalid public keys and extra or misplaced flags before RPC', async (t) => {
  const { network, unsigned } = await offline(t)
  for (const bad of [
    [],
    [id],
    [id, deployment.contract],
    [id, creator.toLowerCase()],
    [id, creator.slice(0, -1) + '0'],
    ['--release', id, creator],
    [...args, '--release'],
    [id, creator, '--release=true'],
    [id, creator, ''],
    ...['0', '01', '-1', '1e3', '1 ', '18446744073709551616'].map((n) => [n, creator]),
  ])
    await assert.rejects(recover(bad), /Usage|order ID/)
  assert.equal(network.mock.callCount(), 0)
  unsigned()
})

test('read-only shows the canonical list, parties and amounts at the exact ledger cutoff without keys', async (t) => {
  const { pool, unsigned, output } = await offline(t)
  await recover([id, creator])
  for (const value of [
    id,
    creator,
    pool.store,
    pool.desk,
    pool.manifest.toString('hex'),
    String(sequence),
    String(opened + 45),
  ])
    assert.ok(output().includes(value))
  assert.match(output(), /read-only/)
  assert.match(output(), /reserved 9.00 .*returned to store 5.20 .*paid to creator 0.00 .*held 3.80/)
  assert.match(output(), /BAG-05 .*waiting/)
  assert.match(output(), /CAP-06 .*releasable/)
  assert.match(output(), /Releasable now · 2.00/)
  unsigned()
})

test('even --release never provisions a caller before cutoff or on a fully closed pool', async (t) => {
  const { state, pool, unsigned, output } = await offline(t)
  state.at = opened + 44
  await recover(args)
  state.at = opened + 300
  Object.assign(pool, { desk_ok: 31, voided: 31, paid: 32 })
  await recover(args)
  assert.equal(output().match(/Nothing submitted/g)?.length, 2)
  unsigned()
})

test('wrong network, code, expected recipient, item mapping or fee blocks setup', async (t) => {
  const { network, code, pool, unsigned } = await offline(t)
  network.mock.mockImplementationOnce(async () => ({ passphrase: 'wrong', protocolVersion: '30' }))
  await assert.rejects(recover(args), /network/)
  code[0] ^= 1
  await assert.rejects(recover(args), /Wasm bytes/)
  code[0] ^= 1
  await assert.rejects(recover([id, pool.desk, '--release']), /expected creator/)
  const original = pool.manifest
  pool.manifest = Buffer.from(await commitment(id, swapped(id)), 'hex')
  await assert.rejects(recover(args), /item list/)
  pool.manifest = original
  pool.fees[0] = '10000001'
  await assert.rejects(recover(args), /item list/)
  unsigned()
})

test('stale, unavailable or inconsistent ledger time never falls back to the local clock', async (t) => {
  const { latest, pool, unsigned } = await offline(t)
  for (const bad of [
    ledger(opened - 1),
    ledger(opened + 45, sequence - 1),
    ledger(opened + 45, sequence + 501),
    { ...ledger(opened), closeTime: String(opened + 45) },
    { ...ledger(opened), sequence: sequence + 1 },
  ]) {
    latest.mock.mockImplementationOnce(async () => bad)
    await assert.rejects(recover(args), /ledger/)
  }
  latest.mock.mockImplementationOnce(async () => {
    throw Error('offline')
  })
  await assert.rejects(recover(args), /offline/)
  pool.paid = 16
  await assert.rejects(recover(args), /ledger/)
  unsigned()
})

test('a concurrent release during setup stops submission', async (t) => {
  const { provision, pool, send, network } = await offline(t)
  network.mock.mockImplementationOnce(async () => {
    pool.paid = 32
    return { passphrase: Networks.TESTNET, protocolVersion: '30' }
  }, 1)
  await assert.rejects(recover(args), /changed during setup/)
  assert.equal(provision.mock.callCount(), 1)
  assert.equal(send.mock.callCount(), 0)
})

test('the same ledger cannot gain a later close time during setup', async (t) => {
  const { latest, send } = await offline(t)
  latest.mock.mockImplementationOnce(async () => ledger(opened + 300), 1)
  await assert.rejects(recover(args), /inconsistent Testnet ledger/)
  assert.equal(send.mock.callCount(), 0)
})

test('release uses a disposable fee payer and rechecks newly matured lines, hash and final pool', async (t) => {
  const { state, latest, keys, provision, send, network, output } = await offline(t)
  latest.mock.mockImplementationOnce(async () => {
    state.at = opened + 300
    return ledger(state.at, ++state.seq)
  }, 1)
  await recover(args)
  assert.equal(network.mock.callCount(), 3)
  assert.equal(provision.mock.callCount(), 1)
  assert.equal(keys.mock.callCount(), 1)
  assert.equal(send.mock.callCount(), 1)
  const tx = send.mock.calls[0].arguments[0]
  assert.ok(tx instanceof Transaction)
  assert.equal(tx.source, keys.mock.calls[0].result!.publicKey())
  assert.equal(tx.networkPassphrase, Networks.TESTNET)
  assert.ok(
    tx.tx.operations[0].equals(
      Operation.invokeContractFunction({
        contract: deployment.contract,
        function: 'release',
        args: [sc.scvU64(BigInt(id)), sc.scvU32(48)],
        auth: [],
      }),
    ),
  )
  assert.ok(output().includes(new xdr.Hash(tx.hash()).toString()))
  assert.match(output(), /Verified release to/)
  assert.match(output(), /paid to creator 3.80 .*held 0.00/)
})

test('confirmation without a paid state reports the hash but never claims success or retries', async (t) => {
  const { state, send, output } = await offline(t)
  state.updatePaid = false
  await assert.rejects(recover(args), /updated pool/)
  assert.equal(send.mock.callCount(), 1)
  assert.match(output(), /release transaction [0-9a-f]{64}/)
  assert.doesNotMatch(output(), /Verified release to/)
})
