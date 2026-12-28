import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
const shop = 'order,line,fee_usd,window_days,claim_day\n'
const desk = 'order,line,receipt_day\n'
const set = (p: Page, id: string, content: string) =>
  p.locator('#' + id).setInputFiles({ name: 'LOCAL.csv', mimeType: 'text/csv', buffer: Buffer.from(content) })
for (const width of [320, 390, 768, 1440]) {
  test('Rehearsal separates a missed receipt from a late one at ' + width, async ({ page: p }) => {
    await p.setViewportSize({ width, height: 840 })
    await p.goto('/mandate.html')
    await p.getByRole('link', { name: 'Payout check', exact: true }).click()
    await expect(p.locator('#payout')).toHaveText('$2.00')
    await expect(p.locator('#matched')).toHaveText('$7.00')
    await expect(p.locator('#proof')).toBeVisible()
    await p.locator('#filter').click()
    await expect(p.locator('#unitrows tr')).toHaveCount(1)
    await expect(p.locator('.storeOnly')).toHaveText('Claim only')
    await p.locator('[data-case="agree"]').click()
    await expect(p.locator('#proof')).toBeHidden()
    await expect(p.locator('#exceptions')).toHaveText('$0.00')
    await p.locator('[data-case="late"]').click()
    await expect(p.locator('.late')).toHaveText('Late')
    await expect(p.locator('#advice')).toContainText('at or after cutoff')
    await p.locator('#scheduled').fill('0')
    await p.locator('#costs').fill('1.50')
    await expect(p.locator('#delta')).toContainText('$3.50 higher')
    await p.locator('#scheduled').fill('9.01')
    await expect(p.locator('#delta')).toContainText('within the original')
    await p.locator('#choose').click()
    await expect(p.locator('#results')).toBeHidden()
    await p.evaluate(() => document.fonts.ready)
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  })
}
test('Private batch compares whole windows without a network request, silently dropping no units', async ({
  page: p,
}) => {
  const requests: string[] = []
  const response = await p.goto('/match.html', { waitUntil: 'networkidle' })
  expect(response?.ok()).toBeTruthy()
  await expect(p.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
    'content',
    /connect-src 'none'/,
  )
  p.on('request', (r) => requests.push(r.url()))
  await p.locator('#choose').click()
  await set(p, 'shop', shop + 'ANON4,K,3.25,5,1\nANON4,M,3,5,2\nANON4,N,9,5,\nANON4,Y,0.03,3,\n')
  await set(p, 'desk', desk + 'ANON4,M,\nANON4,K,4\nANON4,N,3')
  await expect(p.locator('#alert')).toContainText('Missing desk row')
  await expect(p.locator('#results')).toBeHidden()
  await set(p, 'desk', desk + 'ANON4,M,\nANON4,K,4\nANON4,N,3\nANON4,Y,')
  await expect(p.locator('#heading')).toHaveText('Your local comparison')
  await expect(p.locator('#proof')).toBeHidden()
  await expect(p.locator('#scheduled')).toHaveValue('')
  await expect(p.locator('#payout')).toHaveText('$12.03')
  await expect(p.locator('#exceptions')).toHaveText('$12.00')
  await p.locator('#costs').fill('1.00')
  await p.locator('#scheduled').fill('15.28')
  await expect(p.locator('#delta')).toContainText('$2.25 lower')
  const d = p.waitForEvent('download')
  await p.locator('#save').click()
  const contents = await readFile(await (await d).path(), 'utf8')
  expect(contents).toContain('"Imported","1","4","1","1528","325","300","900","0","3","1203"')
  expect(contents).not.toContain('ANON4')
  await set(p, 'desk', desk + 'ANON4,M,0\nANON4,M,3')
  await expect(p.locator('#alert')).not.toContainText('ANON4')
  await expect(p.locator('#results')).toBeHidden()
  await expect(p.locator('#unitrows')).toBeEmpty()
  await expect(p.locator('#payout')).toBeEmpty()
  await p.locator('#clear').click()
  await expect(p.locator('#shop')).toHaveValue('')
  await expect(p.locator('#desk')).toHaveValue('')
  expect(requests).toEqual([])
  expect(await p.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
})
test('10,000 opaque rows can be reconciled and cleared in one tab', async ({ page: p }) => {
  await p.goto('/match.html')
  await p.locator('#choose').click()
  const lines = Array.from({ length: 10000 }, (_, i) => 'Q' + i + ',F')
  await set(p, 'shop', shop + lines.map((l) => l + ',100000.00,30,1').join('\n'))
  await set(
    p,
    'desk',
    desk +
      lines
        .reverse()
        .map((l) => l + ',')
        .join('\n'),
  )
  await expect(p.locator('#payout')).toHaveText('$1,000,000,000.00')
  await p.locator('#next').click()
  await expect(p.locator('#unitrows tr').first()).toContainText('Q8')
  await p.locator('#clear').click()
  await expect(p.locator('#results')).toBeHidden()
})

test('Opposite line changes never disappear into an identical total', async ({ page: p }) => {
  await p.goto('/match.html')
  await p.getByRole('button', { name: 'Same total, different fees' }).click()
  await expect(p.locator('#delta')).toContainText('Batch totals agree')
  await expect(p.locator('#advice')).toContainText('2 fees change')
  await expect(p.locator('#scheduled')).toHaveValue('5.00')
  await expect(p.locator('#scheduled')).not.toBeEditable()
  await p.locator('#filter').click()
  await expect(p.locator('.shift')).toHaveText(['−$5.00', '+$5.00'])
  const d = p.waitForEvent('download')
  await p.locator('#save').click()
  const output = await readFile(await (await d).path(), 'utf8')
  expect(output).toContain('"500","2","500","500"')
  await p.locator('[data-case="agree"]').click()
  await expect(p.locator('#scheduled')).toBeEditable()
  await expect(p.locator('.shift')).toHaveCount(0)
})
