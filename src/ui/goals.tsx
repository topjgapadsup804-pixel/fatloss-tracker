import { useState } from 'react'
import { ACTIVITY, energy, parseNum, plan, recommendDate, type Plan } from '../lib/calc'
import { addDays, label } from '../lib/dates'
import type { Activity, Macros, Profile, Target } from '../lib/types'
import { Field, fmt } from './common'

export type TargetInput = Macros & { water: number; tdee: number }
const str = (n?: number) => (n === undefined ? '' : String(n))
const bad = (n: number | null) => n === null || Number.isNaN(n)

export function ProfileForm(props: { initial?: Profile; weight?: number; today: string; submit: string; onSubmit: (p: Profile, weight: number) => void }) {
  const i = props.initial
  const [sex, setSex] = useState<Profile['sex']>(i?.sex ?? 'male')
  const [year, setYear] = useState(str(i?.birthYear))
  const [height, setHeight] = useState(str(i?.heightCm))
  const [weight, setWeight] = useState(str(props.weight))
  const [goal, setGoal] = useState(str(i?.targetWeight))
  const [picked, setPicked] = useState<string>()
  const [activity, setActivity] = useState<Activity>(i?.activity ?? 'light')
  const [tried, setTried] = useState(false)

  const thisYear = Number(props.today.slice(0, 4))
  const v = {
    year: parseNum(year, thisYear - 110, thisYear - 10), height: parseNum(height, 100, 230),
    weight: parseNum(weight, 25, 350), goal: parseNum(goal, 25, 350),
  }
  const rec = bad(v.year) || bad(v.height) || bad(v.weight) || bad(v.goal) ? null
    : recommendDate({ sex, birthYear: v.year!, heightCm: v.height!, activity, targetWeight: v.goal! }, v.weight!, props.today)
  // 自己選過日期就不覆蓋；已有計畫時，改了目標體重才換成推薦日期
  const keep = i && v.goal === i.targetWeight ? i.targetDate : undefined
  const date = picked ?? keep ?? rec?.date ?? i?.targetDate ?? addDays(props.today, 84)
  const dateBad = !date || date <= props.today
  const invalid = bad(v.year) || bad(v.height) || bad(v.weight) || bad(v.goal) || dateBad

  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault()
      setTried(true)
      if (!invalid) props.onSubmit({ sex, birthYear: v.year!, heightCm: v.height!, activity, targetWeight: v.goal!, targetDate: date }, v.weight!)
    }}>
      <div><p className="cap">性別（計算公式需要）</p>
        <div className="chips" role="group" aria-label="性別">
          <button type="button" className="chip" aria-pressed={sex === 'male'} onClick={() => setSex('male')}>男</button>
          <button type="button" className="chip" aria-pressed={sex === 'female'} onClick={() => setSex('female')}>女</button>
        </div>
      </div>
      <div className="grid2">
        <Field label="出生年" unit="西元" value={year} onChange={setYear} invalid={tried && bad(v.year)} placeholder="1990" />
        <Field label="身高" unit="cm" value={height} onChange={setHeight} invalid={tried && bad(v.height)} />
        <Field label="目前體重" unit="kg" value={weight} onChange={setWeight} invalid={tried && bad(v.weight)} />
        <Field label="目標體重" unit="kg" value={goal} onChange={setGoal} invalid={tried && bad(v.goal)} />
      </div>
      {props.weight !== undefined && <p className="sub">目前體重已帶入 7 日平均，避免單日浮動影響計算。</p>}
      <Field label="目標日期" type="date" min={addDays(props.today, 1)} value={date} onChange={setPicked} invalid={tried && dateBad} />
      {rec && <p className="sub">{date === rec.date ? '已填入推薦日期' : `推薦 ${label(rec.date, props.today)}`}，每週約減 {fmt(rec.weeklyKg, 2)} kg。</p>}
      {rec && date !== rec.date && <button type="button" className="text-btn" onClick={() => setPicked(rec.date)}>改用推薦日期</button>}
      <label className="field"><span>平常活動量</span>
        <select value={activity} onChange={(e) => setActivity(e.target.value as Activity)}>
          {(Object.keys(ACTIVITY) as Activity[]).map((k) => <option key={k} value={k}>{ACTIVITY[k].label}</option>)}
        </select>
      </label>
      {tried && invalid && <p className="error" role="alert">請檢查標示的欄位，目標日期需晚於今天。</p>}
      <button className="btn" type="submit">{props.submit}</button>
    </form>
  )
}

export function PlanNotes({ p, today }: { p: Plan; today: string }) {
  return (
    <div className="stack">
      <p className="sub">基礎代謝約 {fmt(p.bmr)} kcal，每日總消耗約 {fmt(p.tdee)} kcal。以上是公式估算，請依實際體重趨勢調整。</p>
      {p.saferDate && (
        <p className="notice">
          依目前日期需每週減 {fmt(p.weeklyKg, 2)} kg，
          {p.tooFast && '超過體重的 1%'}{p.tooFast && p.belowBmr && '，而且'}{p.belowBmr && '每日熱量會低於基礎代謝'}。
          建議把目標日期延到 {label(p.saferDate, today)} 之後。下方已改用較安全的熱量。
        </p>
      )}
      {p.lowBmi && <p className="notice">這個目標體重的 BMI 低於 18.5，屬於過輕，建議調高目標。</p>}
      {p.minor && <p className="notice">這個公式適用於成人。未滿 18 歲請先與醫師或營養師討論。</p>}
    </div>
  )
}

const FIELDS = [
  ['kcal', '每日熱量', 'kcal', 500, 8000], ['tdee', '每日總消耗 TDEE', 'kcal', 800, 8000], ['protein', '蛋白質', 'g', 0, 500], ['fat', '脂肪', 'g', 0, 500],
  ['carbs', '碳水', 'g', 0, 1200], ['water', '飲水', 'ml', 0, 10000],
] as const

export function TargetForm(props: { initial: TargetInput; submit: string; onSubmit: (t: TargetInput) => void }) {
  const [v, setV] = useState(() => Object.fromEntries(FIELDS.map(([k]) => [k, String(props.initial[k])])) as Record<(typeof FIELDS)[number][0], string>)
  const parsed = FIELDS.map(([k, , , min, max]) => [k, parseNum(v[k], min, max)] as const)
  const invalid = parsed.some(([, n]) => bad(n))
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (!invalid) props.onSubmit(Object.fromEntries(parsed) as unknown as TargetInput) }}>
      <div className="grid2">
        {FIELDS.map(([k, name, unit], i) => <Field key={k} label={name} unit={unit} value={v[k]} onChange={(x) => setV({ ...v, [k]: x })} invalid={bad(parsed[i][1])} />)}
      </div>
      <p className="sub">「還能吃」看每日熱量；得點和扣點看 TDEE。</p>
      <button className="btn" type="submit" disabled={invalid}>{props.submit}</button>
    </form>
  )
}

export function GoalSetup(props: { initial?: Profile; weight?: number; today: string; onDone: (p: Profile, weight: number, t: Omit<Target, 'effectiveDate'>) => void }) {
  const [draft, setDraft] = useState<{ profile: Profile; weight: number }>()
  if (!draft)
    return <ProfileForm initial={props.initial} weight={props.weight} today={props.today} submit="計算每日目標" onSubmit={(profile, weight) => setDraft({ profile, weight })} />
  const p = plan(draft.profile, draft.weight, props.today)
  return (
    <div className="stack">
      <PlanNotes p={p} today={props.today} />
      <TargetForm initial={{ ...p.target, tdee: p.tdee }} submit="使用這個目標" onSubmit={(t) => props.onDone(draft.profile, draft.weight, { ...t, ...energy(draft.profile, draft.weight, props.today, t.tdee) })} />
      <button className="btn soft" onClick={() => setDraft(undefined)}>修改個人資料</button>
    </div>
  )
}

