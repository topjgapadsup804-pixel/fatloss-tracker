import { expect, it } from 'vitest'
import { energy } from '../src/lib/calc'
import { addDays, weekStart } from '../src/lib/dates'
import { ledger, parseSteps, priceToPoints, weeksTo, type Records } from '../src/lib/game'
import type { Day, Food, Gym, Meal, Redemption, Target } from '../src/lib/types'

const target: Target = { effectiveDate: '2026-12-01', kcal: 1800, protein: 100, fat: 50, carbs: 200, water: 2000, tdee: 2280, bmr: 1660, cap: 620, weight: 76 }
const food = (date: string, kcal: number, protein = 0, meal: Meal = 'lunch'): Food => ({ id: date + meal + kcal, date, meal, name: 'x', kcal, protein, fat: 0, carbs: 0, createdAt: 1 })
const gym = (date: string): Gym => ({ id: date + Math.random(), date, photoId: 'p', createdAt: 1 })
const run = (r: Partial<Records>) => ledger({ start: '2026-12-27', foods: [], gyms: [], days: [], targets: [target], redemptions: [], ...r })
const closed = (...d: string[]): Day[] => d.map((date) => ({ date, closed: true }))
const d = (i: number) => addDays('2026-12-27', i)
const sumOn = (led: ReturnType<typeof run>, date: string) => led.entries.filter((e) => e.date === date).reduce((a, e) => a + e.delta, 0)

it('規劃檔 2.5 的一週範例', () => {
  const led = run({
    foods: [food(d(0), 1980, 100), food(d(1), 1880, 100), food(d(2), 3300), food(d(3), 1800, 100), food(d(3), 1200, 0, 'dinner'), food(d(4), 1500, 100), food(d(5), 1700, 100), food(d(6), 2600)],
    gyms: [gym(d(0)), gym(d(2)), gym(d(4))],
    days: [...closed(d(0), d(1), d(2), d(4), d(6)), { date: d(3), closed: true, cheat: 'dinner' }],
  })
  expect([0, 1, 2, 3, 4, 5, 6].map((i) => sumOn(led, d(i)))).toEqual([2, 2, -1, 1, 3, 1, 0])
  expect(led.balance).toBe(8)
  expect(led.deficitCarry).toBe(320)
})
it('赤字 300＋400 得 1 點，剩 200；沒結算不計，補按後計入', () => {
  const foods = [food(d(0), 1980), food(d(1), 1880)]
  expect(run({ foods, days: closed(d(0), d(1)) })).toMatchObject({ balance: 1, deficitCarry: 200 })
  expect(run({ foods, days: closed(d(0)) })).toMatchObject({ balance: 0, deficitCarry: 300 })
  expect(run({ foods: [...foods, { ...food(d(1), 0), id: 'p', pending: true }], days: closed(d(0), d(1)) }).deficitCarry).toBe(300)
  expect(run({ days: closed(d(0)) }).deficitCarry).toBe(0)
})
it('赤字有每日上限', () => expect(run({ foods: [food(d(0), 300)], days: closed(d(0)) })).toMatchObject({ balance: 1, deficitCarry: 120 }))
it('超過 499 不扣、500 扣 1、1,000 扣 2；扣到 0 為止', () => {
  const gyms = [0, 1, 2, 3].map((i) => gym(d(i)))
  const after = (over: number) => run({ gyms, foods: [food(d(4), 2280 + over)] }).balance
  expect([499, 500, 999, 1000, 9000].map(after)).toEqual([4, 3, 3, 2, 0])
  expect(run({ foods: [food(d(0), 5000)], gyms: [gym(d(1))] }).balance).toBe(1)
})
it('蛋白質與健身一天最多各 1 點；開始日之前不算', () => {
  expect(run({ foods: [food(d(0), 500, 90), food(d(0), 500, 90, 'dinner')], gyms: [gym(d(0)), gym(d(0))] }).balance).toBe(2)
  expect(run({ gyms: [gym(d(-1))], days: [{ date: d(-1), steps: 30000 }] })).toMatchObject({ balance: 0, stepsCarry: 0 })
})
it('放縱餐只免扣那一餐，同一週只認一次，週日重新計算', () => {
  const foods = [food(d(1), 2200), food(d(1), 1500, 0, 'dinner')]
  const gyms = [gym(d(0)), gym(d(1))]
  expect(run({ foods, gyms }).lost).toBe(2)
  expect(run({ foods, gyms, days: [{ date: d(1), cheat: 'dinner' }] }).lost).toBe(0)
  expect(run({ foods: [...foods, food(d(1), 900, 0, 'snack')], gyms, days: [{ date: d(1), cheat: 'dinner' }] }).lost).toBe(1)
  const twice = (i: number) => run({ foods: [...foods, food(d(i), 2800, 0, 'dinner')], gyms, days: [{ date: d(1), cheat: 'dinner' }, { date: d(i), cheat: 'dinner' }] }).lost
  expect([twice(6), twice(7)]).toEqual([1, 0])
})
it('一週從週日開始，跨年正確', () => {
  expect(weekStart('2027-01-02')).toBe('2026-12-27')
  expect(weekStart('2027-01-03')).toBe('2027-01-03')
})
it('步數可跨日累積', () => {
  expect(run({ days: [{ date: d(0), steps: 12000 }, { date: d(1), steps: 9000 }] })).toMatchObject({ balance: 1, stepsCarry: 1000 })
  expect(run({ days: [{ date: d(0), steps: 41000 }] }).balance).toBe(2)
})
it('兌換後扣點；TDEE 依日期適用', () => {
  const r: Redemption = { id: 'r', name: '電影', points: 2, date: d(2), createdAt: 1 }
  expect(run({ gyms: [gym(d(0)), gym(d(1)), gym(d(2))], redemptions: [r] }).balance).toBe(1)
  const foods = [food(d(0), 1780)], days = closed(d(0))
  expect(run({ foods, days, targets: [target, { ...target, effectiveDate: d(1), tdee: 1800 }] }).balance).toBe(1)
})
it('價格換算與預估', () => {
  expect([priceToPoints(325, 10), priceToPoints(320, 10), priceToPoints(1, 10)]).toEqual([33, 32, 1])
  const led = run({ gyms: Array.from({ length: 14 }, (_, i) => gym(d(i))) })
  expect(weeksTo(28, led, d(13))).toBe(2)
  expect(weeksTo(28, led, d(12))).toBeNull()
  expect(weeksTo(10, led, d(13))).toBe(0)
})
it('讀取捷徑複製的步數', () => {
  expect(parseSteps('6240')).toEqual({ steps: 6240 })
  expect(parseSteps('步數 6,240 步')).toEqual({ steps: 6240 })
  expect(parseSteps('120 count\n35 count\n1,000.4 count')).toEqual({ steps: 1155 })
  expect(parseSteps('2027/1/2\n8000')).toEqual({ steps: 8000, date: '2027-01-02' })
  for (const x of ['', '沒有資料', '2027年1月2日 下午3:20 500', '999999']) expect(parseSteps(x)).toBeNull()
})
it('每日赤字上限取較小者', () => {
  const p = { sex: 'female', birthYear: 1997, heightCm: 160, activity: 'light', targetWeight: 55, targetDate: '2027-06-01' } as const
  expect(energy(p, 60, '2027-01-02')).toEqual({ bmr: 1289, tdee: 1772, cap: 483, weight: 60 })
  expect(energy(p, 60, '2027-01-02', 2100).cap).toBe(660)
  expect(energy(p, 60, '2027-01-02', 1200).cap).toBe(0)
})
