import { pathToFileURL } from 'node:url'
import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const cmd = (p: Page, name: string) => p.locator('[data-do="' + name + '"]:visible').first()
const values = (p: Page) => p.locator('.split b')
const base = '/mandate.html'
for (const width of [320, 390, 1366]) {
  test('Creator evidence stays usable and honest without RPC at ' + width, async ({ page: p }) => {
    await p.setViewportSize({ width, height: 844 })
    await p.route('https://**', (r) => r.abort())
    await p.goto(base)
    await expect(cmd(p, 'swap')).toBeInViewport()
    for (const [i, v] of [
      ['0', '0.00'],
      ['1', '9.00'],
      ['2', '9.00'],
      ['3', '2.00'],
      ['4', '0.00'],
    ]) {
      await cmd(p, 'm' + i).click()
      if (i === '0') await expect(p.locator('.stub .big')).toContainText(v)
      else await expect(values(p).last()).toHaveText(v)
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await p.reload()
      await expect(cmd(p, 'm' + i)).toHaveAttribute('aria-pressed', 'true')
    }
    await cmd(p, 'mandate-terms').click()
    await p.locator('.units summary').click()
    await expect(p.locator('.units code')).toHaveCount(6)
    await expect(p.locator('.units code').last()).toHaveText('HL-12359649315523549540-6')
    expect(await p.locator('#panel').evaluate((d) => d.scrollWidth <= d.clientWidth)).toBeTruthy()
    await p.keyboard.press('Escape')
    await cmd(p, 'swap').click()
    await cmd(p, 'probe').click()
    await expect(p.locator('#probe-status')).toContainText('No rejection verified', { timeout: 28000 })
    await expect(p.locator('.ok')).toHaveCount(0)
    await p.keyboard.press('Escape')
    await cmd(p, 'mandate-live').click()
    await expect(p.locator('#result')).toContainText('unavailable', { timeout: 28000 })
    await cmd(p, 'mandate-local').click()
    await expect(p.locator('#result')).toContainText('Local only · 5 signed calls and 3 transfers')
    await expect(p.locator('.ok')).toHaveCount(0)
    await p.keyboard.press('Escape')
    await cmd(p, 'run-m').click()
    await expect(cmd(p, 'setup-demo')).toBeVisible()
    for (const role of ['store', 'desk', 'creator']) {
      await p.goto(base + '?role=' + role)
      await expect(cmd(p, 'setup-' + role)).toBeVisible()
      await expect(cmd(p, 'deposit-m')).toHaveCount(0)
      await expect(p.locator('[data-do=wallet-desk]')).toHaveCount(role === 'desk' ? 1 : 0)
    }
  })
}
test('An invitation in a fresh tab cannot create a replacement store or fund', async ({ page: p }) => {
  await p.route('https://**', (r) => r.abort())
  await p.goto(base + '?review=12359649315523549540')
  await expect(p.locator('.startdesk')).toContainText('Invitation #12359649315523549540')
  await expect(cmd(p, 'invite-id')).toBeVisible()
  await expect(cmd(p, 'setup-store')).toHaveCount(0)
  await expect(cmd(p, 'deposit-m')).toHaveCount(0)
  await p.goto(base + '?review=abc')
  await expect(p.locator('.startdesk')).toContainText('Invalid invitation')
  await expect(cmd(p, 'invite-id')).toHaveCount(0)
})
for (const bound of [false, true])
  test(
    (bound ? 'Signed item list' : 'Desk only') +
      ' · A creator nominates an independent desk before a store funds across four Testnet sessions',
    async ({ browser }) => {
      const base = bound ? '/sign.html' : '/mandate.html'
      test.skip(
        process.env[bound ? 'LIVE_BOUND' : 'LIVE_MANDATE'] !== '1',
        'Uses disposable Stellar Testnet accounts.',
      )
      test.setTimeout(360000)
      const video = process.env.MANDATE_FILM
      const size = { width: 1440, height: 900 }
      const open = () =>
        browser.newPage({ viewport: size, recordVideo: video ? { dir: video, size } : undefined })
      const store = await open(),
        desk = await open(),
        creator = await open(),
        guest = await open()
      const detached = bound && process.env.SAVED_PAYOUT === '1'
      const sent = new Map<Page, string>()
      if (detached)
        for (const page of [creator, store, desk, guest])
          page.on('requestfailed', (req) =>
            console.log(
              'Testnet connection interrupted',
              new URL(req.url()).hostname,
              req.failure()?.errorText,
            ),
          )
      if (detached)
        for (const page of [creator, store, desk, guest])
          page.on('response', async (r) => {
            if (
              r.url().startsWith('https://soroban-testnet.stellar.org/') &&
              r.request().method() === 'POST' &&
              r.request().postDataJSON()?.method === 'sendTransaction'
            ) {
              const hash = (await r.json()).result?.hash
              if (typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash)) {
                sent.set(page, hash)
                console.log('Invocation', hash)
              }
            }
          })
      const start = Date.now()
      async function mark(p: Page, label: string) {
        if (video) {
          console.log(label, (Date.now() - start) / 1000)
          await p.screenshot({ path: video + '/' + label + '.png' })
          await p.waitForTimeout(1400)
        }
      }
      async function ready(p: Page, q: string) {
        await p
          .locator(q + ',.err')
          .first()
          .waitFor({ timeout: 135000 })
        expect(await p.locator('.err').allTextContents()).toEqual([])
      }
      async function setup(p: Page, role: string) {
        await p.goto(base + '?role=' + role)
        await cmd(p, 'setup-' + role).click()
        await ready(p, '#seat-key')
        return p.locator('#seat-key').innerText()
      }
      try {
        const shop = await setup(store, 'store')
        const deskKey = await setup(desk, 'desk')
        await mark(desk, 'deskKey')
        const artist = await setup(creator, 'creator')
        expect(new Set([shop, deskKey, artist]).size).toBe(3)
        await creator.locator('#shop').fill(shop)
        await creator.locator('#warehouse-key').fill(deskKey)
        await creator.locator('#identity').check()
        await mark(creator, 'nominate')
        await cmd(creator, 'nominate').click()
        await ready(creator, '#mid')
        const id = await creator.locator('#mid').innerText()
        console.log('Public creator order', id)
        await mark(creator, 'invite')
        const link = new URL(base + '?review=' + id, store.url()).href
        await store.locator('#join-m').fill(link)
        await store.locator('#expected').fill(deskKey)
        await cmd(store, 'inspect').click()
        await expect(store.locator('.err')).toContainText('differs', { timeout: 65000 })
        await expect(cmd(store, 'deposit-m')).toHaveCount(0)
        await store.locator('#join-m').fill(link)
        await store.locator('#expected').fill(artist)
        await cmd(store, 'inspect').click()
        await ready(store, '#mid')
        await expect(store.locator('.keyline')).toHaveCount(3)
        expect(await store.locator('.units code').allTextContents()).toEqual(
          await creator.locator('.units code').allTextContents(),
        )
        if (bound) {
          await cmd(store, 'probe-items').click()
          await expect(store.locator('#item-result')).toContainText('List rejected · #19', { timeout: 50000 })
        } else {
          await cmd(store, 'swap').click()
          await cmd(store, 'probe').click()
          await expect(store.locator('#probe-status')).toContainText('Replacement rejected · #17', {
            timeout: 50000,
          })
        }
        await mark(store, 'denied')
        await store.keyboard.press('Escape')
        await store.locator('#identity').check()
        await cmd(store, 'deposit-m').click()
        await ready(store, '#oid')
        const url = store.url()
        await expect(values(store)).toHaveText(['0.00', '0.00', '9.00'])
        await expect(cmd(store, 'desk')).toHaveCount(0)
        await mark(store, 'cash')
        await cmd(store, 'store').click()
        await expect(cmd(store, 'confirm')).toContainText('6 fees')
        await cmd(store, 'confirm').click()
        await ready(store, '#oid')
        await expect(store.locator('.mixed')).toHaveCount(6)
        await expect(values(store)).toHaveText(['0.00', '0.00', '9.00'])
        await mark(store, 'claim')
        await desk.locator('#join-m').fill(url)
        await cmd(desk, 'desk-open').click()
        await ready(desk, '#oid')
        await expect(cmd(desk, 'store')).toHaveCount(0)
        await cmd(desk, 'desk').click()
        await expect(desk.locator('.unit-key').first()).toContainText('HL-' + id + '-1')
        await desk.locator('#warehouse summary').click()
        const dl = desk.waitForEvent('download')
        await cmd(desk, 'sample-file').click()
        const data = await readFile(await (await dl).path())
        await desk
          .locator('#receipt')
          .setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: data })
        await expect(desk.locator('#mapping')).toContainText('5 received')
        await expect(cmd(desk, 'confirm')).toContainText('7.00')
        await cmd(desk, 'review-mixed').click()
        await expect(desk.locator('#mapping')).toContainText('5 passed, 1 failed')
        await expect(cmd(desk, 'confirm')).toContainText('7.00')
        await desk.locator('#warehouse summary').click()
        await mark(desk, 'check')
        await cmd(desk, 'confirm').click()
        await ready(desk, '#oid')
        await expect(values(desk)).toHaveText(['7.00', '0.00', '2.00'])
        await mark(desk, 'back')
        console.log('Public Testnet rehearsal', url)
        if (detached) {
          await cmd(creator, 'follow').click()
          await ready(creator, '#oid')
          const file = creator.waitForEvent('download')
          await cmd(creator, 'save-file').click()
          const copy = await file
          expect(copy.suggestedFilename()).toBe('hemline-' + id + '.html')
          const path = video ? video + '/receipt.html' : test.info().outputPath('receipt.html')
          await copy.saveAs(path)
          await mark(creator, 'saved')
          await Promise.all([store, desk, creator].map((p) => p.close()))
          expect([store, desk, creator].every((p) => p.isClosed())).toBe(true)
          await settleFromFile(guest, path, artist, mark)
          expect(sent.get(guest)).toBe(await guest.locator('#hash').innerText())
          return
        }
        await guest.goto(url)
        await ready(guest, '#oid')
        await expect(cmd(guest, 'desk')).toHaveCount(0)
        await expect(cmd(guest, 'store')).toHaveCount(0)
        await cmd(guest, 'release').waitFor({ timeout: 75000 })
        await cmd(guest, 'release').click()
        await expect(cmd(guest, 'confirm')).toContainText('2.00')
        await mark(guest, 'release')
        await cmd(guest, 'confirm').click()
        await ready(guest, '#oid')
        await expect(values(guest)).toHaveText(['7.00', '2.00', '0.00'])
        await mark(guest, 'paid')
        await cmd(creator, 'follow').click()
        await ready(creator, '#oid')
        await expect(values(creator)).toHaveText(['7.00', '2.00', '0.00'])
        await expect(cmd(creator, 'release')).toHaveCount(0)
        await mark(creator, 'closed')
      } finally {
        for (const [tag, p] of Object.entries({ store, desk, creator, guest })) {
          if (!p.isClosed()) await p.close()
          if (video) console.log(tag, await p.video()?.path())
        }
      }
    },
  )

async function settleFromFile(
  p: Page,
  file: string,
  artist: string,
  mark: (p: Page, label: string) => Promise<void>,
) {
  const requests = new Set<string>(),
    blocked: string[] = []
  const origins = [
    'https://soroban-testnet.stellar.org',
    'https://horizon-testnet.stellar.org',
    'https://friendbot.stellar.org',
  ]
  await p.route(/^https?:/, async (route) => {
    const host = new URL(route.request().url()).origin
    if (!origins.includes(host)) {
      blocked.push(host)
      await route.abort()
      return
    }
    requests.add(host)
    await route.continue()
  })
  const local = pathToFileURL(file).href
  await p.setViewportSize({ width: 760, height: 898 })
  await p.goto(local)
  expect(p.url()).toBe(local)
  await expect(p.locator('#address')).toHaveText(artist)
  await mark(p, 'opened')
  await expect
    .poll(
      async () => {
        await p.locator('#read').click()
        await expect(p.locator('#read')).toBeEnabled({ timeout: 45000 })
        console.log(await p.locator('#state').innerText(), await p.locator('#status').innerText())
        return p.locator('#send').isVisible()
      },
      { timeout: 95000, intervals: [3200, 5000] },
    )
    .toBe(true)
  await expect(p.locator('#total')).toHaveText('2.00')
  await mark(p, 'mature')
  await p.locator('#send').click()
  await expect(p.locator('#read')).toBeEnabled({ timeout: 105000 })
  console.log('Stellar only', Array.from(requests), blocked, await p.locator('#status').innerText())
  await expect(p.locator('#hash')).toHaveText(/^[0-9a-f]{64}$/)
  await expect(p.locator('#paid')).toHaveText('2.00')
  await expect(p.locator('#store')).toHaveText('7.00')
  await expect(p.locator('#held')).toHaveText('0.00')
  await expect(p.locator('#send')).toBeHidden()
  expect(blocked).toEqual([])
  expect([...requests].sort()).toEqual(origins.sort())
  await mark(p, 'recovered')
}
