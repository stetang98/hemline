import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { header } from '../src/cycle'

async function downloadTotals(p: Page, filename: string) {
  const pending = p.waitForEvent('download')
  await p.locator('#save').click()
  const download = await pending
  expect(download.suggestedFilename()).toBe(filename)
  const data = await readFile(await download.path(), 'utf8')
  expect(data).not.toMatch(/ALIAS|HIDDEN|xyz|abc/)
  const [columns, ...rows] = data
    .trim()
    .split('\r\n')
    .map((line) => line.slice(1, -1).split('","'))
  expect(rows).toHaveLength(2)
  return rows.map((row) => Object.fromEntries(columns.map((name, i) => [name, row[i]])))
}

for (const width of [320, 390, 768, 1366]) {
  test(
    'Mixed inspection keeps its item results and tests a business case at ' + width,
    async ({ page: p }) => {
      await p.setViewportSize({ width, height: 830 })
      await p.goto('/mandate.html')
      await p.locator('[data-do=audit-pair]').click()
      for (const [kind, event, store, creator] of [
        ['pair', 'failed', '1.00', '1.20'],
        ['none', 'failed', '0.00', '2.20'],
        ['all', 'passed', '2.20', '0.00'],
        ['six', 'failed', '7.00', '2.00'],
      ]) {
        await p.locator('#panel [data-do=audit-' + kind + ']').click()
        await expect(p.locator('#event-kind')).toHaveText(event + '_audit')
        await expect(p.locator('#inspect-result')).toContainText(store + ' would return')
        await expect(p.locator('#inspect-result')).toContainText(creator + ' could go')
        expect(await p.locator('#panel').evaluate((d) => d.scrollWidth <= d.clientWidth)).toBeTruthy()
      }
      await p.locator('#panel a[href="./pilot.html"]').click()
      await expect(p.locator('#context')).toContainText('Fictional')
      await expect(p.locator('#protected')).toHaveText('$4.00')
      await expect(p.locator('#title')).toContainText('creator')
      await expect(p.locator('#impact td')).toHaveText(['1 · $2.00', '0 · $0.00', '1 · $2.00', '0 · $0.00'])
      await expect(p.locator('#minutes0')).toHaveValue('')
      await expect(p.locator('#budget')).toContainText('Fill in costs')
      await p.locator('#assumptions').click()
      await expect(p.locator('#budget')).toContainText('Illustrative costs')
      await expect(p.locator('#budget')).toContainText('Use the local check')
      const amounts = (label: string) => p.locator('.cost-row').filter({ hasText: label }).locator('b')
      await expect(amounts('Enforcement break-even')).toHaveText(['$1.02', '$1.02'])
      const balances = amounts('Enforcement balance')
      await expect(balances).toHaveText([/-\$1\.02.*Gap/, /-\$1\.02.*Gap/])
      await p.locator('#enforcement0').fill('1.03')
      await p.locator('#enforcement1').fill('1.02')
      await expect(balances).toHaveText([/\$0\.01.*Headroom/, /\$0\.00.*Break-even/])
      await expect(p.locator('#budget')).toContainText('Use the local check')
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await p.locator('[data-mode=partial]').click()
      await expect(p.locator('#protected')).toHaveText('$14.00')
      await expect(p.locator('#budget')).toContainText('Adjust by item at the shop')
      await expect(p.locator('#scores tr').first()).toContainText('10 / 12')
      await p.locator('[data-mode=same]').click()
      await expect(p.locator('#budget')).toContainText('Keep the current process')
      await expect(p.locator('#assumptions')).toBeHidden()
      await expect(p.locator('#budget')).not.toContainText('$')
      await p.locator('[data-mode=late]').click()
      await expect(p.locator('#finding')).toContainText('$2.00')
      await expect(p.locator('#impact td')).toHaveText(['1 · $2.00', '0 · $0.00', '0 · $0.00', '1 · $2.00'])
      await expect(p.locator('#budget')).toContainText('Stop')
      await p.locator('summary').first().click()
      await p.evaluate(() => document.fonts.ready)
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    },
  )
}
test('Private evidence needs both cycles and explicit budgets, exports only aggregates', async ({
  page: p,
}) => {
  await p.goto('/pilot.html', { waitUntil: 'networkidle' })
  await expect(p.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
    'content',
    /connect-src 'none'/,
  )
  const requests: string[] = []
  p.on('request', (r) => requests.push(r.url()))
  await p.context().setOffline(true)
  const choose = async (rows: string[]) =>
    p.locator('#input').setInputFiles({
      name: 'fake.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from([header, ...rows].join('\n')),
    })
  const a = '1,HIDDEN,xyz,5.00,12,8,,0,5',
    b = '2,ALIAS,abc,4,12,8,,0,4'
  await p.locator('#upload').click()
  await choose([a, b, '1,HIDDEN,paid,4.92,12,5,7,0.07,0'])
  await expect(p.locator('#protected')).toHaveText('$9.00')
  await expect(p.locator('#save')).toBeDisabled()
  for (const f of await p.locator('#inputs input').all()) await f.fill('0')
  await expect(p.locator('#budget')).toContainText('absorb')
  for (const n of [0, 1]) {
    await p.locator('#minutes' + n).fill('30')
    await p.locator('#hourly' + n).fill('30')
    await p.locator('#enforcement' + n).fill('2')
  }
  await expect(p.locator('#budget')).toContainText('Test with a budget owner')
  await p.locator('#network1').fill('0.05')
  const budget = await downloadTotals(p, 'hemline-cycles.csv')
  expect(budget[0]).toMatchObject({
    scheduled_short_cents: '500',
    scheduled_excess_cents: '7',
    shop_short_cents: '500',
    shop_excess_cents: '0',
    joint_short_cents: '0',
    joint_excess_cents: '0',
    extra_fixes: '1',
    new_mistakes: '0',
    restored_cents: '500',
    incorrectly_restored_cents: '0',
    cost_source: 'estimate',
    enforcement_break_even_cents: '0',
    enforcement_surplus_cents: '200',
    outcome: 'trial',
  })
  expect(budget[1]).toMatchObject({ enforcement_break_even_cents: '5', enforcement_surplus_cents: '195' })
  await p.locator('#annual1').fill('101')
  await expect(p.locator('#save')).toBeDisabled()
  await choose([
    a,
    b,
    '1,HIDDEN,late,29.99,12,8,12,7.25,0',
    '2,ALIAS,over,1.25,12,,,0,0',
    '2,ALIAS,under,0.39,12,1,5,0.39,0.39',
  ])
  await expect(p.locator('#protected')).toHaveText('$9.00')
  await expect(p.locator('#impact td')).toHaveText(['1 · $5.00', '1 · $29.99', '1 · $4.00', '0 · $0.00'])
  await expect(p.locator('#inputs')).toBeHidden()
  const eligibility = await downloadTotals(p, 'hemline-eligibility.csv')
  expect(eligibility[0]).toMatchObject({
    scheduled_short_cents: '500',
    scheduled_excess_cents: '725',
    shop_short_cents: '500',
    shop_excess_cents: '0',
    joint_short_cents: '0',
    joint_excess_cents: '2999',
    extra_fixes: '1',
    new_mistakes: '1',
    restored_cents: '500',
    incorrectly_restored_cents: '2999',
    outcome: 'stop',
  })
  expect(eligibility[1]).toMatchObject({
    shop_short_cents: '439',
    shop_excess_cents: '125',
    joint_short_cents: '39',
    joint_excess_cents: '125',
  })
  expect(eligibility[0]).not.toHaveProperty('enforcement_break_even_cents')
  await choose([a])
  await expect(p.locator('#alert')).toContainText('two closed')
  await expect(p.locator('#results')).toBeHidden()
  await expect(p.locator('#scores')).toBeEmpty()
  await expect(p.locator('#impact')).toBeEmpty()
  await p.locator('#clear').click()
  expect(requests).toEqual([])
})
