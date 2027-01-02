import { addDays, diffDays } from './dates'
import type { Activity, AiItem, Day, Energy, Food, Macros, Profile, Target } from './types'

export const KCAL_PER_KG = 7700
export const ACTIVITY: Record<Activity, { label: string; factor: number }> = {
  sedentary: { label: '久坐（幾乎不運動）', factor: 1.2 },
  light: { label: '輕度（每週運動 1–3 天）', factor: 1.375 },
  moderate: { label: '中度（每週運動 3–5 天）', factor: 1.55 },
  high: { label: '高度（每週運動 6–7 天）', factor: 1.725 },
}

export const round = (n: number, digits = 0) => {
  const f = 10 ** digits
  return Math.round((n + Number.EPSILON) * f) / f
}

/** Mifflin-St Jeor */
export function bmr(sex: Profile['sex'], kg: number, cm: number, age: number): number {
  return 10 * kg + 6.25 * cm - 5 * age + (sex === 'male' ? 5 : -161)
}

/** 每日可計入赤字的上限：不低於基礎代謝，且每週不超過體重 1% */
export const maxDeficit = (tdee: number, base: number, weight: number) =>
  Math.max(0, Math.min(tdee - base, (weight * 0.01 * KCAL_PER_KG) / 7))

/** tdee 可由使用者自行輸入，省略時用公式估算 */
export function energy(p: Profile, weight: number, today: string, tdee?: number): Energy {
  const base = round(bmr(p.sex, weight, p.heightCm, Number(today.slice(0, 4)) - p.birthYear))
  const total = tdee ?? round(base * ACTIVITY[p.activity].factor)
  return { tdee: total, bmr: base, cap: round(maxDeficit(total, base, weight)), weight }
}

export interface Plan {
  bmr: number
  tdee: number
  target: Macros & { water: number }
  weeklyKg: number
  tooFast: boolean
  belowBmr: boolean
  lowBmi: boolean
  minor: boolean
  /** 在安全範圍內可達成的最早日期；目前計畫已在範圍內時為 null */
  saferDate: string | null
}

export function plan(p: Profile, weight: number, today: string): Plan {
  const age = Number(today.slice(0, 4)) - p.birthYear
  const base = bmr(p.sex, weight, p.heightCm, age)
  const tdee = base * ACTIVITY[p.activity].factor
  const lose = Math.max(0, weight - p.targetWeight)
  const days = Math.max(1, diffDays(today, p.targetDate))
  const weeklyKg = (lose / days) * 7
  const wanted = tdee - (lose / days) * KCAL_PER_KG

  const tooFast = weeklyKg > weight * 0.01
  const belowBmr = wanted < base
  const limit = maxDeficit(tdee, base, weight)
  const kcal = Math.ceil(Math.max(wanted, tdee - limit) / 10) * 10
  const protein = round(Math.min(weight, p.targetWeight) * 1.8)
  const fat = round((kcal * 0.25) / 9)
  const carbs = Math.max(0, round((kcal - protein * 4 - fat * 9) / 4))
  return {
    bmr: round(base),
    tdee: round(tdee),
    target: { kcal, protein, fat, carbs, water: round((weight * 30) / 100) * 100 },
    weeklyKg,
    tooFast,
    belowBmr,
    lowBmi: p.targetWeight / (p.heightCm / 100) ** 2 < 18.5,
    minor: age < 18,
    saferDate:
      tooFast || belowBmr ? addDays(today, Math.ceil((lose * KCAL_PER_KG) / limit)) : null,
  }
}

/** 建議每週減體重的 0.5%，比安全上限的 1% 溫和，較容易維持 */
export const PACE = 0.005
/** 依目標體重推薦日期；不需要減重時為 null */
export function recommendDate(p: Omit<Profile, 'targetDate'>, weight: number, today: string): { date: string; weeklyKg: number } | null {
  const lose = weight - p.targetWeight
  const base = bmr(p.sex, weight, p.heightCm, Number(today.slice(0, 4)) - p.birthYear)
  const daily = Math.min((weight * PACE * KCAL_PER_KG) / 7, maxDeficit(base * ACTIVITY[p.activity].factor, base, weight))
  if (lose <= 0 || daily <= 0) return null
  return { date: addDays(today, Math.ceil((lose * KCAL_PER_KG) / daily)), weeklyKg: (daily * 7) / KCAL_PER_KG }
}

/** 該日適用的目標：生效日不晚於當天的最新一筆；更早的日期沿用第一筆。 */
export function targetFor(targets: Target[], date: string): Target | undefined {
  const sorted = [...targets].sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate))
  return sorted.filter((t) => t.effectiveDate <= date).at(-1) ?? sorted[0]
}

export function sumMacros(list: Macros[]): Macros {
  const s = { kcal: 0, protein: 0, fat: 0, carbs: 0 }
  for (const f of list) {
    s.kcal += f.kcal
    s.protein += f.protein
    s.fat += f.fat
    s.carbs += f.carbs
  }
  return { kcal: round(s.kcal), protein: round(s.protein, 1), fat: round(s.fat, 1), carbs: round(s.carbs, 1) }
}

/** 依份量克數等比例重算一項食物。 */
export function scaleItem(item: AiItem, grams: number): AiItem {
  if (item.grams <= 0 || grams <= 0) return item
  const k = grams / item.grams
  return {
    ...item,
    grams,
    kcal: item.kcal * k,
    kcalLow: item.kcalLow * k,
    kcalHigh: item.kcalHigh * k,
    protein: item.protein * k,
    fat: item.fat * k,
    carbs: item.carbs * k,
  }
}

export interface Point { date: string; value: number }

/** 7 日移動平均：取當天往前 7 個日曆天內實際有的紀錄平均。 */
export function movingAverage(points: Point[], window = 7): Point[] {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date))
  return sorted.map(({ date }) => {
    const from = addDays(date, -(window - 1))
    const inWin = sorted.filter((p) => p.date >= from && p.date <= date)
    return { date, value: inWin.reduce((s, p) => s + p.value, 0) / inWin.length }
  })
}

export function average(points: Point[], from: string, to: string): number | null {
  const v = points.filter((p) => p.date >= from && p.date <= to)
  return v.length ? v.reduce((s, p) => s + p.value, 0) / v.length : null
}

/** 計算用的體重：最後一次量測往前 7 天的平均，避開單日水分波動。 */
export function steadyWeight(points: Point[]): number | undefined {
  const last = movingAverage(points).at(-1)
  return last && round(last.value, 1)
}

/** 線性趨勢：每天變化量 slope，以及 today 當天的推估值 now */
function trend(points: Point[], today: string) {
  const xs = points.map((p) => diffDays(today, p.date))
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length
  const my = points.reduce((a, p) => a + p.value, 0) / points.length
  const slope =
    xs.reduce((s, x, i) => s + (x - mx) * (points[i].value - my), 0) /
    xs.reduce((s, x) => s + (x - mx) ** 2, 0)
  return { slope, now: my - slope * mx }
}

/** 校正 TDEE 的條件：看 28 天，涵蓋一次生理週期的水分變化 */
export const CALIBRATE = { days: 28, closed: 24, weighPerWeek: 3, minDiff: 100 }
export type Calibration =
  | { kind: 'insufficient'; closed: number; weeks: number }
  /** 低於基礎代謝或高得不合理，多半是漏記 */
  | { kind: 'odd' }
  | { kind: 'ok'; tdee: number; intake: number; change: number; /** 與目前設定差距夠大才建議 */ suggest: boolean }

/** 由實際飲食與體重趨勢反推 TDEE。今天還沒過完，只看到昨天；未結算的日子不列入平均。 */
export function calibrate(r: { points: Point[]; foods: Food[]; days: Day[]; today: string; current: Energy }): Calibration {
  const from = addDays(r.today, -CALIBRATE.days)
  const inside = (d: string) => d >= from && d < r.today
  const byDate = new Map<string, Food[]>()
  for (const f of r.foods) if (inside(f.date)) byDate.set(f.date, [...(byDate.get(f.date) ?? []), f])
  const intakes = r.days
    .filter((d) => d.closed && byDate.has(d.date) && !byDate.get(d.date)!.some((f) => f.pending))
    .map((d) => sumMacros(byDate.get(d.date)!).kcal)
  const points = r.points.filter((p) => inside(p.date))
  const weeks = [0, 1, 2, 3].filter((w) => points.filter((p) => Math.floor(diffDays(from, p.date) / 7) === w).length >= CALIBRATE.weighPerWeek).length
  if (intakes.length < CALIBRATE.closed || weeks < 4) return { kind: 'insufficient', closed: intakes.length, weeks }
  const intake = intakes.reduce((a, b) => a + b, 0) / intakes.length
  const { slope } = trend(points, r.today)
  const tdee = round((intake - slope * KCAL_PER_KG) / 10) * 10
  if (tdee < r.current.bmr || tdee > r.current.bmr * 2.5) return { kind: 'odd' }
  return { kind: 'ok', tdee, intake: round(intake), change: slope * CALIBRATE.days, suggest: Math.abs(tdee - r.current.tdee) >= CALIBRATE.minDiff }
}

export type Forecast =
  | { kind: 'insufficient' }
  | { kind: 'reached' }
  | { kind: 'notLosing' }
  | { kind: 'date'; date: string; weeklyKg: number }

/** 用最近 28 天的線性趨勢推估；紀錄未橫跨 14 天或少於 5 筆時不推估。 */
export function forecast(points: Point[], goal: number, today: string): Forecast {
  const recent = points.filter((p) => p.date > addDays(today, -28) && p.date <= today)
  recent.sort((a, b) => a.date.localeCompare(b.date))
  if (recent.length < 5 || diffDays(recent[0].date, recent.at(-1)!.date) < 13) return { kind: 'insufficient' }
  const { slope, now } = trend(recent, today)
  if (now <= goal) return { kind: 'reached' }
  const days = Math.ceil((goal - now) / slope)
  if (slope >= -0.005 || days > 365 * 3) return { kind: 'notLosing' }
  return { kind: 'date', date: addDays(today, days), weeklyKg: slope * 7 }
}

/** 解析使用者輸入的數字；空白為 null，不合法或超出範圍為 NaN。 */
export function parseNum(raw: string, min = 0, max = Infinity): number | null {
  const s = raw.normalize('NFKC').trim().replace(',', '.')
  if (s === '') return null
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return NaN
  const n = Number(s)
  return n >= min && n <= max ? n : NaN
}
