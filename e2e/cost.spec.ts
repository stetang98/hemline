import { test, expect } from '@playwright/test'
test('The fee calculator excludes late refunds, handles limits and resets private entries on import', async ({
  page,
}) => {
  await page.goto('/store.html#cost', { waitUntil: 'networkidle' })
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))
  const output = page.locator('#estimate')
  await expect(output).toContainText('$692.20')
  await expect(output).toContainText('$0.19')
  await page.locator('#ops').fill('1')
  await page.locator('#disputed').fill('1.2')
  await expect(output).toContainText('At least $1.19 of $1.20')
  await page.locator('#cover').click()
  await expect(output).toContainText('exceed that amount by $0.01')
  await page.locator('#disputed').fill('30.61')
  await expect(output).toContainText('cannot exceed')
  await expect(output.locator('b')).toHaveCount(0)
  await page
    .locator('#file')
    .setInputFiles({
      name: 'example.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('order,line,price,creator_bps,window_days,refund_day\nA,line,50,1000,4,4'),
    })
  await expect(output).toContainText('No kept commission')
  await expect(page.locator('#disputed')).toHaveValue('0.00')
  await expect(page.locator('#ops')).toHaveValue('0.00')
  await page.locator('#annual').fill('0.001')
  await expect(output).toContainText('two decimal places')
  expect(requests).toEqual([])
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
})
