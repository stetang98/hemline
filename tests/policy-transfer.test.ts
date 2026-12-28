import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fee } from '../src/money.ts'
import { compare } from '../src/policy.ts'
import { planFromReport, readPlan, type Plan } from '../src/policy-transfer.ts'

const first = { cents: 7200, bps: 1500, days: 30 }
const second = { cents: 4000, bps: 1000, days: 11 }
const sample: Plan = { version: 'hemline-policy-v1', lines: [first, second] }
const input = (lines: unknown) => JSON.stringify({ ...sample, lines })

test('the 11-day policy carries just the selected $112 order in input order, including a refunded item', () => {
  const rows = [
    { order: 'cart', line: 'Tote', gross: 7200, bps: 1500, days: 30, returned: null, name: 'private' },
    { order: 'Cart', line: 'Pin', gross: 1, bps: 1, days: 3, returned: null },
    { order: 'cart', line: 'Tee', gross: 4000, bps: 1000, days: 7, returned: 10, id: 'private' },
  ]
  const report = compare(rows, 11)
  Object.assign(report.details[0], { address: 'private' })
  const plan = planFromReport(report, 'cart')
  assert.deepEqual(plan, sample)
  assert.deepEqual(readPlan(JSON.stringify(plan)), sample)
  assert.equal(rows[2].days, 7)
})

test('an order must have exactly two items, with no fallback or truncation', () => {
  const row = { order: 'cart', line: 'a', gross: 100, bps: 1000, days: 1, returned: null }
  const rows = [row, { ...row, line: 'b' }, { ...row, line: 'c' }]
  for (const n of [0, 1, 3]) {
    assert.throws(() => planFromReport(compare(rows.slice(0, n), 0), 'cart'), /exactly two/)
    assert.throws(() => readPlan(input(Array(n).fill(first))), /exactly two/)
  }
})

test('prices, exact basis points and windows include their limits and preserve seven-decimal payouts', () => {
  for (const lines of [
    [
      { cents: 1, bps: 10_000, days: 1 },
      { cents: 99_999, bps: 10_000, days: 90 },
    ],
    [
      { cents: 10_000, bps: 1, days: 2 },
      { cents: 10_000, bps: 1234, days: 13 },
    ],
  ]) {
    const rows = lines.map(({ cents, bps, days }, i) => ({
      order: 'cart',
      line: String(i),
      gross: cents,
      bps,
      days,
      returned: null,
    }))
    const report = compare(rows, 0)
    const plan = readPlan(JSON.stringify(planFromReport(report, 'cart')))
    assert.deepEqual(plan.lines, lines)
    for (const [i, { cents, bps }] of plan.lines.entries()) {
      const gross = String(BigInt(cents) * 100_000n)
      assert.equal(fee({ gross, bps }), BigInt(report.details[i].fee) * 100_000n)
    }
  }
})

test('both directions reject fractional cents per item even when two fees add up to whole cents', () => {
  for (const [cents, bps] of [
    [1, 1],
    [101, 5000],
    [1999, 1250],
  ]) {
    const item = { cents, bps, days: 5 }
    const row = { order: 'cart', line: 'a', gross: cents, bps, days: 5, returned: null }
    const report = compare([row, { ...row, line: 'b' }], 0)
    assert.throws(() => planFromReport(report, 'cart'), /Item 1.*Adjust.*whole cents/)
    assert.throws(() => readPlan(input([item, item])), /Item 1.*Adjust.*whole cents/)
    assert.throws(() => readPlan(input([first, item])), /Item 2.*Adjust.*whole cents/)
  }
})

test('both directions enforce quote limits and reject coerced or fractional values', () => {
  const row = { order: 'cart', line: 'a', gross: 100_000, bps: 1000, days: 30, returned: null }
  const report = compare([row, { ...row, line: 'b' }], 0)
  assert.throws(() => planFromReport(report, 'cart'), /99999 cents/)
  for (const [field, max] of Object.entries({ cents: 99_999, bps: 10_000, days: 90 })) {
    for (const value of [0, -1, max + 1, 1.5, true, '1', null, [1], {}]) {
      assert.throws(() => readPlan(input([first, { ...second, [field]: value }])), /Item 2.*whole number/)
    }
  }
})

test('malformed JSON, unsupported versions and wrong shapes fail without echoing private input', () => {
  assert.throws(
    () => readPlan('{"private":'),
    /^Error: Use a valid JSON policy file exported by the planner\.$/,
  )
  for (const version of ['hemline-policy-v2', 1, null])
    assert.throws(() => readPlan(JSON.stringify({ ...sample, version })), /Unsupported policy version/)
  for (const text of [
    '',
    'null',
    '[]',
    '{}',
    'true',
    input({}),
    input(null),
    input([first, []]),
    input([null, second]),
    input([first, { cents: 4000, days: 11 }]),
  ])
    assert.throws(() => readPlan(text))
})

test('extra fields are rejected at every level without revealing their names or values', () => {
  for (const key of ['privateKey', 'name', 'order', 'id', 'sku', 'floor', 'returned', 'fee', '__proto__']) {
    const extra = { [key]: 'privateValue' }
    for (const text of [
      JSON.stringify({ ...sample, ...extra }),
      input([{ ...first, ...extra }, second]),
      input([first, { ...second, ...extra }]),
    ]) {
      assert.throws(
        () => readPlan(text),
        (error: Error) => {
          assert.doesNotMatch(error.message, /private/)
          return true
        },
      )
    }
  }
})
