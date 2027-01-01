import { expect, type Page } from '@playwright/test'

export async function setup(page: Page) {
  await page.goto('/')
  const skip = page.getByRole('button', { name: '仍要在瀏覽器使用' })
  await expect(skip.or(page.getByLabel('出生年'))).toBeVisible()
  if (await skip.isVisible()) await skip.click()
  await page.getByLabel('出生年').fill('1987')
  await page.getByLabel('身高').fill('175')
  await page.getByLabel('目前體重').fill('78')
  await page.getByLabel('目標體重').fill('72')
  await page.getByLabel('目標日期').fill('2099-06-01')
  await page.getByRole('button', { name: '計算每日目標' }).click()
  await page.getByLabel('每日熱量').fill('1800')
  await page.getByRole('button', { name: '使用這個目標' }).click()
  await expect(page.getByText('還可以吃')).toBeVisible()
}

export async function addFood(page: Page, name: string, kcal: string) {
  await page.getByRole('button', { name: '新增飲食' }).click()
  await page.getByLabel('名稱').fill(name)
  await page.getByRole('textbox', { name: '熱量' }).fill(kcal)
  await page.getByRole('button', { name: /^加入(早餐|午餐|晚餐|點心)$/ }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
}
