import assert from 'node:assert/strict'
import { test } from 'node:test'
import { audit, budget, decision, header } from '../src/cycle'
const one = '1,O1,a,5,30,3,,0,5',
  two = '2,O2,a,8,30,3,,0,8'
const run = (...lines: string[]) => audit([header, ...lines].join('\n'))
const inputs = { minutes: 20, hourly: 3000, desk: 100, annual: 1000, network: 50, enforcement: 0 }
test('identical cycle totals hide two opposite problems and only one needs the desk', () => {
  const [a, b] = run(one, two, '1,O1,b,5,30,3,5,5,0')
  assert.deepEqual(a.scheduled, { under: 500, over: 500, errors: 2, paid: 500 })
  assert.equal(a.joint.paid, 500)
  assert.equal(a.joint.errors, 0)
  assert.equal(a.shop.errors, 1)
  assert.equal(a.protected, 500)
  assert.equal(a.missed, 0)
  assert.equal(a.centDays, 500 * 35)
  assert.equal(b.centDays, 800 * 30)
  assert.ok(!JSON.stringify([a, b]).includes('O1'))
})
test('late even by one day-zero boundary, receipt before claim, independent outcome vetoes a trial', () => {
  const c = run('1,O1,a,5,30,3,30,0,0', two, '2,O3,x,5,30,5,1,0,0')
  assert.equal(c[0].missed, 500)
  assert.equal(c[1].centDays, 26500)
  assert.equal(decision(c, [inputs, inputs]).next, 'stop')
})
test('a late $29.99 mistake cannot cancel a $29.99 creator recovery in the same cycle', () => {
  const [a, b] = run(
    '1,O1,a,29.99,7,3,,0,29.99',
    '1,O1,b,29.99,7,3,7,29.99,0',
    '1,O1,c,5,7,3,6,5,5', // Both rules underpay. This is not a new mistake.
    '1,O1,d,8,7,,,0,0', // Both rules overpay.
    two,
  )
  assert.deepEqual([a.scheduled.under, a.scheduled.over], [2999, 2999])
  assert.deepEqual([a.shop.under, a.shop.over, a.shop.errors], [3499, 800, 3])
  assert.deepEqual([a.joint.under, a.joint.over, a.joint.errors], [500, 3799, 3])
  assert.deepEqual([a.fixes, a.protected, a.mistakes, a.missed], [1, 2999, 1, 2999])
  assert.deepEqual([b.fixes, b.protected, b.mistakes, b.missed], [1, 800, 0, 0])
  assert.equal(decision([a, b], [inputs, inputs]).next, 'stop')
})
test('bad order pairing, missing outcomes, decimal amounts and absent cycles fail closed', () => {
  for (const row of [
    one,
    two.replace('O2', 'O1'),
    two.slice(0, -1),
    two + '0',
    two.replace(',0,8', ',9,8'),
    two.replace('3,,', '3,3.5,'),
    two.replace('2,O2', '2,=DANGER'),
    two + ',x',
    two.replace('2,O', '0,O'),
  ])
    assert.throws(() => run(one, row))
  assert.throws(() => run(one))
  assert.throws(() => run(one, one, two))
  assert.throws(() => audit('"\n'))
  assert.throws(() => run(one, two, ...Array(9999).fill(one)))
})
test('separate budget for enforcement, no transfer double counting and both cycles must clear', () => {
  const c = run(one, two)
  assert.deepEqual(budget(c[0], inputs), {
    labor: 1000,
    financing: 5,
    offline: 900,
    breakEven: 55,
    onchain: -55,
  })
  assert.equal(decision(c, [inputs, inputs]).next, 'local')
  const paid = { ...inputs, enforcement: 101 }
  assert.equal(decision(c, [paid, paid]).next, 'trial')
  assert.equal(decision(c, [paid, { ...paid, minutes: 2 }]).next, 'cost')
  const even = decision(c, [paid, { ...paid, enforcement: 57 }])
  assert.deepEqual(
    even.estimates.map((x) => [x.breakEven, x.onchain]),
    [
      [55, 46],
      [57, 0],
    ],
  )
  assert.equal(even.next, 'local')
  assert.equal(decision(c, [paid, { ...paid, enforcement: 58 }]).next, 'trial')
  assert.equal(decision(run(one, two.replace('3,,0', '3,,8')), [paid, paid]).next, 'review')
  assert.equal(decision(run(one, two.replace('3,,0', ',,0')), [paid, paid]).next, 'review')
  for (const field of Object.keys(inputs)) assert.throws(() => budget(c[0], { ...inputs, [field]: -1 }))
  assert.throws(() => budget(c[0], { ...inputs, annual: 10001 }))
  assert.throws(() => decision(c, [inputs]))
})
test('maximum prices, days, and 10,000 rows preserve exact costs with ceiling', () => {
  const text = [
    header,
    ...Array.from({ length: 10000 }, (_, i) => 1 + (i % 2) + ',O' + i + ',A,100000.00,90,3,,0,100000'),
  ].join('\r\n')
  const c = audit('\uFEFF' + text + '\r\n')
  assert.equal(
    budget(c[0], { ...inputs, annual: 9999 }).financing,
    Math.ceil((4500000000000 * 9999) / 3650000),
  )
  assert.equal(c[0].protected, 50_000_000_000)
})

test('six scheduled, five valid returns in each cycle only need shop-side correction', () => {
  const rows = [1, 2].flatMap((c) =>
    [1, 1, 1, 2, 2, 2].map((fee, i) =>
      [c, 'A' + c, 'F' + i, fee, 30, i < 5 ? 3 : '', i < 5 ? 4 : '', fee, i < 5 ? 0 : fee].join(','),
    ),
  )
  const c = run(...rows)
  assert.equal(c[0].scheduled.over + c[1].scheduled.over, 1400)
  assert.ok(c.every((x) => x.scheduled.errors === 5 && x.shop.errors === 0 && x.joint.errors === 0))
  assert.equal(decision(c, [inputs, inputs]).next, 'prorate')
  const current = run(...rows.map((s) => s.replace('3,4,1,0', '3,4,0,0').replace('3,4,2,0', '3,4,0,0')))
  assert.equal(decision(current, [inputs, inputs]).next, 'baseline')
})
