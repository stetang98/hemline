import { test, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import record from '../evidence/exit-order.json' with { type: 'json' }
test('A saved file opens alone and never reports a verified payout when disconnected', async ({
  page,
  browser,
}, info) => {
  await page.goto('/creator.html#file')
  const promise = page.waitForEvent('download')
  await page.locator('#download').click()
  const dl = await promise
  expect(dl.suggestedFilename()).toEqual('hemline-' + record.id + '.html')
  const f = info.outputPath('receipt.html')
  await dl.saveAs(f)
  const content = await readFile(f, 'utf8')
  expect(content).not.toMatch(/<script[^>]*\bsrc=|<iframe|<link\b/i)
  expect(content).toContain("script-src 'sha256-")
  await page.close()
  const visitor = await browser.newPage({ viewport: { width: 320, height: 700 } })
  try {
    const attempts: string[] = []
    await visitor.route(/^https?:/, (route) => {
      attempts.push(new URL(route.request().url()).origin)
      return route.abort()
    })
    await visitor.goto(pathToFileURL(f).href)
    await expect(visitor.locator('#order')).toHaveText(record.id)
    await expect(visitor.locator('#address')).toHaveText(record.pool.creator)
    expect(attempts).toEqual([])
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    await visitor.locator('#read').click()
    await expect(visitor.locator('#state')).toHaveText('Check incomplete', { timeout: 30000 })
    expect([...new Set(attempts)]).toEqual(['https://soroban-testnet.stellar.org'])
    await expect(visitor.locator('#items')).toBeEmpty()
    await expect(visitor.locator('#facts')).toBeHidden()
    await expect(visitor.locator('#total')).toHaveText('—')
    await expect(visitor.locator('#send')).toBeHidden()
  } finally {
    await visitor.close()
  }
})
