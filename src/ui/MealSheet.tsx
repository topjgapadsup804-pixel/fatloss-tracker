import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { parseNum, round, scaleItem, sumMacros } from '../lib/calc'
import { addDays } from '../lib/dates'
import { copyYesterday, db, deleteFood, getKV, newId, saveFood } from '../lib/db'
import { MEALS, type AiItem, type Food, type Meal } from '../lib/types'
import { Choices, errorText, Field, fmt, PhotoImg, PhotoPicker, Sheet } from './common'

interface Row { key: string; base: AiItem; grams: string }
const toRows = (items: AiItem[]): Row[] => items.map((base) => ({ key: newId(), base, grams: String(round(base.grams)) }))
const s = (n: number) => (n ? String(round(n, 1)) : '')

function defaultMeal(): Meal {
  const h = new Date().getHours()
  return h < 4 ? 'snack' : h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 17 ? 'snack' : h < 22 ? 'dinner' : 'snack'
}

export function MealSheet({ date, food, photo: initialPhoto, onClose }: { date: string; food?: Food; photo?: ArrayBuffer; onClose: () => void }) {
  const [meal, setMeal] = useState<Meal>(food?.meal ?? defaultMeal())
  const [name, setName] = useState(food?.pending ? '' : (food?.name ?? ''))
  const [kcal, setKcal] = useState(food && !food.pending ? String(round(food.kcal)) : '')
  const [protein, setProtein] = useState(s(food?.protein ?? 0))
  const [fat, setFat] = useState(s(food?.fat ?? 0))
  const [carbs, setCarbs] = useState(s(food?.carbs ?? 0))
  const [rows, setRows] = useState<Row[] | undefined>(food?.items && toRows(food.items))
  const [uncertainty, setUncertainty] = useState('')
  const [note, setNote] = useState('')
  const [newPhoto, setNewPhoto] = useState<ArrayBuffer | undefined>(initialPhoto)
  const [photoId, setPhotoId] = useState(food?.photoId)
  const [favorite, setFavorite] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const abort = useRef<AbortController>(undefined)
  useEffect(() => () => abort.current?.abort(), [])

  const stored = useLiveQuery(async () => (photoId ? await db.photos.get(photoId) : undefined), [photoId])
  const favorites = useLiveQuery(async () => (await db.favorites.toArray()).sort((a, b) => b.uses - a.uses).slice(0, 12))
  const yesterday = useLiveQuery(async () => (await db.foods.where('date').equals(addDays(date, -1)).toArray()).filter((f) => f.meal === meal && !f.pending).length, [date, meal])
  const photo = newPhoto ?? stored?.data

  const grams = rows?.map((r) => parseNum(r.grams, 0.1, 5000))
  const gramsBad = grams?.some((g, i) => rows![i].base.grams > 0 && (g === null || Number.isNaN(g))) ?? false
  const items = rows?.map((r, i) => (grams![i] ? scaleItem(r.base, grams![i]!) : r.base))
  const manual = {
    kcal: parseNum(kcal, 0, 10000), protein: parseNum(protein, 0, 1000), fat: parseNum(fat, 0, 1000), carbs: parseNum(carbs, 0, 2000),
  }
  const manualBad = manual.kcal === null || Object.values(manual).some((n) => Number.isNaN(n))
  const total = items ? sumMacros(items) : { kcal: manual.kcal ?? 0, protein: manual.protein ?? 0, fat: manual.fat ?? 0, carbs: manual.carbs ?? 0 }
  const canSave = !saving && !busy && (items ? items.length > 0 && !gramsBad : name.trim() !== '' && !manualBad)

  async function estimate() {
    if (!photo) return
    setError('')
    const apiKey = await getKV('apiKey')
    if (!apiKey) return setError('還沒有 API 金鑰，請到「設定 → AI 評估」輸入。可以先存照片，稍後再評估。')
    const ctrl = new AbortController()
    abort.current = ctrl
    setBusy(true)
    try {
      const { estimateMeal } = await import('../lib/ai')
      const res = await estimateMeal({ apiKey, model: (await getKV('aiModel')) ?? 'claude-opus-5-6', photo, note, signal: ctrl.signal })
      if (ctrl.signal.aborted) return
      setRows(toRows(res.items))
      setUncertainty(res.uncertainty)
      setName(res.items.map((i) => i.name).join('、').slice(0, 60))
    } catch (e) {
      if (!ctrl.signal.aborted) setError(errorText(e))
    } finally {
      if (abort.current === ctrl) setBusy(false)
    }
  }

  async function save(pending = false) {
    setSaving(true)
    setError('')
    try {
      const pid = newPhoto ? newId() : photoId
      await saveFood(
        {
          id: food?.id ?? newId(), date: food?.date ?? date, meal, createdAt: food?.createdAt ?? Date.now(),
          ...(pending
            ? { name: name.trim() || '待評估的餐點', kcal: 0, protein: 0, fat: 0, carbs: 0, pending: true }
            : { name: name.trim() || items!.map((i) => i.name).join('、'), ...total }),
          ...(!pending && items && { items }),
          ...(pid && { photoId: pid }),
        },
        newPhoto && { id: pid!, date: food?.date ?? date, kind: 'meal', mime: 'image/jpeg', data: newPhoto },
        favorite && !pending,
      )
      onClose()
    } catch (e) {
      setError(errorText(e))
      setSaving(false)
    }
  }

  return (
    <Sheet title={food ? '修改飲食' : '記錄飲食'} onClose={onClose} footer={
      <>
        {error && <p className="error" role="alert">{error}</p>}
        {photo && !rows && (!food || food.pending) && <button className="btn soft" disabled={saving || busy} onClick={() => save(true)}>先存照片，稍後評估</button>}
        <button className="btn" disabled={!canSave} onClick={() => save()}>{food && !food.pending ? '儲存修改' : `加入${MEALS[meal]}`}</button>
      </>
    }>
      <Choices label="餐別" value={meal} options={MEALS} onChange={setMeal} />

      {!food && !photo && (
        <>
          {!!favorites?.length && (
            <section><p className="cap">常吃（點一下直接加入）</p>
              <div className="chips">{favorites.map((f) => (
                <button key={f.id} className="chip" onClick={async () => {
                  await saveFood({ id: newId(), date, meal, name: f.name, kcal: f.kcal, protein: f.protein, fat: f.fat, carbs: f.carbs, createdAt: Date.now() })
                  await db.favorites.update(f.id, { uses: f.uses + 1 })
                  onClose()
                }}>{f.name} {fmt(f.kcal)}</button>
              ))}</div>
            </section>
          )}
          {!!yesterday && <button className="btn soft" onClick={async () => { await copyYesterday(date, meal); onClose() }}>複製前一天的{MEALS[meal]}（{yesterday} 筆）</button>}
        </>
      )}

      {photo && <PhotoImg data={photo} alt="餐點照片" className="meal-photo" />}
      <div className={photo ? 'grid2' : ''}>
        <PhotoPicker label={photo ? '更換照片' : '加照片'} onError={setError} onPick={(d) => { abort.current?.abort(); setBusy(false); setNewPhoto(d); setError('') }} />
        {photo && <button className="btn soft" onClick={() => { abort.current?.abort(); setBusy(false); setNewPhoto(undefined); setPhotoId(undefined) }}>移除照片</button>}
      </div>
      {photo && (
        <section className="stack">
          <Field text label="給 AI 的補充說明" value={note} onChange={setNote} placeholder="例：飯吃一半、飲料無糖" />
          <button className="btn" onClick={estimate} disabled={busy}>{busy ? '評估中，約需十幾秒…' : rows ? '重新評估' : 'AI 評估熱量'}</button>
          <p className="sub">按下後，這張照片和說明會傳給 Claude。</p>
        </section>
      )}

      {rows ? (
        <section className="stack">
          <div className="between"><h3>AI 估算</h3><strong>{fmt(total.kcal)} kcal</strong></div>
          <p className="sub">可能範圍 {fmt(items!.reduce((a, i) => a + i.kcalLow, 0))}–{fmt(items!.reduce((a, i) => a + i.kcalHigh, 0))} kcal。有營養標示時請以標示為準。</p>
          {uncertainty && <p className="sub">{uncertainty}</p>}
          <Field text label="名稱" value={name} onChange={setName} />
          <ul className="list">{rows.map((r, i) => (
            <li key={r.key} className="ai-item">
              <div><b>{r.base.name}</b><span className="sub">{r.base.portion}・{fmt(items![i].kcal)} kcal・蛋白質 {fmt(items![i].protein, 1)} g</span></div>
              <input aria-label={`${r.base.name}的份量（克）`} inputMode="decimal" value={r.grams} disabled={r.base.grams <= 0} onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, grams: e.target.value } : x)))} />
              <span>g</span>
              <button className="text-btn danger" aria-label={`移除${r.base.name}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>移除</button>
            </li>
          ))}</ul>
          <p>蛋白質 {fmt(total.protein, 1)} g・脂肪 {fmt(total.fat, 1)} g・碳水 {fmt(total.carbs, 1)} g</p>
          <button className="btn soft" onClick={() => { setKcal(String(total.kcal)); setProtein(s(total.protein)); setFat(s(total.fat)); setCarbs(s(total.carbs)); setRows(undefined) }}>改為手動輸入</button>
        </section>
      ) : (
        <section className="stack">
          <Field text label="名稱" value={name} onChange={setName} placeholder="例：雞胸便當" />
          <Field label="熱量" unit="kcal" value={kcal} onChange={setKcal} invalid={Number.isNaN(manual.kcal)} />
          <div className="grid3">
            <Field label="蛋白質" unit="g" value={protein} onChange={setProtein} invalid={Number.isNaN(manual.protein)} />
            <Field label="脂肪" unit="g" value={fat} onChange={setFat} invalid={Number.isNaN(manual.fat)} />
            <Field label="碳水" unit="g" value={carbs} onChange={setCarbs} invalid={Number.isNaN(manual.carbs)} />
          </div>
        </section>
      )}
      <label className="check"><input type="checkbox" checked={favorite} onChange={(e) => { setFavorite(e.target.checked) }} />加入常吃清單</label>
      {food && <button className="btn plain-danger" onClick={async () => { if (confirm('刪除這筆飲食和照片？')) { await deleteFood(food); onClose() } }}>刪除這筆</button>}
    </Sheet>
  )
}
