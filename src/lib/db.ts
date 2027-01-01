import Dexie, { type EntityTable } from 'dexie'
import type { Body, Favorite, Food, Meal, Photo, Profile, Redemption, Reward, Target, Water, Workout } from './types'
import { addDays } from './dates'
import { progress, totalMeters, wallet } from './game'

export type AiModel = 'claude-opus-5-6' | 'claude-sonnet-5-6'
export interface KV {
  profile: Profile
  lastBackup: number
  firstUse: number
  apiKey: string
  aiModel: AiModel
  skipInstall: boolean
}

class DB extends Dexie {
  kv!: EntityTable<{ key: string; value: unknown }, 'key'>
  targets!: EntityTable<Target, 'effectiveDate'>
  foods!: EntityTable<Food, 'id'>
  favorites!: EntityTable<Favorite, 'id'>
  body!: EntityTable<Body, 'date'>
  water!: EntityTable<Water, 'id'>
  workouts!: EntityTable<Workout, 'id'>
  photos!: EntityTable<Photo, 'id'>
  rewards!: EntityTable<Reward, 'id'>
  redemptions!: EntityTable<Redemption, 'id'>
  constructor() {
    super('fatloss')
    // 之後改結構時新增 version(3).stores().upgrade()，不要修改或刪除既有版本，舊資料才會自動升級。
    this.version(1).stores({
      kv: 'key',
      targets: 'effectiveDate',
      foods: 'id, date',
      favorites: 'id, name',
      body: 'date',
      water: 'id, date',
      workouts: 'id, date',
      photos: 'id, date, kind',
    })
    this.version(2).stores({ rewards: 'id', redemptions: 'id, date' })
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

/** 更新當天身體數據；欄位為 undefined 時清除，全空則刪除該日。 */
export function saveBody(date: string, patch: Omit<Body, 'date'>) {
  return db.transaction('rw', db.body, async () => {
    const next: Body = { ...(await db.body.get(date)), ...patch, date }
    for (const k of ['weight', 'fatPct', 'waist'] as const) if (next[k] === undefined) delete next[k]
    if (Object.keys(next).length === 1) await db.body.delete(date)
    else await db.body.put(next)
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
  return db.transaction('rw', [db.foods, db.water, db.workouts, db.targets, db.redemptions], async () => {
    const total = totalMeters(await db.foods.toArray(), await db.water.toArray(), await db.workouts.toArray(), await db.targets.toArray())
    const { fullCards } = wallet(progress(total).stamps, await db.redemptions.toArray())
    if (fullCards < reward.cards) return false
    await db.redemptions.add({ id: newId(), name: reward.name, cards: reward.cards, date, createdAt: Date.now() })
    return true
  })
}

export function clearAll() {
  return db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())))
}
