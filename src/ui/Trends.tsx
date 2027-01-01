import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { average, forecast, movingAverage, sumMacros, targetFor, type Point } from '../lib/calc'
import { addDays, diffDays, label } from '../lib/dates'
import { db, getKV } from '../lib/db'
import { ANGLES, type Angle } from '../lib/types'
import { Choices, fmt, kg, PrivatePhoto } from './common'

const RANGES = { '7': '7 天', '30': '30 天', all: '全部' }

export function Trends({ today }: { today: string }) {
  const [range, setRange] = useState<keyof typeof RANGES>('30')
  const from7 = addDays(today, -6)
  const d = useLiveQuery(async () => ({
    body: await db.body.orderBy('date').toArray(),
    foods: (await db.foods.where('date').between(from7, today, true, true).toArray()).filter((f) => !f.pending),
    workouts: await db.workouts.where('date').between(from7, today, true, true).toArray(),
    targets: await db.targets.toArray(),
    goal: (await getKV('profile'))?.targetWeight,
  }), [today])
  if (!d) return null
  const points: Point[] = d.body.filter((b) => b.weight !== undefined).map((b) => ({ date: b.date, value: b.weight! }))
  const from = range === 'all' ? '' : addDays(today, -(Number(range) - 1))
  const avg = movingAverage(points)
  const f = d.goal === undefined ? undefined : forecast(points, d.goal, today)
  const days = [...new Set(d.foods.map((x) => x.date))].map((x) => ({ date: x, ...sumMacros(d.foods.filter((y) => y.date === x)) }))
  const now = average(points, from7, today)
  const before = average(points, addDays(today, -13), addDays(today, -7))
  const waists = d.body.filter((b) => b.waist !== undefined)
  const proteinDays = days.filter((x) => x.protein >= (targetFor(d.targets, x.date)?.protein ?? Infinity)).length

  return (
    <main>
      <h1>趨勢</h1>
      <Choices label="期間" value={range} options={RANGES} onChange={setRange} />
      <section>
        <p className="cap">最新 7 日平均體重</p>
        <p className="hero mid">{avg.length ? kg(avg.at(-1)!.value) : '–'}<small> kg</small></p>
        <Chart points={points.filter((p) => p.date >= from)} avg={avg.filter((p) => p.date >= from)} goal={d.goal} today={today} />
        {avg.length > 0 && d.goal !== undefined && avg.at(-1)!.value > d.goal && <p>距離目標 {kg(d.goal)} kg 還有 {kg(avg.at(-1)!.value - d.goal)} kg</p>}
        <p className="sub">{forecastText(f, today)}</p>
      </section>
      <section>
        <h3>近 7 天</h3>
        <dl className="list">
          <div><dt>平均熱量</dt><dd>{days.length ? `${fmt(days.reduce((a, x) => a + x.kcal, 0) / days.length)} kcal` : '沒有紀錄'}</dd></div>
          <div><dt>有記錄飲食</dt><dd>{days.length}／7 天</dd></div>
          <div><dt>蛋白質達標</dt><dd>{proteinDays} 天</dd></div>
          <div><dt>運動</dt><dd>{d.workouts.length} 次，共 {fmt(d.workouts.reduce((a, w) => a + w.minutes, 0))} 分鐘</dd></div>
          <div><dt>平均體重變化</dt><dd>{now !== null && before !== null ? signed(now - before, 'kg') : '資料不足'}</dd></div>
          <div><dt>腰圍</dt><dd>{waists.length ? `${fmt(waists.at(-1)!.waist!, 1)} cm${waists.length > 1 ? `（${signed(waists.at(-1)!.waist! - waists[0].waist!, 'cm')}）` : ''}` : '沒有紀錄'}</dd></div>
        </dl>
      </section>
      <Compare today={today} weights={new Map(points.map((p) => [p.date, p.value]))} />
    </main>
  )
}

const signed = (n: number, unit: string) => `${n > 0.049 ? '+' : n < -0.049 ? '−' : ''}${fmt(Math.abs(n), 1)} ${unit}`

function forecastText(f: ReturnType<typeof forecast> | undefined, today: string) {
  if (!f || f.kind === 'insufficient') return '體重紀錄橫跨 14 天後，會顯示預估達標日期。'
  if (f.kind === 'reached') return '近期趨勢已到達目標體重。'
  if (f.kind === 'notLosing') return '近 4 週體重大致持平或上升，暫時無法預估達標日期。'
  return `依近 4 週趨勢（每週 ${signed(f.weeklyKg, 'kg')}），預估 ${label(f.date, today)}達標。`
}

function Chart({ points, avg, goal, today }: { points: Point[]; avg: Point[]; goal?: number; today: string }) {
  const [pick, setPick] = useState<string>()
  if (!points.length) return <p className="sub">這段期間沒有體重紀錄。</p>
  const W = 340, H = 180, L = 34, R = 10, T = 10, B = 22
  const data = points.map((p) => p.value)
  const near = goal !== undefined && goal > Math.min(...data) - 2 && goal < Math.max(...data) + 2
  const values = near ? [...data, goal] : data
  const lo = Math.floor(Math.min(...values) - 0.5), hi = Math.ceil(Math.max(...values) + 0.5)
  const first = points[0].date
  const span = Math.max(1, diffDays(first, points.at(-1)!.date))
  const x = (d: string) => (points.length === 1 ? (L + W - R) / 2 : L + (diffDays(first, d) / span) * (W - L - R))
  const y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B)
  const sel = points.find((p) => p.date === pick) ?? points.at(-1)!
  const ticks = [lo, (lo + hi) / 2, hi]
  const short = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`體重走勢，從 ${points[0].value} 到 ${points.at(-1)!.value} 公斤`} onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        const px = ((e.clientX - r.left) / r.width) * W
        setPick(points.reduce((a, b) => (Math.abs(x(b.date) - px) < Math.abs(x(a.date) - px) ? b : a)).date)
      }}>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 5} y={y(v) + 4} textAnchor="end">{fmt(v, 1)}</text></g>)}
        {near && <line x1={L} x2={W - R} y1={y(goal)} y2={y(goal)} className="goal" />}
        {points.map((p) => <circle key={p.date} cx={x(p.date)} cy={y(p.value)} r={p === sel ? 4.5 : 2.5} className={p === sel ? 'dot sel' : 'dot'} />)}
        <polyline points={avg.map((p) => `${x(p.date)},${y(p.value)}`).join(' ')} className="avg" />
        <text x={x(first)} y={H - 5} textAnchor={points.length === 1 ? 'middle' : 'start'}>{short(first)}</text>
        {points.length > 1 && <text x={W - R} y={H - 5} textAnchor="end">{short(points.at(-1)!.date)}</text>}
      </svg>
      <figcaption>
        <span>{label(sel.date, today)}：{kg(sel.value)} kg，7 日平均 {kg(avg.find((a) => a.date === sel.date)!.value)} kg</span>
        <span className="legend"><i className="k-avg" />7 日平均<i className="k-dot" />每日體重{near && <><i className="k-goal" />目標 {kg(goal)} kg</>}</span>
      </figcaption>
    </figure>
  )
}

function Compare({ today, weights }: { today: string; weights: Map<string, number> }) {
  const [angle, setAngle] = useState<Angle>('front')
  const [a, setA] = useState<string>()
  const [b, setB] = useState<string>()
  const photos = useLiveQuery(async () => (await db.photos.where('kind').equals('body').toArray()).filter((p) => p.angle === angle).sort((p, q) => p.date.localeCompare(q.date)), [angle])
  if (!photos) return null
  const left = photos.find((p) => p.date === a) ?? photos[0]
  const right = photos.find((p) => p.date === b) ?? photos.at(-1)
  return (
    <section className="stack">
      <h3>體態照比較</h3>
      <Choices label="角度" value={angle} options={ANGLES} onChange={setAngle} />
      {!left || !right ? <p className="sub">還沒有{ANGLES[angle]}照，可從今日頁的「體態照」新增。</p> : (
        <div className="grid2">{([[left, setA, '左側日期'], [right, setB, '右側日期']] as const).map(([p, set, name]) => (
          <div key={name} className="stack">
            <select aria-label={name} value={p.date} onChange={(e) => set(e.target.value)}>{photos.map((x) => <option key={x.id} value={x.date}>{label(x.date, today)}</option>)}</select>
            <PrivatePhoto key={p.id} data={p.data} alt={`${label(p.date, today)}${ANGLES[angle]}照`} />
            <p className="sub">{weights.has(p.date) ? `${kg(weights.get(p.date)!)} kg` : '當天沒有體重紀錄'}</p>
          </div>
        ))}</div>
      )}
    </section>
  )
}
