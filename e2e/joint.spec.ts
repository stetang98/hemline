import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const cmd = (p: Page, id: string) => p.locator('[data-do="' + id + '"]:visible').first()
const values = (p: Page) => p.locator('.split b')

for (const width of [320, 390, 1366]) {
  test('Joint replay isolates hypothetical receipts from evidence at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1366 ? 768 : 844 })
    await page.route('https://**', (r) => r.abort())
    await page.goto('/joint.html')
    await expect(cmd(page, 'new')).toBeInViewport()
    await expect(page.locator('.mixed')).toHaveCount(1)
    for (const [i, row] of [
      ['0.00', '0.00', '9.00'],
      ['0.00', '0.00', '9.00'],
      ['7.00', '0.00', '2.00'],
      ['7.00', '2.00', '0.00'],
    ].entries()) {
      await cmd(page, 's' + i).click()
      await expect(values(page)).toHaveText(row)
      if (i === 1) {
        const row6 = page.locator('.matrix tbody tr').last()
        await expect(row6.getByRole('cell', { name: 'Yes', exact: true })).toHaveCount(1)
        await expect(row6.getByRole('cell', { name: 'No approval', exact: true })).toHaveCount(1)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await cmd(page, 'compare').click()
    await expect(page.locator('#pairedProof [role=alert]')).toContainText('unavailable', { timeout: 25000 })
    await cmd(page, 'compare-local').click()
    await expect(page.locator('#pairedProof')).toContainText('Local only · 12 calls · 10 transfers')
    await expect(page.locator('.ok')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await cmd(page, 'what5').click()
    await expect(page.locator('#what')).toContainText('Creator 0.00')
    await expect(values(page)).toHaveText(['7.00', '2.00', '0.00'])
    await cmd(page, 'proof').click()
    await expect(page.locator('#result [role=alert]')).toContainText('unavailable', { timeout: 25000 })
    await expect(page.locator('.ok')).toHaveCount(0)
    await cmd(page, 'local').click()
    await expect(page.locator('#saved')).toContainText('Local only · 4 signed calls and 3 transfers')
    await expect(page.locator('.ok')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await cmd(page, 'new').click()
    await page.locator('#pair summary').click()
    await cmd(page, 'start').click()
    await expect(page.locator('#msg')).not.toBeEmpty()
    await page.goto('/joint.html?id=abc')
    await expect(page.locator('.err')).toBeVisible()
    await expect(page.locator('.matrix')).toHaveCount(0)
  })
}
test('Store claims six, separate desk imports five, visitor releases one on Testnet', async ({ browser }) => {
  test.skip(process.env.LIVE_JOINT !== '1', 'Uses disposable Stellar Testnet accounts.')
  test.setTimeout(300000)
  const video = process.env.JOINT_FILM
  const size = { width: 1440, height: 900 }
  const open = () =>
    browser.newPage({ viewport: size, recordVideo: video ? { dir: video, size } : undefined })
  const store = await open(),
    desk = await open(),
    guest = await open()
  const started = Date.now()
  async function mark(p: Page, label: string) {
    if (video) {
      console.log(label, (Date.now() - started) / 1000)
      await p.screenshot({ path: video + '/' + label + '.png' })
      await p.waitForTimeout(1300)
    }
  }
  async function ready(p: Page, q: string) {
    await p
      .locator(q + ',.err')
      .first()
      .waitFor({ timeout: 125000 })
    expect(await p.locator('.err').allTextContents()).toEqual([])
  }
  const traffic: string[] = []
  desk.on('request', (r) => traffic.push(r.url() + ' ' + r.postData()))
  try {
    await Promise.all([store.goto('/joint.html'), desk.goto('/joint.html?desk=1')])
    await cmd(desk, 'setup').click()
    await ready(desk, '#desk-key')
    await mark(desk, 'desk-key')
    const address = await desk.locator('#desk-key').innerText()
    await cmd(store, 'new').click()
    await store.locator('#pair summary').click()
    await store.locator('#other').fill(address)
    await mark(store, 'pair')
    await cmd(store, 'start').click()
    await ready(store, '#oid')
    const url = store.url()
    console.log('Public joint order', url)
    await expect(values(store)).toHaveText(['0.00', '0.00', '9.00'])
    await expect(cmd(store, 'desk')).toHaveCount(0)
    await mark(store, 'cash')
    await cmd(store, 'store').click()
    await expect(cmd(store, 'confirm')).toContainText('6 fees')
    await mark(store, 'ask')
    await cmd(store, 'confirm').click()
    await ready(store, '#oid')
    await expect(values(store)).toHaveText(['0.00', '0.00', '9.00'])
    await expect(store.locator('.mixed')).toHaveCount(6)
    await mark(store, 'claim')
    await desk.locator('#join').fill(url)
    await cmd(desk, 'join').click()
    await ready(desk, '#oid')
    await expect(cmd(desk, 'store')).toHaveCount(0)
    await cmd(desk, 'desk').click()
    await desk.locator('#warehouse summary').click()
    const dl = desk.waitForEvent('download')
    await cmd(desk, 'sample-file').click()
    const json = await readFile(await (await dl).path(), 'utf8')
    const load = (s: string) =>
      desk
        .locator('#receipt')
        .setInputFiles({ name: 'return.json', mimeType: 'application/json', buffer: Buffer.from(s) })
    await load(json.replace('HL-', 'wrong-'))
    await expect(desk.locator('#mapping')).toContainText('Wrong')
    await expect(cmd(desk, 'confirm')).toBeDisabled()
    await load(json)
    await expect(desk.locator('#mapping')).toContainText('5 received')
    await expect(cmd(desk, 'confirm')).toContainText('7.00')
    await desk.locator('#warehouse summary').click()
    await mark(desk, 'check')
    await cmd(desk, 'confirm').click()
    await ready(desk, '#oid')
    await expect(values(desk)).toHaveText(['7.00', '0.00', '2.00'])
    expect(traffic.join(' ')).not.toMatch(/partner_line_item_id|quantity_received|return\.json/)
    await mark(desk, 'back')
    await guest.goto(url)
    await ready(guest, '#oid')
    await expect(cmd(guest, 'desk')).toHaveCount(0)
    await expect(cmd(guest, 'store')).toHaveCount(0)
    await cmd(guest, 'release').waitFor({ timeout: 80000 })
    await mark(guest, 'guest')
    await cmd(guest, 'release').click()
    await expect(cmd(guest, 'confirm')).toContainText('2.00')
    await mark(guest, 'release')
    await cmd(guest, 'confirm').click()
    await ready(guest, '#oid')
    await expect(values(guest)).toHaveText(['7.00', '2.00', '0.00'])
    await mark(guest, 'paid')
    await cmd(store, 'refresh').click()
    await ready(store, '#oid')
    await expect(values(store)).toHaveText(['7.00', '2.00', '0.00'])
    await expect(cmd(store, 'release')).toHaveCount(0)
    await mark(store, 'closed')
  } finally {
    for (const [who, p] of Object.entries({ store, desk, guest })) {
      if (video) {
        console.log(who, 'end', (Date.now() - started) / 1000)
        await p.screenshot({ path: video + '/' + who + '-end.png' })
      }
      await p.close()
      if (video) console.log(who, await p.video()?.path())
    }
  }
})
