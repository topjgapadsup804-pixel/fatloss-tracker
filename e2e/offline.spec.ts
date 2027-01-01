import { expect, test } from '@playwright/test'
import { addFood, setup } from './helpers'

test('離線可開啟與記錄', async ({ page, context }) => {
  await setup(page)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  await context.setOffline(true)
  await page.reload()
  await addFood(page, '茶葉蛋', '75')
  await page.reload()
  await expect(page.getByText('茶葉蛋')).toBeVisible()
  // 延遲載入的備份功能也要能離線使用
  await page.getByRole('button', { name: '設定', exact: true }).click()
  await page.getByRole('button', { name: '快速備份' }).click()
  await expect(page.getByText('已準備好')).toBeVisible()
})
