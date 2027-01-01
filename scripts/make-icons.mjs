// 產生 app 圖示：node scripts/make-icons.mjs
import { chromium } from '@playwright/test'
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%" style="display:block"><rect width="512" height="512" fill="#0b6e69"/><path d="M120 168C190 176 214 232 270 262S356 318 392 344" fill="none" stroke="#f5f8f7" stroke-width="38" stroke-linecap="round"/><circle cx="392" cy="344" r="40" fill="#f3b25f"/></svg>`
const browser = await chromium.launch()
for (const [name, size] of [['icon-512', 512], ['icon-192', 192], ['apple-touch-icon', 180], ['favicon', 48]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<body style="margin:0">${svg}</body>`)
  await page.screenshot({ path: `public/${name}.png` })
  await page.close()
}
await browser.close()
