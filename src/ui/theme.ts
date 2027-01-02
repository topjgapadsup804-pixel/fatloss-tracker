import type { Theme } from '../lib/types'

const t = (h: number, c: number, l: number): Theme => ({ h, c, l })
/** 莫蘭迪配色；淡底、螢光筆與格線都由主色推算，見 styles.css */
export const THEMES: Record<string, Theme> = {
  薰衣草: t(292, 0.055, 0.52), 芋頭: t(310, 0.05, 0.49), 梅子: t(340, 0.065, 0.43), 藕粉: t(358, 0.055, 0.53),
  灰玫瑰: t(20, 0.05, 0.5), 豆沙: t(28, 0.07, 0.48), 磚陶: t(42, 0.075, 0.5), 杏桃: t(58, 0.065, 0.53),
  奶茶: t(68, 0.045, 0.5), 可可: t(50, 0.035, 0.4), 燕麥: t(85, 0.03, 0.52), 芥末: t(92, 0.07, 0.52),
  橄欖: t(112, 0.055, 0.48), 抹茶: t(128, 0.06, 0.5), 鼠尾草綠: t(140, 0.035, 0.5), 苔綠: t(150, 0.05, 0.43),
  薄荷: t(168, 0.045, 0.52), 湖水: t(200, 0.045, 0.5), 霧藍: t(240, 0.035, 0.52), 石板藍: t(258, 0.045, 0.45),
  丹寧: t(265, 0.065, 0.45), 石墨: t(80, 0.006, 0.4),
}
export const DEFAULT_THEME = THEMES.薰衣草

export function applyTheme({ h, c, l }: Theme) {
  const root = document.documentElement
  root.style.setProperty('--h', String(h))
  root.style.setProperty('--c', String(c))
  root.style.setProperty('--l', String(l))
  // 狀態列顏色跟著紙張走；用 canvas 換成一般色碼，避免舊版系統看不懂 oklch
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  for (const m of document.querySelectorAll('meta[name=theme-color]')) m.setAttribute('content', `rgb(${r}, ${g}, ${b})`)
}
