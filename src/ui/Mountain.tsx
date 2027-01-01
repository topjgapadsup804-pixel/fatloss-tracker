import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MILESTONE_M, type Progress } from '../lib/game'

/** 每座山一組天光；深色模式統一用夜景（見 styles.css）。 */
export function Mountain({ p }: { p: Progress }) {
  const trail = useRef<SVGPathElement>(null)
  const hiker = useRef<SVGGElement>(null)
  const marks = useRef<SVGGElement>(null)
  // 開頁時直接就定位，只有進度改變時才移動
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const f = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(f)
  }, [])
  useLayoutEffect(() => {
    const path = trail.current!
    const at = (m: number) => path.getPointAtLength(path.getTotalLength() * (m / p.mountain.height))
    const h = at(p.altitude)
    hiker.current!.style.transform = `translate(${h.x}px, ${h.y}px)`
    Array.from(marks.current!.children).forEach((c, i) => {
      const q = at((i + 1) * MILESTONE_M)
      c.setAttribute('cx', String(q.x))
      c.setAttribute('cy', String(q.y))
    })
  }, [p.altitude, p.mountain.height])
  const count = Math.ceil(p.mountain.height / MILESTONE_M) - 1
  return (
    <svg viewBox="0 0 340 300" preserveAspectRatio="xMidYMax slice" className={`mountain m${p.index}`} role="img" aria-label={`${p.mountain.name}，目前 ${p.altitude} 公尺，山頂 ${p.mountain.height} 公尺`}>
      <rect width="340" height="300" className="sky" />
      <circle cx="112" cy="156" r="18" className="sun" />
      <path d="M0 200L62 148 104 178 168 116 214 150 250 122 340 196V300H0z" className="far" />
      <path d="M0 252L74 198 140 226 236 138 340 232V300H0z" className="mid" />
      <path d="M0 288L96 246 190 272 340 218V300H0z" className="near" />
      <path ref={trail} d="M22 284C74 268 122 276 132 250S96 226 142 216 212 216 204 190 222 162 236 142" className="trail" />
      <g ref={marks}>{Array.from({ length: count }, (_, i) => <circle key={i} r="3" className={p.altitude >= (i + 1) * MILESTONE_M ? 'mark on' : 'mark'} />)}</g>
      <path d="M236 140V116l15 6-15 6" className="flag" />
      <g ref={hiker} className={ready ? 'hiker ready' : 'hiker'}><circle r="11" cy="-12" /><path d="M0-13v5m0 0l-3 4m3-4l3 4M-3-11h6" /><circle r="2.6" cy="-16" className="head" /></g>
    </svg>
  )
}
