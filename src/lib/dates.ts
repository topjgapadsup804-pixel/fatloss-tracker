/** 日期一律用手機當地時間的 YYYY-MM-DD 字串，避免時區造成跨日錯誤。 */
export function toKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
export const todayKey = () => toKey(new Date())

function parts(key: string): [number, number, number] {
  const [y, m, d] = key.split('-').map(Number)
  return [y, m, d]
}
export function addDays(key: string, n: number): string {
  const [y, m, d] = parts(key)
  return toKey(new Date(y, m - 1, d + n, 12))
}
/** b - a 的天數。用 UTC 計算，不受日光節約時間影響。 */
export function diffDays(a: string, b: string): number {
  const [ay, am, ad] = parts(a)
  const [by, bm, bd] = parts(b)
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000)
}
/** 一週從週日開始 */
export function weekStart(key: string): string {
  const [y, m, d] = parts(key)
  return addDays(key, -new Date(y, m - 1, d, 12).getDay())
}
export const weekday = (key: string) => {
  const [y, m, d] = parts(key)
  return '日一二三四五六'[new Date(y, m - 1, d, 12).getDay()]
}
export const short = (key: string) => `${Number(key.slice(5, 7))}/${Number(key.slice(8))}`
export function label(key: string, today = todayKey()): string {
  const [y, m, d] = parts(key)
  const day = `${m}月${d}日`
  const diff = diffDays(today, key)
  if (diff === 0) return `今天 ${day}`
  if (diff === -1) return `昨天 ${day}`
  return y === parts(today)[0] ? `${day}（${weekday(key)}）` : `${y}年${day}`
}
