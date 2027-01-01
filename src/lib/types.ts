export type Activity = 'sedentary' | 'light' | 'moderate' | 'high'
export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export type Angle = 'front' | 'side' | 'back'

export const MEALS: Record<Meal, string> = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '點心' }
export const ANGLES: Record<Angle, string> = { front: '正面', side: '側面', back: '背面' }

export interface Macros { kcal: number; protein: number; fat: number; carbs: number }
export interface Profile {
  sex: 'male' | 'female'
  birthYear: number
  heightCm: number
  activity: Activity
  targetWeight: number
  targetDate: string
}
export interface Target extends Macros { effectiveDate: string; water: number }
export interface AiItem extends Macros {
  name: string
  portion: string
  grams: number
  kcalLow: number
  kcalHigh: number
}
export interface Food extends Macros {
  id: string
  date: string
  meal: Meal
  name: string
  createdAt: number
  photoId?: string
  /** AI 估算的明細；有值代表這筆是 AI 估算 */
  items?: AiItem[]
  /** 已存照片、尚未評估熱量 */
  pending?: boolean
}
export interface Favorite extends Macros { id: string; name: string; uses: number }
export interface Body { date: string; weight?: number; fatPct?: number; waist?: number }
export interface Water { id: string; date: string; ml: number; createdAt: number }
export interface Workout { id: string; date: string; type: string; minutes: number; note: string }
export interface Photo {
  id: string
  date: string
  kind: 'body' | 'meal'
  angle?: Angle
  mime: string
  /** 存 ArrayBuffer 而非 Blob，避開 Safari 在 IndexedDB 存取 Blob 的相容性問題 */
  data: ArrayBuffer
}
/** 使用者自訂、自己準備的獎品 */
export interface Reward { id: string; name: string; cards: number }
export interface Redemption { id: string; name: string; cards: number; date: string; createdAt: number }
