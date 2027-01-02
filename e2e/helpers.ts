import { expect, type Page } from '@playwright/test'

export async function setup(page: Page) {
  await page.goto('/')
  const skip = page.getByRole('button', { name: '仍要在瀏覽器使用' })
  await expect(skip.or(page.getByLabel('出生年'))).toBeVisible()
  if (await skip.isVisible()) await skip.click()
  await page.getByLabel('出生年').fill('1997')
  await page.getByRole('button', { name: '女', exact: true }).click()
  await page.getByLabel('身高').fill('160')
  await page.getByLabel('目前體重').fill('60')
  await page.getByLabel('目標體重').fill('55')
  await page.getByLabel('目標日期').fill('2099-06-01')
  await page.getByRole('button', { name: '計算每日目標' }).click()
  await page.getByLabel('每日熱量').fill('1500')
  await page.getByRole('button', { name: '使用這個目標' }).click()
  await expect(page.getByRole('button', { name: '記錄飲食' })).toBeVisible()
}

export async function addFood(page: Page, name: string, kcal: string, protein = '') {
  await page.getByRole('button', { name: '記錄飲食' }).click()
  await page.getByLabel('名稱').fill(name)
  await page.getByRole('textbox', { name: '熱量' }).fill(kcal)
  await page.getByRole('textbox', { name: '蛋白質' }).fill(protein)
  await page.getByRole('button', { name: /^加入(早餐|午餐|晚餐|點心)$/ }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
}

/** 直接寫入資料庫，用來準備多天的紀錄 */
export async function seed(page: Page, rows: Record<string, object[]>) {
  await page.evaluate(async (rows) => {
    const r = indexedDB.open('fatloss-planner')
    await new Promise((ok) => (r.onsuccess = ok))
    const t = r.result.transaction(Object.keys(rows), 'readwrite')
    for (const [name, list] of Object.entries(rows)) for (const x of list) t.objectStore(name).put(x)
    await new Promise((ok) => (t.oncomplete = ok))
    r.result.close()
  }, rows)
  await page.reload()
  await expect(page.getByRole('button', { name: '記錄飲食' })).toBeVisible()
}
export const day = (ago: number) => new Date(Date.now() - ago * 864e5).toLocaleDateString('sv', { timeZone: 'Asia/Taipei' })
