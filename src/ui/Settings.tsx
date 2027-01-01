import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import type { ParsedBackup } from '../lib/backup'
import { targetFor } from '../lib/calc'
import { clearAll, db, getKV, setKV, type AiModel } from '../lib/db'
import { Choices, errorText, fmt, kg, Sheet } from './common'
import { GoalSetup, TargetForm } from './goals'

type Open = 'profile' | 'targets' | 'favorites' | 'ai'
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
    weight: (await db.body.orderBy('date').filter((b) => b.weight !== undefined).last())?.weight,
    photos: await db.photos.count(),
  }), [today])
  if (!d) return null

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what); setError(''); setMessage('')
    try { await fn() } catch (e) { setError(errorText(e)) } finally { setBusy('') }
  }
  const close = () => setOpen(undefined)

  return (
    <main>
      <h1>設定</h1>
      <ul className="list">
        <li><button className="item" onClick={() => setOpen('profile')}><span className="grow">個人資料與目標體重</span><span>{d.profile && `${kg(d.profile.targetWeight)} kg`} ›</span></button></li>
        <li><button className="item" onClick={() => setOpen('targets')}><span className="grow">每日熱量與營養素</span><span>{fmt(d.target?.kcal ?? 0)} kcal ›</span></button></li>
        <li><button className="item" onClick={() => setOpen('favorites')}><span className="grow">常吃清單</span><span>{d.favorites.length} 項 ›</span></button></li>
        <li><button className="item" onClick={() => setOpen('ai')}><span className="grow">AI 評估</span><span>{d.hasKey ? '已設定金鑰' : '尚未設定'} ›</span></button></li>
      </ul>

      <section className="stack">
        <h3>備份</h3>
        <p className="sub">紀錄只存在這支手機。從主畫面刪除 app 會一併刪除紀錄，請定期備份到「檔案」或 iCloud 雲碟。</p>
        <dl className="list">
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
            setRestore(undefined)
            setMessage('還原完成。')
          })}>覆蓋並還原</button>
        }>
          <dl className="list">
            <div><dt>日期範圍</dt><dd>{restore.from ? `${restore.from} 至 ${restore.to}` : '沒有紀錄'}</dd></div>
            <div><dt>飲食</dt><dd>{restore.data.foods.length} 筆</dd></div>
            <div><dt>身體數據</dt><dd>{restore.data.body.length} 天</dd></div>
            <div><dt>飲水與運動</dt><dd>{restore.data.water.length + restore.data.workouts.length} 筆</dd></div>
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
      {open === 'targets' && d.target && (
        <Sheet title="每日目標" onClose={close}>
          <p className="sub">從今天起生效，過去的達標紀錄不變。</p>
          <TargetForm initial={d.target} submit="儲存" onSubmit={async (t) => { await db.targets.put({ ...t, effectiveDate: today }); close() }} />
        </Sheet>
      )}
      {open === 'favorites' && (
        <Sheet title="常吃清單" onClose={close}>
          {!d.favorites.length && <p className="sub">新增飲食時勾選「加入常吃清單」，就會出現在這裡。</p>}
          <ul className="list">{d.favorites.map((f) => <li key={f.id} className="between"><span>{f.name}・{fmt(f.kcal)} kcal</span><button className="text-btn danger" onClick={() => db.favorites.delete(f.id)}>移除</button></li>)}</ul>
        </Sheet>
      )}
      {open === 'ai' && <AiSheet onClose={close} />}
    </main>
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
