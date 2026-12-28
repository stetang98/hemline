import { expect, test } from '@playwright/test'

for (const width of [320, 1280]) {
  test(`Brand capacity stays local and stops before the first uncovered referral at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 820 })
    await page.goto('/pilot.html#reserve', { waitUntil: 'networkidle' })
    const requests: string[] = []
    page.on('request', (r) => requests.push(r.url()))
    await page.context().setOffline(true)
    const card = page.getByRole('region', { name: 'How many orders can you cover?' })
    const result = card.getByRole('status')
    const fields = card.getByRole('textbox')
    await expect(card).toBeInViewport()
    await expect(fields).toHaveCount(3)
    for (const field of await fields.all()) await expect(field).toHaveValue('')
    await expect(card.getByRole('link', { name: /funded order/ })).toHaveAttribute('href', './creator.html')
    await expect(card.getByRole('link', { name: /deposit guide/ })).toHaveAttribute(
      'href',
      'https://github.com/stetang98/hemline/blob/main/docs/brand-deposit.md',
    )

    await card.getByRole('button', { name: 'Try a $300 example' }).click()
    await expect(result).toContainText('Illustrative example')
    await expect(result).toContainText('33 more open orders')
    await expect(result).toContainText('$3.00 left')
    await expect(result).toContainText('$6.00 over the cap')
    await expect(result).toContainText('Stop before referral #34')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)

    await card.getByLabel(/Already tied up/).fill('291.01')
    await expect(result).toContainText('Your estimate')
    await expect(result).toContainText('0 more open orders')
    await expect(result).toContainText('$0.01 over the cap')
    await expect(result).toContainText('Stop before the next referral')
    await card.getByLabel(/Fixed cap/).fill('290')
    await expect(result).toContainText('Already $1.01 over the cap')
    await expect(result).toContainText('$10.01 over the cap')
    await card.getByLabel(/Expected fee/).fill('0')
    await expect(result).toHaveText('Enter a fee greater than zero.')
    await card.getByRole('button', { name: 'Clear amounts' }).click()
    for (const field of await fields.all()) await expect(field).toHaveValue('')
    await expect(result).toContainText('Enter all three amounts')
    expect(requests).toEqual([])
  })
}
