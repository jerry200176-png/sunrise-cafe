---
name: verify
description: 用假資料在本機打開 5 個主要畫面並截圖，親眼確認改動能用。改了 src/ 的畫面或 API 後、commit 前使用；只改文件或測試時不用跑。
---

# 用假資料看畫面

只碰本機 `127.0.0.1`。資料由 `e2e/` 的假回應提供，Supabase 是不存在的網址；不用任何金鑰，不連正式環境。

## 1. 啟動（約 40 秒；第一次先 `npm ci`）

在 repo 根目錄執行。有 `.env.local` 之類的檔案時，下面這段會拒絕啟動，因為 Next 會自動讀進真的 LINE／付款設定；不要打開那個檔，改用乾淨的 clone，後面的步驟也不要做。

```bash
# 只看檔案在不在，不讀內容；有的話整段不啟動（貼在互動式終端機也不會關掉你的視窗）
if [ -e .env ] || [ -e .env.local ] || [ -e .env.development ] || [ -e .env.development.local ]; then
  echo "停：有本機設定檔，沒有啟動。改用乾淨的 clone"
else
  export ADMIN_PASSWORD=e2e-admin-password SESSION_SECRET=e2e-admin-password
  export NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder_anon_key SUPABASE_SERVICE_ROLE_KEY=placeholder_service_role_key
  node node_modules/next/dist/bin/next dev -H 127.0.0.1 -p 3000 > /tmp/sunrise-dev.log 2>&1 & echo $! > /tmp/sunrise-dev.pid
  for p in /book /book/success /book/query /order/e2e-table/menu /admin/login; do curl -s -o /dev/null -w "%{http_code} $p\n" --retry 30 --retry-delay 1 --retry-connrefused "http://127.0.0.1:3000$p"; done
fi
```

沒有拒絕啟動的話，五行都要是 `200`。不要用 `npm run dev`（它會關掉 TLS 檢查）。

## 2. 打開 5 個畫面並截圖（約 15 秒）

```bash
export PW_CHROMIUM=/opt/pw-browsers/chromium   # 雲端已裝好；自己的電腦有裝 Playwright 瀏覽器就不用這行
npx playwright test -c playwright.local.config.ts --grep "客人可完成分店|查詢後可取消訂位|必選選項沒選|手機顯示未付與即將到店|核准要先確認"
find test-results -name '*.png'
```

要 `5 passed`，再**逐張打開截圖看**；測試過了但畫面跑版、空白或文字被切掉，一樣算壞。

| 畫面 | 網址 | 正常的樣子（截圖是走完後的最後一格） |
|---|---|---|
| 訂位 | `/book` → `/book/success` | 「預約申請已送出」、代號 `E2E001`、取消規則 |
| 查詢／取消 | `/book/query` | `cancel-confirm.png` 顯示確認提示。`cancel-success.png` 顯示「訂位 E2E001 已取消」，原卡片消失。最後一格重新查詢後，顯示「找不到訂位紀錄」與「改去訂位」。 |
| 自助點餐 | `/order/e2e-table/menu` | 「測試拿鐵」；選「熱 +$10」加入後，底部購物車 1 份、$130 |
| 後台今日場控 | `/admin/today` | 假日期 7/15（週三）、「王小明」、「未付訂金」；沒有錯誤訊息 |
| 後台付款審核 | `/admin/payments` | 按「確認已收款」先跳確認視窗；完成後顯示「已確認收款」 |

改到別的畫面：照 `e2e/` 現有的測試多開那一頁，不要只看這五個。

## 3. 收尾

```bash
kill "$(cat /tmp/sunrise-dev.pid)"
```

回報時寫清楚哪些畫面真的看過、看到什麼。起不來就貼 `/tmp/sunrise-dev.log` 的錯誤，不要說能用。
看不到的：真的資料庫、LINE、付款、Safari。CI 另外會跑全部測試。
