import { Server } from '@stellar/stellar-sdk/rpc'
import { attest } from '../attest.ts'
import deployment from './deployment.ts'
import { validateBinding } from './manifest.ts'
import { readPool } from '../joint/client.ts'
import { assertState, candidates } from '../joint/model.ts'
const { contract } = deployment
const rpc = new Server('https://soroban-testnet.stellar.org', { timeout: 12_000 })
export async function inspect(id: string, creator: string, previous?: { sequence: number; at: number }) {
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
