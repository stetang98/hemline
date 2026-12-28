import { test, expect, type Page } from '@playwright/test'
import snapshot from '../evidence/example.json' with { type: 'json' }

for (const width of [320, 390, 1024, 1440]) {
  test('editable terms and stored proof at ' + width, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/')
    await page.evaluate(() => document.fonts.ready)
    await expect(page.getByText('Pay 120.00 XLM')).toBeVisible()
    await page.getByText('Edit terms').click()
    await page.locator('input[name=price0]').fill('12.01')
    await page.getByText('Update checkout').click()
    await expect(page.getByText('Pay 60.01 XLM')).toBeVisible()
    await expect(page.locator('.share').nth(1)).toContainText('1.8015')
    await page.getByText('View a completed order').click()
    await expect(page.locator('.share').nth(3)).toContainText('4.80')
    await expect(page.locator('.share').nth(1)).toContainText('72.00')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.getByText('Inspect receipt').click()
    await expect(page.locator('.event a')).toHaveCount(3)
    await expect(page.locator('.event a').last()).toHaveAttribute(
      'href',
      new RegExp(snapshot.actions[1].hash + '$'),
    )
    await page.keyboard.press('Escape')
    await page.getByText('New checkout').click()
    await page.getByText('How it works').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.locator('nav').getByText('Receipts').click()
    await page.locator('.record').first().click()
    await expect(page.locator('.eyebrow')).toContainText('Recorded testnet example')
    expect(errors).toEqual([])
  })
}
test('a faucet failure leaves the recorded demonstration usable', async ({ page }) => {
  await page.route('https://friendbot.stellar.org/**', (route) => route.abort())
  await page.goto('/')
  await page.getByText('Pay 120.00 XLM').click()
  await expect(page.locator('.warning')).toContainText('Friendbot')
  await page.getByText('View a completed order').click()
  await expect(page.getByText('Inspect receipt')).toBeEnabled()
})

async function confirmed(page: Page) {
  await page.locator('.busy').waitFor({ state: 'hidden', timeout: 80000 })
  expect(await page.locator('.warning').allTextContents()).toEqual([])
}
test('live Testnet • a stranger settles the cap, then the merchant refunds the tote', async ({
  browser,
  page,
}) => {
  test.skip(!process.env.LIVE_TESTNET, 'Optional. Requires public RPC and two Testnet Friendbot requests.')
  await page.goto('/')
  await page.getByText('Pay 120.00 XLM').click()
  await confirmed(page)
  const shared = page.url()
  console.log('Public order link', shared)
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } })
  try {
    await guest.goto(shared)
    await confirmed(guest)
    await expect(guest.locator('[data-do=refund]')).toHaveCount(0)
    const release = guest.getByRole('button', { name: 'Release Studio Cap' })
    await release.waitFor({ timeout: 35000 })
    // Exercise the actual clock boundary. The client waits for ledger close if needed.
    await release.click()
    await confirmed(guest)
    await expect(guest.locator('.share').first()).toContainText('72.00')
    await expect(guest.locator('.share').last()).toContainText('4.80')
    await page.getByText('Check Stellar').click()
    await confirmed(page)
    await expect(page.locator('.item').last()).toContainText('Paid out')
    await page.getByRole('button', { name: 'Refund Market Tote' }).click()
    await confirmed(page)
    await page.getByText('Inspect receipt').click()
    await expect(page.locator('.event a')).toHaveCount(3)
    await guest.getByText('Check Stellar').click()
    await confirmed(guest)
    await expect(guest.locator('.share').first()).toContainText('0.00')
    await expect(guest.locator('.share').nth(1)).toContainText('72.00')
    await guest.getByText('Inspect receipt').click()
    await expect(guest.locator('.event a')).toHaveCount(3)
    await guest.getByRole('button', { name: 'Verify transfers' }).click()
    await expect(guest.locator('.audit-result')).toHaveText('4 transfers verified', { timeout: 45000 })
    console.log(
      'Public transaction links',
      await guest.locator('.event a').evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href)),
    )
  } finally {
    await guest.close()
  }
})
