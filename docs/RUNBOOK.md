# Runbook — 操作手冊

## 開發與部署流程（Standard Workflow）

`main` 分支已啟用保護規則，CI 通過才能合併。

```bash
# 1. 從 main 開新分支
git checkout main && git pull
git checkout -b feat/your-feature   # 或 fix/、chore/

# 2. 開發、commit
git add <檔案>
git commit -m "feat: 說明"
git push -u origin feat/your-feature

# 3. 開 PR → CI 自動跑 Lint + Build
#    Vercel 自動產生 Preview URL，可先在 Preview 測試
gh pr create --title "feat: ..." --body "..."

# 4. CI 通過、功能確認後合併 PR
gh pr merge <PR號> --squash

# 5. main 合併後由唯一 production deploy owner 部署正式環境
#    ⚠️ 合併後務必確認 /api/version 的 commit 與 main HEAD 一致（見下方「合併但未上線」）
```

**每個 PR 都有專屬 Preview URL**（格式：`https://sunrise-cafe-xxxxx.vercel.app`），可在正式部署前完整測試。

### 部署責任與 Vercel 配額

- `Production code-only release`（`production-code-only.yml`）是目前唯一會啟動 production deploy 的 workflow；`vercel.json` 已關掉 `main` 的自動部署。舊的 `Production deploy and migrate` 第一個 job 已停用，不會部署也不會跑 migration。
- `Verify Production` 只讀取 `/api/version`、health 與 migration drift；它不會 deploy、不會 retry deploy，也不會寫 production 資料。
- Pull request preview 與只改文件／治理／workflow 的 commit 由 `scripts/vercel-ignored-build.sh` 跳過，避免消耗 Vercel build quota。
- 同一個 GitHub repository 綁定多個 Vercel project 是帳號層級問題；請依 [Vercel deployment-cap checklist](./ops/VERCEL_DEPLOYMENT_CAP_CHECKLIST.md) 清理，勿以升級方案取代清理。

### 合併但未上線（Merged ≠ Deployed）

若 PR 已合併但 production 仍是舊 SHA：

```bash
curl -s https://sunrise-cafe-six.vercel.app/api/version
# commit 應等於 git rev-parse origin/main
```

**手動恢復（Founder / 有 Vercel 權限者）：**

```bash
git checkout main && git pull
vercel deploy --prod --yes
```

詳見 [docs/incidents/2026-07-09-vercel-merge-deploy-gap.md](./incidents/2026-07-09-vercel-merge-deploy-gap.md)。

GitHub Actions `verify-production` workflow 會在 push 到 `main` 後輪詢 `/api/version`（逾時則 CI 失敗）。

## 更新環境變數

```bash
# 用 CLI 更新單一變數
vercel env rm VARIABLE_NAME production --yes
echo "new_value" | vercel env add VARIABLE_NAME production

# 更新後必須 Redeploy
vercel --prod
```

---

## 常見問題排查

### 網站連不到資料庫

**原因**：Supabase 免費方案閒置 7 天會暫停。

**解法**：登入 [supabase.com](https://supabase.com) → 點專案 → 按 Restore。

---

### LINE 群組沒收到提醒

1. 檢查 token 狀態：`GET https://sunrise-cafe-six.vercel.app/api/admin/diagnose-line`
2. 確認 Bot 還在群組裡
3. 確認 Vercel 環境變數是最新的（Deployments 頁看最後部署時間）
4. 手動觸發測試：`GET /api/admin/test-line-group`

---

### 客人付款訊息沒有觸發自動標記

1. 確認客人有透過 LINE Login 綁定（訂位的 `line_user_id` 不能是 null）
2. 確認付款關鍵字有包含客人傳的詞（後台 → 設定 → 付款關鍵字）
3. 確認 Webhook 連線正常：LINE Developers → Messaging API → 按 Verify

---

### Build 失敗

```bash
# 本機先跑
npm run build

# 看 ESLint 錯誤修完再 push
npm run lint
```

---

## 新增包廂 / 修改定價

直接到 Supabase Dashboard → Table Editor → `rooms` 表操作，無需改程式碼。

欄位說明：
- `price_weekday`：平日每小時單價
- `price_weekend`：假日每小時單價
- `min_hours`：最少訂位時數（預設 2）

---

## 新增資料庫欄位

1. 在 `supabase/` 寫新的 `migration-*.sql`
2. 到 Supabase Dashboard → SQL Editor 執行
3. 更新 `src/types/index.ts` 的 TypeScript 型別
4. commit 並 push

---

## Post-deploy watch 與自動回滾（Gap #3）

`production-deploy-migrate.yml` 的 `post_deploy_watch` job 在 Vercel 部署後 15 分鐘內每 30 秒探測一次
**runtime 健康**（`scripts/post-deploy-watch.mjs`）：`/api/version` commit 與本次 SHA 相符、`/`、`/book`、`/menu` 為 200、
`/api/booking-health` `ok:true`（含 DB 連線）、未登入 PATCH 訂位仍回 401。

- 連續 5 輪（約 2.5 分鐘）失敗才視為持續失敗：執行 `vercel rollback`（回到前一個 production 部署，使用既有 `VERCEL_TOKEN`），
  驗證 commit 已改變且 booking-health 正常，開 `Incident: production runtime health failed ...` issue（已有開啟中的則留言），run 標紅。
- 線上不是本次 SHA（部署被限流、或被更新的部署取代）：只記錄，**永不回滾**。
- 範圍僅 runtime：**不讀 migration drift**（Verify Production / deploy-health `sha_parity`），已知的 drift 問題不會觸發回滾。
- DB migration 皆 additive（見 docs/MIGRATIONS.md），回滾不還原 schema；舊程式碼需能在新 schema 上運作。
- D8 凍結：事故 issue 未結前不要再發 production；watch 期間下一次 push 會在 concurrency group 排隊。
- 手動回滾仍用上節「回滾版本」。
- **回滾後的注意事項**：`vercel rollback` 之後 Vercel 會停止自動把 production 網域指向新部署，之後 push main 的新部署**不會自動上線**，
  直到手動 promote 為止。修復合併、部署 READY 後執行 `npx vercel promote <deployment-url> --token "$VERCEL_TOKEN"`
  （或 Vercel Dashboard → Deployments → Promote to Production），再確認 `/api/version` 為修復後的 SHA。事故 issue 內文已附此步驟。

---

## Pre-migration backup（Gap #4）

下列內容描述舊 `production-deploy-migrate.yml` 的備份設計；目前該 workflow 的首個 job 已停用，不能據此推定正式 migration 已啟用。若將來經審查恢復，predeploy / postdeploy migration 與 verification jobs 都會執行 migration runner，
四個 job 的設計是在各自執行 runner 前先以 `bash` 執行
`scripts/pre-migration-backup.sh`：`pg_dump`（custom 格式、壓縮、`public` schema 結構+資料，postgres:17 容器，
使用 runner 既有的 `SUPABASE_DB_URL`），再用 `pg_restore --list` 驗證並確認含 `public.reservations` 資料。
在此 workflow 內，任一步失敗即停止後續 migration 步驟；直接執行其他腳本或歷史版本不受此 workflow 保護。manifest 和 artifact ID / digest 是流程輸出，不能單獨證明備份來源或 artifact 可還原。

- 傾印含客人個資：不印出、不明文上傳。`BACKUP_AGE_RECIPIENT`（age **公鑰**）為必要設定；未設定、加密失敗、上傳失敗或無有效 artifact ID / digest 時停止該 job，migration 不會啟動。順序為備份 → 加密 → 上傳 → 確認 → migration。明文即刪，密文與 manifest 上傳為 3 天保留的 artifact（`db-backup-<job>-<run_id>-<run_attempt>`）；summary 記錄 dump SHA-256、artifact ID 和 artifact SHA-256。這些證據不能代替解密及隔離還原演練。
- 範圍：`public` schema（auth/storage 不在內）。完整還原演練見 PR #466（`db-backup-restore-drill`）與 `docs/ops/BACKUP_RESTORE_DRILL.md`。
- 還原屬 Founder-only（RULEBOOK F2）：agent 只準備執行包（目標、sha256、步驟），不對 production 還原。
- 建立加密金鑰（F3）：`age-keygen`，私鑰離線保存，只把公鑰設為 `BACKUP_AGE_RECIPIENT`。

---

## 換 LINE 官方帳號

詳見 [docs/LINE.md](./LINE.md)。

---

## 回滾版本

```bash
# 到 Vercel Dashboard → Deployments
# 找到上一個成功的 deployment → 右側 ... → Promote to Production
```

或用 CLI：
```bash
vercel rollback
```

---

## payment_events Migration（Phase 0 — 部署必做）

程式已部署但 **資料庫表需手動建立**。未執行前，LINE 截圖付款會 fail-safe（不會誤標已付）。

### 執行步驟

1. Supabase Dashboard → **SQL Editor**
2. 貼上並執行整份 `supabase/migration-payment-events.sql`
3. 驗證：

```bash
# 已登入後台 session 時
curl -s https://sunrise-cafe-six.vercel.app/api/admin/payments/migration-status \
  -H "Cookie: admin_session=..."
# 預期：{"payment_events_ready":true,...}
```

或後台開啟 `/admin/payments`，頂部不應出現 migration 警告。

### RLS 預期

- `anon` / `authenticated`：**無** SELECT/INSERT 權限
- `service_role`：完整存取（Webhook、後台 API）

### 驗證截圖流程

1. 客人 LINE 傳截圖 → `payment_events.status = pending_review`
2. `reservations.is_deposit_paid` **仍為 false**
3. 群組收到「📷 付款截圖待確認」
4. 後台 `/admin/payments` 核准 → `is_deposit_paid = true`

### #55 訂金 Cron 營運檢視

`GET /api/admin/payments/reconcile`（GET 部分）列出**未付訂金**的訂位，**不會自動取消**。

訂金排程每日 4 次，只提醒客人和計數，**逾期不自動取消**（Founder 2026-11-01）。要不要取消由店家看這份清單決定。細節見 `docs/AI_DOMAIN_NOTES.md`〈訂金到期〉。

---

## 付款審核後台（#56）

路徑：`/admin/payments`

| 動作 | API | 結果 |
|------|-----|------|
| 列表 | `GET /api/admin/payments/pending` | 待審核 `payment_events` |
| 核准 | `POST /api/admin/payments/:id/approve` | `is_deposit_paid=true`、事件 `approved`、群組通知 |
| 駁回 | `POST /api/admin/payments/:id/reject` | 事件 `rejected` + `review_note` |

重複截圖：同一訂位已有 `pending_review` 時，Webhook 跳過重複 insert。

結構化日誌：Vercel Logs 搜尋 `"domain":"payment"`。

---

## 訂金已確認 LINE 通知人工對帳（>24h Ambiguity Reconciliation）

### 觸發背景
當訂金被核准時，系統會為 LINE 推播產生一組唯一的 `X-Line-Retry-Key` 並在 24 小時內重試。
若遭遇 LINE 服務異常或網路連線中斷超過 24 小時，因 LINE 伺服器僅保留 key 24 小時，系統會主動停止自動重發（防止 duplicate push），發送群組告警並記錄 `ops_events`（`payment.approved_notification_reconciliation_required`）。

告警訊息範例：
```text
⚠️【LINE 訂金通知需人工對帳】
訂位編號：ABC1234
顧客姓名：王小明
原因：LINE 24小時重試窗口已過期，可能曾嘗試推播，已停止自動補送以防重複通知。
請執行對帳確認 LINE OA / 群組推播記錄：
• 已送出：scripts/reconcile-payment-notification.mjs <res_id> --mark-sent
• 確認未送出：scripts/reconcile-payment-notification.mjs <res_id> --safe-retry
```

### Operator 查證步驟（Evidence Verification）

在執行任何對帳操作前，操作員**必須**查證以下兩項事證：

1. **查證 LINE 員工群組（Staff Group）**：
   - 在 Sunrise 員工 LINE 群組內搜尋該「訂位編號」或「顧客姓名」。
   - 確認是否曾出現「💰 客人已付訂金：...」的通知。
2. **查證 LINE 官方帳號後台（LINE OA Manager）**：
   - 若該訂位有綁定 LINE 帳號（`line_user_id` 非空）：登入 [LINE Official Account Manager](https://manager.line.biz/)。
   - 進入「一對一聊天」搜尋顧客姓名，確認對話視窗內是否已送達「訂金已確認」Flex 訊息卡片。

### 選擇操作指令

查證完成後，根據客觀事證執行對應指令（**嚴禁直接在資料庫修改 retry key 欄位**）：

| 查證結果 | 決策 | 執行指令 | 系統行為 |
|---|---|---|---|
| LINE OA 或群組**已有**送達紀錄 | 標記已送達，不再補送 | `node scripts/reconcile-payment-notification.mjs <reservation_id> --mark-sent` | 驗證待對帳狀態，原子更新 `deposit_approved_notified_at`，不呼叫 LINE API，寫入 `ops_events` 審計日誌（記錄 operator、timestamp、reservation_id、evidence_checked、prior_retry_identity、outcome）。 |
| LINE OA 與群組**皆無**任何送達紀錄 | 操作員授權安全補送 | `node scripts/reconcile-payment-notification.mjs <reservation_id> --safe-retry` | 驗證待對帳狀態，以明確操作員授權 `operatorConfirmedSafeRetry=true` 調用既有通知路徑，產生全新 retry key 派送推播，寫入 `ops_events` 完整審計日誌。 |

### 查證語意與審計原則（Audit Contract）

- **不代表「證明未曾呼叫 provider」**：LINE OA 與群組查無可見訊息，並不等同於證明 LINE Messaging API 從未接收過先前的 provider request（可能因推播中斷、或未成功渲染至手機端）。`--safe-retry` 代表的是操作員在查驗群組與 OA 紀錄後進行的**明確營運補送授權（operatorConfirmedSafeRetry）**，而非對 provider attempt 之絕對否定證明。
- **全新 Retry Key 產生限制**：除首度發送外，>24h 過期且曾有推播可能之訂位，**僅能透過此一人工對帳授權路徑產生新 key**；系統自動排程嚴格維持 fail-closed 停止重試。
- **完整的 ops_events 審計追蹤**：每次執行皆完整記錄 `actor`（操作員帳號/識別）、`timestamp`、`reservation_id`、`booking_code`、`reconciliation_reason`、`evidence_checked`（查證事證說明）、`prior_retry_identity`（先前金鑰識別與建立時間）、以及 `resolution_outcome`（最終執行結果與新金鑰）。

*註：指令支援 `--dry-run` 供事前檢查狀態，亦會 fail-closed 拒絕處理非待對帳（如未付訂、已標記完成、或仍處於 24 小時窗口內）的訂位。*

---

## 系統監控

- **Vercel Logs**：Dashboard → 專案 → Logs（即時 serverless function log）
- **Supabase**：Dashboard → Logs → API / Database
- **LINE token 用量**：`GET /api/admin/diagnose-line`（含本月訊息用量）
