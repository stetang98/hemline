import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reconcile } from '../src/reconcile'

const shopHeader = 'order,line,fee_usd,window_days,claim_day'
const deskHeader = 'order,line,receipt_day'
const shop = (...rows: string[]) => [shopHeader, ...rows].join('\n')
const desk = (...rows: string[]) => [deskHeader, ...rows].join('\n')
const oneShop = shop('A,1,1,7,')
const oneDesk = desk('A,1,')

test('joins by both IDs in shop order, with exact cent totals and explicit nulls', () => {
  const sales =
    '\uFEFF' + shop('A,1,0.29,1,0', 'B,1,1.1,7,', 'A,2,2,7,6', 'C,2,0.01,90,', 'C,3,10.05,7,7', '')
  const receipts = desk('C,3,1', 'A,2,', 'C,2,', 'A,1,0', 'B,1,6', '')
  assert.deepEqual(reconcile(sales.replaceAll('\n', '\r\n'), receipts), {
    rows: [
      { order: 'A', line: '1', fee: 29, window: 1, claim: 0, receipt: 0, status: 'matched' },
      { order: 'B', line: '1', fee: 110, window: 7, claim: null, receipt: 6, status: 'deskOnly' },
      { order: 'A', line: '2', fee: 200, window: 7, claim: 6, receipt: null, status: 'storeOnly' },
      { order: 'C', line: '2', fee: 1, window: 90, claim: null, receipt: null, status: 'clear' },
      { order: 'C', line: '3', fee: 1005, window: 7, claim: 7, receipt: 1, status: 'late' },
    ],
    total: 1345,
    matched: 29,
    storeOnly: 200,
    deskOnly: 110,
    late: 1005,
    clear: 1,
    orders: 3,
    mixed: 1,
  })
})

test('either day at or beyond the exclusive deadline overrides all other evidence', () => {
  for (const window of [1, 7, 90]) {
    const days = ['', '0', String(window - 1), String(window), '365']
    const expected = [
      ['clear', 'deskOnly', 'deskOnly', 'late', 'late'],
      ['storeOnly', 'matched', 'matched', 'late', 'late'],
      ['storeOnly', 'matched', 'matched', 'late', 'late'],
      ['late', 'late', 'late', 'late', 'late'],
      ['late', 'late', 'late', 'late', 'late'],
    ]
    for (const [i, claim] of days.entries()) {
      for (const [j, receipt] of days.entries()) {
        const result = reconcile(shop(`A,1,1,${window},${claim}`), desk(`A,1,${receipt}`))
        assert.equal(result.rows[0].status, expected[i][j])
        assert.equal(result[result.rows[0].status], 100)
      }
    }
  }
})

test('counts a mixed order once, even for nonconsecutive lines and different windows', () => {
  const sales = shop(
    'A,1,1,1,0',
    'B,1,1,7,0',
    'C,1,1,7,0',
    'D,1,1,1,0',
    'E,1,1,1,0',
    'A,2,1,7,4',
    'B,2,1,1,0',
    'C,2,1,7,',
    'D,2,1,1,1',
    'E,2,1,7,0',
    'A,3,1,7,2',
  )
  const receipts = desk(
    'A,1,',
    'A,2,1',
    'A,3,',
    'B,1,1',
    'B,2,',
    'C,1,2',
    'C,2,0',
    'D,1,0',
    'D,2,',
    'E,1,',
    'E,2,7',
  )
  const report = reconcile(sales, receipts)
  assert.equal(report.orders, 5)
  assert.equal(report.mixed, 2)
})

test('opaque IDs preserve case, leading zeros, pair boundaries and map-like names', () => {
  const pairs = [
    'A,bc',
    'Ab,c',
    'a,bc',
    'A,BC',
    '1,01',
    '01,1',
    '__proto__,constructor',
    'x'.repeat(32) + ',_a-b',
  ]
  const sales = shop(...pairs.map((pair) => pair + ',1,90,'))
  const receipts = desk(...pairs.map((pair, index) => pair + ',' + index).reverse())
  const result = reconcile(sales, '\uFEFF' + receipts + '\r\n')
  assert.equal(result.orders, 7)
  assert.deepEqual(
    result.rows.map((row) => row.receipt),
    pairs.map((_, i) => i),
  )
})

test('missing rows in either direction and equal-sized mismatched exports fail explicitly', () => {
  assert.throws(() => reconcile(shop('A,1,1,7,', 'A,2,2,7,'), oneDesk), /missing desk row.*shop row 3/i)
  assert.throws(() => reconcile(oneShop, desk('A,1,', 'B,1,')), /missing shop row/i)
  for (const other of ['B,1,', 'A,2,', 'a,1,', 'A,01,']) {
    assert.throws(() => reconcile(oneShop, desk(other)), /missing desk row/i)
  }
  assert.throws(() => reconcile(shop('A,1,1,7,', 'B,2,1,7,'), desk('A,2,', 'B,1,')), /missing/i)
})

test('rejects duplicate pairs even when the evidence is identical or only one day is blank', () => {
  for (const claim of ['', '0']) {
    assert.throws(() => reconcile(oneShop + '\nA,1,1,7,' + claim, oneDesk), /Shop row 3.*duplicate/i)
    assert.throws(() => reconcile(oneShop, oneDesk + '\nA,1,' + claim), /Desk row 3.*duplicate/i)
  }
})

test('requires nonempty files, exact ordered headers, unquoted cells and explicit day columns', () => {
  for (const [header, row, validate] of [
    [shopHeader, 'A,1,1,7,', (csv: string) => reconcile(csv, oneDesk)],
    [deskHeader, 'A,1,', (csv: string) => reconcile(oneShop, csv)],
  ] as const) {
    for (const bad of ['', header, header + '\n', header + '\r\n']) assert.throws(() => validate(bad))
    for (const bad of [
      header + ',extra',
      header.toUpperCase(),
      ' ' + header,
      header.replace('order,line', 'line,order'),
      header.replace('line', 'order'),
      header.slice(0, header.lastIndexOf(',')),
    ])
      assert.throws(() => validate(bad + '\n' + row), /header/i)
    for (const bad of [row.slice(0, -1), row + ',', row + ',extra', '\n' + row, row + '\n\n'])
      assert.throws(() => validate(header + '\n' + bad), /columns/i)
    for (const bad of ['"A"', '"A', 'A"', '"A,B"', '"A\nB"'])
      assert.throws(() => validate(header + '\n' + bad + row.slice(1)), /unquoted/)
  }
})

test('rejects invalid IDs and spreadsheet formulas in both files, including leading whitespace', () => {
  for (const id of [
    '',
    'a'.repeat(33),
    'a:b',
    'a.b',
    'é',
    'a b',
    'a@b',
    ' A',
    'A ',
    'A\0',
    '=1',
    '+1',
    '-1',
    '@x',
    '\t=1',
    ' =1',
    '\r=1',
  ]) {
    for (const pair of [id + ',1', 'A,' + id]) {
      assert.throws(() => reconcile(shop(pair + ',1,7,'), oneDesk), /Shop row 2.*IDs/)
      assert.throws(() => reconcile(oneShop, desk(pair + ',')), /Desk row 2.*IDs/)
    }
  }
})

test('fees, windows and days reject invalid syntax, out-of-range values and dates', () => {
  const invalid = [' ', '+1', '-1', '0x1', '1e1', '1 ', ' 1', 'NaN', 'Infinity', '=1', '@1', '9'.repeat(100)]
  for (const value of [...invalid, '', '0', '0.00', '.1', '1.', '0.001', '100000.01'])
    assert.throws(() => reconcile(shop(`A,1,${value},7,`), oneDesk), /fee_usd/)
  const badDays = [...invalid, '1.0', '0.2', '2026-01-01', '1/2', 'null', '366']
  for (const value of [...badDays, '', '0', '91'])
    assert.throws(() => reconcile(shop(`A,1,1,${value},`), oneDesk), /window_days/)
  for (const value of badDays) {
    assert.throws(() => reconcile(shop('A,1,1,7,' + value), oneDesk), /claim_day/)
    assert.throws(() => reconcile(oneShop, desk('A,1,' + value)), /receipt_day/)
  }
})

test('errors never echo fields, unknown headers, duplicates or unmatched IDs', () => {
  const marker = 'SENSITIVE42'
  const sales = shop(marker + ',1,1,7,')
  for (const [left, right] of [
    [marker + '\n' + sales, oneDesk],
    [sales, oneDesk],
    [sales, desk(marker + ',1,' + marker)],
    [sales + '\n' + marker + ',1,1,7,', oneDesk],
    [shop('=' + marker + ',1,1,7,'), oneDesk],
    [oneShop, desk('A,1,', marker + ',1,')],
    [shop('A,1,' + marker + ',7,'), oneDesk],
  ]) {
    assert.throws(
      () => reconcile(left, right),
      (error: Error) => !error.message.includes(marker),
    )
  }
})

test('accepts 10,000 maximum fees exactly and rejects extra rows or oversized text in either file', () => {
  const ids = Array.from({ length: 10_000 }, (_, i) => 'A,' + i)
  const sales = shop(...ids.map((pair) => pair + ',100000.00,90,89')) + '\n'
  const receipts = desk(...ids.map((pair) => pair + ',89')) + '\n'
  const report = reconcile(sales, receipts)
  assert.equal(report.rows.length, 10_000)
  assert.equal(report.total, 100_000_000_000)
  assert.equal(report.matched, report.total)
  assert.throws(() => reconcile(sales + 'B,1,1,7,', receipts), /Shop.*10,000/)
  assert.throws(() => reconcile(sales, receipts + 'B,1,'), /Desk.*10,000/)
  assert.throws(() => reconcile('\n'.repeat(100_000) + oneShop, oneDesk))
  const huge = 'x'.repeat(2_000_001)
  assert.throws(() => reconcile(huge, oneDesk), /Shop.*2 MB/)
  assert.throws(() => reconcile(oneShop, huge), /Desk.*2 MB/)
})
