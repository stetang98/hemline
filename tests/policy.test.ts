import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compare, parseOrders, type Row } from '../src/policy'

const header = 'order,line,price,creator_bps,window_days,refund_day'
const valid = 'cart,line,1.23,1200,7,'

test('BOM, CRLF, quoted fields and decimal prices preserve integer cents and day zero', () => {
  const csv = [
    '\uFEFF' + header,
    '"A_1","item-2","0.29","10000","1","0"',
    'A_1,item-3,1.1,1,90,""',
    'B,item-2,100000,500,30,365',
    '',
  ].join('\r\n')
  assert.deepEqual(parseOrders(csv), [
    { order: 'A_1', line: 'item-2', gross: 29, bps: 10000, days: 1, returned: 0 },
    { order: 'A_1', line: 'item-3', gross: 110, bps: 1, days: 90, returned: null },
    { order: 'B', line: 'item-2', gross: 10_000_000, bps: 500, days: 30, returned: 365 },
  ])
})

test('the header, column count and quoting are strict, including blank and extra fields', () => {
  for (const first of [
    '',
    header.toUpperCase(),
    header + ',email',
    ' ' + header,
    header.replace('order,line', 'line,order'),
  ]) {
    assert.throws(() => parseOrders(first + '\n' + valid), /Row 1/)
  }
  for (const csv of [header, header + '\n']) assert.throws(() => parseOrders(csv), /Row 2/)
  for (const bad of [
    'a,b,1,1,1',
    'a,b,1,1,1,,',
    'a,b,1,1,1,,extra',
    '"a,b,1,1,1,',
    '"a"x,b,1,1,1,',
    '"a""b",b,1,1,1,',
    '"a,b",c,1,1,1,',
    '"a\nb",c,1,1,1,',
    '',
  ]) {
    assert.throws(() => parseOrders([header, valid, bad, valid].join('\n')), /Row 3/)
  }
})

test('opaque order and line IDs are unique as a pair, case-sensitive and safe in maps', () => {
  const csv = [
    header,
    valid,
    'Cart,line,1,1,1,',
    'cart,LINE,1,1,1,',
    '__proto__,constructor,1,1,1,',
    'a'.repeat(32) + ',b,1,1,1,',
  ].join('\n')
  assert.equal(compare(parseOrders(csv), 0).orders, 4)
  assert.throws(() => parseOrders(csv + '\n"cart","line",9,2,3,4'), /Row 7.*[Dd]uplicate/)
  for (const id of ['', 'a'.repeat(33), 'Á', 'a.b', '+1', 'a b', ' x', '=2', 'a@b', 'a:b']) {
    assert.throws(() => parseOrders(`${header}\n${id},b,1,1,1,`), /Row 2.*order/)
    assert.throws(() => parseOrders(`${header}\na,${id},1,1,1,`), /Row 2.*line/)
  }
})

test('invalid values identify the row and column without disclosing CSV content', () => {
  const invalidFields = [
    ['<script>marker</script>'],
    ['marker!'],
    ['', '0', '-1', '.3', '1.', '0.001', '100000.01', '9'.repeat(100), '1e2', '0x10', 'NaN', ' 2'],
    ['', '0', '10001', '1.0', '+1', '2e2'],
    ['', '0', '91', '-1', '1.5', ' 3'],
    ['-1', '366', '0.1', ' ', '0x1', 'null', 'marker'],
  ]
  for (const [index, values] of invalidFields.entries()) {
    for (const value of values) {
      const fields = ['privateID', 'item', '1', '1', '1', '']
      fields[index] = value
      assert.throws(
        () => parseOrders([header, valid, fields.join(',')].join('\r\n')),
        (error: Error) => {
          assert.match(error.message, /^Row 3\b/)
          assert.ok(error.message.includes(header.split(',')[index]))
          assert.doesNotMatch(error.message, /[<>]|marker|privateID/)
          return true
        },
      )
    }
  }
})

test('exclusive cutoffs distinguish newly late refunds from those already beyond the cart window', () => {
  const rows = parseOrders(
    [
      header,
      'A,1,19.99,1250,2,',
      'B,1,3.10,1000,3,',
      'A,2,8.99,2500,2,4',
      'A,3,0.29,10000,2,5',
      'A,4,4.06,2500,7,9',
      'A,5,3.00,1000,10,10',
      'C,1,1.00,100,1,0',
    ].join('\n'),
  )
  const original = structuredClone(rows)
  assert.deepEqual(compare(rows, 5), {
    orders: 3,
    lines: 7,
    mixed: 1,
    keptFees: 280,
    earlyFees: 249,
    feeDays: 1245,
    extraLateCount: 2,
    extraLateGross: 435,
    extraLateFees: 130,
    beyondCount: 1,
    details: [
      { row: original[0], baseline: 10, deadline: 5, fee: 249, status: 'kept' },
      { row: original[1], baseline: 3, deadline: 3, fee: 31, status: 'kept' },
      { row: original[2], baseline: 10, deadline: 5, fee: 224, status: 'refunded' },
      { row: original[3], baseline: 10, deadline: 5, fee: 29, status: 'late' },
      { row: original[4], baseline: 10, deadline: 7, fee: 101, status: 'late' },
      { row: original[5], baseline: 10, deadline: 10, fee: 30, status: 'beyond' },
      { row: original[6], baseline: 1, deadline: 1, fee: 1, status: 'refunded' },
    ],
  })
  assert.deepEqual(rows, original)
})

test('commission floors per line and every reported return counts for mixed orders', () => {
  const rows = parseOrders(
    [
      header,
      'A,1,0.01,5000,1,',
      'A,2,0.01,5000,1,',
      'A,3,10,5000,8,365',
      'B,1,0.07,5000,1,',
      'B,2,0.05,5000,2,',
      'B,3,10,5000,3,0',
    ].join('\n'),
  )
  const report = compare(rows, 0)
  assert.equal(report.mixed, 2)
  assert.equal(report.keptFees, 5)
  assert.equal(report.earlyFees, 5)
  assert.equal(report.feeDays, 3 * 2 + 2 * 1)
})

test('raising the floor cannot increase gains or incremental refund risk', () => {
  const rows = parseOrders(
    [header, valid, 'cart,2,9,200,2,2', 'cart,3,3,300,8,89', 'cart,4,1,1,90,90'].join('\n'),
  )
  let previous = compare(rows, 0)
  assert.equal(previous.extraLateCount, 2)
  for (let floor = 1; floor <= 90; floor++) {
    const next = compare(rows, floor)
    for (const key of [
      'earlyFees',
      'feeDays',
      'extraLateCount',
      'extraLateGross',
      'extraLateFees',
    ] as const) {
      assert.ok(next[key] <= previous[key])
    }
    assert.equal(next.keptFees, previous.keptFees)
    assert.equal(next.beyondCount, 1)
    assert.ok(
      next.details.every((d, i) => previous.details[i].deadline <= d.deadline && d.deadline <= d.baseline),
    )
    previous = next
  }
  assert.equal(previous.feeDays, 0)
  assert.equal(previous.earlyFees, 0)
  assert.equal(previous.extraLateCount, 0)
  assert.ok(previous.details.every((d) => d.deadline === d.baseline))
})

test('the maximum import has exact cent-day totals and one extra row is rejected', () => {
  const data = Array.from({ length: 10_000 }, (_, i) => `A,${i},100000.00,10000,${i === 0 ? 90 : 1},`)
  const csv = [header, ...data, ''].join('\n')
  const rows = parseOrders(csv)
  const report = compare(rows, 0)
  assert.equal(report.keptFees, 100_000_000_000)
  assert.equal(report.earlyFees, 99_990_000_000)
  assert.equal(report.feeDays, 8_899_110_000_000)
  assert.throws(() => parseOrders(csv + valid), /Row 10002.*10,000/)
  assert.throws(() => compare([...rows, ...parseOrders(header + '\n' + valid)], 0), /Row 10002/)
})

test('comparison also guards manually supplied rows and the floor', () => {
  const rows = parseOrders(header + '\n' + valid)
  for (const floor of [-1, 91, 1.2, NaN, Infinity]) assert.throws(() => compare(rows, floor), /floor/)
  for (const change of [
    { gross: 1.1 },
    { gross: Number.MAX_SAFE_INTEGER },
    { bps: NaN },
    { days: 91 },
    { returned: -1 },
  ] satisfies Partial<Row>[]) {
    assert.throws(() => compare([{ ...rows[0], ...change }], 0), /Row 2/)
  }
  assert.throws(() => compare([...rows, ...rows], 0), /Row 3.*[Dd]uplicate/)
})
