import 'fake-indexeddb/auto'
import { beforeEach, expect, it } from 'vitest'
import { csvCell, makeBackup, makeCsv, readBackup, restoreBackup } from '../src/lib/backup'
import { clearAll, copyYesterday, db, getKV, saveBody, saveFood, setKV } from '../src/lib/db'
import type { Food, Photo } from '../src/lib/types'

const food: Food = { id: 'f1', date: '2027-01-01', meal: 'lunch', name: '雞胸便當', kcal: 620, protein: 39, fat: 15, carbs: 70, createdAt: 1, photoId: 'p1' }
const photo = (id: string, n: number): Photo => ({ id, date: '2027-01-01', kind: 'meal', mime: 'image/jpeg', data: new Uint8Array([n, 2, 3]).buffer })
const bytes = async (id: string) => [...new Uint8Array((await db.photos.get(id))!.data)]

beforeEach(async () => {
  await clearAll()
  await setKV('profile', { sex: 'male', birthYear: 1987, heightCm: 175, activity: 'light', targetWeight: 72, targetDate: '2027-06-01' })
  await setKV('apiKey', 'sk-ant-SECRET')
  await saveFood(food, photo('p1', 1), true)
  await saveBody('2027-01-02', { weight: 77.8 })
})

it('完整備份可還原，且不含金鑰', async () => {
  const before = await db.foods.toArray()
  const file = await makeBackup(true)
  expect(new TextDecoder('latin1').decode(await file.arrayBuffer())).not.toContain('SECRET')
  await clearAll()
  const b = await readBackup(file)
  expect([b.from, b.to]).toEqual(['2027-01-01', '2027-01-02'])
  await restoreBackup(b)
  expect(await db.foods.toArray()).toEqual(before)
  expect(await bytes('p1')).toEqual([1, 2, 3])
  expect((await db.body.get('2027-01-02'))?.weight).toBe(77.8)
  expect((await getKV('profile'))?.targetWeight).toBe(72)
  expect(await db.favorites.count()).toBe(1)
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

it('更換照片會刪掉舊照片', async () => {
  await saveFood({ ...food, photoId: 'p3' }, photo('p3', 3))
  expect(await db.photos.toCollection().primaryKeys()).toEqual(['p3'])
})

it('複製前一天同一餐，不共用照片', async () => {
  expect(await copyYesterday('2027-01-02', 'lunch')).toBe(1)
  const [c] = await db.foods.where('date').equals('2027-01-02').toArray()
  expect(c).toMatchObject({ name: '雞胸便當', kcal: 620 })
  expect(c.photoId).toBeUndefined()
})

it('CSV', async () => {
  expect(csvCell('=1+1')).toBe("'=1+1")
  expect(csvCell('a,"b"')).toBe('"a,""b"""')
  const [daily, detail] = await makeCsv()
  expect(await daily.text()).toContain('2027-01-01,620,39,15,70')
  expect(await daily.text()).toContain('2027-01-02,,,,,,,77.8')
  expect(await detail.text()).toContain('午餐,雞胸便當')
})
