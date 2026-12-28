import type { Pool, RecordJoint, Step } from './types.ts'
export const fees = ['10000000', '12000000', '14000000', '16000000', '18000000', '20000000']
export const windows = [300, 300, 300, 300, 300, 45]
export const all = (n: number) => (1 << n) - 1
export const bits = (m: number) => m.toString(2).split('1').length - 1
export const indices = (m: number) => Array.from({ length: 16 }, (_, i) => i).filter((i) => m & (1 << i))
export function sum(p: Pick<Pool, 'fees'>, m: number) {
  return indices(m).reduce((n, i) => n + BigInt(p.fees[i]), 0n)
}
export function totals(p: Pool) {
  const total = sum(p, all(p.fees.length)),
    store = sum(p, p.voided),
    creator = sum(p, p.paid)
  return { total, store, creator, held: total - store - creator }
}
export function candidates(p: Pool, at: number, role: 'store' | 'desk' | 'release') {
  return p.cutoffs.reduce((result, t, i) => {
    const bit = 1 << i
    if ((p.voided | p.paid) & bit) return result
    if (role === 'release') return at >= t ? result | bit : result
    return at < t && !((role === 'store' ? p.store_ok : p.desk_ok) & bit) ? result | bit : result
  }, 0)
}
export function samePool(x: Pool, y: Pool) {
  return (
    x.store === y.store &&
    x.desk === y.desk &&
    x.creator === y.creator &&
    x.opened === y.opened &&
    x.store_ok === y.store_ok &&
    x.desk_ok === y.desk_ok &&
    x.voided === y.voided &&
    x.paid === y.paid &&
    x.fees.length === y.fees.length &&
    x.cutoffs.length === y.cutoffs.length &&
    x.fees.every((f, i) => y.fees[i] === f && x.cutoffs[i] === y.cutoffs[i])
  )
}
export function assertState(value: unknown, message = 'Unexpected return record.'): asserts value {
  if (!value) throw Error(message)
}
// An independent accounting replay. Network inclusion is checked separately.
export function frames({ pool: p, steps, id }: RecordJoint) {
  assertState(/^[1-9]\d{0,19}$/.test(id) && BigInt(id) < 2n ** 64n && steps.length === 4)
  const visitor = steps[3].source
  const keys = [p.store, p.desk, p.creator, visitor]
  assertState(new Set(keys).size === 4 && keys.every((k) => /^G[A-Z2-7]{55}$/.test(k)))
  assertState(
    p.fees.length === 6 &&
      p.cutoffs.length === 6 &&
      p.fees.every((v, i) => v === fees[i] && p.cutoffs[i] === p.opened + windows[i]),
  )
  const expected: [Step['kind'], string, number][] = [
    ['reserve', p.store, 0],
    ['approve', p.store, 63],
    ['approve', p.desk, 31],
    ['release', visitor, 32],
  ]
  let last = 0,
    time = p.opened
  const pool: Pool = { ...p, store_ok: 0, desk_ok: 0, voided: 0, paid: 0 }
  assertState(new Set(steps.map((t) => t.hash)).size === 4 && steps[0].at === p.opened)
  const rows = steps.map((step, i) => {
    const { kind, mask, source, at, ledger, hash } = step
    const [action, actor, subset] = expected[i]
    assertState(/^[a-f0-9]{64}$/.test(hash) && kind === action && source === actor && mask === subset)
    assertState(
      Number.isSafeInteger(at) && at > 0 && Number.isSafeInteger(ledger) && ledger > last && at >= time,
    )
    time = at
    last = ledger
    if (i) {
      const role = i === 1 ? 'store' : i === 2 ? 'desk' : 'release'
      assertState((mask & candidates(pool, at, role)) === mask, 'Outside the recorded deadline.')
      if (role === 'store') pool.store_ok |= mask
      if (role === 'desk') pool.desk_ok |= mask
      if (role === 'release') pool.paid |= mask
      pool.voided = pool.store_ok & pool.desk_ok
    }
    return { ...pool }
  })
  assertState(samePool(p, rows[3]), 'Final allocation differs from the recorded instructions.')
  return rows
}
