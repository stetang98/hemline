import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk/base'
import {
  balances,
  connectWallet,
  prepareDemo,
  provision,
  temporary,
  trustUSDC,
} from '../src/offers/accounts.ts'

const networkPassphrase = Networks.TESTNET
const issuer = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'
const usdc = new Asset('USDC', issuer)

function transaction(source: string, network = networkPassphrase, sequence = '4') {
  return new TransactionBuilder(new Account(source, sequence), { networkPassphrase: network, fee: '100' })
    .setTimeout(60)
    .addOperation(Operation.changeTrust({ asset: usdc }))
    .build()
}

function verify(tx: Transaction, addresses: string[]) {
  assert.equal(tx.signatures.length, addresses.length)
  for (const address of addresses) {
    const key = Keypair.fromPublicKey(address)
    assert.ok(tx.signatures.some((sig) => key.verify(tx.hash(), sig.signature.toBytes())))
  }
}

test('temporary keys stay private and only sign their own Testnet transactions', async () => {
  const signer = temporary()
  assert.deepEqual(JSON.parse(JSON.stringify(signer)), { address: signer.address })
  await assert.rejects(signer.sign(transaction(signer.address, Networks.STANDALONE)), /Testnet/)
  await assert.rejects(signer.sign(transaction(temporary().address)), /account/)
  verify(await signer.sign(transaction(signer.address)), [signer.address])
})

// Varial SDK 7 still uses the FREIGHTER_* message protocol for its browser extension.
function extension(t: TestContext) {
  const key = Keypair.random()
  const address = key.publicKey()
  const state = {
    connected: true,
    allowed: true,
    denied: false,
    address,
    network: 'TESTNET',
    passphrase: String(networkPassphrase),
    prompts: 0,
    sign(tx: Transaction): object {
      tx.sign(key)
      return { signedTransaction: tx.toXdr(), signerAddress: address }
    },
  }
  type Message = {
    source: string
    type: string
    messageId: number
    accountToSign: string
    networkPassphrase: string
    transactionXdr: string
  }
  function reply(msg: Message) {
    switch (msg.type) {
      case 'REQUEST_CONNECTION_STATUS':
        return { isConnected: state.connected }
      case 'REQUEST_ACCESS':
        return state.denied ? { apiError: { code: -4 } } : { publicKey: address }
      case 'REQUEST_PUBLIC_KEY':
        return { publicKey: state.address }
      case 'REQUEST_ALLOWED_STATUS':
        return { isAllowed: state.allowed }
      case 'REQUEST_NETWORK_DETAILS':
        return { networkDetails: { network: state.network, networkPassphrase: state.passphrase } }
      case 'SUBMIT_TRANSACTION':
        state.prompts++
        assert.equal(msg.accountToSign, address)
        assert.equal(msg.networkPassphrase, networkPassphrase)
        return state.sign(new Transaction(msg.transactionXdr, networkPassphrase))
      default:
        assert.fail(msg.type)
    }
  }
  const stub = Object.assign(new EventTarget(), {
    location: { origin: 'https://localhost' },
    postMessage(msg: Message, origin: string) {
      queueMicrotask(() => {
        assert.equal(origin, stub.location.origin)
        assert.equal(msg.source, 'FREIGHTER_EXTERNAL_MSG_REQUEST')
        const data = { source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE', messagedId: msg.messageId, ...reply(msg) }
        stub.dispatchEvent(Object.assign(new Event('message'), { source: stub, data }))
      })
    },
  })
  Reflect.set(globalThis, 'window', stub)
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
  })
  return { state, address, key }
}

test('wallet access, active account, permission and Testnet are checked before signing', async (t) => {
  const { state, address } = extension(t)
  state.connected = false
  await assert.rejects(connectWallet(), /Varial/)
  state.connected = true
  state.denied = true
  await assert.rejects(connectWallet(), /declined/)
  state.denied = false
  state.passphrase = Networks.STANDALONE
  await assert.rejects(connectWallet(), /Testnet/)
  state.passphrase = networkPassphrase
  state.allowed = false
  await assert.rejects(connectWallet(), /permission/)
  state.allowed = true
  state.address = temporary().address
  await assert.rejects(connectWallet(), /changed/)
  state.address = address
  const signer = await connectWallet()
  const tx = transaction(address)
  await assert.rejects(signer.sign(transaction(temporary().address)), /account/)
  await assert.rejects(signer.sign(transaction(address, Networks.STANDALONE)), /Testnet/)
  state.allowed = false
  await assert.rejects(signer.sign(tx), /permission/)
  state.allowed = true
  state.network = 'OTHER'
  await assert.rejects(signer.sign(tx), /Testnet/)
  state.network = 'TESTNET'
  state.passphrase = Networks.STANDALONE
  await assert.rejects(signer.sign(tx), /Testnet/)
  state.passphrase = networkPassphrase
  state.address = temporary().address
  await assert.rejects(signer.sign(tx), /changed/)
  assert.equal(state.prompts, 0)
})

test('wallet must approve the exact envelope and return the connected account signature', async (t) => {
  const { state, address, key } = extension(t)
  const signer = await connectWallet()
  const tx = transaction(address)
  const approve = state.sign
  const signed = await signer.sign(tx)
  verify(signed, [address])
  assert.deepEqual(signed.hash(), tx.hash())
  state.sign = () => ({ apiError: { code: -4 } })
  await assert.rejects(signer.sign(tx), /cancelled/)
  const horizon = testnet(t)
  await assert.rejects(trustUSDC(signer), /cancelled/)
  assert.equal(horizon.sent.length, 0)
  state.sign = () => approve(transaction(address, networkPassphrase, '5'))
  await assert.rejects(signer.sign(tx), /changed/)
  state.sign = (input) => ({ ...approve(input), signerAddress: temporary().address })
  await assert.rejects(signer.sign(tx), /signer/)
  state.sign = (input) => ({ signedTransaction: input.toXdr(), signerAddress: address })
  await assert.rejects(signer.sign(tx), /did not sign/)
  state.sign = (input) => {
    // A matching account and signature hint do not prove the wallet signed this transaction.
    input.addDecoratedSignature(key.signDecorated(new Uint8Array(32)))
    return { signedTransaction: input.toXdr(), signerAddress: address }
  }
  await assert.rejects(signer.sign(tx), /signature/)
})

test('Varial must preserve prior signatures when co-signing a Testnet envelope', async (t) => {
  const { state, address } = extension(t)
  const signer = await connectWallet()
  const tx = transaction(address)
  const cosigner = Keypair.random()
  tx.sign(cosigner)
  verify(await signer.sign(tx), [cosigner.publicKey(), address])

  const approve = state.sign
  state.sign = (input) => {
    input.signatures.pop()
    return approve(input)
  }
  await assert.rejects(signer.sign(tx), /changed/)
})

function testnet(t: TestContext) {
  const state = {
    status: 200,
    line: null as string | null,
    successful: true,
    faucets: [] as string[],
    sent: [] as Transaction[],
  }
  const horizon = 'https://horizon-testnet.stellar.org'
  const unrelated = temporary().address
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.startsWith('https://friendbot.stellar.org/?addr=')) {
      state.faucets.push(new URL(url).searchParams.get('addr')!)
      state.status = 200
      return Response.json({})
    }
    if (url === horizon + '/transactions') {
      assert.equal(init.method, 'POST')
      assert.ok(init.body instanceof URLSearchParams)
      state.sent.push(new Transaction(init.body.get('tx')!, networkPassphrase))
      return Response.json({ successful: state.successful })
    }
    assert.ok(url.startsWith(horizon + '/accounts/'))
    if (state.status !== 200) return new Response(null, { status: state.status })
    const asset = { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: issuer }
    return Response.json({
      account_id: url.split('/').at(-1),
      sequence: '42',
      balances: [
        { asset_type: 'native', balance: '10000.0000000' },
        { ...asset, asset_issuer: unrelated, balance: '800.0000000' },
        { ...asset, asset_code: 'USD', balance: '10.0000000' },
        ...(state.line === null ? [] : [{ ...asset, balance: state.line }]),
      ],
    })
  })
  return state
}

test('only a missing account uses Friendbot, and Horizon failures do not trigger funding', async (t) => {
  const state = testnet(t)
  const signer = temporary()
  state.status = 503
  await assert.rejects(provision(signer), /Testnet/)
  state.status = 404
  assert.deepEqual(await balances(signer.address), { xlm: '0', usdc: null })
  await assert.rejects(trustUSDC(signer), /Fund/)
  await provision(signer)
  await provision(signer)
  assert.deepEqual(state.faucets, [signer.address])
  assert.equal(state.sent.length, 0)
})

test('Horizon balances preserve stroops and only the official USDC trustline counts', async (t) => {
  const state = testnet(t)
  const signer = temporary()
  assert.equal(usdc.contractId(networkPassphrase), 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA')
  assert.deepEqual(await balances(signer.address), { xlm: '100000000000', usdc: null })
  await trustUSDC(signer)
  state.line = '0.0000000'
  assert.equal((await balances(signer.address)).usdc, '0')
  await trustUSDC(signer)
  state.line = '900719925.4740993'
  assert.equal((await balances(signer.address)).usdc, '9007199254740993')
  state.line = '0.00000001'
  await assert.rejects(balances(signer.address), /Invalid/)
  assert.equal(state.sent.length, 1)
  const [tx] = state.sent
  assert.equal(tx.source, signer.address)
  assert.equal(tx.sequence, '43')
  verify(tx, [signer.address])
  assert.equal(tx.operations.length, 1)
  const [op] = tx.operations
  assert.ok(op.type === 'changeTrust' && op.line instanceof Asset && op.line.equals(usdc))
  state.line = null
  state.successful = false
  await assert.rejects(trustUSDC(signer), /not confirmed/)
})

for (const currency of ['XLM', 'USDC'] as const) {
  test(`${currency} demo uses one faucet and one atomic setup with all required signatures`, async (t) => {
    const state = testnet(t)
    const { buyer, seller, creators, visitor } = await prepareDemo(currency)
    const others = [seller, ...creators, visitor].map((s) => s.address)
    const all = [buyer.address, ...others]
    assert.equal(new Set(all).size, 5)
    assert.deepEqual(state.faucets, [buyer.address])
    assert.equal(state.sent.length, 1)
    const [tx] = state.sent
    assert.equal(tx.source, buyer.address)
    assert.equal(tx.sequence, '43')
    const trust = currency === 'USDC'
    verify(tx, trust ? all : [buyer.address])
    assert.equal(tx.operations.length, trust ? 9 : 4)
    tx.operations.slice(0, 4).forEach((op, i) => {
      assert.ok(op.type === 'createAccount')
      assert.equal(op.destination, others[i])
      assert.equal(op.startingBalance, '10.0000000')
    })
    tx.operations.slice(4).forEach((op, i) => {
      assert.ok(op.type === 'changeTrust' && op.line instanceof Asset && op.line.equals(usdc))
      assert.equal(op.source, all[i])
    })
  })
}

test('A lost faucet response is recovered through public account reads without a second request', async (t) => {
  const signer = temporary()
  let attempts = 0,
    faucets = 0
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.startsWith('https://friendbot.stellar.org/?addr=')) {
      faucets++
      throw new TypeError('Failed to fetch')
    }
    assert.ok(url.endsWith('/accounts/' + signer.address))
    if (++attempts === 1) throw new TypeError('Failed to fetch')
    if (attempts === 2) return new Response(null, { status: 404 })
    return Response.json({
      account_id: signer.address,
      sequence: '1',
      balances: [{ asset_type: 'native', balance: '5' }],
    })
  })
  await provision(signer)
  assert.equal(faucets, 1)
  assert.equal(attempts, 3)
})
