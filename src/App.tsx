import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { todayKey } from './lib/dates'
import { db, getKV, setKV } from './lib/db'
import { progress, totalMeters } from './lib/game'
import { Icon } from './ui/common'
import { GoalSetup } from './ui/goals'
import { Rewards } from './ui/Rewards'
import { Settings } from './ui/Settings'
import { Today } from './ui/Today'
import { Trends } from './ui/Trends'

const TABS = { today: '今日', stamps: '集點', trends: '趨勢', settings: '設定' } as const
type Tab = keyof typeof TABS

const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

export function App() {
  const [tab, setTab] = useState<Tab>('today')
  const [today, setToday] = useState(todayKey)
  const [date, setDate] = useState(today)
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW()
  const d = useLiveQuery(async () => ({
    profile: await getKV('profile'), skip: await getKV('skipInstall'),
    since: (await getKV('lastBackup')) ?? (await getKV('firstUse')),
  }))

  const total = useLiveQuery(async () => totalMeters(await db.foods.toArray(), await db.water.toArray(), await db.workouts.toArray(), await db.targets.toArray()))
  const [toast, setToast] = useState('')
  const seen = useRef<number>(undefined)
  // 得到新點數時提示；第一次載入、還原或修改造成的減少不提示
  useEffect(() => {
    if (total === undefined) return
    const { stamps } = progress(total)
    const before = seen.current
    seen.current = stamps.length
    if (before === undefined || stamps.length <= before || stamps.length - before > 6) return
    const last = stamps.at(-1)!
    setToast(`${last.summit ? `登頂${last.mountain}` : `到達${last.mountain} ${last.altitude.toLocaleString()} m`}，獲得 ${stamps.length - before} 點`)
    const timer = setTimeout(() => setToast(''), 5000)
    return () => clearTimeout(timer)
  }, [total])

  // 放著過夜再打開時，自動換到新的一天
  useEffect(() => {
    const check = () => {
      const now = todayKey()
      if (now === today) return
      setToday(now)
      setDate((v) => (v === today ? now : v))
    }
    const timer = setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [today])

  if (!d || total === undefined) return null
  const climb = progress(total)
  if (!d.profile) {
    if (isIOS && !standalone && !d.skip) return <InstallGuide />
    return (
      <main>
        <h1>設定你的減脂計畫</h1>
        <p className="sub">資料只存在這支手機，之後都能修改。</p>
        <GoalSetup today={today} onDone={async (p, weight, t) => {
          navigator.storage?.persist?.().catch(() => {})
          await db.transaction('rw', db.kv, db.targets, db.body, async () => {
            await setKV('profile', p)
            await setKV('firstUse', Date.now())
            await db.targets.put({ ...t, effectiveDate: today })
            await db.body.put({ date: today, weight })
          })
          setTab('today')
        }} />
      </main>
    )
  }
  const backupDays = d.since ? Math.floor((Date.now() - d.since) / 86400000) : 0
  return (
    <>
      {needRefresh && <button className="update" onClick={() => updateServiceWorker(true)}>有新版本，點此更新（紀錄會保留）</button>}
      {tab === 'today' && <Today date={date} today={today} setDate={setDate} backupDays={backupDays} climb={climb} goSettings={() => setTab('settings')} />}
      {tab === 'stamps' && <Rewards climb={climb} today={today} />}
      {tab === 'trends' && <Trends today={today} />}
      {tab === 'settings' && <Settings today={today} onCleared={() => location.reload()} />}
      <div className="toast" role="status">{toast && <p>{toast}</p>}</div>
      <nav className="tabs" aria-label="主選單">
        {(Object.keys(TABS) as Tab[]).map((k) => <button key={k} aria-current={k === tab ? 'page' : undefined} onClick={() => { setTab(k); scrollTo(0, 0) }}><Icon name={k} />{TABS[k]}</button>)}
      </nav>
    </>
  )
}

function InstallGuide() {
  return (
    <main className="stack">
      <h1>先加入主畫面</h1>
      <p>從主畫面開啟才能全螢幕使用。Safari 分頁和主畫面的資料不互通，所以請先加入，再開始記錄。</p>
      <ol className="steps">
        <li>點 Safari 的分享按鈕（方框加向上箭頭）。</li>
        <li>往下滑，選「加入主畫面」。</li>
        <li>點「加入」，再從主畫面開啟「減脂追蹤」。</li>
      </ol>
      <button className="btn soft" onClick={() => setKV('skipInstall', true)}>仍要在瀏覽器使用</button>
    </main>
  )
}
