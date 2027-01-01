import { sumMacros, targetFor } from './calc'
import type { Food, Redemption, Target, Water, Workout } from './types'

/** 每完成一項任務前進的公尺數 */
export const TASK_M = 60
/** 每爬升這麼多公尺就是一個里程，得 1 點 */
export const MILESTONE_M = 300
export const SUMMIT_POINTS = 3
/** 一張集點卡的格數 */
export const CARD = 10

export const MOUNTAINS = [
  { name: '合歡山', height: 3417 },
  { name: '奇萊主山', height: 3560 },
  { name: '南湖大山', height: 3742 },
  { name: '雪山', height: 3886 },
  { name: '玉山', height: 3952 },
]

export interface Task { id: string; label: string; detail: string; done: boolean }
export interface DayData { foods: Food[]; water: Water[]; workouts: Workout[]; target?: Target }

const n = (v: number) => Math.round(v).toLocaleString('zh-TW')

/** 只獎勵記錄與照顧身體，刻意不獎勵少吃或體重下降。 */
export function tasksFor({ foods, water, workouts, target }: DayData): Task[] {
  const meals = new Set(foods.map((f) => f.meal)).size
  const protein = sumMacros(foods).protein
  const ml = water.reduce((a, w) => a + w.ml, 0)
  const minutes = workouts.reduce((a, w) => a + w.minutes, 0)
  const goalP = target?.protein ?? Infinity
  const goalW = target?.water ?? Infinity
  return [
    { id: 'meals', label: '記錄 2 餐', detail: meals >= 2 ? `已記錄 ${meals} 餐` : `還差 ${2 - meals} 餐`, done: meals >= 2 },
    { id: 'protein', label: '蛋白質達標', detail: `${n(protein)}／${n(target?.protein ?? 0)} g`, done: protein >= goalP },
    { id: 'water', label: '喝水達標', detail: `${n(ml)}／${n(target?.water ?? 0)} ml`, done: ml >= goalW },
    { id: 'move', label: '運動或散步', detail: minutes ? `${n(minutes)} 分鐘` : '還沒記錄', done: minutes > 0 },
  ]
}

export interface Stamp { mountain: string; altitude: number; summit: boolean }
export interface Progress {
  mountain: (typeof MOUNTAINS)[number]
  index: number
  altitude: number
  summits: number
  /** 距離下一次得點的公尺數 */
  toNext: number
  nextIsSummit: boolean
  /** 每一點一筆，依取得順序排列 */
  stamps: Stamp[]
}

export function progress(totalM: number): Progress {
  let left = totalM
  let summits = 0
  const stamps: Stamp[] = []
  for (;;) {
    const mountain = MOUNTAINS[summits % MOUNTAINS.length]
    const reached = Math.min(left, mountain.height)
    for (let a = MILESTONE_M; a <= reached && a < mountain.height; a += MILESTONE_M)
      stamps.push({ mountain: mountain.name, altitude: a, summit: false })
    if (left < mountain.height) {
      const mark = (Math.floor(left / MILESTONE_M) + 1) * MILESTONE_M
      const next = Math.min(mark, mountain.height)
      return { mountain, index: summits % MOUNTAINS.length, altitude: left, summits, toNext: next - left, nextIsSummit: next === mountain.height, stamps }
    }
    for (let i = 0; i < SUMMIT_POINTS; i++) stamps.push({ mountain: mountain.name, altitude: mountain.height, summit: true })
    left -= mountain.height
    summits++
  }
}

/** 由全部紀錄推算累計公尺數；不另存分數，所以補登、修改與還原備份都會自動反映。 */
export function totalMeters(foods: Food[], water: Water[], workouts: Workout[], targets: Target[]): number {
  const days = new Map<string, DayData>()
  const day = (date: string) => {
    let d = days.get(date)
    if (!d) days.set(date, (d = { foods: [], water: [], workouts: [], target: targetFor(targets, date) }))
    return d
  }
  for (const f of foods) day(f.date).foods.push(f)
  for (const w of water) day(w.date).water.push(w)
  for (const w of workouts) day(w.date).workouts.push(w)
  let done = 0
  for (const d of days.values()) done += tasksFor(d).filter((t) => t.done).length
  return done * TASK_M
}

export interface Wallet { balance: number; fullCards: number; current: Stamp[] }
export function wallet(stamps: Stamp[], redemptions: Redemption[]): Wallet {
  const spent = redemptions.reduce((a, r) => a + r.cards * CARD, 0)
  const balance = Math.max(0, stamps.length - spent)
  const fullCards = Math.floor(balance / CARD)
  const rest = balance % CARD
  return { balance, fullCards, current: rest ? stamps.slice(-rest) : [] }
}
