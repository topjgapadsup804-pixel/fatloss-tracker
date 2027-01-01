import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { expect, it } from 'vitest'
import { MOUNTAINS, progress, tasksFor, totalMeters, wallet } from '../src/lib/game'
import type { Food, Meal, Target } from '../src/lib/types'

const food = (date: string, meal: Meal, protein = 0, kcal = 100): Food => ({ id: date + meal, date, meal, name: 'x', kcal, protein, fat: 0, carbs: 0, createdAt: 1 })
const target: Target = { effectiveDate: '2027-01-01', kcal: 1800, protein: 100, fat: 50, carbs: 200, water: 2000 }

it('任務依紀錄自動完成；吃得少不加分、超過熱量不扣分', () => {
  const day = (kcal: number) => tasksFor({ foods: [food('d', 'lunch', 60, kcal), food('d', 'dinner', 40, kcal)], water: [{ id: 'w', date: 'd', ml: 2000, createdAt: 1 }], workouts: [], target })
  expect(day(100).map((t) => t.done)).toEqual([true, true, true, false])
  expect(day(3000).map((t) => t.done)).toEqual([true, true, true, false])
  expect(tasksFor({ foods: [], water: [], workouts: [] }).some((t) => t.done)).toBe(false)
})
it('里程與登頂點數', () => {
  expect(progress(0)).toMatchObject({ altitude: 0, toNext: 300, stamps: [] })
  expect(progress(299).stamps).toHaveLength(0)
  expect(progress(300).stamps).toEqual([{ mountain: '合歡山', altitude: 300, summit: false }])
  expect(progress(3416)).toMatchObject({ toNext: 1, nextIsSummit: true })
  const s = progress(3417)
  expect(s.stamps).toHaveLength(14)
  expect(s).toMatchObject({ summits: 1, altitude: 0, mountain: { name: '奇萊主山' } })
  const all = MOUNTAINS.reduce((a, m) => a + m.height, 0)
  expect(progress(all)).toMatchObject({ summits: 5, index: 0, altitude: 0 })
})
it('點數只增不減', () => {
  let last = 0
  for (let m = 0; m < 40000; m += 60) { const n = progress(m).stamps.length; expect(n).toBeGreaterThanOrEqual(last); last = n }
})
it('累計跨日計算', () => {
  expect(totalMeters([food('2027-01-01', 'lunch'), food('2027-01-02', 'lunch')], [], [], [target])).toBe(0)
  expect(totalMeters([food('2027-01-01', 'lunch'), food('2027-01-01', 'dinner')], [], [{ id: 'k', date: '2027-01-02', type: '快走', minutes: 20, note: '' }], [target])).toBe(120)
})
it('集點卡與兌換', () => {
  const stamps = progress(3417).stamps
  const r = { id: 'r', name: 'x', cards: 1, date: 'd', createdAt: 1 }
  expect(wallet(stamps, [])).toMatchObject({ balance: 14, fullCards: 1 })
  expect(wallet(stamps, [r])).toMatchObject({ balance: 4, fullCards: 0 })
  expect(wallet(stamps, [r, r]).balance).toBe(0)
})
it('第 1 版資料庫升級後保留紀錄；連點只兌換一次；舊備份不清掉獎品', async () => {
  const v1 = new Dexie('fatloss')
  v1.version(1).stores({ kv: 'key', targets: 'effectiveDate', foods: 'id, date', favorites: 'id, name', body: 'date', water: 'id, date', workouts: 'id, date', photos: 'id, date, kind' })
  await v1.table('body').put({ date: '2027-01-01', weight: 77.8 })
  v1.close()
  const { db, redeem } = await import('../src/lib/db')
  const { makeBackup, readBackup, restoreBackup } = await import('../src/lib/backup')
  expect((await db.body.get('2027-01-01'))?.weight).toBe(77.8)
  await db.targets.put(target)
  for (let i = 10; i < 70; i++) await db.workouts.put({ id: `k${i}`, date: `2026-0${i < 40 ? 1 : 3}-${String(i < 40 ? i - 9 : i - 39).padStart(2, '0')}`, type: '快走', minutes: 20, note: '' })
  const reward = { id: 'r1', name: '電影', cards: 1 }
  await db.rewards.put(reward)
  const got = await Promise.all([redeem(reward, '2027-01-01'), redeem(reward, '2027-01-01')])
  expect(got.filter(Boolean)).toHaveLength(1)

  const { rewards, redemptions, ...old } = JSON.parse(await (await makeBackup(false)).text())
  expect([rewards.length, redemptions.length]).toEqual([1, 1])
  await restoreBackup(await readBackup(new Blob([JSON.stringify({ ...old, version: 1 })])))
  expect(await db.rewards.count()).toBe(1)
  await db.rewards.clear()
  await restoreBackup(await readBackup(new Blob([JSON.stringify({ ...old, rewards, redemptions })])))
  expect(await db.rewards.count()).toBe(1)
})
