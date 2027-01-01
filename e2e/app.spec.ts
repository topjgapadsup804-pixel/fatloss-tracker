import { expect, test, type Page } from '@playwright/test'
import { addFood, setup } from './helpers'

const API = 'https://api.anthropic.com/**'
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
const photo = 'public/icon-512.png'

const reply = (o: object, stop_reason = 'end_turn') => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason, stop_sequence: null,
  content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 1, output_tokens: 1 },
})
const meal = {
  has_food: true, uncertainty: '看不出用油量。',
  items: [
    { name: '白飯', portion: '一碗', grams: 200, kcal: 280, kcal_low: 240, kcal_high: 320, protein_g: 5, fat_g: 1, carbs_g: 62 },
    { name: '雞胸', portion: '一片', grams: 120, kcal: 200, kcal_low: 170, kcal_high: 240, protein_g: 36, fat_g: 5, carbs_g: 0 },
  ],
}
async function setKey(page: Page) {
  await page.getByRole('button', { name: '設定', exact: true }).click()
  await page.getByRole('button', { name: /AI 評估/ }).click()
  await page.getByLabel('Claude API 金鑰').fill('sk-ant-api03-test_test_test_test_test')
  await page.getByRole('button', { name: '儲存金鑰' }).click()
  await expect(page.getByText('金鑰已儲存')).toBeVisible()
  await page.getByRole('button', { name: '關閉' }).click()
  await page.getByRole('button', { name: '今日', exact: true }).click()
}

test('iPhone 先引導加入主畫面', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '先加入主畫面' })).toBeVisible()
})

test('記錄、修改、重開後仍保留，且沒有外部請求', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (!/^(http:\/\/localhost:4179|blob:|data:)/.test(r.url())) outside.push(r.url()) })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await setup(page)
  await addFood(page, '雞胸便當', '620')
  await page.getByRole('button', { name: /^飲水/  }).click()
  await page.getByRole('button', { name: /^體重/ }).click()
  await page.getByRole('textbox', { name: '體重' }).fill('77.5')
  await page.getByRole('button', { name: '完成' }).click()
  await page.getByRole('button', { name: /運動或散步/  }).click()
  await page.getByLabel('時間').fill('45')
  await page.getByRole('button', { name: '儲存' }).click()
  await expect(page.getByText('1,180')).toBeVisible()
  await page.reload()
  await expect(page.getByText('1,180')).toBeVisible()
  await expect(page.getByText('77.5')).toBeVisible()
  await expect(page.getByText('45 分鐘').first()).toBeVisible()
  await page.getByRole('button', { name: /雞胸便當/ }).click()
  await page.getByRole('textbox', { name: '熱量' }).fill('500')
  await page.getByRole('button', { name: '儲存修改' }).click()
  await expect(page.getByText('1,300')).toBeVisible()
  await page.getByRole('button', { name: '前一天' }).click()
  await expect(page.getByText('還沒有紀錄。')).toBeVisible()
  expect(outside).toEqual([])
  expect(errors).toEqual([])
})

test('AI 評估：調整份量、移除項目後才計入', async ({ page }) => {
  let body: any
  const headers: Record<string, string>[] = []
  await page.route(API, async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    body = r.request().postDataJSON()
    headers.push(r.request().headers())
    await r.fulfill({ json: reply(meal), headers: cors })
  })
  await setup(page)
  await setKey(page)
  await page.getByRole('button', { name: '記錄飲食' }).click()
  await page.getByLabel('加照片').setInputFiles(photo)
  await page.getByLabel('給 AI 的補充說明').fill('飯吃一半')
  await page.getByRole('button', { name: 'AI 評估熱量' }).click()
  await expect(page.getByText('480 kcal', { exact: true })).toBeVisible()
  await expect(page.getByText('可能範圍 410–560 kcal')).toBeVisible()
  await page.getByLabel('白飯的份量').fill('100')
  await expect(page.getByText('340 kcal', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/ai.png' })
  await page.getByRole('button', { name: /^加入/ }).click()
  await expect(page.getByText('1,460')).toBeVisible()
  await expect(page.getByText('AI 估算')).toBeVisible()
  expect(headers[0].authorization).toContain('sk-ant-')
  expect(body.model).toBe('claude-opus-5-6')
  expect(body.messages[0].content[0].source.media_type).toBe('image/jpeg')
  expect(body.messages[0].content[1].text).toContain('飯吃一半')
  // 只傳照片與補充說明
  expect(JSON.stringify({ ...body, messages: undefined })).not.toMatch(/1987|"?72"?kg|體重/)
})

test('金鑰錯誤時說明原因，照片可先存、之後再評估', async ({ page }) => {
  let status = 401
  await page.route(API, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    return status === 401
      ? r.fulfill({ status, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, headers: cors })
      : r.fulfill({ json: reply(meal), headers: cors })
  })
  await setup(page)
  await setKey(page)
  await page.getByRole('button', { name: '記錄飲食' }).click()
  await page.getByLabel('加照片').setInputFiles(photo)
  await page.getByRole('button', { name: 'AI 評估熱量' }).click()
  await expect(page.getByRole('alert')).toContainText('API 金鑰無效')
  await page.getByRole('button', { name: '先存照片，稍後評估' }).click()
  await expect(page.getByText('待評估', { exact: true })).toBeVisible()
  await page.reload()
  status = 200
  await page.getByRole('button', { name: /待評估/ }).click()
  await page.getByRole('button', { name: 'AI 評估熱量' }).click()
  await page.getByRole('button', { name: /^加入/ }).click()
  await expect(page.getByText('1,320')).toBeVisible()
  await expect(page.getByText('待評估', { exact: true })).toBeHidden()
})

test('體態照預設模糊，可在趨勢頁比較', async ({ page }) => {
  await setup(page)
  await page.getByRole('button', { name: /^體態照/  }).click()
  await page.getByLabel('新增正面照').setInputFiles(photo)
  const p = page.getByRole('button', { name: '顯示正面體態照' })
  await expect(p).toBeVisible()
  await expect(p.locator('img')).toHaveCSS('filter', 'blur(28px)')
  await p.click()
  await expect(page.getByRole('button', { name: '隱藏正面體態照' }).locator('img')).toHaveCSS('filter', 'none')
  await page.getByRole('button', { name: '關閉' }).click()
  await page.getByRole('button', { name: '趨勢' }).click()
  await expect(page.getByLabel('左側日期')).toBeVisible()
  await expect(page.getByText('78.0 kg', { exact: true }).first()).toBeVisible()
})

test('備份、清除、還原', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined }))
  page.on('dialog', (d) => d.accept())
  await setup(page)
  await addFood(page, '雞胸便當', '620')
  await page.getByRole('button', { name: '設定', exact: true }).click()
  await page.getByRole('button', { name: '快速備份' }).click()
  const dl = page.waitForEvent('download')
  await page.getByRole('button', { name: '選擇儲存位置' }).click()
  const path = 'test-results/backup.json'
  await (await dl).saveAs(path)
  await page.getByRole('button', { name: '清除所有資料' }).click()
  await expect(page.getByRole('heading', { name: '先加入主畫面' })).toBeVisible()
  await setup(page)
  await expect(page.getByText('還沒有紀錄。')).toBeVisible()
  await page.getByRole('button', { name: '設定', exact: true }).click()
  await page.getByLabel('還原備份').setInputFiles(path)
  await expect(page.getByText('現有照片會保留')).toBeVisible()
  await page.getByRole('button', { name: '覆蓋並還原' }).click()
  await expect(page.getByText('還原完成')).toBeVisible()
  await page.getByRole('button', { name: '今日', exact: true }).click()
  await expect(page.getByText('雞胸便當')).toBeVisible()
})

for (const colorScheme of ['light', 'dark'] as const)
  test(`畫面不橫向溢出（${colorScheme}）`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await setup(page)
    await addFood(page, '雞胸便當', '620')
    await page.evaluate(async () => {
      const r = indexedDB.open('fatloss')
      await new Promise((ok) => (r.onsuccess = ok))
      const s = r.result.transaction('body', 'readwrite').objectStore('body')
      for (let i = 1; i < 25; i++) {
        const d = new Date(Date.now() - i * 864e5)
        s.put({ date: d.toLocaleDateString('sv'), weight: +(78 + i * 0.08 + Math.sin(i * 2) * 0.4).toFixed(1) })
      }
      await new Promise((ok) => (s.transaction.oncomplete = ok))
      r.result.close()
    })
    await page.reload()
    for (const tab of ['今日', '集點', '趨勢', '設定']) {
      await page.getByRole('button', { name: tab, exact: true }).click()
      await expect(page.locator('main')).toBeVisible()
      await page.waitForTimeout(200)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
      await page.screenshot({ path: `test-results/shots/${colorScheme}-${tab}.png` })
    }
  })

test('完成任務得點，集滿兌換自訂獎品', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await setup(page)
  // 前 24 天各完成 2 項任務（2 餐、運動）＝2,880 m＝9 點
  await page.evaluate(async () => {
    const r = indexedDB.open('fatloss')
    await new Promise((ok) => (r.onsuccess = ok))
    const t = r.result.transaction(['foods', 'workouts'], 'readwrite')
    for (let i = 1; i <= 24; i++) {
      const date = new Date(Date.now() - i * 864e5).toLocaleDateString('sv')
      for (const meal of ['lunch', 'dinner']) t.objectStore('foods').put({ id: date + meal, date, meal, name: 'x', kcal: 1, protein: 0, fat: 0, carbs: 0, createdAt: 1 })
      t.objectStore('workouts').put({ id: date, date, type: '快走', minutes: 20, note: '' })
    }
    await new Promise((ok) => (t.oncomplete = ok))
    r.result.close()
  })
  await page.reload()
  await expect(page.getByText('2,880 m')).toBeVisible()
  await page.getByRole('button', { name: '集點' }).click()
  await page.getByRole('button', { name: '新增獎品' }).click()
  await page.getByRole('textbox', { name: '獎品' }).fill('新運動鞋')
  await page.getByRole('button', { name: '儲存' }).click()
  await expect(page.getByText('還差 1 點')).toBeVisible()
  // 再完成兩項，跨過 3,000 m
  await page.getByRole('button', { name: '今日', exact: true }).click()
  await page.getByRole('button', { name: /運動或散步/ }).click()
  await page.getByLabel('時間').fill('30')
  await page.getByRole('button', { name: '儲存' }).click()
  await page.getByRole('button', { name: /^飲水/ }).click({ clickCount: 10, delay: 40 })
  await expect(page.getByText('到達合歡山 3,000 m，獲得 1 點')).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/climbed.png' })
  await page.evaluate(() => scrollTo(0, 9999))
  await page.screenshot({ path: 'test-results/shots/bottom.png' })
  await page.getByRole('button', { name: '集點' }).click()
  await expect(page.getByText('已集滿 1 張，可以兌換')).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/card-full.png' })
  await page.getByRole('button', { name: '兌換', exact: true }).click()
  await expect(page.getByText('已兌換「新運動鞋」')).toBeVisible()
  await expect(page.getByText('還差 10 點')).toBeVisible()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.getByRole('button', { name: '兌換', exact: true })).toBeVisible()
})

test('相機捷徑直接帶入餐點照', async ({ page }) => {
  await setup(page)
  await page.getByLabel('拍餐點照').setInputFiles(photo)
  await expect(page.getByRole('img', { name: '餐點照片' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'AI 評估熱量' })).toBeVisible()
})
