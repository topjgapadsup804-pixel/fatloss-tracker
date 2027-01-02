import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { average, parseNum, sumMacros, targetFor } from '../lib/calc'
import { addDays, diffDays, label, short, weekday, weekStart } from '../lib/dates'
import { cheatOfWeek, db, deleteGym, getKV, loadCalibration, newId, saveBody, saveBodyPhoto, saveDay, saveGym, saveWeightPhoto, setCheat } from '../lib/db'
import { DEFICIT_STEP, OVER_STEP, parseSteps, WALK_STEP, weeksTo, type Kind, type Ledger } from '../lib/game'
import { ANGLES, MEALS, type Angle, type Body, type Food, type Gym, type Meal } from '../lib/types'
import { errorText, Field, fmt, kg, PhotoImg, PhotoPicker, PrivatePhoto, Row, Sheet, Stamp, Thumb } from './common'
import { MealSheet } from './MealSheet'

type Open = { kind: 'meal'; food?: Food; photo?: ArrayBuffer } | { kind: 'body' | 'water' | 'gym' | 'photos' | 'steps' | 'cheat' }

export function Today(props: { date: string; today: string; setDate: (d: string) => void; backupDays: number; led: Ledger; go: (tab: 'points' | 'trends' | 'settings') => void }) {
  const { date, today, led, setDate } = props
  const [open, setOpen] = useState<Open>()
  const [error, setError] = useState('')
  const yesterday = addDays(date, -1)
  const d = useLiveQuery(async () => {
    const [targets, foods, water, gyms, day, body, lastWaist, weights, bodyPhotos, cheat, goalId, rewards, prevFoods, prevDay, calibration] = await Promise.all([
      db.targets.toArray(),
      db.foods.where('date').equals(date).sortBy('createdAt'),
      db.water.where('date').equals(date).sortBy('createdAt'),
      db.gyms.where('date').equals(date).sortBy('createdAt'),
      db.days.get(date),
      db.body.get(date),
      db.body.orderBy('date').filter((b) => b.waist !== undefined).last(),
      db.body.where('date').belowOrEqual(date).filter((b) => b.weight !== undefined).toArray(),
      db.photos.where('kind').equals('body').toArray(),
      cheatOfWeek(date), getKV('goalReward'), db.rewards.toArray(),
      db.foods.where('date').equals(yesterday).count(), db.days.get(yesterday), loadCalibration(today),
    ])
    return { targets, foods, water, gyms, day, body, lastWaist, weights, cheat, calibration, prevOpen: prevFoods > 0 && !prevDay?.closed, goal: rewards.find((r) => r.id === goalId), lastPhoto: bodyPhotos.map((p) => p.date).sort().at(-1) }
  }, [date, today])
  if (!d) return null

  const t = targetFor(d.targets, date)!
  const sum = sumMacros(d.foods)
  const left = Math.round(t.kcal - sum.kcal)
  const isToday = date === today
  const counts = date >= led.start
  const got = (k: Kind) => led.entries.find((e) => e.date === date && e.kind === k && e.delta > 0)?.delta
  const stamp = (k: Kind) => { const p = got(k); return p ? <Stamp date={date} points={p} /> : null }
  const foods = (Object.keys(MEALS) as Meal[]).flatMap((m) => d.foods.filter((f) => f.meal === m))

  const over = led.days.get(date)?.over ?? 0
  const lost = Math.floor(Math.max(0, over) / OVER_STEP)
  const nextOver = (lost + 1) * OVER_STEP - over
  const cheatFree = !d.cheat
  const cheatText = d.day?.cheat ? `今天${MEALS[d.day.cheat]}` : d.cheat ? `本週 ${short(d.cheat.date)} 已使用` : '本週還有 1 次'
  const avg = average(d.weights.map((b) => ({ date: b.date, value: b.weight! })), addDays(date, -6), date)
  const weeks = d.goal && weeksTo(d.goal.points, led, today)
  const suggestTdee = d.calibration?.kind === 'ok' && d.calibration.suggest
  const close = () => setOpen(undefined)

  const settle = async () => {
    setError('')
    if (d.day?.closed) { if (confirm('取消結算？這天的赤字會先不計入。')) await saveDay(date, { closed: false }); return }
    if (!d.foods.length) return setError('還沒有飲食紀錄，記錄後才能結算。')
    if (d.foods.some((f) => f.pending)) return setError('還有待評估的餐點，評估或輸入熱量後才能結算。')
    await saveDay(date, { closed: true })
  }

  return (
    <main className="today">
      <header className="title">
        <button aria-label="前一天" onClick={() => setDate(addDays(date, -1))}>‹</button>
        <label><h1>{short(date)}</h1><span>週{weekday(date)}</span><input type="date" aria-label="選擇日期" value={date} max={today} onChange={(e) => e.target.value && e.target.value <= today && setDate(e.target.value)} /></label>
        <button aria-label="後一天" disabled={isToday} onClick={() => setDate(addDays(date, 1))}>›</button>
        <button className="total" onClick={() => props.go('points')}>{fmt(led.balance)} 點</button>
      </header>

      <section>
        <p className="hero">{left >= 0 ? '還能吃' : '比目標多'} <mark>{fmt(Math.abs(left))}</mark> kcal</p>
        <p className="sub">已吃 {fmt(sum.kcal)}／{fmt(t.kcal)} kcal</p>
        {!counts && <p className="sub">點數從 {label(led.start, today)}開始計算。</p>}
        {lost > 0 && <p className="warn">超過 TDEE {fmt(over)} kcal，扣 {lost} 點。</p>}
        {counts && d.foods.length > 0 && nextOver <= 300 && <p className="warn">再吃 {fmt(nextOver)} kcal 會{lost ? '再' : ''}扣 1 點。</p>}
        {lost > 0 && cheatFree && <button className="text-btn" onClick={() => setOpen({ kind: 'cheat' })}>用本週的放縱餐</button>}
      </section>

      {isToday && d.prevOpen && yesterday >= led.start && <button className="memo" onClick={() => setDate(yesterday)}>昨天還沒按「今天吃完了」，點這裡補結算</button>}

      <section aria-label="飲食">
        {foods.length === 0 && <p className="sub">還沒有飲食紀錄。</p>}
        <div className="prints">{foods.filter((f) => f.photoId).map((f) => (
          <button key={f.id} className="print" onClick={() => setOpen({ kind: 'meal', food: f })}>
            <Thumb id={f.photoId!} /><span>{f.name}</span><b>{f.pending ? '待評估' : fmt(f.kcal)}</b>
          </button>
        ))}</div>
        {foods.filter((f) => !f.photoId).map((f) => <Row key={f.id} label={<>{f.name} <small>{MEALS[f.meal]}</small></>} value={f.pending ? '待評估' : `${fmt(f.kcal)} kcal`} onClick={() => setOpen({ kind: 'meal', food: f })} />)}
      </section>

      <section aria-label="今天的項目">
        <Row check={d.gyms.length > 0} label="健身打卡" value={stamp('gym') ?? (d.gyms.length ? '已打卡' : '上傳照片')} photoId={d.gyms.at(-1)?.photoId} onClick={() => setOpen({ kind: 'gym' })} />
        <Row check={t.protein > 0 && sum.protein >= t.protein} label="蛋白質" value={<>{fmt(sum.protein)}／{fmt(t.protein)} g {stamp('protein')}</>} onClick={() => setOpen({ kind: 'meal' })} />
        <Row label={<>赤字累積 {stamp('deficit')}</>} value={`${fmt(led.deficitCarry)}／${DEFICIT_STEP} kcal`} fill={led.deficitCarry / DEFICIT_STEP} />
        <Row label={<>步數累積 {stamp('steps')}</>} value={`${fmt(led.stepsCarry)}／${fmt(WALK_STEP)} 步`} fill={led.stepsCarry / WALK_STEP} onClick={() => setOpen({ kind: 'steps' })} />
        <Row label="放縱餐" value={cheatText} onClick={() => setOpen({ kind: 'cheat' })} />
        <div className="grid2">
          <Row label="體重" photoId={d.body?.photoId} value={d.body?.weight ? `${kg(d.body.weight)} kg` : '記錄'} onClick={() => setOpen({ kind: 'body' })} />
          <Row label="喝水" value={`${fmt(d.water.reduce((a, w) => a + w.ml, 0))} ml`} onClick={() => setOpen({ kind: 'water' })} />
        </div>
      </section>

      <section>
        <h2>其他</h2>
        {d.goal && <Row label={d.goal.name} value={weeks === 0 ? '可以兌換了' : `還差 ${fmt(d.goal.points - led.balance)} 點${weeks ? `，約 ${weeks} 週` : ''}`} fill={led.balance / d.goal.points} onClick={() => props.go('points')} />}
        {isToday && weekStart(today) === today && led.start < today && <Row label="上週回顧" value="查看" onClick={() => props.go('trends')} />}
        <Row label="體態照" value={isToday && (!d.lastPhoto || diffDays(d.lastPhoto, today) >= 14) ? '滿 2 週沒拍' : '查看'} onClick={() => setOpen({ kind: 'photos' })} />
        <Row label="腰圍與體脂" value={isToday && (!d.lastWaist || diffDays(d.lastWaist.date, today) >= 7) ? '這週還沒量' : '查看'} onClick={() => setOpen({ kind: 'body' })} />
        {isToday && suggestTdee && <Row label="建議校正 TDEE" value="前往設定" onClick={() => props.go('settings')} />}
        {isToday && !suggestTdee && avg !== null && Math.abs(avg - t.weight) >= 2 && <Row label="體重變了，重算 TDEE" value="前往設定" onClick={() => props.go('settings')} />}
        {props.backupDays > 7 && <Row label="備份" value={`${props.backupDays} 天沒備份`} onClick={() => props.go('settings')} />}
      </section>

      <div className="dock">
        {error && <p className="error" role="alert">{error}</p>}
        <div>
          <button className="btn soft" onClick={settle}>{d.day?.closed ? '已結算' : isToday ? '今天吃完了' : '這天吃完了'}</button>
          <button className="btn" onClick={() => { setError(''); setOpen({ kind: 'meal' }) }}>記錄飲食</button>
          <PhotoPicker icon label="拍餐點照" onError={setError} onPick={(photo) => { setError(''); setOpen({ kind: 'meal', photo }) }} />
        </div>
      </div>

      {open?.kind === 'meal' && <MealSheet date={date} food={open.food} photo={open.photo} onClose={close} />}
      {open?.kind === 'body' && <BodySheet date={date} body={d.body} onClose={close} />}
      {open?.kind === 'gym' && <GymSheet date={date} today={today} gyms={d.gyms} earns={counts && !d.gyms.length} onClose={close} />}
      {open?.kind === 'photos' && <BodyPhotos date={date} today={today} onClose={close} />}
      {open?.kind === 'steps' && <StepsSheet date={date} today={today} steps={d.day?.steps} onClose={close} />}
      {open?.kind === 'cheat' && <CheatSheet date={date} foods={d.foods} onClose={close} />}
      {open?.kind === 'water' && (
        <Sheet title="喝水" onClose={close}>
          <p className="hero">{isToday ? '今天' : short(date)}喝了 <mark>{fmt(d.water.reduce((a, w) => a + w.ml, 0))}</mark> ml</p>
          <div className="grid3">{[150, 250, 500].map((ml) => <button key={ml} className="btn soft" onClick={() => db.water.add({ id: newId(), date, ml, createdAt: Date.now() })}>+{ml} ml</button>)}</div>
          <div>{d.water.map((w) => <div key={w.id} className="between"><span>{w.ml} ml</span><button className="text-btn danger" onClick={() => db.water.delete(w.id)}>移除</button></div>)}</div>
        </Sheet>
      )}
    </main>
  )
}

function GymSheet({ date, today, gyms, earns, onClose }: { date: string; today: string; gyms: Gym[]; earns: boolean; onClose: () => void }) {
  const [photo, setPhoto] = useState<ArrayBuffer>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const from = weekStart(date)
  const before = useLiveQuery(() => db.gyms.where('date').between(from, date, true, true).count(), [from, date])
  const save = async () => {
    setBusy(true)
    try { await saveGym(date, photo!); onClose() } catch (e) { setError(errorText(e)); setBusy(false) }
  }
  return (
    <Sheet title="健身打卡" onClose={onClose} footer={photo && <>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" disabled={busy} onClick={save}>完成打卡{earns && '，+1 點'}</button>
    </>}>
      {photo ? <>
        <div className="print wide"><PhotoImg data={photo} alt="健身照片" /></div>
        <div><h2>{label(date, today)}，這週第 {(before ?? 0) + 1} 次</h2><p className="sub">照片只存在這支手機。</p></div>
        <PhotoPicker label="換一張照片" onError={setError} onPick={setPhoto} />
      </> : <>
        {gyms.map((g) => (
          <section key={g.id} className="stack">
            <div className="print wide"><Thumb id={g.photoId} alt="健身照片" /></div>
            <div className="grid2">
              <PhotoPicker label="更換" onError={setError} onPick={(data) => saveGym(date, data, g)} />
              <button className="btn plain-danger" onClick={() => confirm('刪除這次打卡和照片？') && deleteGym(g)}>刪除</button>
            </div>
          </section>
        ))}
        <PhotoPicker big={!gyms.length} label={gyms.length ? '再打卡一次' : '加上健身照片'} onError={setError} onPick={(p) => { setError(''); setPhoto(p) }} />
        <p className="sub">有照片才能打卡。一天最多得 1 點。</p>
        {error && <p className="error" role="alert">{error}</p>}
      </>}
    </Sheet>
  )
}

export function StepsGuide() {
  return (
    <ol className="steps">
      <li>在 iPhone 打開「捷徑」，點右上角的加號。</li>
      <li>加入「尋找健康樣本」，類型選「步數」，開始日期選「今天」。</li>
      <li>加入「計算統計資料」，選「總和」。</li>
      <li>加入「拷貝到剪貼板」，再把捷徑命名為「複製步數」。</li>
      <li>之後先執行捷徑，再回到這裡點「貼上步數」。</li>
    </ol>
  )
}

function StepsSheet({ date, today, steps, onClose }: { date: string; today: string; steps?: number; onClose: () => void }) {
  const [raw, setRaw] = useState(steps ? String(steps) : '')
  const [error, setError] = useState('')
  const p = raw.trim() ? parseSteps(raw) : null
  const to = p?.date ?? date
  const bad = raw.trim() !== '' && (!p || to > today)
  return (
    <Sheet title="步數" onClose={onClose} footer={<button className="btn" disabled={!p || bad} onClick={async () => { await saveDay(to, { steps: p!.steps }); onClose() }}>儲存</button>}>
      <p className="hero">{label(to, today)} <mark>{p && !bad ? fmt(p.steps) : '–'}</mark> 步</p>
      <button className="btn soft" onClick={async () => {
        setError('')
        try {
          const text = await navigator.clipboard.readText()
          setRaw(text)
          if (!parseSteps(text)) setError('剪貼簿裡沒有步數，請先執行捷徑，或直接輸入。')
        } catch { setError('讀不到剪貼簿，請直接在下面貼上或輸入。') }
      }}>貼上步數</button>
      <Field text label="或直接輸入" value={raw} onChange={(v) => { setRaw(v); setError('') }} invalid={bad} placeholder="例：6240" />
      {error && <p className="error" role="alert">{error}</p>}
      <p className="sub">每累積 {fmt(WALK_STEP)} 步得 1 點。同一天再存一次，會以新的步數為準。</p>
      <details><summary>第一次使用：建立捷徑</summary><StepsGuide /></details>
      {!!steps && <button className="btn plain-danger" onClick={async () => { await saveDay(date, { steps: undefined }); onClose() }}>清除這天的步數</button>}
    </Sheet>
  )
}

function CheatSheet({ date, foods, onClose }: { date: string; foods: Food[]; onClose: () => void }) {
  const used = useLiveQuery(() => cheatOfWeek(date).then((x) => x ?? null), [date])
  const [pick, setPick] = useState<Meal>()
  const [error, setError] = useState('')
  if (used === undefined) return null
  const from = weekStart(date)
  const mine = used?.date === date ? used.cheat : undefined
  const meal = pick ?? mine
  const other = used && !mine
  const save = async (m?: Meal) => { if (await setCheat(date, m)) onClose(); else setError('這週的放縱餐已經用過了。') }
  return (
    <Sheet title="放縱餐" onClose={onClose} footer={!other && <>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" disabled={!meal || meal === mine} onClick={() => save(meal)}>{meal ? `把${MEALS[meal]}設為放縱餐` : '選一餐'}</button>
    </>}>
      <div>
        <p className="hero">本週還有 <mark>{used ? 0 : 1}</mark> 次</p>
        <p className="sub">週日到週六，沒用完不會留到下週。</p>
      </div>
      <div className="week">{Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((x) => <span key={x} className={x === (used?.date ?? date) ? 'on' : ''}>{weekday(x)}<b>{Number(x.slice(8))}</b></span>)}</div>
      {other ? <>
        <p>{label(used.date)}的{MEALS[used.cheat!]}已經用掉這週的放縱餐。</p>
        <button className="btn soft" onClick={async () => { await setCheat(used.date) }}>取消那次，改用在這天</button>
      </> : <>
        <div>
          <h2>{label(date)}，哪一餐？</h2>
          {(Object.keys(MEALS) as Meal[]).map((m) => {
            const k = sumMacros(foods.filter((f) => f.meal === m)).kcal
            return <Row key={m} radio check={m === meal} label={MEALS[m]} value={k ? `${fmt(k)} kcal` : '還沒記錄'} onClick={() => setPick(m)} />
          })}
        </div>
        <p>只有這一餐不扣點，其他餐照常計算。熱量赤字仍照實際吃的算。</p>
        {mine && <button className="btn plain-danger" onClick={() => save()}>取消放縱餐</button>}
      </>}
    </Sheet>
  )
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
      {body?.photoId && <div className="print wide"><Thumb id={body.photoId} alt="體重照片" /></div>}
      <div className={body?.photoId ? 'grid2' : ''}>
        <PhotoPicker label={body?.photoId ? '更換照片' : '加上體重照片'} onError={setError} onPick={(data) => saveWeightPhoto(date, data)} />
        {body?.photoId && <button className="btn plain-danger" onClick={() => saveWeightPhoto(date)}>移除照片</button>}
      </div>
      <p className="sub">照片可以不放，只存在這支手機。</p>
      {error && <p className="error" role="alert">{error}</p>}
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
          <section key={a} className="stack"><h2>{ANGLES[a]}</h2>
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
