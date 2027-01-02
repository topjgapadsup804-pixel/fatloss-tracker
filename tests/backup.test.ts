import 'fake-indexeddb/auto'
import { beforeEach, expect, it } from 'vitest'
import { csvCell, makeBackup, makeCsv, readBackup, restoreBackup } from '../src/lib/backup'
import { clearAll, copyYesterday, db, getKV, loadLedger, redeem, saveBody, saveDay, saveFood, saveGym, saveWeightPhoto, setCheat, setKV } from '../src/lib/db'
import type { Food, Photo } from '../src/lib/types'

const food: Food = { id: 'f1', date: '2027-01-01', meal: 'lunch', name: '雞胸便當', kcal: 620, protein: 39, fat: 15, carbs: 70, createdAt: 1, photoId: 'p1' }
const photo = (id: string, n: number): Photo => ({ id, date: '2027-01-01', kind: 'meal', mime: 'image/jpeg', data: new Uint8Array([n, 2, 3]).buffer })
const bytes = async (id: string) => [...new Uint8Array((await db.photos.get(id))!.data)]
const jpg = (n: number) => new Uint8Array([n]).buffer

beforeEach(async () => {
  await clearAll()
  await setKV('profile', { sex: 'female', birthYear: 1997, heightCm: 160, activity: 'light', targetWeight: 55, targetDate: '2027-06-01' })
  await setKV('start', '2027-01-01')
  await setKV('theme', { h: 292, c: 0.055, l: 0.52 })
  await setKV('apiKey', 'sk-ant-SECRET')
  await db.targets.put({ effectiveDate: '2027-01-01', kcal: 1500, protein: 30, fat: 50, carbs: 180, water: 1800, tdee: 1772, bmr: 1289, cap: 483, weight: 60 })
  await saveFood(food, photo('p1', 1), true)
  await saveBody('2027-01-02', { weight: 57.8 })
})
const dump = () => Promise.all(db.tables.filter((t) => t.name !== 'kv' && t.name !== 'photos').map((t) => t.toArray()))

it('完整備份可還原，紀錄、點數、照片一致，且不含金鑰', async () => {
  await saveGym('2027-01-01', jpg(7))
  await saveWeightPhoto('2027-01-02', jpg(8))
  await saveDay('2027-01-01', { closed: true, steps: 21000 })
  await setCheat('2027-01-02', 'dinner')
  await db.rewards.put({ id: 'r1', name: '電影', points: 1, price: 10 })
  await setKV('goalReward', 'r1')
  await redeem({ id: 'r9', name: '小獎', points: 1 }, '2027-01-02')
  const before = await dump(), balance = (await loadLedger('2027-01-02')).balance
  expect(balance).toBe(2) // 蛋白質＋健身＋步數−兌換；赤字 483 未滿 500
  const file = await makeBackup(true)
  expect(new TextDecoder('latin1').decode(await file.arrayBuffer())).not.toContain('SECRET')
  await clearAll()
  const b = await readBackup(file)
  expect([b.from, b.to]).toEqual(['2027-01-01', '2027-01-02'])
  await restoreBackup(b)
  expect(await dump()).toEqual(before)
  expect((await loadLedger('2027-01-02')).balance).toBe(balance)
  expect(await bytes('p1')).toEqual([1, 2, 3])
  expect(await db.photos.count()).toBe(3)
  expect([(await getKV('profile'))?.targetWeight, (await getKV('theme'))?.h, await getKV('goalReward')]).toEqual([55, 292, 'r1'])
})
it('快速備份不含金鑰，還原時保留現有照片與金鑰', async () => {
  const file = await makeBackup(false)
  expect(await file.text()).not.toContain('SECRET')
  await db.photos.put(photo('p2', 9))
  await db.foods.clear()
  await restoreBackup(await readBackup(file))
  expect(await db.foods.count()).toBe(1)
  expect(await db.photos.count()).toBe(2)
  expect(await getKV('apiKey')).toBe('sk-ant-SECRET')
})
it('拒絕壞檔與較新版本，現有資料不變', async () => {
  for (const t of ['hello', '{}', 'null', '{"app":"fatloss","version":1}', 'PK壞掉'])
    await expect(readBackup(new Blob([t]))).rejects.toThrow('不是有效')
  const data = JSON.parse(await (await makeBackup(false)).text())
  await expect(readBackup(new Blob([JSON.stringify({ ...data, version: 99 })]))).rejects.toThrow('較新的版本')
  expect(await db.foods.count()).toBe(1)
})
it('更換與移除照片會刪掉舊照片', async () => {
  await saveFood({ ...food, photoId: 'p3' }, photo('p3', 3))
  expect(await db.photos.toCollection().primaryKeys()).toEqual(['p3'])
  await saveWeightPhoto('2027-01-02', jpg(1))
  await saveWeightPhoto('2027-01-02', jpg(2))
  expect(await db.photos.count()).toBe(2)
  await saveWeightPhoto('2027-01-02')
  expect(await db.photos.count()).toBe(1)
  expect(await db.body.get('2027-01-02')).toEqual({ date: '2027-01-02', weight: 57.8 })
  await saveGym('2027-01-01', jpg(1))
  await saveGym('2027-01-01', jpg(2), (await db.gyms.toArray())[0])
  expect([await db.gyms.count(), await db.photos.count()]).toEqual([1, 2])
})
it('連點只兌換一次，點數不足不能兌換，取消後退點', async () => {
  await saveGym('2027-01-01', jpg(1))
  const r = { id: 'r1', name: '電影', points: 2 }
  expect((await Promise.all([redeem(r, '2027-01-02'), redeem(r, '2027-01-02')])).filter(Boolean)).toHaveLength(1)
  expect((await loadLedger('2027-01-02')).balance).toBe(0)
  await db.redemptions.clear()
  expect((await loadLedger('2027-01-02')).balance).toBe(2)
})
it('放縱餐一週一次，可取消改標，週日重來', async () => {
  expect(await setCheat('2026-12-30', 'dinner')).toBe(true)
  expect(await setCheat('2027-01-02', 'lunch')).toBe(false)
  expect(await setCheat('2026-12-30')).toBe(true)
  expect(await setCheat('2027-01-02', 'lunch')).toBe(true)
  expect(await setCheat('2027-01-03', 'lunch')).toBe(true)
})
it('步數重複匯入以新的為準，不影響結算', async () => {
  await saveDay('2027-01-01', { closed: true })
  await saveDay('2027-01-01', { steps: 3000 })
  await saveDay('2027-01-01', { steps: 8000 })
  expect(await db.days.get('2027-01-01')).toEqual({ date: '2027-01-01', closed: true, steps: 8000 })
})
it('複製前一天同一餐，不共用照片', async () => {
  expect(await copyYesterday('2027-01-02', 'lunch')).toBe(1)
  const [c] = await db.foods.where('date').equals('2027-01-02').toArray()
  expect(c).toMatchObject({ name: '雞胸便當', kcal: 620 })
  expect(c.photoId).toBeUndefined()
})
it('CSV', async () => {
  await saveDay('2027-01-02', { steps: 6240 })
  expect(csvCell('=1+1')).toBe("'=1+1")
  expect(csvCell('a,"b"')).toBe('"a,""b"""')
  const [daily, detail] = await makeCsv()
  expect(await daily.text()).toContain('2027-01-01,620,39,15,70')
  expect(await daily.text()).toContain('2027-01-02,,,,,,,6240,57.8')
  expect(await detail.text()).toContain('午餐,雞胸便當')
})
