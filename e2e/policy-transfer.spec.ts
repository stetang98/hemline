import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
const cmd = (page: Page, name: string) => page.locator('[data-cmd="' + name + '"]').first()
test('From an 11-day planner floor to an exact or compressed unsigned draft', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().startsWith('https://')) requests.push(r.url())
  })
  await page.goto('/store.html')
  await page.locator('#cover').click()
  await expect(page.locator('#terms-preview')).toContainText('30d / 11d')
  await page.locator('#open-plan').click()
  await expect(page.locator('.review-lines')).toContainText('950,400 seconds')
  await cmd(page, 'fees').click()
  await expect(cmd(page, 'fund-fees')).toContainText('15.60')
  await cmd(page, 'fast').click()
  await expect(page.locator('.review-lines')).toContainText('44 seconds')
  await cmd(page, 'exact').click()
  await cmd(page, 'full').click()
  await cmd(page, 'draft-plan').click()
  await expect(page.locator('[name=window1]')).toHaveValue('950400')
  await expect(page.locator('[name=window0]')).toHaveValue('2592000')
  await expect(page.locator('[name=gross0]')).toHaveValue('72.00')
  expect(requests).toEqual([])
})
test('Imported CSV stays private and only economic terms enter the draft', async ({ page }) => {
  const seen: string[] = []
  page.on('request', (r) => {
    seen.push(r.url())
  })
  await page.goto('/store.html')
  const csv =
    'order,line,price,creator_bps,window_days,refund_day\nACME137,SKU91,20.00,1250,30,\nACME137,SKU92,60.00,1000,7,10'
  await page
    .locator('#file')
    .setInputFiles({ name: 'sensitive.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.locator('#source')).toContainText('Local CSV')
  await page.locator('#cover').click()
  await expect(page.locator('#open-plan')).toBeHidden()
  const dl = page.waitForEvent('download')
  await page.locator('#download-plan').click()
  const data = await readFile(await (await dl).path(), 'utf8')
  expect(JSON.parse(data)).toEqual({
    version: 'hemline-policy-v1',
    lines: [
      { cents: 2000, bps: 1250, days: 30 },
      { cents: 6000, bps: 1000, days: 11 },
    ],
  })
  await page.goto('/desk.html')
  await cmd(page, 'new').click()
  const pick = async (raw: string) => {
    const promise = page.waitForEvent('filechooser')
    await cmd(page, 'load-plan').click()
    await (
      await promise
    ).setFiles({ name: 'policy.json', mimeType: 'application/json', buffer: Buffer.from(raw) })
  }
  await pick('{"unexpected":true}')
  await expect(page.locator('#feedback')).not.toBeEmpty()
  await pick(data)
  await cmd(page, 'draft-plan').click()
  await expect(page.locator('[name=rate0]')).toHaveValue('12.5')
  await expect(page.locator('[name=window1]')).toHaveValue('950400')
  expect(await page.locator('#compose').evaluate((node) => (node as HTMLFormElement).checkValidity())).toBe(
    true,
  )
  expect(seen.join(' ')).not.toMatch(/ACME137|SKU91|SKU92|sensitive|https:\/\//)
})
test('Live reserve uses the same signer to quote and fund and only the store can void a fee', async ({
  page,
  browser,
}) => {
  test.skip(process.env.LIVE_RESERVE !== '1', 'Uses disposable Testnet funds to reserve creator fees.')
  test.setTimeout(250000)
  async function wait(p: Page, selector: string) {
    await p
      .locator(selector + ',.warning,#feedback:not(:empty)')
      .first()
      .waitFor({ timeout: 105000 })
    expect(await p.locator('.warning,#feedback:not(:empty)').allTextContents()).toEqual([])
  }
  await page.goto('/store.html')
  await page.locator('#cover').click()
  await page.locator('#open-plan').click()
  await cmd(page, 'fees').click()
  await cmd(page, 'fast').click()
  await cmd(page, 'fund-fees').click()
  await wait(page, '[data-cmd=refund-0]:enabled')
  console.log('Public reserve', page.url())
  await expect(page.locator('.leg b')).toHaveText(['15.60', '0.00', '0.00', '0.00'])
  const other = await browser.newPage()
  try {
    await other.goto(page.url())
    await wait(other, '[data-cmd=release-1]:enabled')
    await expect(other.locator('[data-cmd^=refund]')).toHaveCount(0)
    await cmd(other, 'release-1').click()
    await cmd(other, 'confirm-release-1').click()
    await wait(other, '[data-cmd=sync]:enabled')
    await expect(other.locator('.leg b')).toHaveText(['10.80', '0.00', '4.80', '0.00'])
    await cmd(page, 'sync').click()
    await wait(page, '[data-cmd=refund-0]:enabled')
    await cmd(page, 'refund-0').click()
    await cmd(page, 'confirm-refund-0').click()
    await wait(page, '[data-cmd=sync]:enabled')
    await expect(page.locator('.leg b')).toHaveText(['0.00', '0.00', '4.80', '10.80'])
    await cmd(page, 'verify').click()
    await wait(page, '.verified')
    await expect(page.locator('.verified')).toContainText('4 calls · 3 transfers verified')
  } finally {
    await other.close()
  }
})
