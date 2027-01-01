import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { parseNum, sumMacros, targetFor } from '../lib/calc'
import { addDays, diffDays, label } from '../lib/dates'
import { db, newId, saveBody, saveBodyPhoto } from '../lib/db'
import { ANGLES, MEALS, type Angle, type Body, type Food, type Meal, type Workout } from '../lib/types'
import { Bar, Choices, errorText, Field, fmt, PhotoImg, PhotoPicker, PrivatePhoto, Sheet } from './common'
import { MealSheet } from './MealSheet'

type Open = { kind: 'meal'; food?: Food } | { kind: 'body' } | { kind: 'water' } | { kind: 'workout'; workout?: Workout } | { kind: 'photos' }

export function Today({ date, today, setDate, backupDays, goSettings }: { date: string; today: string; setDate: (d: string) => void; backupDays: number; goSettings: () => void }) {
  const [open, setOpen] = useState<Open>()
  const d = useLiveQuery(async () => {
    const [targets, foods, water, workouts, body, lastWaist, lastWeight, bodyPhotos] = await Promise.all([
      db.targets.toArray(),
      db.foods.where('date').equals(date).sortBy('createdAt'),
      db.water.where('date').equals(date).sortBy('createdAt'),
      db.workouts.where('date').equals(date).toArray(),
      db.body.get(date),
      db.body.orderBy('date').filter((b) => b.waist !== undefined).last(),
      db.body.where('date').belowOrEqual(date).filter((b) => b.weight !== undefined).last(),
      db.photos.where('kind').equals('body').toArray(),
    ])
    return { targets, foods, water, workouts, body, lastWaist, lastWeight, lastPhoto: bodyPhotos.map((p) => p.date).sort().at(-1) }
  }, [date])
  if (!d) return null
  const t = targetFor(d.targets, date)
  const sum = sumMacros(d.foods)
  const water = d.water.reduce((a, w) => a + w.ml, 0)
  const left = Math.round((t?.kcal ?? 0) - sum.kcal)
  const isToday = date === today
  const waistDue = isToday && (!d.lastWaist || diffDays(d.lastWaist.date, today) >= 7)
  const photoDue = isToday && (!d.lastPhoto || diffDays(d.lastPhoto, today) >= 14)

  return (
    <main>
      <nav className="datebar" aria-label="切換日期">
        <button aria-label="前一天" onClick={() => setDate(addDays(date, -1))}>‹</button>
        <label>{label(date, today)}<input type="date" aria-label="選擇日期" value={date} max={today} onChange={(e) => e.target.value && e.target.value <= today && setDate(e.target.value)} /></label>
        <button aria-label="後一天" disabled={isToday} onClick={() => setDate(addDays(date, 1))}>›</button>
      </nav>
      {backupDays > 7 && <button className="notice row-btn" onClick={goSettings}>已經 {backupDays} 天沒有備份，前往備份</button>}

      <section aria-label="熱量">
        <p className="cap">{left >= 0 ? '還可以吃' : '比目標多'}</p>
        <p className="hero">{fmt(Math.abs(left))}<small> kcal</small></p>
        <p className="sub">已吃 {fmt(sum.kcal)}／目標 {fmt(t?.kcal ?? 0)} kcal</p>
        <Bar label="熱量" value={sum.kcal} max={t?.kcal ?? 0} />
      </section>
      <section aria-label="營養素" className="macros">
        {([['蛋白質', sum.protein, t?.protein], ['脂肪', sum.fat, t?.fat], ['碳水', sum.carbs, t?.carbs]] as const).map(([n, v, m]) => (
          <div key={n}><p className="between"><span>{n}</span><span>{fmt(v)}／{fmt(m ?? 0)} g</span></p><Bar label={n} value={v} max={m ?? 0} /></div>
        ))}
      </section>

      <div className="grid2">
        <button className="tile" onClick={() => setOpen({ kind: 'body' })}>
          <span className="cap">體重</span>
          {d.body?.weight ? <span><b>{fmt(d.body.weight, 1)}</b> kg</span> : <span className="accent">點此記錄</span>}
          {!d.body?.weight && d.lastWeight && <span className="sub">上次 {fmt(d.lastWeight.weight!, 1)} kg</span>}
        </button>
        <button className="tile" onClick={() => setOpen({ kind: 'water' })}>
          <span className="cap">飲水</span><span><b>{fmt(water)}</b> ml</span><span className="sub">目標 {fmt(t?.water ?? 0)}</span>
        </button>
      </div>
      <div className="grid2">
        <button className="btn" onClick={() => setOpen({ kind: 'meal' })}>新增飲食</button>
        <button className="btn soft" onClick={() => db.water.add({ id: newId(), date, ml: 250, createdAt: Date.now() })}>水 +250 ml</button>
      </div>

      {(waistDue || photoDue) && (
        <div className="chips">
          {waistDue && <button className="chip" onClick={() => setOpen({ kind: 'body' })}>這週還沒量腰圍</button>}
          {photoDue && <button className="chip" onClick={() => setOpen({ kind: 'photos' })}>可以拍體態照了</button>}
        </div>
      )}

      <section>
        <h3>飲食</h3>
        {d.foods.length === 0 && <p className="sub">還沒有紀錄。</p>}
        <ul className="list">{(Object.keys(MEALS) as Meal[]).flatMap((m) => d.foods.filter((f) => f.meal === m)).map((f) => (
          <li key={f.id}><button className="item" onClick={() => setOpen({ kind: 'meal', food: f })}>
            {f.photoId && <Thumb id={f.photoId} />}
            <span className="grow"><span>{f.name}</span><span className="sub">{MEALS[f.meal]}{f.items && '・AI 估算'}</span></span>
            {f.pending ? <span className="accent">待評估</span> : <span>{fmt(f.kcal)}</span>}
          </button></li>
        ))}</ul>
      </section>
      <section>
        <h3>運動</h3>
        <ul className="list">{d.workouts.map((w) => (
          <li key={w.id}><button className="item" onClick={() => setOpen({ kind: 'workout', workout: w })}>
            <span className="grow"><span>{w.type}</span>{w.note && <span className="sub">{w.note}</span>}</span><span>{fmt(w.minutes)} 分鐘</span>
          </button></li>
        ))}</ul>
        <div className="grid2">
          <button className="btn soft" onClick={() => setOpen({ kind: 'workout' })}>記錄運動</button>
          <button className="btn soft" onClick={() => setOpen({ kind: 'photos' })}>體態照</button>
        </div>
      </section>

      {open?.kind === 'meal' && <MealSheet date={date} food={open.food} onClose={() => setOpen(undefined)} />}
      {open?.kind === 'body' && <BodySheet date={date} body={d.body} onClose={() => setOpen(undefined)} />}
      {open?.kind === 'workout' && <WorkoutSheet date={date} workout={open.workout} onClose={() => setOpen(undefined)} />}
      {open?.kind === 'photos' && <BodyPhotos date={date} today={today} onClose={() => setOpen(undefined)} />}
      {open?.kind === 'water' && (
        <Sheet title="飲水" onClose={() => setOpen(undefined)}>
          <div className="grid3">{[150, 250, 500].map((ml) => <button key={ml} className="btn soft" onClick={() => db.water.add({ id: newId(), date, ml, createdAt: Date.now() })}>+{ml} ml</button>)}</div>
          <ul className="list">{d.water.map((w) => <li key={w.id} className="between"><span>{w.ml} ml</span><button className="text-btn danger" onClick={() => db.water.delete(w.id)}>移除</button></li>)}</ul>
        </Sheet>
      )}
    </main>
  )
}

function Thumb({ id }: { id: string }) {
  const p = useLiveQuery(() => db.photos.get(id), [id])
  return p ? <PhotoImg data={p.data} alt="" className="thumb" /> : null
}

function BodySheet({ date, body, onClose }: { date: string; body?: Body; onClose: () => void }) {
  const [v, setV] = useState({ weight: body?.weight?.toString() ?? '', fatPct: body?.fatPct?.toString() ?? '', waist: body?.waist?.toString() ?? '' })
  const [error, setError] = useState('')
  const fields = [['weight', '體重', 'kg', 25, 350], ['fatPct', '體脂率', '%', 2, 75], ['waist', '腰圍', 'cm', 30, 250]] as const
  return (
    <Sheet title="身體數據" onClose={onClose} footer={<button className="btn" onClick={onClose}>完成</button>}>
      <p className="sub">輸入後自動儲存。腰圍建議每週量一次。</p>
      {fields.map(([k, name, unit, min, max]) => (
        <Field key={k} label={name} unit={unit} value={v[k]} invalid={Number.isNaN(parseNum(v[k], min, max))} onChange={(x) => {
          setV({ ...v, [k]: x })
          const n = parseNum(x, min, max)
          if (!Number.isNaN(n)) saveBody(date, { [k]: n ?? undefined }).then(() => setError(''), (e) => setError(errorText(e)))
        }} />
      ))}
      {error && <p className="error" role="alert">{error}</p>}
    </Sheet>
  )
}

const TYPES = { 重訓: '重訓', 快走: '快走', 跑步: '跑步', 單車: '單車', 游泳: '游泳', 其他: '其他' }
function WorkoutSheet({ date, workout, onClose }: { date: string; workout?: Workout; onClose: () => void }) {
  const [type, setType] = useState(workout?.type ?? '重訓')
  const [minutes, setMinutes] = useState(workout ? String(workout.minutes) : '')
  const [note, setNote] = useState(workout?.note ?? '')
  const n = parseNum(minutes, 1, 1440)
  return (
    <Sheet title={workout ? '修改運動' : '記錄運動'} onClose={onClose} footer={
      <button className="btn" disabled={!n} onClick={async () => { await db.workouts.put({ id: workout?.id ?? newId(), date, type, minutes: n!, note: note.trim() }); onClose() }}>儲存</button>
    }>
      <Choices label="運動類型" value={type as keyof typeof TYPES} options={TYPES} onChange={setType} />
      <Field label="時間" unit="分鐘" value={minutes} onChange={setMinutes} invalid={Number.isNaN(n)} />
      <Field text label="備註" value={note} onChange={setNote} />
      <p className="sub">運動消耗不會加回可攝取熱量，因為活動量已算在每日目標裡。</p>
      {workout && <button className="btn plain-danger" onClick={async () => { if (confirm('刪除這筆運動？')) { await db.workouts.delete(workout.id); onClose() } }}>刪除這筆</button>}
    </Sheet>
  )
}

function BodyPhotos({ date, today, onClose }: { date: string; today: string; onClose: () => void }) {
  const [error, setError] = useState('')
  const photos = useLiveQuery(() => db.photos.where('date').equals(date).filter((p) => p.kind === 'body').toArray(), [date])
  return (
    <Sheet title={`體態照・${label(date, today)}`} onClose={onClose}>
      <p className="sub">只存在這支手機，不會傳給 AI。建議固定時間、光線和距離，方便比較。</p>
      {error && <p className="error" role="alert">{error}</p>}
      {(Object.keys(ANGLES) as Angle[]).map((a) => {
        const p = photos?.find((x) => x.angle === a)
        return (
          <section key={a} className="stack"><h3>{ANGLES[a]}</h3>
            {p && <PrivatePhoto key={p.id} data={p.data} alt={`${ANGLES[a]}體態照`} />}
            <div className={p ? 'grid2' : ''}>
              <PhotoPicker label={p ? '更換' : `新增${ANGLES[a]}照`} onError={setError} onPick={(data) => saveBodyPhoto({ id: newId(), date, kind: 'body', angle: a, mime: 'image/jpeg', data })} />
              {p && <button className="btn plain-danger" onClick={() => confirm('刪除這張照片？') && db.photos.delete(p.id)}>刪除</button>}
            </div>
          </section>
        )
      })}
    </Sheet>
  )
}
