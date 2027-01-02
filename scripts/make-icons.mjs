// 產生 app 圖示：node scripts/make-icons.mjs
import { chromium } from '@playwright/test'
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%" style="display:block"><rect width="512" height="512" fill="#f6f4fb"/><path d="M0 128H512M0 256H512M0 384H512M128 0V512M256 0V512M384 0V512" stroke="#d9d4e6" stroke-width="6"/><rect x="112" y="272" width="288" height="96" fill="#cdc6df"/><path d="M152 248l72 72 144-160" fill="none" stroke="#6c6489" stroke-width="44" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const browser = await chromium.launch()
for (const [name, size] of [['icon-512', 512], ['icon-192', 192], ['apple-touch-icon', 180], ['favicon', 48]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<body style="margin:0">${svg}</body>`)
  await page.screenshot({ path: `public/${name}.png` })
  await page.close()
}
await browser.close()
