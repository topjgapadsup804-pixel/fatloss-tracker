import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, type CSSProperties } from 'react'
import type { ParsedBackup } from '../lib/backup'
import { CALIBRATE, energy, parseNum, steadyWeight, targetFor, type Calibration } from '../lib/calc'
import { clearAll, db, DEFAULT_RATE, getKV, loadCalibration, setKV, weightPoints, type AiModel } from '../lib/db'
import type { Target, Theme } from '../lib/types'
import { Choices, errorText, Field, fmt, kg, Row, Sheet } from './common'
import { GoalSetup, TargetForm } from './goals'
import { applyTheme, DEFAULT_THEME, THEMES } from './theme'
import { StepsGuide } from './Today'

type Open = 'profile' | 'targets' | 'calibrate' | 'favorites' | 'ai' | 'rate' | 'theme' | 'steps'
type Ready = { files: File[]; what: string; backup: boolean }

export function Settings({ today, onCleared }: { today: string; onCleared: () => void }) {
  const [open, setOpen] = useState<Open>()
  const [busy, setBusy] = useState('')
  const [ready, setReady] = useState<Ready>()
  const [restore, setRestore] = useState<ParsedBackup>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [persisted, setPersisted] = useState<boolean>()
  useEffect(() => { navigator.storage?.persisted?.().then(setPersisted, () => {}) }, [])
  const d = useLiveQuery(async () => ({
    profile: await getKV('profile'), last: await getKV('lastBackup'), hasKey: !!(await getKV('apiKey')),
    target: targetFor(await db.targets.toArray(), today), favorites: await db.favorites.toArray(),
    weight: steadyWeight(weightPoints(await db.body.toArray())), calibration: await loadCalibration(today),
    photos: await db.photos.count(), rate: (await getKV('rate')) ?? DEFAULT_RATE, theme: (await getKV('theme')) ?? DEFAULT_THEME,
  }), [today])
  if (!d) return null

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what); setError(''); setMessage('')
    try { await fn() } catch (e) { setError(errorText(e)) } finally { setBusy('') }
  }
  const close = () => setOpen(undefined)

  return (
    <main>
      <header className="title"><h1>設定</h1></header>
      <section>
        <Row label="個人資料與目標體重" value={d.profile && `${kg(d.profile.targetWeight)} kg`} onClick={() => setOpen('profile')} />
        <Row label="每日目標與 TDEE" value={`${fmt(d.target?.kcal ?? 0)}／${fmt(d.target?.tdee ?? 0)} kcal`} onClick={() => setOpen('targets')} />
        <Row label="用體重校正 TDEE" value={calibrationText(d.calibration)} onClick={() => setOpen('calibrate')} />
        <Row label="1 點等於" value={`NT$${fmt(d.rate)}`} onClick={() => setOpen('rate')} />
        <Row label="顏色" value={<><i className="dot" />{themeName(d.theme)}</>} onClick={() => setOpen('theme')} />
        <Row label="AI 評估" value={d.hasKey ? '已設定金鑰' : '尚未設定'} onClick={() => setOpen('ai')} />
        <Row label="步數捷徑教學" value="查看" onClick={() => setOpen('steps')} />
        <Row label="常吃清單" value={`${d.favorites.length} 項`} onClick={() => setOpen('favorites')} />
      </section>

      <section className="stack">
        <h2>備份</h2>
        <p className="sub">紀錄只存在這支手機。從主畫面刪除 app 會一併刪除紀錄，請定期備份到「檔案」或 iCloud 雲碟。</p>
        <dl className="lines">
          <div><dt>上次備份</dt><dd>{d.last ? new Date(d.last).toLocaleDateString('zh-TW') : '尚未備份'}</dd></div>
          <div><dt>持久保存</dt><dd>{persisted === undefined ? '無法確認' : persisted ? '已啟用' : '未啟用，請定期備份'}</dd></div>
        </dl>
        {ready ? (
          <div className="panel stack">
            <p>{ready.what}已準備好（{fmt(ready.files.reduce((a, f) => a + f.size, 0) / 1024 / 1024, 1)} MB）。</p>
            <button className="btn" onClick={() => run('share', async () => {
              const { shareFiles } = await import('../lib/backup')
              if (!(await shareFiles(ready.files))) return
              if (ready.backup) await setKV('lastBackup', Date.now())
              setReady(undefined)
              setMessage(ready.backup ? '備份檔已送出，請確認檔案已存到你選的位置。' : 'CSV 已送出。')
            })}>選擇儲存位置</button>
            <button className="btn soft" onClick={() => setReady(undefined)}>取消</button>
          </div>
        ) : (
          <div className="grid2">
            <button className="btn" disabled={!!busy} onClick={() => run('quick', async () => { const { makeBackup } = await import('../lib/backup'); setReady({ files: [await makeBackup(false)], what: '快速備份', backup: true }) })}>快速備份</button>
            <button className="btn soft" disabled={!!busy} onClick={() => run('full', async () => { const { makeBackup } = await import('../lib/backup'); setReady({ files: [await makeBackup(true)], what: '完整備份', backup: true }) })}>{busy === 'full' ? '準備中…' : `含照片（${d.photos} 張）`}</button>
            <label className="btn soft">還原備份<input type="file" className="sr-only" accept=".json,.zip,application/json,application/zip" disabled={!!busy} onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) run('read', async () => { const { readBackup } = await import('../lib/backup'); setRestore(await readBackup(f)) })
            }} /></label>
            <button className="btn soft" disabled={!!busy} onClick={() => run('csv', async () => { const { makeCsv } = await import('../lib/backup'); setReady({ files: await makeCsv(), what: 'CSV', backup: false }) })}>匯出 CSV</button>
          </div>
        )}
        {message && <p role="status">{message}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>
      <button className="btn plain-danger" onClick={async () => {
        if (!confirm('清除前建議先備份。\n\n要清除這支手機上的所有紀錄、照片和 API 金鑰嗎？')) return
        if (!confirm('最後確認：清除後無法復原。')) return
        await clearAll()
        onCleared()
      }}>清除所有資料</button>

      {restore && (
        <Sheet title="還原備份" onClose={() => setRestore(undefined)} footer={
          <button className="btn" disabled={!!busy} onClick={() => run('restore', async () => {
            const { restoreBackup } = await import('../lib/backup')
            await restoreBackup(restore)
            applyTheme((await getKV('theme')) ?? DEFAULT_THEME)
            setRestore(undefined)
            setMessage('還原完成。')
          })}>覆蓋並還原</button>
        }>
          <dl className="lines">
            <div><dt>日期範圍</dt><dd>{restore.from ? `${restore.from} 至 ${restore.to}` : '沒有紀錄'}</dd></div>
            <div><dt>飲食</dt><dd>{restore.data.foods.length} 筆</dd></div>
            <div><dt>身體數據</dt><dd>{restore.data.body.length} 天</dd></div>
            <div><dt>健身打卡</dt><dd>{restore.data.gyms.length} 次</dd></div>
            <div><dt>獎品與兌換</dt><dd>{restore.data.rewards.length + restore.data.redemptions.length} 筆</dd></div>
            <div><dt>照片</dt><dd>{restore.photos ? `${restore.photos.length} 張` : '不含照片'}</dd></div>
          </dl>
          <p className="notice">手機上現有的紀錄會被這份備份取代。{restore.photos ? '現有照片也會被取代。' : '現有照片會保留。'}</p>
          {error && <p className="error" role="alert">{error}</p>}
        </Sheet>
      )}
      {open === 'profile' && (
        <Sheet title="個人資料與目標" onClose={close}>
          <GoalSetup initial={d.profile} weight={d.weight} today={today} onDone={async (p, weight, t) => {
            await db.transaction('rw', db.kv, db.targets, db.body, async () => {
              await setKV('profile', p)
              await db.targets.put({ ...t, effectiveDate: today })
              if (weight !== d.weight) await db.body.put({ ...(await db.body.get(today)), date: today, weight })
            })
            close()
          }} />
        </Sheet>
      )}
      {open === 'targets' && d.target && d.profile && (
        <Sheet title="每日目標" onClose={close}>
          <p className="sub">從今天起生效，過去的點數不變。</p>
          <TargetForm initial={d.target} submit="儲存" onSubmit={async (t) => { await db.targets.put({ ...t, ...energy(d.profile!, d.weight ?? d.target!.weight, today, t.tdee), effectiveDate: today }); close() }} />
        </Sheet>
      )}
      {open === 'calibrate' && d.calibration && d.target && (
        <CalibrateSheet c={d.calibration} target={d.target} onClose={close} onApply={async (tdee) => {
          await db.targets.put({ ...d.target!, ...energy(d.profile!, d.weight ?? d.target!.weight, today, tdee), effectiveDate: today })
          close()
        }} />
      )}
      {open === 'favorites' && (
        <Sheet title="常吃清單" onClose={close}>
          {!d.favorites.length && <p className="sub">新增飲食時勾選「加入常吃清單」，就會出現在這裡。</p>}
          <ul className="plain">{d.favorites.map((f) => <li key={f.id} className="between"><span>{f.name}・{fmt(f.kcal)} kcal</span><button className="text-btn danger" onClick={() => db.favorites.delete(f.id)}>移除</button></li>)}</ul>
        </Sheet>
      )}
      {open === 'ai' && <AiSheet onClose={close} />}
      {open === 'steps' && <Sheet title="步數捷徑教學" onClose={close}><StepsGuide /><p className="sub">iOS 版本不同，動作名稱可能略有差異。步數由 iPhone 記錄，手機沒帶在身上時不會計入。</p></Sheet>}
      {open === 'rate' && <RateSheet rate={d.rate} onClose={close} />}
      {open === 'theme' && <ThemeSheet theme={d.theme} onClose={close} />}
    </main>
  )
}

const themeName = (t: Theme) => Object.entries(THEMES).find(([, x]) => x.h === t.h && x.c === t.c && x.l === t.l)?.[0] ?? '自己調的顏色'

const calibrationText = (c?: Calibration) =>
  c?.kind === 'ok' ? (c.suggest ? `建議 ${fmt(c.tdee)} kcal` : '不用調整') : c?.kind === 'odd' ? '請檢查紀錄' : '資料不足'

function CalibrateSheet({ c, target, onApply, onClose }: { c: Calibration; target: Target; onApply: (tdee: number) => void; onClose: () => void }) {
  return (
    <Sheet title="用體重校正 TDEE" onClose={onClose} footer={c.kind === 'ok' && c.suggest && <button className="btn" onClick={() => onApply(c.tdee)}>改用 {fmt(c.tdee)} kcal</button>}>
      <p>公式算的 TDEE 是估計值。用最近 {CALIBRATE.days} 天實際吃的熱量和體重趨勢反推，會更接近你的狀況。</p>
      {c.kind === 'insufficient' && <>
        <dl className="lines">
          <div><dt>已結算</dt><dd>{c.closed}／{CALIBRATE.closed} 天</dd></div>
          <div><dt>一週量 {CALIBRATE.weighPerWeek} 次體重</dt><dd>{c.weeks}／4 週</dd></div>
        </dl>
        <p className="sub">兩項都達到後就會計算，只看最近 {CALIBRATE.days} 天，不含今天。</p>
      </>}
      {c.kind === 'odd' && <p className="notice">算出來的數字不合理，可能有漏記或輸入錯誤，這次先不建議調整。</p>}
      {c.kind === 'ok' && <>
        <dl className="lines">
          <div><dt>平均每天吃</dt><dd>{fmt(c.intake)} kcal</dd></div>
          <div><dt>4 週體重趨勢</dt><dd>{c.change > 0.049 ? '+' : c.change < -0.049 ? '−' : ''}{fmt(Math.abs(c.change), 1)} kg</dd></div>
          <div><dt>估算 TDEE</dt><dd>{fmt(c.tdee)} kcal</dd></div>
          <div><dt>目前設定</dt><dd>{fmt(target.tdee)} kcal</dd></div>
        </dl>
        <p className="sub">{c.suggest ? '從今天起生效，過去的點數不變。每日熱量目標不會跟著改，需要時可到「每日目標與 TDEE」調整。' : `和目前設定相差不到 ${CALIBRATE.minDiff} kcal，在誤差範圍內，不用改。`}</p>
      </>}
    </Sheet>
  )
}

function RateSheet({ rate, onClose }: { rate: number; onClose: () => void }) {
  const [raw, setRaw] = useState(String(rate))
  const n = parseNum(raw, 1, 10000)
  return (
    <Sheet title="1 點等於" onClose={onClose} footer={<button className="btn" disabled={!n} onClick={async () => { await setKV('rate', n!); onClose() }}>儲存</button>}>
      <Field label="金額" unit="NT$" value={raw} onChange={setRaw} invalid={Number.isNaN(n)} />
      <p className="sub">只影響之後新增或修改價格的獎品，現有獎品的點數不變。</p>
    </Sheet>
  )
}

function ThemeSheet({ theme, onClose }: { theme: Theme; onClose: () => void }) {
  const [t, setT] = useState(theme)
  const set = (next: Theme) => { setT(next); applyTheme(next); setKV('theme', next) }
  return (
    <Sheet title="顏色" onClose={onClose}>
      <div className="swatches" role="group" aria-label="莫蘭迪配色">{Object.entries(THEMES).map(([name, x]) => (
        <button key={name} aria-pressed={name === themeName(t)} style={{ '--h': x.h, '--c': x.c, '--l': x.l } as CSSProperties} onClick={() => set(x)}><i><b /><b /><b /></i>{name}</button>
      ))}</div>
      <section className="stack">
        <h2>自己調</h2>
        <label className="field"><span>色調</span><input type="range" className="hue" min="0" max="359" value={t.h} onChange={(e) => set({ h: Number(e.target.value), c: Math.max(t.c, 0.02), l: 0.49 })} /></label>
        <label className="field"><span>濃淡</span><input type="range" className="chroma" min="0" max="90" value={Math.round(t.c * 1000)} onChange={(e) => set({ h: t.h, c: Number(e.target.value) / 1000, l: 0.49 })} /></label>
      </section>
    </Sheet>
  )
}

const MODELS: Record<AiModel, string> = { 'claude-opus-5-6': 'Opus 5.6（預設）', 'claude-sonnet-5-6': 'Sonnet 5.6（單價一半）' }
function AiSheet({ onClose }: { onClose: () => void }) {
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const d = useLiveQuery(async () => ({ key: await getKV('apiKey'), model: (await getKV('aiModel')) ?? ('claude-opus-5-6' as AiModel) }))
  if (!d) return null
  return (
    <Sheet title="AI 評估" onClose={onClose}>
      <p>用餐點照估算熱量。只有按下「AI 評估」時，那張照片和補充說明才會傳給 Claude。體態照和其他紀錄不會上傳。</p>
      {d.key ? (
        <div className="between"><span>金鑰已儲存（結尾 {d.key.slice(-4)}）</span><button className="text-btn danger" onClick={() => confirm('移除這把金鑰？') && db.kv.delete('apiKey')}>移除</button></div>
      ) : (
        <form className="stack" onSubmit={async (e) => {
          e.preventDefault()
          const k = key.trim()
          if (!/^sk-ant-(?!admin)[\w-]{20,}$/.test(k)) return setError('這不像 Claude API 金鑰，應以 sk-ant- 開頭，且不是管理金鑰。')
          await setKV('apiKey', k)
          setKey(''); setError('')
        }}>
          <label className="field"><span>Claude API 金鑰</span><input type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" /></label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn" disabled={!key.trim()}>儲存金鑰</button>
        </form>
      )}
      <p className="notice">金鑰只存在這支手機，也不會寫入備份檔，但沒有加密。請使用專用金鑰並設定花費上限，手機遺失時立即到 Claude Console 停用。</p>
      <div><p className="cap">模型</p><Choices label="模型" value={d.model} options={MODELS} onChange={(m) => setKV('aiModel', m)} /></div>
    </Sheet>
  )
}
