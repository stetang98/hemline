import { test, expect, type Page } from '@playwright/test'
import snapshot from '../evidence/cap-first.json' with { type: 'json' }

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
    await page.getByText('Replay a Testnet payout').click()
    await expect(page.locator('.intro')).toContainText('270 seconds')
    await page.getByRole('button', { name: /Refunded/ }).click()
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
  await page.getByText('Replay a Testnet payout').click()
  await expect(page.getByText('Inspect final receipt')).toBeEnabled()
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
  await page.getByRole('button', { name: /Verify contract/ }).click()
  await page.getByText('Verify deployed code').click()
  await expect(page.locator('#code-check')).toContainText('Deployed code matches', { timeout: 35000 })
  await page.keyboard.press('Escape')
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

test('A bundled replay stays usable without waiting for RPC. The QR follows the chosen ledger.', async ({
  page,
}) => {
  const requests: string[] = []
  await page.route('https://soroban-testnet.stellar.org/**', (route) => {
    requests.push(route.request().url())
    return route.abort()
  })
  await page.goto('/?order=' + snapshot.id + '&step=1')
  await expect(page.getByRole('button', { name: 'Inspect final receipt' })).toBeEnabled({ timeout: 1500 })
  const qr = page.locator('.qr path')
  const midway = await qr.getAttribute('d')
  await page.getByRole('button', { name: /Funded/ }).click()
  expect(page.url()).toContain('&step=0')
  expect(await qr.getAttribute('d')).not.toBe(midway)
  await page.getByRole('button', { name: /Paid out/ }).click()
  expect(await qr.getAttribute('d')).toBe(midway)
  await page.getByRole('button', { name: /Refunded/ }).click()
  expect(page.url()).not.toContain('&step=')
  expect(await qr.getAttribute('d')).not.toBe(midway)
  expect(requests).toEqual([])
})
test('Lookup by button or Enter reaches RPC without changing the checkout terms', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  let requests = 0
  await page.route('https://soroban-testnet.stellar.org/**', (route) => {
    requests++
    return route.abort()
  })
  await page.goto('/')
  await page.getByText('Edit terms').click()
  await page.locator('input[name=price0]').fill('12.01')
  await page.getByText('Update checkout').click()
  for (const submit of ['button', 'enter']) {
    const before = requests
    await page.getByRole('button', { name: 'Receipts', exact: true }).click()
    const input = page.getByLabel('Order number')
    await input.fill(snapshot.id)
    if (submit === 'enter') await input.press('Enter')
    else await page.getByRole('button', { name: 'Look up' }).click()
    await expect(page.locator('.warning')).toBeVisible({ timeout: 20000 })
    expect(requests).toBeGreaterThan(before)
    await expect(page.getByText('Pay 60.01 XLM')).toBeEnabled()
  }
  expect(errors).toEqual([])
})

test('Contract proof identifies the deployed code and never asserts a match without a live read', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.route('https://soroban-testnet.stellar.org/**', (route) => route.abort())
  await page.goto('/#contract')
  await expect(page.locator('#code-check')).toContainText('Verify deployed code')
  await page.getByRole('button', { name: 'Verify deployed code' }).click()
  await expect(page.locator('#code-check')).toContainText('Could not verify code', { timeout: 18000 })
  await expect(page.getByText('Deployed code matches')).toHaveCount(0)
  const modal = page.getByRole('dialog')
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Verify contract/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})
