import { expect, test, type Page } from '@playwright/test'
import { addFood, day, seed, setup } from './helpers'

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
  await addFood(page, '雞胸便當', '620', '99')
  await expect(page.getByText('得到 1 點，目前 1 點')).toBeVisible()
  await page.getByRole('button', { name: /^喝水/ }).click()
  await page.getByRole('button', { name: '+500 ml' }).click()
  await page.getByRole('button', { name: '關閉' }).click()
  await page.getByRole('button', { name: /^體重/ }).click()
  await page.getByRole('textbox', { name: '體重' }).fill('59.5')
  await page.getByLabel('加上體重照片').setInputFiles(photo)
  await expect(page.getByRole('img', { name: '體重照片' })).toBeVisible()
  await page.getByRole('button', { name: '完成', exact: true }).click()
  await page.getByRole('button', { name: /^健身打卡/ }).click()
  await expect(page.getByRole('button', { name: /完成打卡/ })).toHaveCount(0)
  await page.getByLabel('加上健身照片').setInputFiles(photo)
  await page.getByRole('button', { name: '完成打卡，+1 點' }).click()
  await expect(page.getByRole('button', { name: '2 點', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText('880', { exact: true })).toBeVisible()
  await expect(page.getByText('59.5 kg')).toBeVisible()
  await expect(page.getByText('500 ml')).toBeVisible()
  await page.getByRole('button', { name: /雞胸便當/ }).click()
  await page.getByRole('textbox', { name: '熱量' }).fill('500')
  await page.getByRole('button', { name: '儲存修改' }).click()
  await expect(page.getByText('1,000', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '前一天' }).click()
  await expect(page.getByText('還沒有飲食紀錄。')).toBeVisible()
  await expect(page.getByText('開始計算')).toBeVisible()
  expect(outside).toEqual([])
  expect(errors).toEqual([])
})

test('結算赤字、步數匯入', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { readText: async () => '步數 20,500 步' } }))
  await setup(page)
  await page.getByRole('button', { name: '今天吃完了' }).click()
  await expect(page.getByRole('alert')).toContainText('還沒有飲食紀錄')
  await addFood(page, '雞胸便當', '620')
  await expect(page.getByText('0／500 kcal')).toBeVisible()
  await page.getByRole('button', { name: '今天吃完了' }).click()
  await expect(page.getByText('483／500 kcal')).toBeVisible() // 每日上限
  await expect(page.getByRole('button', { name: '已結算' })).toBeVisible()
  await page.getByRole('button', { name: /^步數累積/ }).click()
  await page.getByRole('button', { name: '貼上步數' }).click()
  await expect(page.getByText('20,500', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '儲存' }).click()
  await expect(page.getByText('500／20,000 步')).toBeVisible()
  await expect(page.getByRole('button', { name: '1 點', exact: true })).toBeVisible()
  // 重複匯入以新的為準
  await page.getByRole('button', { name: /^步數累積/ }).click()
  await page.getByLabel('或直接輸入').fill('8000')
  await page.getByRole('button', { name: '儲存' }).click()
  await expect(page.getByText('8,000／20,000 步')).toBeVisible()
  await expect(page.getByRole('button', { name: '0 點', exact: true })).toBeVisible()
})

test('超過 TDEE 扣點，放縱餐免扣', async ({ page }) => {
  await setup(page)
  await page.getByRole('button', { name: /^健身打卡/ }).click()
  await page.getByLabel('加上健身照片').setInputFiles(photo)
  await page.getByRole('button', { name: /完成打卡/ }).click()
  await addFood(page, '吃到飽', '2400')
  await expect(page.getByText(/超過 TDEE 628 kcal，扣 1 點/)).toBeVisible()
  await expect(page.getByRole('button', { name: '0 點', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '用本週的放縱餐' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /2,400 kcal/ }).click()
  await page.getByRole('button', { name: /設為放縱餐/ }).click()
  await expect(page.getByText(/超過 TDEE 628/)).toBeHidden()
  await expect(page.getByRole('button', { name: '1 點', exact: true })).toBeVisible()
})

test('新增獎品、換算、兌換與取消', async ({ page }) => {
  page.on('dialog', (x) => x.accept())
  await setup(page)
  await seed(page, {
    kv: [{ key: 'start', value: day(20) }],
    gyms: Array.from({ length: 14 }, (_, i) => ({ id: 'g' + i, date: day(i + 1), photoId: 'none', createdAt: 1 })),
  })
  await page.getByRole('button', { name: '點數', exact: true }).click()
  await page.getByRole('button', { name: '新增獎品' }).click()
  await page.getByRole('textbox', { name: '獎品' }).fill('電影約會')
  await page.getByRole('textbox', { name: '價格' }).fill('155')
  await expect(page.getByText('16', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '儲存' }).click()
  await expect(page.getByText('電影約會還差')).toBeVisible()
  await page.getByRole('button', { name: '新增獎品' }).click()
  await page.getByRole('textbox', { name: '獎品' }).fill('按摩')
  await page.getByRole('button', { name: '直接填點數' }).click()
  await page.getByRole('textbox', { name: '點數' }).fill('10')
  await page.getByRole('button', { name: '儲存' }).click()
  await page.getByRole('button', { name: '兌換按摩' }).click()
  await expect(page.getByText('已兌換「按摩」')).toBeVisible()
  await expect(page.getByRole('cell', { name: '−10' })).toBeVisible()
  await expect(page.getByRole('button', { name: '兌換按摩', exact: true })).toBeHidden()
  await page.getByRole('button', { name: '取消兌換按摩' }).click()
  await expect(page.getByRole('button', { name: '兌換按摩', exact: true })).toBeVisible()
})

test('換顏色，重開後保留', async ({ page }) => {
  await setup(page)
  const hue = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--h').trim())
  expect(await hue()).toBe('292')
  await page.getByRole('button', { name: '設定', exact: true }).click()
  await page.getByRole('button', { name: /^顏色/ }).click()
  await page.getByRole('button', { name: '霧藍' }).click()
  expect(await hue()).toBe('240')
  await page.getByLabel('色調').fill('130')
  expect(await hue()).toBe('130')
  await page.getByRole('button', { name: '關閉' }).click()
  await expect(page.getByText('自己調的顏色')).toBeVisible()
  await page.reload()
  await expect(page.getByText('還能吃')).toBeVisible()
  await expect.poll(hue).toBe('130')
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
  await expect(page.getByText('480', { exact: true })).toBeVisible()
  await expect(page.getByText('可能範圍 410–560 kcal')).toBeVisible()
  await page.getByLabel('白飯的份量').fill('100')
  await expect(page.getByText('340', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/ai.png' })
  await page.getByRole('button', { name: /^加入/ }).click()
  await expect(page.getByText('1,160')).toBeVisible()
  await expect(page.getByRole('button', { name: /白飯、雞胸/ })).toBeVisible()
  expect(headers[0].authorization).toContain('sk-ant-')
  expect(body.model).toBe('claude-opus-5-6')
  expect(body.messages[0].content[0].source.media_type).toBe('image/jpeg')
  expect(body.messages[0].content[1].text).toContain('飯吃一半')
  // 只傳照片與補充說明
  expect(JSON.stringify({ ...body, messages: undefined })).not.toMatch(/1997|體重/)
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
  // 有待評估的餐點時不能結算
  await page.getByRole('button', { name: '今天吃完了' }).click()
  await expect(page.getByRole('alert')).toContainText('待評估')
  await page.reload()
  status = 200
  await page.getByRole('button', { name: /待評估/ }).click()
  await page.getByRole('button', { name: 'AI 評估熱量' }).click()
  await page.getByRole('button', { name: /^加入/ }).click()
  await expect(page.getByText('1,020')).toBeVisible()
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
  await expect(page.getByText('60.0 kg', { exact: true }).first()).toBeVisible()
})

test('填完目標體重自動推薦日期，自己選的不覆蓋', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '仍要在瀏覽器使用' }).click()
  const date = page.getByLabel('目標日期')
  for (const [l, x] of [['出生年', '1997'], ['身高', '160'], ['目前體重', '60'], ['目標體重', '55']]) await page.getByLabel(l).fill(x)
  await expect(date).toHaveValue(day(-117)) // 5 kg ÷ 每週 0.3 kg
  await expect(page.getByText('已填入推薦日期，每週約減 0.3')).toBeVisible()
  await page.getByLabel('目標體重').fill('57')
  await expect(date).toHaveValue(day(-70))
  await page.screenshot({ path: 'test-results/shots/recommend.png', fullPage: true })
  await date.fill('2099-06-01')
  await page.getByLabel('目標體重').fill('55')
  await expect(date).toHaveValue('2099-06-01')
  await page.getByRole('button', { name: '改用推薦日期' }).click()
  await expect(date).toHaveValue(day(-117))
  await page.getByRole('button', { name: '計算每日目標' }).click()
  await page.getByRole('button', { name: '使用這個目標' }).click()
  // 已有計畫：沒改目標體重就保留原日期
  await page.getByRole('button', { name: '設定', exact: true }).click()
  await page.getByRole('button', { name: /個人資料與目標體重/ }).click()
  await page.getByLabel('目前體重').fill('59')
  await expect(date).toHaveValue(day(-117))
  await page.getByLabel('目標體重').fill('56')
  await expect(date).not.toHaveValue(day(-117))
})

test('重算用 7 日平均體重；校正 TDEE 後過去點數不變', async ({ page }) => {
  await setup(page)
  const past = Array.from({ length: 28 }, (_, i) => i + 1)
  await seed(page, {
    kv: [{ key: 'start', value: day(28) }],
    targets: [{ effectiveDate: day(28), kcal: 1500, protein: 99, fat: 42, carbs: 180, water: 1800, tdee: 1772, bmr: 1289, cap: 483, weight: 60 }],
    foods: past.map((i) => ({ id: 'f' + i, date: day(i), meal: 'lunch', name: '便當', kcal: 1300, protein: 10, fat: 0, carbs: 0, createdAt: 1 })),
    days: past.map((i) => ({ date: day(i), closed: true })),
    body: [{ date: day(0), weight: 61.5 }, ...past.map((i) => ({ date: day(i), weight: 60 + 0.04 * i }))],
  })
  await expect(page.getByRole('button', { name: '26 點', exact: true })).toBeVisible()
  await page.getByRole('button', { name: /建議校正 TDEE/ }).click()
  await page.getByRole('button', { name: /個人資料與目標體重/ }).click()
  await expect(page.getByLabel('目前體重')).toHaveValue('60.3')
  await page.getByRole('button', { name: '關閉' }).click()
  await page.getByRole('button', { name: /用體重校正 TDEE/ }).click()
  await expect(page.getByText('−1.1 kg')).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/calibrate.png' })
  await page.getByRole('button', { name: '改用 1,610 kcal' }).click()
  await expect(page.getByRole('button', { name: /每日目標與 TDEE.*1,500／1,610/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /用體重校正 TDEE.*不用調整/ })).toBeVisible()
  await page.getByRole('button', { name: '今日', exact: true }).click()
  await expect(page.getByRole('button', { name: '26 點', exact: true })).toBeVisible()
  await expect(page.getByText('建議校正 TDEE')).toBeHidden()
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
  await expect(page.getByText('還沒有飲食紀錄。')).toBeVisible()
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
    await page.setViewportSize({ width: 320, height: 640 })
    await setup(page)
    await seed(page, {
      kv: [{ key: 'start', value: day(24) }, { key: 'goalReward', value: 'r1' }],
      rewards: [{ id: 'r1', name: '兩天一夜的溫泉小旅行', points: 500, price: 5000 }, { id: 'r2', name: '按摩', points: 20 }],
      foods: Array.from({ length: 24 }, (_, i) => ({ id: 'f' + i, date: day(i), meal: 'lunch', name: '雞胸便當加很多很多青菜與滷蛋', kcal: 1400 + i * 50, protein: 110, fat: 20, carbs: 100, createdAt: 1 })),
      days: Array.from({ length: 24 }, (_, i) => ({ date: day(i), closed: true, steps: 7000 })),
      body: Array.from({ length: 24 }, (_, i) => ({ date: day(i), weight: +(60 + i * 0.07 + Math.sin(i * 2) * 0.3).toFixed(1) })),
    })
    const ready = { 今日: '腰圍與體脂', 點數: '怎麼得點', 趨勢: '平均步數', 設定: '清除所有資料' }
    for (const [tab, text] of Object.entries(ready)) {
      await page.getByRole('button', { name: tab, exact: true }).click()
      await expect(page.getByText(text)).toBeVisible()
      // 每一列都要落在 24px 的格線上
      const off = await page.evaluate(() => [...document.querySelectorAll('main .row, main .lines > div, main h2')].map((e) => (e.getBoundingClientRect().bottom + scrollY) % 24).filter((d) => Math.min(d, 24 - d) > 0.6))
      expect(off).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
      await page.screenshot({ path: `test-results/shots/${colorScheme}-${tab}.png`, fullPage: true })
    }
  })

test('相機捷徑直接帶入餐點照', async ({ page }) => {
  await setup(page)
  await page.getByLabel('拍餐點照').setInputFiles(photo)
  await expect(page.getByRole('img', { name: '餐點照片' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'AI 評估熱量' })).toBeVisible()
})
