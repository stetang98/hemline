import { test, expect } from '@playwright/test'
for (const width of [320, 390, 1024, 1440]) {
  test('Every replay step survives sharing at ' + width + ' px', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.setViewportSize({ width, height: 844 })
    await page.route('https://**', (r) => r.abort())
    await page.goto('/desk.html')
    await expect(page.locator('.movie')).toBeInViewport()
    await expect(page.locator('.compare-hold')).toContainText('12.00 USDC now. 270s until cutoff.')
    await page.locator('[data-index="3"]').click()
    await expect(page.locator('.compare-hold')).toContainText('4.80 USDC now. 255s until cutoff.')
    await page.locator('[data-cmd=show-six]').click()
    for (const [i, expected] of [
      ['0.00', '0.00', '0.00', '0.00'],
      ['9.00', '0.00', '0.00', '0.00'],
      ['2.00', '0.00', '0.00', '7.00'],
      ['0.00', '0.00', '2.00', '7.00'],
    ].entries()) {
      await page.locator('[data-index="' + i + '"]').click()
      await page.locator('[data-cmd=copy]').click()
      await expect(page.locator('#notice')).toContainText('Public link copied')
      const link = await page.evaluate(() => navigator.clipboard.readText())
      expect(link).toContain('12878207400727151889&step=' + i)
      await page.goto(link)
      await expect(page.locator('.leg b')).toHaveText(expected)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await expect(page.locator('[data-outcome=Voided]')).toHaveCount(5)
    await page.locator('[data-cmd=detail]').click()
    await page.locator('[data-cmd=archive]').click()
    await expect(page.locator('#archive')).toContainText('8 signed calls · 7 recorded transfers')
    await page.locator('[data-cmd=closure]').click()
    await expect(page.locator('#closed-check')).toContainText('Result unavailable')
    await expect(page.locator('.verified-closure')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.locator('[data-cmd=show-reserve]').click()
    await expect(page.locator('.leg b')).toHaveText(['0.00', '0.00', '4.80', '10.80'])
    await page.locator('[data-cmd=detail]').click()
    await page.locator('[data-cmd=archive]').click()
    await expect(page.locator('#archive')).toContainText('4 signed calls · 3 recorded transfers')
  })
}
