import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { average, forecast, movingAverage, sumMacros, targetFor, type Point } from '../lib/calc'
import { addDays, diffDays, label, short, weekStart } from '../lib/dates'
import { db, getKV } from '../lib/db'
import type { Ledger } from '../lib/game'
import { ANGLES, MEALS, type Angle, type Body, type Day, type Food, type Gym, type Photo } from '../lib/types'
import { Choices, fmt, kg, PrivatePhoto } from './common'

const RANGES = { '7': '7 天', '30': '30 天', all: '全部' }

export function Trends({ today, led }: { today: string; led: Ledger }) {
  const [range, setRange] = useState<keyof typeof RANGES>('30')
  const d = useLiveQuery(async () => ({ body: await db.body.orderBy('date').toArray(), goal: (await getKV('profile'))?.targetWeight }))
  if (!d) return null
  const points: Point[] = d.body.filter((b) => b.weight !== undefined).map((b) => ({ date: b.date, value: b.weight! }))
  const from = range === 'all' ? '' : addDays(today, -(Number(range) - 1))
  const avg = movingAverage(points)
  const f = d.goal === undefined ? undefined : forecast(points, d.goal, today)
  return (
    <main>
      <header className="title"><h1>趨勢</h1></header>
      <Choices label="期間" value={range} options={RANGES} onChange={setRange} />
      <section>
        <p className="hero">平均體重 <mark>{avg.length ? kg(avg.at(-1)!.value) : '–'}</mark> kg</p>
        {avg.length > 0 && d.goal !== undefined && avg.at(-1)!.value > d.goal && <p>距離目標 {kg(d.goal)} kg 還有 {kg(avg.at(-1)!.value - d.goal)} kg</p>}
        <p className="sub">{forecastText(f, today)}</p>
        <Chart points={points.filter((p) => p.date >= from)} avg={avg.filter((p) => p.date >= from)} goal={d.goal} today={today} />
      </section>
      <Review today={today} led={led} body={d.body} points={points} />
      <Compare today={today} weights={new Map(points.map((p) => [p.date, p.value]))} />
    </main>
  )
}

const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null)

/** 每週回顧：週日到週六，與放縱餐同一週期。週日打開時先顯示剛結束的那週。 */
function Review({ today, led, body, points }: { today: string; led: Ledger; body: Body[]; points: Point[] }) {
  const thisWeek = weekStart(today)
  const first = weekStart(led.start)
  const [from, setFrom] = useState(thisWeek === today && first < today ? addDays(today, -7) : thisWeek)
  const to = addDays(from, 6)
  const d = useLiveQuery(async () => {
    const inWeek = <T,>(t: { where: (k: 'date') => { between: (a: string, b: string, c: boolean, d: boolean) => { toArray: () => PromiseLike<T[]> } } }) => t.where('date').between(from, to, true, true).toArray()
    const pics = (await db.photos.where('kind').equals('body').toArray()).filter((p) => p.date <= to).sort((a, b) => a.date.localeCompare(b.date))
    let pair: [Photo, Photo] | undefined
    for (const a of Object.keys(ANGLES) as Angle[]) {
      const same = pics.filter((p) => p.angle === a)
      const now = same.at(-1), old = same.filter((p) => p.date < from).at(-1)
      if (!pair && now && old && now.date >= from) pair = [old, now]
    }
    return { foods: await inWeek<Food>(db.foods), gyms: await inWeek<Gym>(db.gyms), days: await inWeek<Day>(db.days), targets: await db.targets.toArray(), pair }
  }, [from])
  if (!d) return null
  const entries = led.entries.filter((e) => e.date >= from && e.date <= to)
  const plus = entries.filter((e) => e.kind !== 'redeem' && e.delta > 0).reduce((a, e) => a + e.delta, 0)
  const minus = entries.filter((e) => e.kind === 'over').reduce((a, e) => a - e.delta, 0)
  const settled = [...led.days].filter(([k, v]) => k >= from && k <= to && v.settled).map(([, v]) => v.deficit)
  const protein = [...new Set(d.foods.map((f) => f.date))].filter((x) => { const g = targetFor(d.targets, x)?.protein; return !!g && sumMacros(d.foods.filter((f) => f.date === x)).protein >= g }).length
  const steps = mean(d.days.filter((x) => x.steps).map((x) => x.steps!))
  const cheat = d.days.find((x) => x.cheat)
  const now = average(points, from, to), before = average(points, addDays(from, -7), addDays(from, -1))
  const waist = body.filter((b) => b.waist !== undefined && b.date >= from && b.date <= to).at(-1)
  const avgDeficit = mean(settled)
  return (
    <section>
      <header className="title week-nav">
        <h2>每週回顧</h2><span>{short(from)}–{short(to)}</span>
        <button aria-label="前一週" disabled={from <= first} onClick={() => setFrom(addDays(from, -7))}>‹</button>
        <button aria-label="後一週" disabled={from >= thisWeek} onClick={() => setFrom(addDays(from, 7))}>›</button>
      </header>
      <dl className="lines">
        <div><dt>點數</dt><dd>+{plus}，−{minus}</dd></div>
        <div><dt>總赤字</dt><dd>{settled.length ? `${fmt(settled.reduce((a, b) => a + b, 0))} kcal` : '還沒有結算'}</dd></div>
        <div><dt>平均赤字</dt><dd>{avgDeficit === null ? '還沒有結算' : `${fmt(avgDeficit)} kcal（${settled.length} 天）`}</dd></div>
        <div><dt>蛋白質達標</dt><dd>{protein} 天</dd></div>
        <div><dt>健身</dt><dd>{d.gyms.length} 次</dd></div>
        <div><dt>平均步數</dt><dd>{steps === null ? '沒有紀錄' : `${fmt(steps)} 步`}</dd></div>
        <div><dt>放縱餐</dt><dd>{cheat ? `${short(cheat.date)} ${MEALS[cheat.cheat!]}` : '沒有使用'}</dd></div>
        <div><dt>平均體重變化</dt><dd>{now !== null && before !== null ? signed(now - before, 'kg') : '資料不足'}</dd></div>
        <div><dt>腰圍</dt><dd>{waist ? `${fmt(waist.waist!, 1)} cm` : '沒有紀錄'}</dd></div>
      </dl>
      {d.pair && <div className="grid2 gap-top">{d.pair.map((p) => <div key={p.id}><PrivatePhoto data={p.data} alt={`${label(p.date, today)}${ANGLES[p.angle!]}照`} /><p className="sub">{label(p.date, today)}</p></div>)}</div>}
    </section>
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
  const W = 342, H = 192, L = 36, R = 8, T = 12, B = 24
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
      <h2>體態照比較</h2>
      <Choices label="角度" value={angle} options={ANGLES} onChange={setAngle} />
      {!left || !right ? <p className="sub">還沒有{ANGLES[angle]}照，可到今日頁的「體態照」新增。</p> : (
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
