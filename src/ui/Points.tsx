import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { parseNum } from '../lib/calc'
import { short } from '../lib/dates'
import { db, DEFAULT_RATE, getKV, newId, redeem, setKV } from '../lib/db'
import { priceToPoints, weeksTo, type Ledger } from '../lib/game'
import type { Reward } from '../lib/types'
import { Choices, Field, fmt, Row, Sheet, Stamp } from './common'

const PAGE = 8

export function Points({ led, today }: { led: Ledger; today: string }) {
  const [edit, setEdit] = useState<Reward | 'new'>()
  const [message, setMessage] = useState('')
  const [shown, setShown] = useState(PAGE)
  const d = useLiveQuery(async () => ({
    rewards: (await db.rewards.toArray()).sort((a, b) => a.points - b.points),
    redemptions: (await db.redemptions.toArray()).sort((a, b) => b.createdAt - a.createdAt),
    rate: (await getKV('rate')) ?? DEFAULT_RATE, goalId: await getKV('goalReward'),
  }))
  if (!d) return null
  const goal = d.rewards.find((r) => r.id === d.goalId)
  const others = d.rewards.filter((r) => r !== goal)
  const weeks = goal && weeksTo(goal.points, led, today)
  const entries = [...led.entries].reverse()

  const swap = async (r: Reward) => {
    if (!confirm(`用 ${r.points} 點兌換「${r.name}」？`)) return
    setMessage((await redeem(r, today)) ? `已兌換「${r.name}」` : '點數不足，沒有兌換')
  }

  return (
    <main>
      <header className="title"><h1>點數</h1>{goal && <span className="total">{fmt(led.balance)} 點</span>}</header>

      <section>
        {goal && weeks !== 0 ? <>
          <p className="hero"><span className="clip">{goal.name}</span>還差 <mark>{fmt(goal.points - led.balance)}</mark> 點</p>
          <div className="row half"><span className="grow">目標 {fmt(goal.points)} 點</span><span className="value">{weeks ? `約 ${weeks} 週` : ''}</span><i className="fill" style={{ transform: `scaleX(${led.balance / goal.points})` }} /></div>
        </> : <>
          <p className="hero">目前有 <mark>{fmt(led.balance)}</mark> 點</p>
          <p className="sub">等於 NT${fmt(led.balance * d.rate)}</p>
        </>}
        {goal && weeks === 0 && <div className="between"><span>{goal.name}可以兌換了</span><button className="btn small" onClick={() => swap(goal)}>兌換</button></div>}
        {goal && <button className="text-btn" onClick={() => setEdit(goal)}>修改目標獎品</button>}
      </section>
      {message && <p role="status" className="memo">{message}</p>}

      <section>
        <h2>點數明細</h2>
        {!entries.length ? <p className="sub">完成健身打卡、吃夠蛋白質，就會出現第一筆。</p> : (
          <table>
            <thead><tr><th>日期</th><th>摘要</th><th>存提</th><th>結餘</th></tr></thead>
            <tbody>{entries.slice(0, shown).map((e, i) => (
              <tr key={entries.length - i}><td>{short(e.date)}</td><td>{e.label}</td>
                <td className={e.delta < 0 ? 'out' : ''}>{e.delta > 0 ? (e.date === today ? <Stamp date={e.date} points={e.delta} /> : `+${e.delta}`) : e.delta < 0 ? `−${-e.delta}` : '0'}</td>
                <td>{fmt(e.balance)}</td></tr>
            ))}</tbody>
          </table>
        )}
        {entries.length > shown && <button className="text-btn" onClick={() => setShown(shown + PAGE)}>顯示更多</button>}
      </section>

      <section>
        <h2>{goal ? '其他獎品' : '獎品'}</h2>
        {!d.rewards.length && <p className="sub">還沒有獎品，新增一個想要的吧。</p>}
        {others.map((r) => (
          <div key={r.id} className="pair">
            <Row label={r.name} value={led.balance >= r.points ? `${fmt(r.points)} 點` : `${fmt(r.points)} 點，差 ${fmt(r.points - led.balance)}`} onClick={() => setEdit(r)} />
            {led.balance >= r.points && <button className="btn small" aria-label={`兌換${r.name}`} onClick={() => swap(r)}>兌換</button>}
          </div>
        ))}
      </section>
      <button className="btn soft" onClick={() => setEdit('new')}>新增獎品</button>

      {d.redemptions.length > 0 && (
        <section>
          <h2>兌換紀錄</h2>
          {d.redemptions.map((r) => (
            <div key={r.id} className="between"><span className="grow">{short(r.date)} {r.name} <small>{fmt(r.points)} 點</small></span>
              <button className="text-btn danger" aria-label={`取消兌換${r.name}`} onClick={() => confirm(`取消兌換「${r.name}」並退回點數？`) && db.redemptions.delete(r.id)}>取消</button></div>
          ))}
        </section>
      )}
      <section>
        <h2>怎麼得點</h2>
        <ul className="rules">
          <li>健身打卡一天 1 點</li><li>蛋白質吃夠一天 1 點</li><li>赤字每累積 500 kcal 得 1 點，按「今天吃完了」才計入</li>
          <li>每累積 20,000 步得 1 點</li><li>超過 TDEE 每滿 500 kcal 扣 1 點，最低扣到 0</li>
        </ul>
      </section>
      {edit && <RewardSheet reward={edit === 'new' ? undefined : edit} isGoal={edit !== 'new' && edit.id === d.goalId} first={!goal} rate={d.rate} onClose={() => setEdit(undefined)} />}
    </main>
  )
}

const MODES = { price: '用價格換算', points: '直接填點數' }
function RewardSheet({ reward, isGoal, first, rate, onClose }: { reward?: Reward; isGoal: boolean; first: boolean; rate: number; onClose: () => void }) {
  const [name, setName] = useState(reward?.name ?? '')
  const [mode, setMode] = useState<keyof typeof MODES>(reward && reward.price === undefined ? 'points' : 'price')
  const [raw, setRaw] = useState(reward ? String(reward.price ?? reward.points) : '')
  const [goal, setGoal] = useState(isGoal || (!reward && first))
  const n = parseNum(raw, 1, 1_000_000)
  const whole = n !== null && !Number.isNaN(n) && (mode === 'price' || Number.isInteger(n))
  // 只改名稱時不重新換算，換算比例改變不影響既有獎品
  const points = !whole ? 0 : mode === 'points' ? n! : reward?.price === n ? reward!.points : priceToPoints(n!, rate)
  return (
    <Sheet title={reward ? '修改獎品' : '新增獎品'} onClose={onClose} footer={
      <button className="btn" disabled={!name.trim() || !points} onClick={async () => {
        const id = reward?.id ?? newId()
        await db.rewards.put({ id, name: name.trim(), points, ...(mode === 'price' && { price: n! }) })
        if (goal) await setKV('goalReward', id)
        else if (isGoal) await db.kv.delete('goalReward')
        onClose()
      }}>儲存</button>
    }>
      <Field text label="獎品" value={name} onChange={setName} placeholder="例：電影約會" />
      <Choices label="點數怎麼算" value={mode} options={MODES} onChange={(m) => { setMode(m); setRaw('') }} />
      <Field label={mode === 'price' ? '價格' : '點數'} unit={mode === 'price' ? 'NT$' : undefined} value={raw} onChange={setRaw} invalid={raw !== '' && !whole} />
      <p className="hero">需要 <mark>{points ? fmt(points) : '–'}</mark> 點</p>
      {mode === 'price' && <p className="sub">1 點等於 NT${fmt(rate)}，不足 1 點算 1 點。</p>}
      <label className="check"><input type="checkbox" checked={goal} onChange={(e) => setGoal(e.target.checked)} />設為目標獎品</label>
      {reward && <button className="btn plain-danger" onClick={async () => {
        if (!confirm('刪除這個獎品？兌換紀錄會保留。')) return
        await db.rewards.delete(reward.id)
        if (isGoal) await db.kv.delete('goalReward')
        onClose()
      }}>刪除獎品</button>}
    </Sheet>
  )
}
