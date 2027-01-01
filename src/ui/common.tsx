import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { shrinkPhoto } from '../lib/photos'

export const fmt = (n: number, digits = 0) =>
  n.toLocaleString('zh-TW', { maximumFractionDigits: digits, minimumFractionDigits: 0 })

export function Sheet(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const title = useId()
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={title} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); props.onClose() } }}>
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

export function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return <div className="bar" role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
}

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
export function PhotoPicker(props: { label: string; onPick: (data: ArrayBuffer) => void | Promise<void>; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <label className={`btn soft${busy ? ' busy' : ''}`}>
      {busy ? '處理中…' : props.label}
      <input
        type="file" accept="image/*" className="sr-only" disabled={busy}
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
