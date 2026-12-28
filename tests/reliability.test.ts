import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import {
  Account,
  nativeToScVal,
  scValToNative,
  SorobanDataBuilder,
  StrKey,
  type Transaction,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { destination, join, start, read } from '../src/chain.ts'
import type { Order, Receipt, Session } from '../src/types.ts'

const contract = StrKey.encodeContract(new Uint8Array(32).fill(9))
const account = (byte: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(byte))
const opened = 1_800_000_000
const unlock = opened + 15
const basket = [{ gross: '480000000', bps: 1000, window: 15 }]
const tooEarly = { error: 'HostError: Error(Contract, #14)' }

function wire({ buyer, seller, opened, lines }: Order) {
  const line = nativeToScVal(lines[0], {
    type: {
      creator: ['symbol', 'address'],
      gross: ['symbol', 'i128'],
      bps: ['symbol', 'u32'],
      unlock: ['symbol', 'u64'],
      status: ['symbol', 'u32'],
    },
  })
  return nativeToScVal(
    { buyer, seller, opened, lines: xdr.ScVal.scvVec([line]) },
    {
      type: {
        buyer: ['symbol', 'address'],
        seller: ['symbol', 'address'],
        opened: ['symbol', 'u64'],
        lines: ['symbol'],
      },
    },
  )
}

function offline(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: unlock * 1000 })
  const order: Order = {
    buyer: account(1),
    seller: account(2),
    opened,
    lines: [{ creator: account(3), gross: basket[0].gross, bps: basket[0].bps, unlock, status: 0 }],
  }
  const receipt: Receipt = {
    contract,
    id: '1',
    destination: destination(contract, '1'),
    order: structuredClone(order),
    funding: { ledger: 1, at: opened, hash: 'a'.repeat(64) },
    actions: [],
  }
  const sent: Transaction[] = []
  const simulated: string[] = []
  const faucet = t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  const load = t.mock.method(
    Server.prototype,
    'getAccount',
    async (address: string) => new Account(address, '9007199254740993'),
  )
  const ledger = t.mock.method(Server.prototype, 'getLatestLedger', async () => ({
    closeTime: String(unlock),
  }))
  const network = {
    settle: async (): Promise<{ error: string } | undefined> => undefined,
  }
  t.mock.method(Server.prototype, 'simulateTransaction', async (tx: Transaction) => {
    const op = tx.operations[0]
    assert.ok(op.type === 'invokeHostFunction' && op.func.type === 'hostFunctionTypeInvokeContract')
    const call = op.func.invokeContract
    const method = call.functionName.toString()
    simulated.push(method)
    if (method === 'fund') {
      const args = call.args.map(scValToNative)
      order.buyer = args[2]
      order.seller = args[3]
      order.lines[0].creator = args[4][0].creator
    }
    if (method === 'settle') {
      const error = await network.settle()
      if (error) return error
    }
    return {
      _parsed: true,
      latestLedger: 10,
      transactionData: new SorobanDataBuilder(),
      minResourceFee: '0',
      result: { auth: [], retval: method === 'get' ? wire(order) : xdr.ScVal.scvVoid() },
    }
  })
  t.mock.method(Server.prototype, 'sendTransaction', async (tx: Transaction) => {
    sent.push(tx)
    if (simulated.at(-1) === 'settle') order.lines[0].status = 2
    return { status: 'PENDING' }
  })
  t.mock.method(Server.prototype, 'getTransaction', async () => ({
    status: 'SUCCESS',
    ledger: sent.length + 1,
    createdAt: String(order.lines[0].status ? unlock : opened),
  }))
  async function tick(ms: number) {
    t.mock.timers.tick(ms)
    await setImmediate()
  }
  return { receipt, order, sent, simulated, faucet, load, ledger, network, tick }
}

test('checkout coalesces a reentrant Pay and advances the confirmed setup sequence despite stale RPC', async (t) => {
  const { sent, faucet, load } = offline(t)
  let duplicate: Promise<Session> | undefined
  const checkout = await start(contract, basket, () => {
    duplicate ??= start(contract, basket)
    throw Error('view unmounted')
  })
  assert.equal(await duplicate, checkout)
  assert.equal(faucet.mock.callCount(), 1)
  assert.equal(load.mock.callCount(), 1)
  assert.deepEqual(
    sent.map((tx) => tx.sequence),
    ['9007199254740994', '9007199254740995'],
  )
})

test('checkout tolerates a delayed account without a second Friendbot request', async (t) => {
  const { faucet, load, tick, sent } = offline(t)
  for (let i = 0; i < 4; i++) {
    load.mock.mockImplementationOnce(async () => {
      throw Error('not ingested')
    }, i)
  }
  const checkout = start(contract, basket)
  await setImmediate()
  for (const ms of [500, 1000, 1500, 2000]) await tick(ms)
  await checkout
  assert.equal(load.mock.callCount(), 5)
  assert.equal(faucet.mock.callCount(), 1)
  assert.equal(sent.length, 2)
})

test('a stalled account lookup times out before setup and leaves Pay retryable', async (t) => {
  const { load, tick, sent } = offline(t)
  load.mock.mockImplementationOnce(() => new Promise<Account>(() => {}))
  const failed = assert.rejects(start(contract, basket), /load the funded Testnet account/)
  await setImmediate()
  await tick(12_000)
  await failed
  assert.equal(sent.length, 0)
  await start(contract, basket)
  assert.equal(sent.length, 2)
})

test('release at zero waits for ledger equality and coalesces repeated clicks across lagging simulations', async (t) => {
  const { receipt, sent, simulated, ledger, network, tick } = offline(t)
  const messages: string[] = []
  const session = await join(receipt, (message) => {
    messages.push(message)
    if (message.includes('confirmation')) throw Error('view unmounted')
  })
  ledger.mock.mockImplementationOnce(async () => ({ closeTime: String(unlock - 1) }))
  ledger.mock.mockImplementationOnce(
    async () => ({
      closeTime: String(unlock),
      headerXdr: { scpValue: { closeTime: BigInt(unlock) } },
    }),
    1,
  )
  let early = 2
  network.settle = async () => (early-- > 0 ? tooEarly : undefined)
  const action = session.settle(0)
  await setImmediate()
  assert.equal(session.settle(0), action)
  await tick(1200)
  assert.deepEqual(simulated, ['settle'])
  await tick(1200)
  assert.deepEqual(simulated, ['settle', 'settle'])
  assert.equal(sent.length, 0)
  await tick(1200)
  const paid = await action
  assert.equal(paid.order.lines[0].status, 2)
  assert.equal(paid.actions.length, 1)
  assert.equal(paid.actions[0].at, unlock)
  assert.equal(sent.length, 1)
  assert.ok(messages.some((m) => m.includes('Waiting') && m.includes('cutoff')))
})

test('a stalled ledger never releases on the browser clock alone', async (t) => {
  const { receipt, sent, simulated, ledger, network, tick } = offline(t)
  const session = await join(receipt)
  network.settle = async () => tooEarly
  ledger.mock.mockImplementation(async () => ({ closeTime: String(unlock - 1) }))
  const expired = assert.rejects(session.settle(0), /cutoff.*Try again/)
  await setImmediate()
  for (let step = 0; step < 10; step++) await tick(1200)
  await expired
  assert.ok(ledger.mock.callCount() > 1)
  assert.deepEqual(simulated, ['settle'])
  assert.equal(sent.length, 0)
})

test('a late simulation cannot submit after the 12-second wait expires', async (t) => {
  const { receipt, sent, simulated, network, tick } = offline(t)
  const session = await join(receipt)
  let finish!: (result: undefined) => void
  const late = new Promise<undefined>((resolve) => {
    finish = resolve
  })
  network.settle = async () => (simulated.length === 1 ? tooEarly : late)
  const action = session.settle(0)
  await setImmediate()
  await tick(1200)
  assert.deepEqual(simulated, ['settle', 'settle'])
  await tick(10799)
  assert.equal(session.settle(0), action)
  const expired = assert.rejects(action, /cutoff.*Try again/)
  await tick(1)
  await expired
  finish(undefined)
  await setImmediate()
  assert.equal(sent.length, 0)
  assert.deepEqual(simulated, ['settle', 'settle'])
  assert.equal(session.receipt.order.lines[0].status, 0)
  await session.settle(0)
  assert.equal(sent.length, 1)
})

test('a competing release during catchup refreshes the order without claiming its transaction', async (t) => {
  const { receipt, order, sent, simulated, network, tick } = offline(t)
  network.settle = async () => (simulated.length === 1 ? tooEarly : { error: 'Error(Contract, #12)' })
  const session = await join(receipt)
  const closed = assert.rejects(session.settle(0), /already closed/)
  await setImmediate()
  order.lines[0].status = 2
  await tick(1200)
  await closed
  assert.equal(session.receipt.order.lines[0].status, 2)
  assert.deepEqual(session.receipt.actions, [])
  assert.equal(sent.length, 0)
  assert.deepEqual(simulated, ['settle', 'settle', 'get'])
})

test('A guest recovers a dropped read without sending or retrying a contract error', async (t) => {
  const order: Order = {
    buyer: account(1),
    seller: account(2),
    opened,
    lines: [{ creator: account(3), gross: basket[0].gross, bps: 1000, unlock, status: 0 }],
  }
  const send = t.mock.method(Server.prototype, 'sendTransaction', async () => {
    throw Error('unexpected write')
  })
  let n = 0
  t.mock.method(Server.prototype, 'simulateTransaction', async () => {
    n++
    if (n === 1) throw Error('network interrupted')
    if (n === 2) return { latestLedger: 900, result: { retval: wire(order) } }
    return { error: 'Error(Contract, #10)' }
  })
  assert.deepEqual(await read(contract, '1'), order)
  await assert.rejects(read(contract, '1'), /#10/)
  assert.equal(n, 3)
  assert.equal(send.mock.callCount(), 0)
})
