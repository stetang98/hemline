import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('Fee import previews only local data, flags duplicate rows and recovers on mobile', async ({ page }) => {
  const network: string[] = []
  page.on('request', (r) => network.push(r.url() + ' ' + r.postData()))
  await page.route('https://**', (r) => r.abort())
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/desk.html?case=six')
  await page.locator('[data-cmd=batch]').click()
  const load = (data: string) =>
    page
      .locator('#batch-file')
      .setInputFiles({ name: 'anonymous.csv', mimeType: 'text/csv', buffer: Buffer.from(data) })
  const action = page.locator('[data-cmd=batch-submit]')
  await expect(action).toHaveText('Sign and reserve 9.00 test USDC')
  const header = 'line_ref,fee_usdc,seconds\n'
  await load(header + 'LocalOnly,1,45\nLocalOnly,2,20')
  await expect(page.locator('#feedback')).toContainText('Duplicate')
  await expect(action).toBeDisabled()
  await load(header + 'LocalOnly,2.13,70')
  await expect(action).toHaveText('Sign and reserve 2.13 test USDC')
  await expect(action).toBeEnabled()
  expect(await page.locator('#sheet').evaluate((n) => n.scrollWidth - n.clientWidth)).toBe(0)
  expect(network.join(' ')).not.toMatch(/LocalOnly|anonymous.csv|https:\/\//)
})

test('Store imports five returns and a separate visitor releases the surviving sixth fee', async ({
  page,
  browser,
}) => {
  test.skip(process.env.LIVE_BATCH !== '1', 'Requires free Testnet assets.')
  test.setTimeout(320000)
  const click = (cmd: string) =>
    page
      .locator('[data-cmd="' + cmd + '"]')
      .first()
      .click()
  const traffic: string[] = []
  page.on('request', (r) => traffic.push(r.url() + ' ' + r.postData()))
  const wait = async (target: string) => {
    await page
      .locator(target + ',.warning,#feedback:not(:empty)')
      .first()
      .waitFor({ timeout: 140000 })
    expect(await page.locator('.warning,#feedback:not(:empty)').allTextContents()).toEqual([])
  }
  await page.goto('/desk.html?case=six')
  await click('batch')
  await click('batch-submit')
  await wait('[data-cmd=returns]:enabled')
  console.log('Fresh six fees', page.url())
  await expect(page.locator('.leg b')).toHaveText(['9.00', '0.00', '0.00', '0.00'])
  await click('returns')
  const download = page.waitForEvent('download')
  await click('return-template')
  const data = await readFile(await (await download).path(), 'utf8')
  const lines = data.trim().split('\n')
  expect(lines.length).toBeGreaterThanOrEqual(6)
  const load = (rows: string[]) =>
    page
      .locator('#batch-file')
      .setInputFiles({ name: 'returns.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n')) })
  await click('five-returns')
  await expect(page.locator('[data-cmd=batch-submit]')).toHaveText('Confirm 5 voids · 7.00 USDC')
  await load([lines[0], lines[1], lines[1]])
  await expect(page.locator('#feedback')).toContainText('Duplicate')
  await expect(page.locator('[data-cmd=batch-submit]')).toBeDisabled()
  await load([lines[0], ...lines.slice(1, 6).reverse()])
  await expect(page.locator('[data-cmd=batch-submit]')).toHaveText('Confirm 5 voids · 7.00 USDC')
  await click('batch-submit')
  await wait('[data-cmd=sync]:enabled')
  await expect(page.locator('.leg b')).toHaveText(['2.00', '0.00', '0.00', '7.00'])
  const other = await browser.newPage()
  try {
    await other.goto(page.url())
    await other.locator('[data-cmd=release-5]:enabled').waitFor({ timeout: 60000 })
    await expect(other.locator('[data-cmd=returns]')).toHaveCount(0)
    await other.locator('[data-cmd=release-5]').click()
    await other.locator('[data-cmd=confirm-release-5]').click()
    await expect(other.locator('.leg b')).toHaveText(['0.00', '0.00', '2.00', '7.00'], { timeout: 70000 })
    await click('sync')
    await wait('[data-cmd=verify]:enabled')
    await click('verify')
    await wait('.verified')
    await expect(page.locator('.verified')).toContainText('8 calls · 7 transfers verified')
    expect(traffic.join(' ')).not.toMatch(/K7N2,1\.00|line_ref|returns\.csv/)
  } finally {
    await other.close()
  }
})
