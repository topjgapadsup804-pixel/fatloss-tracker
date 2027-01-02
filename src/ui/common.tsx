import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { short } from '../lib/dates'
import { db } from '../lib/db'
import { shrinkPhoto } from '../lib/photos'

export const fmt = (n: number, digits = 0) =>
  n.toLocaleString('zh-TW', { maximumFractionDigits: digits, minimumFractionDigits: 0 })

const ICONS = {
  camera: <><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" /><circle cx="12" cy="13" r="3" /></>,
  check: <path d="M5 12l5 5 9-10" />,
}
export const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>

export function Sheet(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const title = useId()
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    // 焦點放在視窗本身，不要一打開就框住「關閉」
    d.focus()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} tabIndex={-1} className="sheet" aria-labelledby={title} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); props.onClose() } }}>
      <header className="sheet-head">
        <button className="text-btn" onClick={props.onClose}>關閉</button>
        <h2 id={title}>{props.title}</h2>
        <span />
      </header>
      <div className="sheet-body">{props.children}</div>
      {props.footer && <footer className="sheet-foot">{props.footer}</footer>}
    </dialog>
  )
}

export function Field(props: {
  label: string; value: string; onChange: (v: string) => void; onBlur?: () => void
  unit?: string; text?: boolean; invalid?: boolean; placeholder?: string; type?: string; min?: string
}) {
  return (
    <label className={`field${props.invalid ? ' invalid' : ''}`}>
      <span>{props.label}{props.unit && <small>（{props.unit}）</small>}</span>
      <input
        type={props.type ?? 'text'} inputMode={props.text || props.type ? undefined : 'decimal'} autoComplete="off"
        value={props.value} placeholder={props.placeholder} min={props.min} aria-invalid={props.invalid || undefined}
        onChange={(e) => props.onChange(e.target.value)} onBlur={props.onBlur}
      />
    </label>
  )
}

export function Choices<T extends string>(props: { label: string; value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div className="chips" role="group" aria-label={props.label}>
      {(Object.keys(props.options) as T[]).map((k) => (
        <button key={k} className="chip" aria-pressed={k === props.value} onClick={() => props.onChange(k)}>{props.options[k]}</button>
      ))}
    </div>
  )
}

/** 寫在格線上的一列。fill 是 0–1 的進度，直接畫在格線上。 */
export function Row(p: { label: ReactNode; value?: ReactNode; onClick?: () => void; fill?: number; check?: boolean; radio?: boolean; photoId?: string }) {
  const inner = (
    <>
      {p.check !== undefined && <i className={`box${p.radio ? ' round' : ''}${p.check ? ' on' : ''}`}>{p.check && !p.radio && <Icon name="check" />}</i>}
      <span className="grow">{p.label}{p.check && !p.radio && <span className="sr-only">，已完成</span>}</span>
      {p.photoId && <Thumb id={p.photoId} className="thumb" />}
      {p.value !== undefined && <span className="value">{p.value}</span>}
      {p.fill !== undefined && <i className="fill" style={{ transform: `scaleX(${Math.min(1, Math.max(0, p.fill))})` }} />}
    </>
  )
  return p.onClick
    ? <button className="row" aria-pressed={p.radio ? p.check : undefined} onClick={p.onClick}>{inner}</button>
    : <div className="row">{inner}</div>
}

/** 得點的日期章，今日頁與存摺共用 */
export const Stamp = ({ date, points }: { date: string; points: number }) => <em className="stamp">{short(date)} +{points}</em>

export function Thumb({ id, className, alt = '' }: { id: string; className?: string; alt?: string }) {
  const p = useLiveQuery(() => db.photos.get(id), [id])
  return p ? <PhotoImg data={p.data} alt={alt} className={className} /> : null
}

/** 體重固定顯示一位小數 */
export const kg = (n: number) => n.toFixed(1)

export function PhotoImg({ data, alt, className }: { data: ArrayBuffer; alt: string; className?: string }) {
  const blob = useMemo(() => new Blob([data], { type: 'image/jpeg' }), [data])
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url ? <img src={url} alt={alt} className={className} /> : null
}

/** 體態照：預設模糊，點一下切換。 */
export function PrivatePhoto({ data, alt }: { data: ArrayBuffer; alt: string }) {
  const [shown, setShown] = useState(false)
  return (
    <button className={`private${shown ? ' shown' : ''}`} onClick={() => setShown(!shown)} aria-label={shown ? `隱藏${alt}` : `顯示${alt}`}>
      <PhotoImg data={data} alt={shown ? alt : ''} />
      {!shown && <span>點一下顯示</span>}
    </button>
  )
}

/** 不設 capture，iOS 會同時提供「拍照」與「照片圖庫」。 */
export function PhotoPicker(props: { label: string; icon?: boolean; big?: boolean; onPick: (data: ArrayBuffer) => void | Promise<void>; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <label className={`btn soft${props.icon ? ' square' : ''}${props.big ? ' big' : ''}${busy ? ' busy' : ''}`}>
      {props.icon ? <Icon name="camera" /> : busy ? '處理中…' : props.label}
      <input
        type="file" aria-label={props.icon ? props.label : undefined} accept="image/*" className="sr-only" disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          setBusy(true)
          try { await props.onPick(await shrinkPhoto(file)) } catch (err) { props.onError(errorText(err)) } finally { setBusy(false) }
        }}
      />
    </label>
  )
}

export function errorText(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === 'QuotaExceededError' || /quota/i.test(e.message)) return '手機儲存空間不足，這次沒有存成功。請先釋出空間。'
    return e.message
  }
  return '發生錯誤，請再試一次。'
}
