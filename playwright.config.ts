import { defineConfig, chromium } from '@playwright/test'
import { existsSync } from 'node:fs'
export default defineConfig({
  testDir: './e2e',
  timeout: 120000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4195/',
    channel: existsSync(chromium.executablePath()) ? 'chromium' : 'chrome',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4195 --strictPort',
    url: 'http://127.0.0.1:4195',
    reuseExistingServer: false,
  },
})
