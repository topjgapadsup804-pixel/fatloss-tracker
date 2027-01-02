# 減脂追蹤

方格手帳風格、 iPhone 主畫面網頁 app（PWA）。紀錄、照片與 API 金鑰只存在手機的 IndexedDB，沒有後端。
只有按下「AI 評估」時，該張餐點照與補充說明會傳給 Claude API。

規則與設計見 `docs/點數制規劃.md`。點數由紀錄推算（`src/lib/game.ts`），不另存總數。

## 指令

    npm install
    npm run dev        # 開發
    npm test           # 點數、計算、備份測試
    npm run build      # 輸出到 dist/
    npm run test:e2e   # 瀏覽器測試（先 build；首次需 npx playwright install webkit chromium）

## 部署

把 `dist/` 放到任何支援 HTTPS 的靜態空間。路徑皆為相對路徑，可放在子目錄。
**上線後不要更換網址**，資料跟著網址走，換了就讀不到舊紀錄。

## 加入 iPhone 主畫面

用 Safari 開啟網址 → 分享 → 加入主畫面 → 從主畫面圖示開啟後再開始記錄。

## 修改資料結構

在 `src/lib/db.ts` 新增 `version(n)` 與 `upgrade()`，不要改動既有版本；
備份格式變更時一併調整 `src/lib/backup.ts` 的 `BACKUP_VERSION`，並保留讀取舊版的能力。
