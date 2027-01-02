import Dexie, { type EntityTable } from 'dexie'
import type { Body, Day, Favorite, Food, Gym, Meal, Photo, Profile, Redemption, Reward, Target, Theme, Water } from './types'
import { calibrate, CALIBRATE, targetFor, type Calibration, type Point } from './calc'
import { addDays, weekStart } from './dates'
import { ledger, type Ledger } from './game'

export type AiModel = 'claude-opus-5-6' | 'claude-sonnet-5-6'
export interface KV {
  profile: Profile
  /** 開始計算點數的日期 */
  start: string
  lastBackup: number
  firstUse: number
  apiKey: string
  aiModel: AiModel
  skipInstall: boolean
  /** 1 點等於多少元 */
  rate: number
  goalReward: string
  theme: Theme
}
export const DEFAULT_RATE = 10

class DB extends Dexie {
  kv!: EntityTable<{ key: string; value: unknown }, 'key'>
  targets!: EntityTable<Target, 'effectiveDate'>
  foods!: EntityTable<Food, 'id'>
  favorites!: EntityTable<Favorite, 'id'>
  body!: EntityTable<Body, 'date'>
  water!: EntityTable<Water, 'id'>
  gyms!: EntityTable<Gym, 'id'>
  days!: EntityTable<Day, 'date'>
  photos!: EntityTable<Photo, 'id'>
  rewards!: EntityTable<Reward, 'id'>
  redemptions!: EntityTable<Redemption, 'id'>
  constructor() {
    super('fatloss-planner')
    // 之後改結構時新增 version(2).stores().upgrade()，不要修改或刪除既有版本，舊資料才會自動升級。
    this.version(1).stores({
      kv: 'key',
      targets: 'effectiveDate',
      foods: 'id, date',
      favorites: 'id, name',
      body: 'date',
      water: 'id, date',
      gyms: 'id, date',
      days: 'date',
      photos: 'id, date, kind',
      rewards: 'id',
      redemptions: 'id, date',
    })
  }
}
export const db = new DB()

/** crypto.randomUUID 只在 HTTPS 可用，這裡不依賴它。 */
export const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')

export async function getKV<K extends keyof KV>(key: K): Promise<KV[K] | undefined> {
  return (await db.kv.get(key))?.value as KV[K] | undefined
}
export const setKV = <K extends keyof KV>(key: K, value: KV[K]) => db.kv.put({ key, value })

const LEDGER_TABLES = [db.kv, db.foods, db.gyms, db.days, db.targets, db.redemptions]
export async function loadLedger(today: string): Promise<Ledger> {
  const [start, foods, gyms, days, targets, redemptions] = await Promise.all([
    getKV('start'), db.foods.toArray(), db.gyms.toArray(), db.days.toArray(), db.targets.toArray(), db.redemptions.toArray(),
  ])
  return ledger({ start: start ?? today, foods, gyms, days, targets, redemptions })
}

export const weightPoints = (body: Body[]): Point[] =>
  body.filter((b) => b.weight !== undefined).map((b) => ({ date: b.date, value: b.weight! }))

/** 依最近 28 天的紀錄估算實際 TDEE */
export async function loadCalibration(today: string): Promise<Calibration | undefined> {
  const from = addDays(today, -CALIBRATE.days)
  const [foods, days, body, targets] = await Promise.all([
    db.foods.where('date').between(from, today).toArray(), db.days.where('date').between(from, today).toArray(),
    db.body.where('date').between(from, today).toArray(), db.targets.toArray(),
  ])
  const current = targetFor(targets, today)
  return current && calibrate({ points: weightPoints(body), foods, days, today, current })
}

/** 更新當天身體數據；欄位為 undefined 時清除，全空則刪除該日。 */
export function saveBody(date: string, patch: Omit<Body, 'date'>) {
  return db.transaction('rw', db.body, async () => {
    const next: Body = { ...(await db.body.get(date)), ...patch, date }
    for (const k of ['weight', 'fatPct', 'waist', 'photoId'] as const) if (next[k] === undefined) delete next[k]
    if (Object.keys(next).length === 1) await db.body.delete(date)
    else await db.body.put(next)
  })
}

/** 體重照每天一張；不給 data 就是移除。 */
export function saveWeightPhoto(date: string, data?: ArrayBuffer) {
  return db.transaction('rw', db.body, db.photos, async () => {
    const old = (await db.body.get(date))?.photoId
    if (old) await db.photos.delete(old)
    const id = data && newId()
    if (data) await db.photos.put({ id: id!, date, kind: 'weight', mime: 'image/jpeg', data })
    await saveBody(date, { photoId: id })
  })
}

export function saveGym(date: string, data: ArrayBuffer, old?: Gym) {
  return db.transaction('rw', db.gyms, db.photos, async () => {
    if (old) await db.photos.delete(old.photoId)
    const photoId = newId()
    await db.photos.put({ id: photoId, date, kind: 'gym', mime: 'image/jpeg', data })
    await db.gyms.put({ id: old?.id ?? newId(), date, photoId, createdAt: old?.createdAt ?? Date.now() })
  })
}
export function deleteGym(g: Gym) {
  return db.transaction('rw', db.gyms, db.photos, async () => {
    await db.gyms.delete(g.id)
    await db.photos.delete(g.photoId)
  })
}

export function saveDay(date: string, patch: Omit<Day, 'date'>) {
  return db.transaction('rw', db.days, async () => {
    const next: Day = { ...(await db.days.get(date)), ...patch, date }
    for (const k of ['closed', 'cheat', 'steps'] as const) if (!next[k]) delete next[k]
    if (Object.keys(next).length === 1) await db.days.delete(date)
    else await db.days.put(next)
  })
}

/** 這一週（週日到週六）用掉放縱餐的那天 */
export async function cheatOfWeek(date: string): Promise<Day | undefined> {
  const from = weekStart(date)
  return db.days.where('date').between(from, addDays(from, 6), true, true).filter((d) => !!d.cheat).first()
}
/** 每週一次；這週已用在別天時回傳 false。meal 省略代表取消。 */
export function setCheat(date: string, meal?: Meal): Promise<boolean> {
  return db.transaction('rw', db.days, async () => {
    const used = await cheatOfWeek(date)
    if (meal && used && used.date !== date) return false
    await saveDay(date, { cheat: meal })
    return true
  })
}

export function saveFood(food: Food, photo?: Photo, favorite = false) {
  return db.transaction('rw', db.foods, db.photos, db.favorites, async () => {
    const old = await db.foods.get(food.id)
    if (old?.photoId && old.photoId !== food.photoId) await db.photos.delete(old.photoId)
    if (photo) await db.photos.put(photo)
    await db.foods.put(food)
    if (favorite) {
      const { name, kcal, protein, fat, carbs } = food
      const same = await db.favorites.where('name').equals(name).first()
      await db.favorites.put({ id: same?.id ?? newId(), uses: same?.uses ?? 0, name, kcal, protein, fat, carbs })
    }
  })
}

export function deleteFood(food: Food) {
  return db.transaction('rw', db.foods, db.photos, async () => {
    await db.foods.delete(food.id)
    if (food.photoId) await db.photos.delete(food.photoId)
  })
}

export function copyYesterday(date: string, meal: Meal): Promise<number> {
  return db.transaction('rw', db.foods, async () => {
    const src = (await db.foods.where('date').equals(addDays(date, -1)).toArray()).filter(
      (f) => f.meal === meal && !f.pending,
    )
    const now = Date.now()
    await db.foods.bulkAdd(
      src.map(({ photoId: _photo, ...f }, i) => ({ ...f, id: newId(), date, createdAt: now + i })),
    )
    return src.length
  })
}

/** 體態照每天每個角度只留一張。 */
export function saveBodyPhoto(photo: Photo) {
  return db.transaction('rw', db.photos, async () => {
    const old = await db.photos
      .where('date').equals(photo.date)
      .filter((p) => p.kind === 'body' && p.angle === photo.angle)
      .primaryKeys()
    await db.photos.bulkDelete(old)
    await db.photos.put(photo)
  })
}

/** 兌換前在交易內重新計算點數，避免連點造成重複扣點。 */
export function redeem(reward: Reward, date: string): Promise<boolean> {
  return db.transaction('rw', LEDGER_TABLES, async () => {
    if ((await loadLedger(date)).balance < reward.points) return false
    await db.redemptions.add({ id: newId(), name: reward.name, points: reward.points, date, createdAt: Date.now() })
    if ((await getKV('goalReward')) === reward.id) await db.kv.delete('goalReward')
    return true
  })
}

export function clearAll() {
  return db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())))
}
