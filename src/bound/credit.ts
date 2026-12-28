import type { Horizon } from '@stellar/stellar-sdk'
import { StrKey } from '@stellar/stellar-sdk/base'
import { assertState } from '../joint/model.ts'
import { issuer } from '../offers/model.ts'
import deployment from './deployment.ts'

const horizon = 'https://horizon-testnet.stellar.org'

function positiveInt64(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) < 2n ** 63n
}

async function read(url: string) {
  const response = await fetch(url, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  })
  if (response.status !== 200) throw Error('Could not read the Testnet payout from Horizon.')
  return response.json()
}

type Effect = Record<string, unknown> & { _links: { operation: { href: string } } }

async function effects(url: string, next: string) {
  const page: {
    _links: { self: { href: string }; next: { href: string } }
    _embedded: { records: Effect[] }
  } = await read(url)
  assertState(
    page?._links?.self?.href === url &&
      page._links.next?.href === next &&
      Array.isArray(page._embedded?.records),
    'Incomplete Testnet payout effects.',
  )
  return page._embedded.records
}

/**
 * Cross-check the payout indexed by Testnet Horizon. This does not prove which
 * order or call caused it, or that the store was offline. Verify those order
 * terms and the release separately against the signed invocation and RPC events.
 */
export async function checkCredit(
  hash: string,
  creator: string,
  stroops: string,
): Promise<{ ledger: number; source: string; fee: string }> {
  assertState(typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash), 'Invalid transaction hash.')
  assertState(StrKey.isValidEd25519PublicKey(creator), 'Invalid creator account.')
  assertState(positiveInt64(stroops), 'Expected a positive payout in integer stroops.')

  const url = `${horizon}/transactions/${hash}`
  const tx: Horizon.HorizonApi.TransactionResponse = await read(url)
  assertState(
    tx?.successful === true && tx.hash === hash && tx.id === hash && tx.operation_count === 1,
    'Expected a successful single-operation Testnet transaction with the requested hash.',
  )
  const { ledger, source_account: source, fee_charged: fee, paging_token: token } = tx
  assertState(
    Number.isSafeInteger(ledger) &&
      ledger > 0 &&
      positiveInt64(token) &&
      BigInt(token) >> 32n === BigInt(ledger),
    'Invalid Testnet transaction ledger or paging token.',
  )
  assertState(
    StrKey.isValidEd25519PublicKey(source) &&
      source !== creator &&
      tx.fee_account === source &&
      !tx.fee_bump_transaction &&
      positiveInt64(fee),
    'Expected a non-creator source paying a Testnet fee in stroops.',
  )

  // Horizon numbers the first operation one above the transaction's paging token.
  // Build both URLs locally. Even an empty terminal page has a next link.
  const operation = BigInt(token) + 1n
  const page = (cursor: string) => `${url}/effects?cursor=${cursor}&limit=3&order=asc`
  const after = page(`${operation}-2`)
  const records = await effects(page(''), after)
  assertState(records.length === 2, 'Expected exactly two Testnet payout effects.')

  // Compare Horizon's seven decimal places without rounding through a JS number.
  const digits = stroops.padStart(8, '0')
  const amount = `${digits.slice(0, -7)}.${digits.slice(-7)}`
  for (const [i, effect] of records.entries()) {
    assertState(
      effect?.paging_token === `${operation}-${i + 1}` &&
        effect._links?.operation?.href === `${horizon}/operations/${operation}` &&
        effect.asset_type === 'credit_alphanum4' &&
        effect.asset_code === 'USDC' &&
        effect.asset_issuer === issuer &&
        effect.amount === amount,
      'Unexpected operation, asset or amount in the Testnet USDC payout.',
    )
  }
  const [debit, credit] = records
  assertState(
    debit.type === 'contract_debited' &&
      debit.type_i === 97 &&
      debit.contract === deployment.contract &&
      debit.account === source &&
      credit.type === 'account_credited' &&
      credit.type_i === 2 &&
      credit.account === creator &&
      credit.contract === undefined,
    'Expected a debit from the bound contract and a credit to the creator.',
  )
  assertState((await effects(after, after)).length === 0, 'Unexpected additional Testnet payout effects.')
  return { ledger, source, fee }
}
