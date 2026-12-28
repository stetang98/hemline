import deployment from './deployment.ts'
import { fees, windows, assertState } from '../joint/model.ts'
import { unitId } from '../joint/returns.ts'
export const products = ['Socks', 'Scarf', 'Beanie', 'Shirt', 'Tote', 'Cap']
const skus = ['SOCK-01', 'SCARF-02', 'HAT-03', 'TEE-04', 'BAG-05', 'CAP-06']
export const boundPage = typeof document !== 'undefined' && document.body?.dataset.proof === 'bound'
export type Item = [line: string, sku: string, quantity: number, stroops: string, deadlineSeconds: number]
export function items(id: string): Item[] {
  return skus.map((sku, i) => [unitId(id, i), sku, 1, fees[i], windows[i]])
}
// A positional, ASCII-only schema. The exact canonical UTF-8 bytes are downloadable.
export function canonical(id: string, rows: Item[] = items(id)) {
  assertState(/^[1-9][0-9]{0,19}$/.test(id) && BigInt(id) < 2n ** 64n, 'Invalid order number.')
  assertState(Array.isArray(rows) && rows.length === fees.length, 'Expected all six lines.')
  const lines = Array.from(rows, (r, i) => {
    assertState(
      Array.isArray(r) &&
        r.length === 5 &&
        r[0] === unitId(id, i) &&
        typeof r[1] === 'string' &&
        /^[A-Z0-9-]{1,32}$/.test(r[1]) &&
        r[2] === 1 &&
        r[3] === fees[i] &&
        r[4] === windows[i],
      'Check the order, line position, product, quantity, fee and deadline.',
    )
    return [r[0], r[1], 1, r[3], r[4]]
  })
  return JSON.stringify(['Hemline/v1', deployment.network, deployment.contract, deployment.token, id, lines])
}
export async function commitment(id: string, rows = items(id)) {
  const bytes = new TextEncoder().encode(canonical(id, rows))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}
export function swapped(id: string, i = 4, j = 5) {
  const rows = items(id)
  assertState(
    Number.isInteger(i) && Number.isInteger(j) && i !== j && rows[i] && rows[j],
    'Choose two different products.',
  )
  const first = rows[i][1]
  rows[i][1] = rows[j][1]
  rows[j][1] = first
  return rows
}
export async function validateBinding<T extends { manifest: string; fees: string[] }>(id: string, m: T) {
  const times =
    'windows' in m
      ? m.windows
      : 'cutoffs' in m && 'opened' in m && Array.isArray(m.cutoffs) && typeof m.opened === 'number'
        ? m.cutoffs.map((t) => t - Number(m.opened))
        : []
  assertState(
    Array.isArray(times) &&
      times.length === windows.length &&
      m.fees.length === fees.length &&
      fees.every((f, i) => m.fees[i] === f && times[i] === windows[i]) &&
      m.manifest === (await commitment(id)),
    'The signed item list or terms differ. Do not sign this order.',
  )
  return m
}
export async function fileDigest(id: string, raw: string) {
  assertState(raw.length <= 4096, 'File too large.')
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw Error('Use the downloaded item list in JSON format.')
  }
  assertState(
    Array.isArray(data) && Array.isArray(data[5]) && canonical(id, data[5]) === raw,
    'File differs from the canonical list format or order.',
  )
  return commitment(id, data[5])
}
