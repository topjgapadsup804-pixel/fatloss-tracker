import { describe, expect, it } from 'vitest'
import { bmr, calibrate, forecast, movingAverage, parseNum, plan, recommendDate, scaleItem, steadyWeight, targetFor } from '../src/lib/calc'
import { addDays, diffDays, label, toKey } from '../src/lib/dates'
import type { Food, Profile, Target } from '../src/lib/types'

const profile: Profile = { sex: 'male', birthYear: 1987, heightCm: 175, activity: 'light', targetWeight: 72, targetDate: '2027-06-01' }

describe('日期', () => {
  it('跨月、跨年、閏日', () => {
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(diffDays('2026-12-31', '2027-03-01')).toBe(60)
  })
  it('使用當地時間，深夜不會跑到別天', () => {
    expect(toKey(new Date(2027, 0, 1, 0, 5))).toBe('2027-01-01')
    expect(toKey(new Date(2027, 0, 1, 23, 55))).toBe('2027-01-01')
  })
  it('標籤', () => {
    expect(label('2027-01-01', '2027-01-01')).toBe('今天 1月1日')
    expect(label('2026-12-31', '2027-01-01')).toBe('昨天 12月31日')
  })
})

describe('熱量計畫', () => {
  it('Mifflin-St Jeor', () => {
    expect(bmr('male', 80, 175, 40)).toBe(1698.75)
    expect(bmr('female', 60, 160, 30)).toBe(1289)
  })
  it('合理目標不警告', () => {
    const p = plan(profile, 78, '2027-01-01')
    expect(p.saferDate).toBeNull()
    expect(p.target.kcal).toBe(2010) // 2308 − 6×7700÷151 ＝ 2002，進位到 10
    expect(p.target.protein).toBe(130)
  })
  it('太急的目標會警告、熱量不低於 BMR，且延後後的日期不再警告', () => {
    const p = plan({ ...profile, targetDate: '2027-01-20' }, 78, '2027-01-01')
    expect(p.tooFast && p.belowBmr).toBe(true)
    expect(p.target.kcal).toBeGreaterThanOrEqual(p.bmr)
    const q = plan({ ...profile, targetDate: p.saferDate! }, 78, '2027-01-01')
    expect(q.saferDate).toBeNull()
  })
  it('推薦日期：每週 0.5%，照著走不會警告', () => {
    // 78 kg 每週 0.39 kg，減 6 kg 約 107.7 天
    expect(recommendDate(profile, 78, '2027-01-01')).toMatchObject({ date: addDays('2027-01-01', 108), weeklyKg: expect.closeTo(0.39) })
    // 久坐、體重重時也不超過基礎代謝的界線
    for (const [w, goal] of [[78, 72], [150, 80], [45, 42]] as const) {
      const p = { ...profile, sex: 'female' as const, activity: 'sedentary' as const, targetWeight: goal }
      const r = plan({ ...p, targetDate: recommendDate(p, w, '2027-01-01')!.date }, w, '2027-01-01')
      expect(r.saferDate).toBeNull()
    }
  })
  it('目標不低於目前體重時不推薦', () => expect([78, 80].map((targetWeight) => recommendDate({ ...profile, targetWeight }, 78, '2027-01-01'))).toEqual([null, null]))
  it('目標過輕時提醒', () => expect(plan({ ...profile, targetWeight: 50 }, 78, '2027-01-01').lowBmi).toBe(true))
  it('改目標不影響過去', () => {
    const t = (effectiveDate: string, kcal: number) => ({ effectiveDate, kcal }) as Target
    const list = [t('2027-01-10', 1700), t('2027-01-01', 1800)]
    expect(targetFor(list, '2027-01-09')?.kcal).toBe(1800)
    expect(targetFor(list, '2027-01-10')?.kcal).toBe(1700)
    expect(targetFor(list, '2026-12-01')?.kcal).toBe(1800)
  })
})

describe('趨勢', () => {
  it('7 日平均依日曆天，不受漏記影響', () => {
    const r = movingAverage([{ date: '2027-01-08', value: 76 }, { date: '2027-01-01', value: 80 }, { date: '2027-01-02', value: 78 }])
    expect(r.map((p) => p.value)).toEqual([80, 79, 77])
  })
  const series = (n: number, step: number) => Array.from({ length: n }, (_, i) => ({ date: addDays('2027-01-01', i), value: 80 + step * i }))
  it('未滿 14 天不預估', () => expect(forecast(series(13, -0.1), 72, '2027-01-13').kind).toBe('insufficient'))
  it('依趨勢預估', () => {
    const f = forecast(series(21, -0.1), 77, '2027-01-21')
    expect(f).toMatchObject({ kind: 'date', date: '2027-01-31' })
  })
  it('上升與達標', () => {
    expect(forecast(series(21, 0.1), 72, '2027-01-21').kind).toBe('notLosing')
    expect(forecast(series(21, -0.5), 72, '2027-01-21').kind).toBe('reached')
  })
})

describe('體重浮動與 TDEE 校正', () => {
  const today = '2027-02-01'
  const ago = (i: number) => addDays(today, -i)
  const all = Array.from({ length: 28 }, (_, i) => i + 1)
  const foods = all.map((i) => ({ id: 'f' + i, date: ago(i), kcal: 1800, protein: 0, fat: 0, carbs: 0 }) as Food)
  const days = all.map((i) => ({ date: ago(i), closed: true }))
  const points = all.map((i) => ({ date: ago(i), value: 75 + (1.2 / 28) * i }))
  const current = { tdee: 2280, bmr: 1660, cap: 620, weight: 76 }
  const run = (o: object = {}) => calibrate({ points, foods, days, today, current, ...o })

  it('取最後 7 天平均，單日水腫影響小', () => {
    expect(steadyWeight([])).toBeUndefined()
    expect(steadyWeight([1, 2, 3, 4, 5, 6, 7].map((i) => ({ date: ago(7 - i), value: i === 7 ? 62 : 60 })))).toBe(60.3)
  })
  it('吃 1,800、4 週降 1.2 kg，實際 TDEE 2,130', () => expect(run()).toMatchObject({ kind: 'ok', tdee: 2130, intake: 1800, suggest: true }))
  it('差距不到 100 不建議', () => expect(run({ current: { ...current, tdee: 2200 } })).toMatchObject({ tdee: 2130, suggest: false }))
  it('今天和 28 天前的紀錄不影響', () => {
    const extra = [0, 29].map((i) => ({ ...foods[0], id: 'x' + i, date: ago(i), kcal: 9000 }))
    expect(run({ foods: [...foods, ...extra], days: [...days, { date: ago(0), closed: true }, { date: ago(29), closed: true }], points: [...points, { date: ago(0), value: 90 }] })).toEqual(run())
  })
  it('結算滿 24 天才算，未結算與待評估的日子不算', () => {
    expect(run({ days: days.slice(4) }).kind).toBe('ok')
    expect(run({ days: days.slice(5) })).toEqual({ kind: 'insufficient', closed: 23, weeks: 4 })
    expect(run({ foods: foods.map((f, i) => (i < 5 ? { ...f, pending: true } : f)) })).toMatchObject({ kind: 'insufficient', closed: 23 })
  })
  it('每週都要量 3 次', () => {
    expect(run({ points: points.filter((_, i) => i % 7 < 3) }).kind).toBe('ok')
    expect(run({ points: points.filter((_, i) => i >= 5) })).toMatchObject({ kind: 'insufficient', weeks: 3 })
  })
  it('低於基礎代謝時不建議', () => expect(run({ foods: foods.map((f) => ({ ...f, kcal: 900 })) }).kind).toBe('odd'))
})

it('份量等比例重算', () => {
  const i = { name: '飯', portion: '一碗', grams: 200, kcal: 280, kcalLow: 240, kcalHigh: 320, protein: 5, fat: 1, carbs: 62 }
  expect(scaleItem(i, 100)).toMatchObject({ grams: 100, kcal: 140, kcalLow: 120, kcalHigh: 160, carbs: 31 })
})
it('數字輸入', () => {
  expect(parseNum('７２.5')).toBe(72.5)
  expect(parseNum('72,5')).toBe(72.5)
  expect(parseNum(' ')).toBeNull()
  for (const x of ['-1', 'abc', '1e5', '1.2.3']) expect(parseNum(x)).toBeNaN()
  expect(parseNum('999', 25, 350)).toBeNaN()
})
