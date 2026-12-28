import { test, expect } from '@playwright/test'
for (const width of [320, 390, 768, 1440]) {
  test('Item-bound receipt stays usable without RPC at ' + width, async ({ page: p }) => {
    await p.setViewportSize({ width, height: 844 })
    await p.route('https://**', (r) => r.abort())
    await p.goto('/creator.html')
    await expect(p.locator('#live')).toBeInViewport()
    await expect(p.locator('.cash')).toHaveText('2.00')
    await p.locator('#list').click()
    for (const [i, result] of ['Matches', 'Mismatch'].entries()) {
      const href = await p.locator('#body a[download]').nth(i).getAttribute('href')
      const buffer = Buffer.from(decodeURIComponent(href!.slice(href!.indexOf(',') + 1)))
      await p
        .locator('#compare')
        .setInputFiles({ name: 'example.json', mimeType: 'application/json', buffer })
      await expect(p.locator('#fileResult')).toContainText(result)
    }
    await p.keyboard.press('Escape')
    await p.locator('#swap').click()
    await p.locator('#simulate').click()
    await expect(p.locator('#sim')).toContainText('No rejection verified', { timeout: 25000 })
    await expect(p.locator('.result')).toHaveCount(0)
    await p.keyboard.press('Escape')
    await p.locator('#live').click()
    await expect(p.locator('#result')).toContainText('unavailable', { timeout: 25000 })
    await p.locator('#other').click()
    await expect(p.locator('#result')).toContainText('Local only · 5 signed calls')
    await p.keyboard.press('Escape')
    for (const [i, s] of ['0.00', '9.00', '9.00', '2.00', '2.00'].entries()) {
      await p.locator('[data-i="' + i + '"]').click()
      await expect(p.locator('.cash')).toHaveText(s)
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await p.goto('/sign.html?role=creator')
    await expect(p.locator('[data-do=setup-creator]')).toBeVisible()
  })
}
test('Advance fees are context only, no default benefit or data transfer', async ({ page: p }) => {
  await p.setViewportSize({ width: 320, height: 844 })
  await p.goto('/pilot.html#advance', { waitUntil: 'networkidle' })
  const calls: string[] = []
  p.on('request', (r) => calls.push(r.url()))
  await expect(p.locator('#cashResult')).toContainText('No savings assumed')
  await p.locator('#cashExample').click()
  await expect(p.locator('#cashResult')).toContainText('After added costs -$1.00')
  await expect(p.locator('#cashResult')).toContainText('No repeat cost advantage')
  await p.locator('#cash12').fill('0')
  await expect(p.locator('#cashResult')).toContainText('After added costs -$2.00')
  await p.locator('#cash11').fill('35.5')
  await expect(p.locator('#cashResult')).toHaveText('Use whole days.')
  await p.locator('#cash11').fill('8')
  await expect(p.locator('#cashResult')).toContainText('listed fee $1.50')
  await p.locator('#cashReset').click()
  await expect(p.locator('#cash11')).toHaveValue('')
  await expect(p.locator('#cashResult')).not.toContainText('$')
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  expect(calls).toEqual([])
})
