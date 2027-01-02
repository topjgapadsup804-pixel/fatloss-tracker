import { strFromU8, strToU8, unzip, zip, type AsyncZippable } from 'fflate'
import * as z from 'zod/v4'
import { db } from './db'
import { addDays, todayKey } from './dates'
import { round, sumMacros } from './calc'
import { MEALS, type Photo } from './types'

z.config({ jitless: true })

export const BACKUP_VERSION = 1
const TABLES = ['targets', 'foods', 'favorites', 'body', 'water', 'gyms', 'days', 'rewards', 'redemptions'] as const
/** 會寫進備份的設定；API 金鑰刻意不在內 */
const SETTINGS = ['profile', 'start', 'rate', 'goalReward', 'theme'] as const
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const num = z.number().min(0)
const macros = { kcal: num, protein: num, fat: num, carbs: num }
const id = z.string().regex(/^[\w-]{1,64}$/)
const points = z.number().int().min(1)
const meal = z.enum(['breakfast', 'lunch', 'dinner', 'snack'])
const photoMeta = z.object({
  id, date: day, kind: z.enum(['body', 'meal', 'weight', 'gym']), angle: z.enum(['front', 'side', 'back']).optional(), mime: z.literal('image/jpeg'),
})
const Backup = z.object({
  app: z.literal('fatloss-planner'),
  version: z.number().int(),
  exportedAt: z.string(),
  settings: z.object({
    profile: z.object({
    sex: z.enum(['male', 'female']), birthYear: num, heightCm: num,
    activity: z.enum(['sedentary', 'light', 'moderate', 'high']), targetWeight: num, targetDate: day,
    }),
    start: day,
    rate: num.optional(),
    goalReward: id.optional(),
    theme: z.object({ h: num, c: num, l: num }).optional(),
  }),
  targets: z.array(z.object({ effectiveDate: day, water: num, tdee: num, bmr: num, cap: num, weight: num, ...macros })),
  foods: z.array(z.object({
    id, date: day, meal, name: z.string(), createdAt: num, photoId: id.optional(), pending: z.boolean().optional(), ...macros,
    items: z.array(z.object({ name: z.string(), portion: z.string(), grams: num, kcalLow: num, kcalHigh: num, ...macros })).optional(),
  })),
  favorites: z.array(z.object({ id, name: z.string(), uses: num, ...macros })),
  body: z.array(z.object({ date: day, weight: num.optional(), fatPct: num.optional(), waist: num.optional(), photoId: id.optional() })),
  water: z.array(z.object({ id, date: day, ml: num, createdAt: num })),
  gyms: z.array(z.object({ id, date: day, photoId: id, createdAt: num })),
  days: z.array(z.object({ date: day, closed: z.boolean().optional(), cheat: meal.optional(), steps: num.optional() })),
  rewards: z.array(z.object({ id, name: z.string(), points, price: num.optional() })),
  redemptions: z.array(z.object({ id, name: z.string(), points, date: day, createdAt: num })),
  /** null 代表快速備份，不含照片 */
  photos: z.array(photoMeta).nullable(),
})
type BackupData = z.infer<typeof Backup>

export interface ParsedBackup {
  data: BackupData
  photos: Photo[] | null
  from: string | null
  to: string | null
  records: number
}

async function collect(withPhotos: boolean): Promise<{ data: BackupData; photos: Photo[] }> {
  return db.transaction('r', db.tables, async () => {
    const photos = withPhotos ? await db.photos.toArray() : []
    const data: BackupData = {
      app: 'fatloss-planner',
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      settings: Object.fromEntries((await db.kv.bulkGet([...SETTINGS])).flatMap((x) => (x ? [[x.key, x.value]] : []))) as BackupData['settings'],
      targets: await db.targets.toArray(),
      foods: await db.foods.toArray(),
      favorites: await db.favorites.toArray(),
      body: await db.body.toArray(),
      water: await db.water.toArray(),
      gyms: await db.gyms.toArray(),
      days: await db.days.toArray(),
      rewards: await db.rewards.toArray(),
      redemptions: await db.redemptions.toArray(),
      photos: withPhotos ? photos.map(({ data: _d, ...m }) => m as z.infer<typeof photoMeta>) : null,
    }
    return { data, photos }
  })
}

export async function makeBackup(withPhotos: boolean): Promise<File> {
  const { data, photos } = await collect(withPhotos)
  const json = JSON.stringify(data)
  const name = `減脂備份-${todayKey()}`
  if (!withPhotos) return new File([json], `${name}.json`, { type: 'application/json' })
  const files: AsyncZippable = { 'data.json': strToU8(json) }
  for (const p of photos) files[`photos/${p.id}.jpg`] = [new Uint8Array(p.data), { level: 0 }]
  const out = await new Promise<Uint8Array>((ok, no) => zip(files, { level: 6 }, (e, d) => (e ? no(e) : ok(d))))
  return new File([out as Uint8Array<ArrayBuffer>], `${name}-含照片.zip`, { type: 'application/zip' })
}

const BAD = '這不是有效的減脂備份檔，現有資料沒有變動。'

export async function readBackup(file: Blob): Promise<ParsedBackup> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let files: Record<string, Uint8Array> | null = null
  let raw: unknown
  try {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      files = await new Promise<Record<string, Uint8Array>>((ok, no) => unzip(bytes, (e, d) => (e ? no(e) : ok(d))))
      raw = JSON.parse(strFromU8(files['data.json']))
    } else raw = JSON.parse(strFromU8(bytes))
  } catch {
    throw new Error(BAD)
  }
  const version = (raw as { version?: unknown } | null)?.version
  if (typeof version === 'number' && version > BACKUP_VERSION) throw new Error('這份備份來自較新的版本，請先更新 app 再還原。')
  const parsed = Backup.safeParse(raw)
  if (!parsed.success) throw new Error(BAD)
  const data = parsed.data
  let photos: Photo[] | null = null
  if (data.photos) {
    photos = data.photos.map((m) => {
      const b = files?.[`photos/${m.id}.jpg`]
      if (!b) throw new Error('備份檔缺少部分照片，可能沒有完整儲存。現有資料沒有變動。')
      return { ...m, data: b.slice().buffer as ArrayBuffer }
    })
  }
  const lists = [data.foods, data.body, data.water, data.gyms, data.days, data.redemptions]
  const dates = lists.flatMap((l) => l.map((r) => r.date)).sort()
  return { data, photos, from: dates[0] ?? null, to: dates.at(-1) ?? null, records: dates.length }
}

/** 全部成功或全部不變。快速備份不動手機裡現有的照片。 */
export function restoreBackup({ data, photos }: ParsedBackup) {
  return db.transaction('rw', db.tables, async () => {
    for (const name of TABLES) {
      await db.table(name).clear()
      await db.table(name).bulkPut(data[name])
    }
    if (photos) {
      await db.photos.clear()
      await db.photos.bulkPut(photos)
    }
    for (const k of SETTINGS) {
      const v = data.settings[k]
      if (v !== undefined) await db.kv.put({ key: k, value: v })
      else await db.kv.delete(k)
    }
  })
}

/** 防止文字欄位被試算表當成公式執行。 */
export const csvCell = (v: string | number | undefined) => {
  if (v === undefined) return ''
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

export async function makeCsv(): Promise<File[]> {
  const { data } = await collect(false)
  const foods = data.foods.filter((f) => !f.pending).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
  const dates = [...foods, ...data.body, ...data.water, ...data.gyms, ...data.days].map((r) => r.date).sort()
  const daily: (string | number | undefined)[][] = [
    ['日期', '熱量kcal', '蛋白質g', '脂肪g', '碳水g', '飲水ml', '健身次數', '步數', '體重kg', '體脂%', '腰圍cm'],
  ]
  if (dates.length) {
    for (let d = dates[0]; d <= dates.at(-1)!; d = addDays(d, 1)) {
      const f = foods.filter((x) => x.date === d)
      const m = sumMacros(f)
      const b = data.body.find((x) => x.date === d)
      const total = (l: { date: string }[], k: string) =>
        l.filter((x) => x.date === d).reduce((s, x) => s + (x as unknown as Record<string, number>)[k], 0) || undefined
      daily.push([
        d, ...(f.length ? [m.kcal, m.protein, m.fat, m.carbs] : [undefined, undefined, undefined, undefined]),
        total(data.water, 'ml'), data.gyms.filter((x) => x.date === d).length || undefined, data.days.find((x) => x.date === d)?.steps, b?.weight, b?.fatPct, b?.waist,
      ])
    }
  }
  const detail = [
    ['日期', '餐別', '名稱', '熱量kcal', '蛋白質g', '脂肪g', '碳水g', '來源'],
    ...foods.map((f) => [f.date, MEALS[f.meal], f.name, round(f.kcal), round(f.protein, 1), round(f.fat, 1), round(f.carbs, 1), f.items ? 'AI 估算' : '手動']),
  ]
  const file = (rows: (string | number | undefined)[][], name: string) =>
    new File(['\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n')], `${name}-${todayKey()}.csv`, { type: 'text/csv' })
  return [file(daily, '減脂每日摘要'), file(detail, '減脂飲食明細')]
}

/** 開啟 iOS 分享選單；不支援時改為下載。回傳 false 代表使用者取消。 */
export async function shareFiles(files: File[]): Promise<boolean> {
  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files })
      return true
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false
      throw new Error('無法開啟分享選單，請再按一次。')
    }
  }
  for (const f of files) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(f)
    a.download = f.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  }
  return true
}
