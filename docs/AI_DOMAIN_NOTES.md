# 昇昇咖啡訂位系統：領域筆記（AI 工作手冊全文）

> 從 CLAUDE.md 搬出的完整領域說明（2026-10-21 治理整併）。規則在 `governance/RULEBOOK.md` 與 `AGENTS.md`；此檔只有領域事實，不含權限。

## 專案概述

昇昇咖啡（大安店）包廂訂位 + 自助點餐系統。客人可線上預約包廂、查詢/取消訂位；後台管理訂位、包廂、點餐與報表。

**線上網址**：`https://sunrise-cafe-six.vercel.app`

---

## 技術棧

| 層 | 技術 |
|---|---|
| Frontend/Backend | Next.js 15 App Router, TypeScript, Tailwind CSS |
| Database | Supabase (PostgreSQL + Realtime) |
| 部署 | Vercel（含 Cron Job） |
| 通知 | LINE Messaging API（兩個 channel） |
| 列印 | print-bridge（獨立 Node.js，非 Vercel） |

---

## 關鍵架構決策

### LINE 雙 Channel 架構（最容易搞混）

系統有**兩個獨立的 LINE Official Account**：

```
群組 Bot（LINE_CHANNEL_ACCESS_TOKEN；貓咪頭像，無 webhook）
  → 推播店員群組通知（明日提醒、新訂位、付款待確認…）

客人帳號「昇咖啡 x 大安店」（LINE_CUSTOMER_ACCESS_TOKEN + LINE_CHANNEL_SECRET）
  → Push 訂金請求、提醒給客人
  → 接收 Webhook（/api/webhooks/line，簽章用 LINE_CHANNEL_SECRET）並回覆客人
```

`LINE_CHANNEL_SECRET` 是**客人帳號**的 secret（2026-09-29 依正式設定核對），不是群組 Bot 的；換群組 Bot 不要動它。
分店可各自有群組 Bot（`LINE_EXTRA_GROUP_BOTS`）與客人帳號（`LINE_BRANCH_CUSTOMER_BOTS`），見 `docs/LINE.md`。

### 時區陷阱

Vercel 伺服器跑 UTC，顯示時間**必須**轉換：

```ts
// 正確做法
const toTaipei = (s: string) =>
  new Date(new Date(s).toLocaleString("en-US", { timeZone: "Asia/Taipei" }));

// 錯誤：直接用 new Date() 或 parseISO() 不轉換
```

櫃檯在 `POST /api/admin/reservation-orders/[id]` 調整時段（`action: "extend"`）時，將面板原先取得的 `billing.end_time` 原樣傳入 `expected_end_time`，另傳目標 `end_time`。缺少原值或時區時回 400，請重整頁面。收到 409 且 `code` 為 `stale_end_time` 時，這次調整未套用。重新讀取時段與帳單，交由櫃檯決定，避免自動重送。其他 409 仍顯示原來的衝突原因。

### Cron Job

`vercel.json` 設定 `"0 12 * * *"` = UTC 12:00 = **台灣時間 20:00**，每日處理明日訂位提醒。Vercel Hobby **可能延遲至 20:59** 才觸發。無待通知訂位時不發送貓咪或「皆已通知過」群組訊息，以減少訊息配額消耗；不是靠群組靜默判斷排程失敗，應查看 `job_runs.metadata` 與 `GET /api/admin/reminders/verify`。同日成功後再觸發（含 GitHub 備援）會 `duplicate_skip` 不重送；GitHub 備援若延遲跨過台北 00:00 會記錄 `schedule_window_skip` 並安全略過。

### 群組提醒為多分店

`/api/admin/reminders/send-line` 會對所有設定了 `line_group_id` 的分店各自推播；無任何分店設定時 fallback 到 `LINE_GROUP_ID` 環境變數（向下相容）。不再以分店名稱硬編碼篩選。

### 繳費通知話術為資料庫驅動

對客店名、匯款資訊、LINE Pay 連結存在 `branches` 表的 `display_name` / `payment_info` / `line_pay_url` 欄位，由後台「分店管理」編輯。話術產生器為 `src/lib/payment-message.ts`（後台複製按鈕與伺服器推播共用）。未設定時降級為通用話術，不含任何寫死的分店帳號。

### 付款審核（漸進式）

LINE **截圖**回報寫入 `payment_events`（`pending_review`），不自動標 `is_deposit_paid`；文字關鍵字仍暫時自動標記。後台審核：`/admin/payments`（#56）。詳見 `docs/PAYMENT_STATE_MODEL.md`、ADR-008。Migration：`supabase/migration-payment-events.sql`（含 RLS，anon 無法存取；**部署後須手動執行**）。

## 關鍵檔案位置

```
src/
  lib/
    line-notify.ts        # 群組通知（LINE_CHANNEL_ACCESS_TOKEN）
    line.ts               # 客人個人通知（LINE_CUSTOMER_ACCESS_TOKEN）
    supabase-admin.ts     # 後台 Supabase 操作
    booking-utils.ts      # 訂位計算邏輯
  app/
    api/
      webhooks/line/      # LINE Webhook：付款偵測 + 自動標記
      admin/reminders/    # 明日提醒 Cron + 手動觸發
      admin/diagnose-line/ # 診斷兩個 token 狀態
supabase/
  schema.sql              # 完整資料庫 schema
  migration-*.sql         # 歷史 migration（依序執行）
print-bridge/             # 本地列印服務（獨立部署，非 Vercel）
```

---

## 付款自動化流程

```
客人傳訊息/截圖給客人 Bot
  → webhook 偵測付款關鍵字（可後台自訂）
  → 寫入 payment_events（pending_review），不改 is_deposit_paid
  → 推播「待確認」到群組（群組 Bot）、回覆客人已收到
  → 有權限的人在 /admin/payments 核准後，才標成已付訂金（ADR-008）
```

付款關鍵字排除問句（含「嗎」「？」「如何」等），避免誤判。

### 訂金到期（`src/lib/deposit-deadline.ts`）——預設不自動取消（ADR-012）

`/api/admin/reminders/deposit-deadline`（**每日 4 次** Cron：UTC 01/07/13/19 ≈ 台灣 09/15/21/隔日 03，Hobby 合規；可手動觸發）：

- 期限 = `max(建立訂位時間 +48hr, 訂位開始時間 −6hr)`，並以「訂位開始時間」封頂（見 ADR-011，2026-08-14 從舊制 `min(+24hr, 訂位開始時間)` 調整——舊制對提前多天訂位的客人反而逼他們隔天就要繳訂金，對臨時訂位又幾乎沒有繳費空間，太狠）
- 適用對象：`status IN (pending, confirmed)` 且 `is_deposit_paid = false`（見 ADR-007）
- 期限前 24 小時內且未提醒過 → 推播客人提醒一次（寫入 `deposit_reminder_sent_at`）
- 期限 ≤6 小時且已發過首次提醒 → 再推迫近提醒一次（寫入 `deposit_urgent_reminder_sent_at`）
- **超過期限不自動取消**（Founder 2026-11-01 再次確認）；舊 `DEPOSIT_DEADLINE_AUTO_CANCEL` 不再影響現行程式。回應的 `deadline_passed` 計數逾期筆數。歷史取消保留，舊失敗釋放通知不再由此工作補送；人工取消與既有還原功能不變。舊部署／其他排程必須分別確認。
- 已取消／沒來的訂位可在後台「歷史紀錄」一鍵還原（時段須仍空閒；不傳 LINE；稽核在 `ops_events`）；「只看未付訂金自動取消」篩選以 `line_reminder_deliveries` 釋放認領或 `ops_events` reason=deposit_deadline 辨識

> **注意：** Vercel Hobby 禁止 `0 * * * *`（每小時）。升級 Pro 後可改回每小時。

---

## 關鍵檔案位置（更新）

```
src/
  lib/
    rate-limit.ts           # Upstash Rate Limiting（未設定時 fail-open）
    waitlist.ts             # 舊候補請求只回應服務已停止
  app/
    api/
      admin/reports/        # 營收報表 API
      waitlist/             # 舊網址相容，沒有增刪改查
    admin/reports/          # 報表頁面（Recharts）
    book/waitlist/          # 說明並引導回訂位
instrumentation.ts          # Sentry server/edge 初始化
instrumentation-client.ts   # Sentry client 初始化
sentry.*.config.ts          # Sentry 設定（三個 runtime）
.github/workflows/ci.yml    # GitHub Actions CI（Lint + Build）
```

## 多分店 LINE 推播

分店可在後台設定 `line_group_id`（branches 表）。Cron 會自動對所有有設定的分店各自推播。若無分店設定，fallback 到 `LINE_GROUP_ID` 環境變數（向下相容）。

## 候補已停用（#685）

客人選滿額時段可改選日期或包廂。舊表單、確認及成功連結只顯示說明和回訂位。店員舊書籤回到今日場控。取消、改期與釋放訂位均不再觸發候補通知。保留歷史資料表和既有報表欄位，停用期間的轉換率沒有數值。


## 常見地雷

- **Supabase 免費方案**：閒置 7 天會暫停，需手動到 Dashboard 恢復
- **Vercel 環境變數更新後**需 Redeploy 才生效
- `LINE_CHANNEL_SECRET` 同時用於 webhook 簽章驗證，換群組 Bot 後需確認 webhook URL 設定在新 channel
- `print-bridge/` 是本機 Node.js 服務，不部署到 Vercel，需在店內電腦獨立執行
- **Rate Limiting**：Upstash 未設定時自動停用（fail-open），設定後立即生效
- **Sentry**：`NEXT_PUBLIC_SENTRY_DSN` 未設定時靜默，不影響系統運作
- **後台驗證金鑰**：`ADMIN_PASSWORD` 為登入密碼；`SESSION_SECRET`（選填）為 session 簽章金鑰，未設定時向下相容沿用密碼。建議在 Vercel 設定獨立的 `SESSION_SECRET`，更換密碼才不會讓既有 session 失效
