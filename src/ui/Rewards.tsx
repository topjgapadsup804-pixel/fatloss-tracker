import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { label } from '../lib/dates'
import { db, newId, redeem } from '../lib/db'
import { CARD, MILESTONE_M, MOUNTAINS, SUMMIT_POINTS, TASK_M, wallet, type Progress } from '../lib/game'
import type { Reward } from '../lib/types'
import { Choices, Field, fmt, Sheet } from './common'

export function Rewards({ climb, today }: { climb: Progress; today: string }) {
  const [edit, setEdit] = useState<Reward | 'new'>()
  const [message, setMessage] = useState('')
  const d = useLiveQuery(async () => ({
    rewards: (await db.rewards.toArray()).sort((a, b) => a.cards - b.cards),
    redemptions: (await db.redemptions.toArray()).sort((a, b) => b.createdAt - a.createdAt),
  }))
  if (!d) return null
  const w = wallet(climb.stamps, d.redemptions)
  // 剛好集滿時顯示滿卡，而不是一張空卡
  const shown = w.current.length || !w.balance ? w.current : climb.stamps.slice(-CARD)

  return (
    <main>
      <h1>集點</h1>
      <section className="card" aria-label={`集點卡，${shown.length}／${CARD} 格`}>
        <div className="between"><b>登山集點卡</b><span>{shown.length}／{CARD}</span></div>
        <ol>{Array.from({ length: CARD }, (_, i) => {
          const s = shown[i]
          return <li key={i} className={s ? (s.summit ? 'on summit' : 'on') : ''}>{s ? <><span>{s.summit ? '登頂' : fmt(s.altitude)}</span><small>{s.summit ? s.mountain : 'm'}</small></> : <span aria-hidden="true">{i + 1}</span>}</li>
        })}</ol>
        <p>{w.fullCards > 0 ? `已集滿 ${w.fullCards} 張，可以兌換` : `再 ${CARD - w.balance} 點集滿一張`}</p>
      </section>

      <section>
        <h3>我的獎品</h3>
        {!d.rewards.length && <p className="sub">獎品由你自己決定、自己準備，例如新運動鞋、按摩或一場電影。</p>}
        <ul className="list">{d.rewards.map((r) => (
          <li key={r.id} className="item">
            <button className="grow plain" onClick={() => setEdit(r)}><span>{r.name}</span><span className="sub">{r.cards} 張集點卡（{r.cards * CARD} 點）</span></button>
            {w.fullCards >= r.cards
              ? <button className="btn small" onClick={async () => {
                  if (!confirm(`用 ${r.cards} 張集點卡兌換「${r.name}」？`)) return
                  setMessage((await redeem(r, today)) ? `已兌換「${r.name}」，去犒賞自己吧` : '點數不足，沒有兌換')
                }}>兌換</button>
              : <span className="sub">還差 {r.cards * CARD - w.balance} 點</span>}
          </li>
        ))}</ul>
        {message && <p role="status">{message}</p>}
        <button className="btn soft" onClick={() => setEdit('new')}>新增獎品</button>
      </section>

      <section>
        <h3>怎麼集點</h3>
        <p className="sub">每完成一項任務前進 {TASK_M} m，每 {MILESTONE_M} m 一個里程得 1 點，登頂再得 {SUMMIT_POINTS} 點。漏記不會倒退，吃得少也不會加分。</p>
        <ul className="list">{MOUNTAINS.map((m, i) => {
          const round = Math.floor(climb.summits / MOUNTAINS.length)
          const times = round + (i < climb.index ? 1 : 0)
          return <li key={m.name} className="between route"><span>{m.name} {fmt(m.height)} m</span><span className={i === climb.index ? 'accent' : 'sub'}>{i === climb.index ? `目前 ${fmt(climb.altitude)} m` : times ? `登頂 ${times} 次` : '未開始'}</span></li>
        })}</ul>
      </section>

      {d.redemptions.length > 0 && (
        <section>
          <h3>兌換紀錄</h3>
          <ul className="list">{d.redemptions.map((r) => (
            <li key={r.id} className="item"><span className="grow"><span>{r.name}</span><span className="sub">{label(r.date, today)}・{r.cards} 張</span></span>
              <button className="text-btn danger" onClick={() => confirm(`取消兌換「${r.name}」並退回點數？`) && db.redemptions.delete(r.id)}>取消</button></li>
          ))}</ul>
        </section>
      )}
      {edit && <RewardSheet reward={edit === 'new' ? undefined : edit} onClose={() => setEdit(undefined)} />}
    </main>
  )
}

const COST = { '1': '1 張', '2': '2 張', '3': '3 張', '5': '5 張' }
function RewardSheet({ reward, onClose }: { reward?: Reward; onClose: () => void }) {
  const [name, setName] = useState(reward?.name ?? '')
  const [cards, setCards] = useState<keyof typeof COST>((String(reward?.cards ?? 1) as keyof typeof COST))
  return (
    <Sheet title={reward ? '修改獎品' : '新增獎品'} onClose={onClose} footer={
      <button className="btn" disabled={!name.trim()} onClick={async () => { await db.rewards.put({ id: reward?.id ?? newId(), name: name.trim(), cards: Number(cards) }); onClose() }}>儲存</button>
    }>
      <Field text label="獎品" value={name} onChange={setName} placeholder="例：新運動鞋" />
      <div><p className="cap">需要幾張集點卡</p><Choices label="需要幾張集點卡" value={cards} options={COST} onChange={setCards} /></div>
      <p className="sub">每天完成 4 項任務，大約 10 到 13 天集滿一張。</p>
      {reward && <button className="btn plain-danger" onClick={async () => { if (confirm('刪除這個獎品？兌換紀錄會保留。')) { await db.rewards.delete(reward.id); onClose() } }}>刪除獎品</button>}
    </Sheet>
  )
}
