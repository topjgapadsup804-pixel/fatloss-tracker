import { sumMacros, targetFor } from './calc'
import { addDays, diffDays, weekStart } from './dates'
import type { Day, Food, Gym, Redemption, Target } from './types'

export const DEFICIT_STEP = 500
export const OVER_STEP = 500
export const WALK_STEP = 20000

export type Kind = 'gym' | 'protein' | 'deficit' | 'steps' | 'over' | 'redeem'
export interface Entry { date: string; kind: Kind; label: string; /** 實際加減的點數；扣到 0 為止 */ delta: number; balance: number }
export interface DayPoints {
  kcal: number
  /** 已結算且可計入 */
  settled: boolean
  /** TDEE − 實際熱量 */
  deficit: number
  /** 套用每日上限後計入的赤字 */
  counted: number
  /** 扣掉放縱餐後，超過 TDEE 的熱量（未超過時為負） */
  over: number
}
export interface Ledger {
  start: string
  balance: number
  /** 累計得到與被扣的點數，不含兌換 */
  earned: number
  lost: number
  deficitCarry: number
  stepsCarry: number
  /** 由舊到新 */
  entries: Entry[]
  days: Map<string, DayPoints>
}
export interface Records { start: string; foods: Food[]; gyms: Gym[]; days: Day[]; targets: Target[]; redemptions: Redemption[] }

const n = (v: number) => Math.round(v).toLocaleString('zh-TW')
const group = <T extends { date: string }>(list: T[]) => {
  const m = new Map<string, T[]>()
  for (const x of list) m.set(x.date, [...(m.get(x.date) ?? []), x])
  return m
}

/** 由全部紀錄依日期推算點數；不另存總數，補登、修改與還原備份都會自動反映。 */
export function ledger(r: Records): Ledger {
  const foods = group(r.foods), gyms = group(r.gyms), redeemed = group(r.redemptions)
  const days = new Map(r.days.map((d) => [d.date, d]))
  const dates = [...new Set([...foods.keys(), ...gyms.keys(), ...days.keys(), ...redeemed.keys()])].filter((d) => d >= r.start).sort()
  const out: Ledger = { start: r.start, balance: 0, earned: 0, lost: 0, deficitCarry: 0, stepsCarry: 0, entries: [], days: new Map() }
  const cheatWeeks = new Set<string>()
  const gain = (date: string, kind: Kind, label: string, pts: number) => {
    if (pts <= 0) return
    out.earned += pts
    out.entries.push({ date, kind, label, delta: pts, balance: (out.balance += pts) })
  }

  for (const date of dates) {
    const day = days.get(date)
    const list = foods.get(date) ?? []
    const t = targetFor(r.targets, date)
    const sum = sumMacros(list)
    if (gyms.has(date)) gain(date, 'gym', '健身打卡', 1)

    if (t && list.length) {
      if (t.protein > 0 && sum.protein >= t.protein) gain(date, 'protein', '蛋白質達標', 1)
      const settled = !!day?.closed && !list.some((f) => f.pending)
      const deficit = t.tdee - sum.kcal
      const counted = settled ? Math.max(0, Math.min(deficit, t.cap)) : 0
      // 每週只認最早的一次放縱餐
      const week = weekStart(date)
      const cheat = day?.cheat && !cheatWeeks.has(week) ? day.cheat : undefined
      if (cheat) cheatWeeks.add(week)
      const over = sumMacros(list.filter((f) => f.meal !== cheat)).kcal - t.tdee
      out.days.set(date, { kcal: sum.kcal, settled, deficit, counted, over })

      out.deficitCarry += counted
      const pts = Math.floor(out.deficitCarry / DEFICIT_STEP)
      out.deficitCarry -= pts * DEFICIT_STEP
      gain(date, 'deficit', `赤字滿 ${DEFICIT_STEP}`, pts)
    } else if (day?.cheat) cheatWeeks.add(weekStart(date))

    if (day?.steps) {
      out.stepsCarry += day.steps
      const pts = Math.floor(out.stepsCarry / WALK_STEP)
      out.stepsCarry -= pts * WALK_STEP
      gain(date, 'steps', `步數滿 ${n(WALK_STEP)}`, pts)
    }

    const over = out.days.get(date)?.over ?? 0
    if (over >= OVER_STEP) {
      const loss = Math.min(out.balance, Math.floor(over / OVER_STEP))
      out.lost += loss
      out.entries.push({ date, kind: 'over', label: `超過 TDEE ${n(over)}`, delta: loss && -loss, balance: (out.balance -= loss) })
    }
    for (const x of (redeemed.get(date) ?? []).sort((a, b) => a.createdAt - b.createdAt)) {
      const used = Math.min(out.balance, x.points)
      out.entries.push({ date, kind: 'redeem', label: `兌換${x.name}`, delta: -x.points, balance: (out.balance -= used) })
    }
  }
  return out
}

/** 價格換點數，不足 1 點算 1 點 */
export const priceToPoints = (price: number, rate: number) => Math.max(1, Math.ceil(price / rate))

/** 依最近 4 週平均淨得點估算還要幾週；紀錄未滿 2 週或沒有得點時不估。 */
export function weeksTo(points: number, led: Ledger, today: string): number | null {
  const need = points - led.balance
  if (need <= 0) return 0
  const from = led.start > addDays(today, -27) ? led.start : addDays(today, -27)
  const span = diffDays(from, today) + 1
  if (span < 14) return null
  const net = led.entries.filter((e) => e.kind !== 'redeem' && e.date >= from && e.date <= today).reduce((a, e) => a + e.delta, 0)
  return net > 0 ? Math.ceil((need / net) * (span / 7)) : null
}

/** 從捷徑複製的文字讀出步數：可以是一個總數，也可以是多筆樣本（加總）；有日期就一併讀出。 */
export function parseSteps(text: string): { steps: number; date?: string } | null {
  let s = text.normalize('NFKC')
  const d = s.match(/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?/)
  if (d) s = s.replace(d[0], ' ')
  // 沒處理掉的時間會被誤認成步數
  if (/\d:\d/.test(s)) return null
  const nums = (s.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').match(/\d+(\.\d+)?/g) ?? []).map(Number)
  const steps = Math.round(nums.reduce((a, b) => a + b, 0))
  if (!nums.length || steps > 200000) return null
  return { steps, ...(d && { date: `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}` }) }
}
