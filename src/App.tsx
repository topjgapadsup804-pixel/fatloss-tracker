import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { todayKey } from './lib/dates'
import { db, getKV, loadLedger, setKV } from './lib/db'
import { GoalSetup } from './ui/goals'
import { Points } from './ui/Points'
import { Settings } from './ui/Settings'
import { applyTheme, DEFAULT_THEME } from './ui/theme'
import { Today } from './ui/Today'
import { Trends } from './ui/Trends'

const TABS = { today: '今日', points: '點數', trends: '趨勢', settings: '設定' } as const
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
    since: (await getKV('lastBackup')) ?? (await getKV('firstUse')), theme: (await getKV('theme')) ?? DEFAULT_THEME,
  }))

  const led = useLiveQuery(() => loadLedger(today), [today])
  const [toast, setToast] = useState('')
  const seen = useRef<{ earned: number; lost: number }>(undefined)
  // 得點或扣點時提示；第一次載入、還原或大量修改不提示
  useEffect(() => {
    if (!led) return
    const before = seen.current
    seen.current = { earned: led.earned, lost: led.lost }
    if (!before) return
    const up = led.earned - before.earned, down = led.lost - before.lost
    const text = up > 0 && up <= 6 ? `得到 ${up} 點，目前 ${led.balance} 點` : down > 0 && down <= 6 ? `吃超過了，扣 ${down} 點，目前 ${led.balance} 點` : ''
    if (!text) return
    setToast(text)
  }, [led])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 4000)
    return () => clearTimeout(timer)
  }, [toast])
  // 只在開啟時套用一次；調色時由設定頁直接套用，避免較慢的存檔結果蓋回舊顏色
  const theme = d?.theme
  const themed = useRef(false)
  useEffect(() => {
    if (!theme || themed.current) return
    themed.current = true
    applyTheme(theme)
  }, [theme])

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

  if (!d || !led) return null
  if (!d.profile) {
    if (isIOS && !standalone && !d.skip) return <InstallGuide />
    return (
      <main>
        <header className="title"><h1>設定減脂計畫</h1></header>
        <p className="sub">資料只存在這支手機，之後都能修改。</p>
        <GoalSetup today={today} onDone={async (p, weight, t) => {
          navigator.storage?.persist?.().catch(() => {})
          await db.transaction('rw', db.kv, db.targets, db.body, async () => {
            await setKV('profile', p)
            await setKV('firstUse', Date.now())
            await setKV('start', today)
            await db.targets.put({ ...t, effectiveDate: today })
            await db.body.put({ date: today, weight })
          })
          setTab('today')
        }} />
      </main>
    )
  }
  const go = (k: Tab) => { setTab(k); scrollTo(0, 0) }
  const backupDays = d.since ? Math.floor((Date.now() - d.since) / 86400000) : 0
  return (
    <>
      {needRefresh && <button className="update" onClick={() => updateServiceWorker(true)}>有新版本，點此更新（紀錄會保留）</button>}
      {tab === 'today' && <Today date={date} today={today} setDate={setDate} backupDays={backupDays} led={led} go={go} />}
      {tab === 'points' && <Points led={led} today={today} />}
      {tab === 'trends' && <Trends today={today} led={led} />}
      {tab === 'settings' && <Settings today={today} onCleared={() => location.reload()} />}
      <div className="toast" role="status">{toast && <p>{toast}</p>}</div>
      <nav className="tabs" aria-label="主選單">
        {(Object.keys(TABS) as Tab[]).map((k) => <button key={k} aria-current={k === tab ? 'page' : undefined} onClick={() => go(k)}>{TABS[k]}</button>)}
      </nav>
    </>
  )
}

function InstallGuide() {
  return (
    <main className="stack">
      <header className="title"><h1>先加入主畫面</h1></header>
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
