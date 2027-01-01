import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 3,
  timeout: 25_000,
  use: { actionTimeout: 5000, baseURL: 'http://localhost:4179', locale: 'zh-TW', timezoneId: 'Asia/Taipei' },
  webServer: { command: 'npx vite preview --port 4179 --strictPort', url: 'http://localhost:4179', reuseExistingServer: false },
  projects: [
    // service worker 接手後會繞過 page.route，導致模擬的 AI 請求真的送出，因此停用
    { name: 'iphone', use: { ...devices['iPhone 14'], serviceWorkers: 'block' }, testIgnore: /offline/ },
    // 離線與 service worker 用 Chromium 測，Windows 版 WebKit 對此支援不完整
    { name: 'offline', use: { ...devices['Pixel 7'] }, testMatch: /offline/ },
  ],
})
