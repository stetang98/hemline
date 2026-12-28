import { fileURLToPath } from 'node:url'
import { StrKey } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { attest } from '../src/attest.ts'
import deployment from '../src/bound/deployment.ts'
import { items, validateBinding } from '../src/bound/manifest.ts'
import { orderId } from '../src/chain/codec.ts'
import { readPool, release } from '../src/joint/client.ts'
import { assertState, candidates, samePool, sum, totals } from '../src/joint/model.ts'
import { amount } from '../src/money.ts'
import { provision, temporary } from '../src/offers/accounts.ts'

const { contract } = deployment
const rpc = new Server('https://soroban-testnet.stellar.org', { timeout: 12_000 })
const usage = 'Usage: npx tsx scripts/recover.ts <order-id> <expected-creator-G-address> [--release]'

async function inspect(id: string, creator: string, previous?: { sequence: number; at: number }) {
  const code = await attest('bound')
  if (previous) assertState(code.ledger >= previous.sequence, 'Testnet RPC returned a stale ledger.')
  const pool = await validateBinding(id, await readPool(contract, id, true))
  assertState(pool.creator === creator, 'The pool does not pay the expected creator.')

  // Only a closed Testnet ledger can open a release window.
  const { sequence, closeTime, headerXdr } = await rpc.getLatestLedger()
  const at = Number(headerXdr.scpValue.closeTime)
  assertState(
    Number.isSafeInteger(sequence) &&
      sequence === headerXdr.ledgerSeq &&
      sequence >= code.ledger &&
      sequence <= code.liveUntil &&
      Number.isSafeInteger(at) &&
      String(at) === closeTime &&
      (!previous || (sequence === previous.sequence ? at === previous.at : at > previous.at)) &&
      pool.opened >= Number(deployment.deploy.at) &&
      pool.opened <= at &&
      pool.cutoffs.every((t, i) => !(pool.paid & (1 << i)) || t <= at),
    'Stale or inconsistent Testnet ledger or close time.',
  )
  return { pool, sequence, at, mask: candidates(pool, at, 'release') }
}

function report(id: string, { pool, sequence, at, mask }: Awaited<ReturnType<typeof inspect>>) {
  const { total, store, creator, held } = totals(pool)
  console.log(`Testnet ledger ${sequence} closed at ${at} (Unix seconds)`)
  console.log(
    `Test USDC · reserved ${amount(total)} · returned to store ${amount(store)} · paid to creator ${amount(creator)} · held ${amount(held)}`,
  )
  for (const [i, [line, sku]] of items(id).entries()) {
    const bit = 1 << i
    const status =
      pool.voided & bit ? 'returned' : pool.paid & bit ? 'paid' : mask & bit ? 'releasable' : 'waiting'
    console.log(`${line} ${sku} · ${amount(BigInt(pool.fees[i]))} · cutoff ${pool.cutoffs[i]} · ${status}`)
  }
  console.log(`Releasable now · ${amount(sum(pool, mask))} test USDC`)
}

export async function recover(args: string[]) {
  const [id, creator, flag] = args
  assertState(args.length === 2 || (args.length === 3 && flag === '--release'), usage)
  orderId(id)
  assertState(StrKey.isValidEd25519PublicKey(creator), usage)

  const initial = await inspect(id, creator)
  console.log(`Live Stellar Testnet · order ${id} · ${flag ? 'release requested' : 'read-only'}`)
  console.log('Verified contract', contract, '· Wasm SHA-256', deployment.wasmSha256)
  console.log('Store', initial.pool.store)
  console.log('Desk', initial.pool.desk)
  console.log('Verified creator', creator)
  console.log('Verified item list SHA-256', initial.pool.manifest)
  report(id, initial)
  if (!initial.mask) return console.log('No lines are releasable. Nothing submitted.')
  if (!flag) return console.log('Run again with --release to pay the verified creator.')

  const caller = temporary()
  await provision(caller)
  const current = await inspect(id, creator, initial)
  assertState(
    samePool(initial.pool, current.pool) && current.mask,
    'Order changed during setup. Check the order again.',
  )
  if (current.mask !== initial.mask) report(id, current)
  const step = await release(caller, contract, id, current.mask)
  console.log('Testnet release transaction', step.hash, '· ledger', step.ledger)

  const after = await inspect(id, creator, { sequence: step.ledger, at: step.at })
  const expected = { ...current.pool, paid: current.pool.paid | current.mask }
  assertState(
    step.ledger > current.sequence && step.at > current.at && samePool(expected, after.pool),
    'Could not verify the updated pool. Check the transaction and order before retrying.',
  )
  console.log('Verified release to', creator, '·', amount(sum(current.pool, current.mask)), 'test USDC')
  report(id, after)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await recover(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Testnet recovery failed.')
    process.exitCode = 1
  }
}
