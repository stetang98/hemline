import { test, expect, type Page } from '@playwright/test'
import usdc from '../evidence/usdc-order.json' with { type: 'json' }
import xlm from '../evidence/xlm-order.json' with { type: 'json' }
const cmd = (p: Page, action: string) => p.locator('[data-cmd="' + action + '"]').first()
const balances = (p: Page) => p.locator('.leg b')
const block = (p: Page) => p.route('https://**', (r) => r.abort())
for (const width of [320, 390, 1024, 1440]) {
  test('Replay, quote validation and wallet choice at ' + width + 'px', async ({ page }) => {
    await block(page)
    await page.setViewportSize({ width, height: 667 })
    await page.goto('/desk.html')
    await expect(balances(page)).toHaveText(['7.20', '4.32', '0.48', '0.00'])
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    for (const [i, v] of [
      ['0.00', '0.00', '0.00', '0.00'],
      ['12.00', '0.00', '0.00', '0.00'],
      ['7.20', '4.32', '0.48', '0.00'],
      ['0.00', '4.32', '0.48', '7.20'],
    ].entries()) {
      await page.locator('[data-index="' + i + '"]').click()
      await expect(balances(page)).toHaveText(v)
    }
    await cmd(page, 'asset').click()
    await expect(page).toHaveURL(new RegExp(xlm.id + '&step=3$'))
    await page.reload()
    await expect(balances(page)).toHaveText(['0.00', '4.32', '0.48', '7.20'])
    await cmd(page, 'terms').click()
    await page.locator('summary').click()
    await expect(page.locator('.identities')).toContainText(xlm.quote.terms[1].creator)
    await page.keyboard.press('Escape')
    await cmd(page, 'wallet').click()
    await expect(cmd(page, 'connect')).toHaveText('Connect Varial')
    await page.keyboard.press('Escape')
    await cmd(page, 'asset').click()
    await cmd(page, 'new').click()
    await page.locator('[name=window0]').selectOption({ label: '90 days' })
    await page.locator('[name=gross0]').fill('119')
    await page.locator('#compose [type=submit]').click()
    await expect(page.locator('#feedback')).toContainText('up to 120 USDC')
    await expect(page.locator('#feedback')).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  })
}
test('A broken shared order never substitutes another order or offers a payment', async ({ page }) => {
  await block(page)
  await page.setViewportSize({ width: 390, height: 700 })
  for (const q of [
    'asset=XLM&id=abc',
    'asset=XLM&id=42',
    'asset=XLM&id=' + xlm.id + '&live=1',
    'asset=USDC&id=' + usdc.id,
  ]) {
    await page.goto('/desk.html?' + q)
    await expect(page.getByText('Order unavailable')).toBeInViewport()
    await expect(page.locator('.settlement,[data-cmd=pay]')).toHaveCount(0)
    await cmd(page, 'retry-link').click()
    await expect(page.getByText('Order unavailable')).toBeVisible()
    await cmd(page, 'sample-USDC').click()
    await expect(page).toHaveURL(new RegExp(usdc.id + '&step=2$'))
    await expect(balances(page)).toHaveText(['7.20', '4.32', '0.48', '0.00'])
  }
})
test('No positive live verification status when RPC is down', async ({ page }) => {
  await block(page)
  await page.goto('/desk.html')
  await cmd(page, 'verify').click()
  await expect(page.locator('#verified')).toContainText('History unverified')
  await expect(page.locator('.verified')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.locator('[data-index="3"]').click()
  await expect(balances(page).last()).toHaveText('7.20')
})
test('Both stored orders can be cross-checked without a live connection to Stellar', async ({ page }) => {
  await block(page)
  await page.goto('/desk.html')
  for (const currency of ['USDC', 'XLM']) {
    if (currency === 'XLM') await cmd(page, 'asset').click()
    await cmd(page, 'detail').click()
    await cmd(page, 'archive').click()
    await expect(page.locator('#archive')).toContainText(
      '4 signed calls · 4 recorded transfers · local check only',
    )
    await expect(page.locator('.verified')).toHaveCount(0)
    await page.keyboard.press('Escape')
  }
})
test('Holdout tradeoff and gross capital change with the selected deadlines', async ({ page }) => {
  await block(page)
  await page.goto('/store.html#holdout')
  for (const [i, n] of [59, 47, 14].entries()) {
    await page.locator('#horizons button').nth(i).click()
    await expect(page.locator('.study-stats')).toContainText(n + ' of 162')
    await expect(page.locator('.study-stats')).toContainText('40,384')
  }
  await expect(page.locator('#explanation')).toContainText('4,850')
  await page.locator('#cover').click()
  await expect(page.locator('#explanation')).toContainText('5,402')
  await expect(page.locator('#late')).toHaveText('$0.00')
})
test('Original native transfer files stay independently readable', async ({ page }) => {
  await block(page)
  for (const id of ['4206040964359205599', '4117711649475388097', '13806859094509159234']) {
    await page.goto('/?order=' + id + '&step=1')
    await page
      .getByRole('button', { name: /Inspect (final )?receipt/ })
      .first()
      .click()
    await page.locator('[data-do=archive]').click()
    await expect(page.locator('#archive')).toContainText('Local files agree · 4 transfers')
  }
})
test('One public USDC quote across isolated store, buyer and visitor sessions', async ({ browser, page }) => {
  test.skip(
    process.env.LIVE_OFFERS !== '1',
    'Uses free Testnet funds, trustlines and a Testnet path payment.',
  )
  test.setTimeout(300_000)
  const buyer = await browser.newPage(),
    visitor = await browser.newPage()
  const ready = async (p: Page, selector: string) => {
    await p
      .locator(selector + ',.warning,#feedback:not(:empty)')
      .first()
      .waitFor({ timeout: 95000 })
    expect(await p.locator('.warning,#feedback:not(:empty)').allTextContents()).toEqual([])
  }
  try {
    await page.goto('/desk.html')
    await cmd(page, 'new').click()
    await page.locator('#compose [type=submit]').click()
    await ready(page, '[data-cmd=pay]')
    const link = page.url()
    expect(link).toMatch(/asset=USDC&id=\d+&live=1$/)
    await buyer.goto(link)
    await ready(buyer, '[data-cmd=pay]')
    await cmd(buyer, 'pay').click()
    await cmd(buyer, 'demo-pay').click()
    await ready(buyer, '[data-cmd=sync]:enabled')
    await expect(buyer.locator('[data-cmd^=refund]')).toHaveCount(0)
    await visitor.goto(link)
    await ready(visitor, '[data-cmd=release-1]')
    await expect(visitor.locator('[data-cmd^=refund]')).toHaveCount(0)
    await cmd(visitor, 'release-1').click()
    await cmd(visitor, 'confirm-release-1').click()
    await ready(visitor, '[data-cmd=sync]:enabled')
    await expect(balances(visitor)).toHaveText(['7.20', '4.32', '0.48', '0.00'])
    await cmd(page, 'sync').click()
    await ready(page, '[data-cmd=refund-0]:enabled')
    await cmd(page, 'refund-0').click()
    await cmd(page, 'confirm-refund-0').click()
    await ready(page, '[data-cmd=sync]:enabled')
    await expect(balances(page)).toHaveText(['0.00', '4.32', '0.48', '7.20'])
    await cmd(page, 'verify').click()
    await ready(page, '.verified')
    await expect(page.locator('.verified')).toContainText('4 calls · 4 transfers verified')
    await visitor.reload()
    await expect(balances(visitor)).toHaveText(['0.00', '4.32', '0.48', '7.20'], { timeout: 30000 })
  } finally {
    await Promise.all([buyer.close(), visitor.close()])
  }
})
