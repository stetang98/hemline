import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { header } from '../src/cycle'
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
      await expect(p.locator('#minutes0')).toHaveValue('')
      await expect(p.locator('#budget')).toContainText('Fill in costs')
      await p.locator('#assumptions').click()
      await expect(p.locator('#budget')).toContainText('Use the local check')
      await expect(p.locator('#budget')).toContainText('-$1.02')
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
  const choose = async (rows: string[]) =>
    p.locator('#input').setInputFiles({
      name: 'fake.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from([header, ...rows].join('\n')),
    })
  const a = '1,HIDDEN,xyz,5.00,12,8,,0,5',
    b = '2,ALIAS,abc,4,12,8,,0,4'
  await p.locator('#upload').click()
  await choose([a, b])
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
  const d = p.waitForEvent('download')
  await p.locator('#save').click()
  const data = await readFile(await (await d).path(), 'utf8')
  expect(data).toContain('trial')
  expect(data).not.toMatch(/ALIAS|HIDDEN|xyz|abc/)
  await p.locator('#annual1').fill('101')
  await expect(p.locator('#save')).toBeDisabled()
  await choose([a])
  await expect(p.locator('#alert')).toContainText('two closed')
  await expect(p.locator('#results')).toBeHidden()
  await expect(p.locator('#scores')).toBeEmpty()
  await p.locator('#clear').click()
  expect(requests).toEqual([])
})
