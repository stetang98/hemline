import assert from 'node:assert/strict'
import test from 'node:test'
import { Address, Networks, StrKey, scValToNative, xdr } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import example from '../evidence/example.json' with { type: 'json' }
import snapshot from '../evidence/events.json' with { type: 'json' }
import { audit } from '../src/audit.ts'
import { checkChanges, currentOrder } from '../src/audit/ledger.ts'
import { checkEvents, plan } from '../src/audit/plan.ts'
import type { Receipt } from '../src/types.ts'

const receipt = () => structuredClone(example) as Receipt
const events = (i: number) => snapshot[i].contractEventsXdr.map((s) => xdr.ContractEvent.fromXdr(s, 'base64'))
const { id, steps } = plan(receipt())

test('browser audit matches all recorded invocations, typed events and individual native credits', () => {
  steps.forEach((s, i) => {
    assert.equal(s.call.toXdr('base64'), snapshot[i].invokeContractXdr)
    checkEvents(s, events(i))
  })
  const {
    order: { buyer, seller, lines },
    contract,
  } = example
  const transfers = steps.flatMap((s) => s.transfers)
  assert.deepEqual(
    transfers.map((t) => [t.kind, t.index, t.from, t.to, t.stroops]),
    [
      ['fund', -1, buyer, contract, '1200000000'],
      ['refund', 0, contract, buyer, '720000000'],
      ['seller', 1, contract, seller, '432000000'],
      ['creator', 1, contract, lines[1].creator, '48000000'],
    ],
  )
  assert.deepEqual(
    transfers.map(({ hash, ledger }) => [hash, ledger]),
    [0, 1, 2, 2].map((i) => [snapshot[i].hash, snapshot[i].ledger]),
  )
})

test('reject wrong SAC, muxed ID, payout amount, recipient, item and extra or missing events', () => {
  const fund = events(0)
  const data = fund[0].body.value.data
  assert.ok(data.type === 'scvMap' && data.map)
  data.map[1] = new xdr.ScMapEntry({ key: data.map[1].key, val: xdr.ScVal.scvU64(1n) })
  assert.throws(() => checkEvents(steps[0], fund), /Native XLM/)
  const [seller, creator, settled] = events(2)
  const other = new xdr.ContractEvent({ ...seller, contractId: settled.contractId })
  assert.throws(() => checkEvents(steps[2], [other, creator, settled]), /Native XLM/)
  assert.throws(() => checkEvents(steps[2], [seller, creator, seller, settled]), /extra/)
  assert.throws(() => checkEvents(steps[2], [creator, settled]), /Missing/)
  const recipient = seller.body.value.topics[2]
  seller.body.value.topics[2] = creator.body.value.topics[2]
  assert.throws(() => checkEvents(steps[2], [seller, creator, settled]), /Native XLM/)
  seller.body.value.topics[2] = recipient
  creator.body.value.topics[2] = recipient
  assert.throws(() => checkEvents(steps[2], [creator, creator, settled]), /Native XLM/)
  const altered = events(2)
  altered[2].body.value.topics[2] = xdr.ScVal.scvU32(0)
  assert.throws(() => checkEvents(steps[2], altered), /Hemline/)
})

test('every held, refunded and paid combination is covered exactly once at the cutoff', () => {
  for (const first of [0, 1, 2] as const)
    for (const second of [0, 1, 2] as const) {
      const r = receipt()
      r.actions = []
      const statuses = [first, second]
      // Use different item deadlines so the transaction sequence can differ from item order.
      for (const index of [1, 0]) {
        const status = statuses[index]
        const line = r.order.lines[index]
        line.status = status
        if (status !== 0)
          r.actions.push({
            index,
            kind: status === 1 ? 'refund' : 'settle',
            at: line.unlock - (status === 1 ? 1 : 0),
            ledger: r.funding.ledger + r.actions.length + 1,
            hash: example.actions[index].hash,
          })
      }
      const transfers = plan(r).steps.flatMap((s) => s.transfers)
      for (const [i, state] of statuses.entries()) {
        assert.deepEqual(
          transfers.filter((t) => t.index === i).map((t) => t.kind),
          state === 0 ? [] : state === 1 ? ['refund'] : ['seller', 'creator'],
        )
      }
      for (const a of r.actions) {
        const at = a.at
        a.at += a.kind === 'refund' ? 1 : -1
        assert.throws(() => plan(r), /cutoff/)
        a.at = at
      }
    }
})

test('omit zero-value native transfers but retain both exact shares in the settlement event', () => {
  for (const [bps, kind, credit] of [
    [1, 'seller', 0n],
    [10000, 'creator', 3n],
    [5000, 'seller', 1n],
  ] as const) {
    const r = receipt()
    Object.assign(r.order.lines[1], { gross: '3', bps })
    const s = plan(r).steps[2]
    assert.deepEqual(
      s.transfers.map((t) => [t.kind, t.stroops]),
      credit === 1n
        ? [
            ['seller', '2'],
            ['creator', '1'],
          ]
        : [[kind, '3']],
    )
    const e = scValToNative(s.events.at(-1)!.body.value.data)
    assert.equal(e.creator_amount, credit)
    assert.equal(e.seller_amount, 3n - credit)
    assert.equal(s.events.length, s.transfers.length + 1)
  }
})

test('missing and duplicate records or a different W route never reach RPC', async (t) => {
  const network = t.mock.method(Server.prototype, 'getNetwork', async () => {
    throw Error('Unexpected network call')
  })
  for (const mutate of [
    (r: Receipt) => (r.funding.hash = ''),
    (r: Receipt) => r.actions.pop(),
    (r: Receipt) => (r.actions[1].hash = r.funding.hash),
    (r: Receipt) => (r.actions[1].index = 0),
    (r: Receipt) => (r.actions[1].index = 2),
    (r: Receipt) => r.actions.reverse(),
    (r: Receipt) => (r.order.lines[0].status = 0),
    (r: Receipt) => (r.id = '123'),
    (r: Receipt) => (r.contract = r.order.buyer),
  ]) {
    const r = receipt()
    mutate(r)
    await assert.rejects(audit(r))
  }
  assert.equal(network.mock.callCount(), 0)
})

test('failed, unavailable, expired or mismatched history fails closed', async (t) => {
  const r = receipt()
  r.actions = []
  r.order.lines.forEach((l) => (l.status = 0))
  let passphrase = 'Other network'
  t.mock.method(Server.prototype, 'getNetwork', async () => ({ passphrase }))
  let response: unknown
  t.mock.method(Server.prototype, 'getTransaction', async () => {
    if (!response) throw Error('offline')
    return response
  })
  await assert.rejects(audit(r), /network/)
  passphrase = Networks.TESTNET
  await assert.rejects(audit(r), /history unavailable/)
  response = { status: 'NOT_FOUND', oldestLedger: r.funding.ledger + 1 }
  await assert.rejects(audit(r), /retention/)
  response = { status: 'NOT_FOUND', oldestLedger: 1 }
  await assert.rejects(audit(r), /missing/)
  response = { status: 'FAILED' }
  await assert.rejects(audit(r), /failed/)
  const info = {
    status: 'SUCCESS',
    resultXdr: { result: { type: 'txSuccess' } },
    txHash: r.funding.hash,
    ledger: r.funding.ledger,
    createdAt: r.funding.at,
    latestLedger: r.funding.ledger,
    oldestLedger: 1,
  }
  for (const override of [{ txHash: '0'.repeat(64) }, { createdAt: r.funding.at + 1 }, { ledger: 1 }]) {
    response = { ...info, ...override }
    await assert.rejects(audit(r), /mismatch/)
  }
  response = { ...info, feeBump: true }
  await assert.rejects(audit(r), /Unsupported/)
})

const data = (val: xdr.ScVal) =>
  xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Address(example.contract).toScAddress(),
      key: id,
      durability: xdr.ContractDataDurability.persistent,
      val,
    }),
  )

test('the current order must match every party, term, status and last ledger write', async (t) => {
  const server = new Server('https://soroban-testnet.stellar.org')
  const last = steps[2]
  let latestLedger = last.tx.ledger
  let val = data(last.state)
  let lastModifiedLedgerSeq = latestLedger
  t.mock.method(server, 'getLedgerEntries', async (key: xdr.LedgerKey) => ({
    latestLedger,
    entries: [{ key, lastModifiedLedgerSeq, liveUntilLedgerSeq: latestLedger + 100, val }],
  }))
  const read = () => currentOrder(server, id, last, last.tx.ledger)
  assert.equal(await read(), latestLedger)
  latestLedger--
  await assert.rejects(read(), /stale/)
  latestLedger++
  lastModifiedLedgerSeq--
  await assert.rejects(read(), /live Testnet order/)
  lastModifiedLedgerSeq++
  for (const mutate of [
    (r: Receipt) => (r.order.buyer = r.order.seller),
    (r: Receipt) => (r.order.seller = r.order.buyer),
    (r: Receipt) => (r.order.lines[0].creator = r.order.buyer),
    (r: Receipt) => r.order.lines[1].bps++,
    (r: Receipt) => (r.order.lines[0].gross = '1'),
    (r: Receipt) => r.order.lines[1].unlock++,
  ]) {
    const r = receipt()
    mutate(r)
    val = data(plan(r).steps[2].state)
    await assert.rejects(read(), /live Testnet order/)
  }
  val = data(steps[1].state)
  await assert.rejects(read(), /live Testnet order/)
})

test('matching events cannot replace missing ledger changes or a short credit', () => {
  assert.throws(() => checkChanges([], id, steps[1], steps[0]), /Incomplete/)
  const account = xdr.AccountId.publicKeyTypeEd25519(StrKey.decodeEd25519PublicKey(example.order.buyer))
  const entry = (balance: bigint) =>
    new xdr.LedgerEntry({
      ext: xdr.LedgerEntryExt.v0(),
      lastModifiedLedgerSeq: steps[1].tx.ledger,
      data: xdr.LedgerEntryData.account(
        new xdr.AccountEntry({
          accountId: account,
          balance,
          seqNum: 1n,
          numSubEntries: 0,
          inflationDest: null,
          flags: 0,
          homeDomain: '',
          thresholds: Uint8Array.of(1, 0, 0, 0),
          signers: [],
          ext: xdr.AccountEntryExt.v0(),
        }),
      ),
    })
  const changes = [
    xdr.LedgerEntryChange.ledgerEntryState(entry(1n)),
    xdr.LedgerEntryChange.ledgerEntryUpdated(entry(720000000n)),
  ]
  assert.throws(() => checkChanges(changes, id, steps[1], steps[0]), /Incorrect native/)
})
