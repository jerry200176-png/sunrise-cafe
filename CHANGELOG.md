# Changelog

所有重要變更記錄於此。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.0.0/)，版本號遵循 [Semantic Versioning](https://semver.org/)。

---

## [Unreleased]

### 查詢訂位時看得見取消結果（2026-12-28）
- 取消成功後會顯示已取消的訂位代號。若當天還有其他訂位，仍可繼續查看。取消最後一筆時也會看到成功提示（#734）。

### 標成「沒來」的時段可以重新訂（2026-12-27）
- 店員把訂位標成「沒來」後，客人的線上時段表和 LINE 選時段會把那段時間重新開放。以前只有後台寫入時放行，畫面仍顯示已被訂走。
- 後台儀表板的「使用中包廂」和當日已訂包廂數不再把沒來的算進去。營收數字的算法沒有改（#476）。

### LINE AI 客服答不了時不回（2026-12-27）
- 模型拒答、回答中斷或連線失敗時，不再回「店員會盡快回覆您」的固定句，訊息留在聊天室由店員回覆。則數上限與訊息太長的提示不變。AI 客服在正式站目前是關閉的（#601）。

### 套件例行更新（2026-12-24）
- 更新 7 個直接使用的套件到小版本：@anthropic-ai/sdk 1.23.0、@sentry/nextjs 11.28.0、@supabase/supabase-js 2.120.1、resend 6.50.0、ws 8.23.4、@playwright/test 1.66.1、eslint-config-next 15.5.31；另含幾個間接套件的修補版（postcss-selector-parser、@types/react、minimatch 等）。功能與畫面不變。
- 3D 包廂現況用的 three 這次不更新（0.188.0 另行驗證畫面後再升）。

### 補上 es-toolkit 套件的高風險漏洞（2026-12-24）
- es-toolkit 由 1.49.0 更新到 1.54.0（GHSA-mc5p-3gj7-h877）。只改套件鎖定檔，功能與畫面不變；主線的自動檢查因這個漏洞從 12/23 起是紅的，更新後恢復。

### 訂位代碼與內部腳本的安全小修（2026-12-22）
- 新訂位的代碼改用沒有偏差的亂數產生，每個字元出現機會相同；長度和格式不變，舊代碼照常可用。
- 內部信件整理腳本改成核對寄件網域，不再只看文字有沒有出現 vercel.com。舊的連線測試腳本不再關閉 SSL 憑證檢查。
- 測試用的 parse5 更新到 8.1.1，補上剛公布的漏洞；正式網站沒有使用這個套件。

### 公開菜單、訂位選日期與後台登入頁視覺體驗修正（2026-12-21）
- `/menu`：店面橫幅改放入內容欄內（桌機不再撐滿整屏把菜單擠到下方），單店時不再顯示「先選分店」字樣。
- `/book`：步驟一新增「今天／明天／近 7 日」一鍵快速日期按鈕、手機版進度列補齊步驟文字、單店時隱藏無效的「重選分店」，並統一焦糖暖色邊框與圓角主按鈕。
- `/admin/login`：換成與後台一致的咖啡廳紙感模板並納入 `template.test.ts` 檢查。

### 其餘後台頁面（今日場控、付款審核、菜單、桌位、報表、儀表板）換成咖啡廳模板（2026-12-21）
- `/admin/today`、`/admin/payments`、`/admin/menu`、`/admin/tables`、`/admin/reports`、`/admin/dashboard` 頁面內容全面改用咖啡廳模板色票、圓角與字重，並納入 `template.test.ts` 自動檢查；功能、文案與流程不變（#678）。

### 後台首頁、篩選列和小視窗也換成咖啡廳樣式（2026-12-20）
- 後台首頁、頁首、底部選單、訂位搜尋與篩選、新增／編輯訂位、付款資料、確認和訊息視窗都改用同一組顏色與圓角。功能、文字和流程不變。
- 手機上輸入欄放大，點進去不會再自動放大整個畫面；星期按鈕和篩選按鈕加大，比較好按。
- 補上網站分頁圖示和手機主畫面圖示（原本的格式瀏覽器讀不到）。

### 包廂結帳、訂位餐點和訂位列表換成咖啡廳樣式（2026-12-19）
- 包廂結帳面板、訂位餐點管理頁和訂位列表改用固定的咖啡廳樣式：白卡、焦糖色主按鈕、狀態用「圖形＋字」。結帳面板的菜單改成有照片的品項卡，卡上會顯示這組已點幾份。訂位列表每筆只有一顆實心主按鈕「餐點管理／到店確認」，取消、刪除、改為未付和錯誤訊息改用淡磚紅，已付訂金用綠色標籤；按鈕拿掉表情符號，手機上每筆不比以前高。延長、點餐、送餐、結帳的做法和送出的內容都沒變（#678）。

### 先收起「等位／候補」，底部選單排整齊（2026-12-19）
- 後台選單、後台首頁、今日場控和系統頁不再顯示「等位／候補」。底部選單剩 5 格時平均排滿整列，不留空位。
- 今日場控不再出現「等位資料暫時讀不到」的提示。
- 客人選到已額滿的包廂或時段時，改顯示「← 重選日期」或「← 重選包廂」；從舊連結進候補頁只會看到「目前不開放候補」和回訂位的按鈕；LINE 訂位當天額滿時只提供「換一天」。原有資料和頁面都保留，需要時可以恢復（#685）。

### 查詢加點結果後的提醒（2026-12-16）
- 在訂位餐點或包廂結帳查詢新加點或安全取消時，會依收據顯示結果。若已完成但畫面還沒更新，可重新載入訂單。其他待確認的加點仍會提醒，再次加點前請先核對。

### 大安店包廂指南與 LINE 選單（2026-12-16）
- 從訂位首頁可以比較包廂、會議室的人數與每小時費率，價目直接取自訂位系統。
- 公開頁和菜單使用 `reserve.sunrisecafes.com`。舊網址繼續服務，訂位、查詢與付款連結不需重建。
- 大安店的圖文選單可先核對四個按鈕和圖片，再切換或退回原版。店家資訊保留地址與電話，另可前往官網查看門市。

### 包廂結束時間核對（2026-12-15）
- 櫃檯調整時段前會核對畫面上的結束時間。另一台裝置已經改過時，會顯示最新時段及帳單，保留原有變更，請再確認是否調整。舊分頁請先重新整理。

### 開啟包廂現況的時間顯示（2026-12-16）
- 開啟頁面時會先顯示「--:--」，隨即切換為目前的台北時間，避免短暫顯示上一次發布的時間。更新頻率維持不變。

### 回頭客 Phase 0 無個資量測（2026-12-15）
- 於經營總覽 `/admin/executive` 新增「回頭客與來訪分群（無個資）」區塊，彙總近 90／180 天不重複客人數、回訪率、回訪間隔中位數、平均客單價、取消／沒來率與 NASLD 五組人數分群（#600）。

### LINE 通知隔離與接受憑證（2026-12-15）
- 修正 D-1 提醒中店員群組未設定、配額拒絕或傳送紀錄異常時可能中斷客人提醒的問題，並要求 LINE HTTP 409 具備非空 `x-line-accepted-request-id` 才視為已受理。

### 訂位日期（2026-12-13）
- 修正台灣傍晚以後，部分裝置或伺服器可能將可訂日期上限和訂位列表日期多算一天的問題。

### LINE 客服（2026-12-13）
- 同一位客人向不同店家詢問時，各店依自己的資料回答。客服回答到一半中斷時，保留店員和選單入口。

### 後台 — 付款審核頁自動讀截圖 (2026-11-26)
- 付款審核頁每張 LINE 截圖下方多一行「自動讀到」：截圖裡有沒有應收訂金的金額、日期、帳號後五碼。機器讀的只供參考，核准仍由店員按。辨識在店員的瀏覽器進行，截圖不會送給其他公司。

### 後台 — 已付訂金備註不再顯示程式代碼 (2026-11-26)
- 核准 LINE 付款截圖後，訂位列表「已付訂金」旁的備註原本顯示一串 `{"kind":"line_image",…}`（LINE 圖片編號，給程式用的）。現在顯示「LINE 截圖」；舊紀錄不用改資料，畫面與 LINE 群組補發通知一併改為白話。

### 安全 — 客人查詢連結簽章 fail closed (GHSA-423h-c789-hhf7)
- 正式環境必須設定 `GUEST_LOOKUP_SECRET`（優先）或 `SESSION_SECRET`；不再退回 `ADMIN_PASSWORD` 或寫死金鑰。未設定時訂位、確認出席、付款通知、客人提醒會在寫入／推播前拒絕；`/api/booking-health` 新增 `guest_lookup_signing`（configured|missing）。

### 訂位 — 未付訂金不自動取消 (2026-11-01)
- 依店主指示，未付訂金不自動取消或釋出時段；舊 `DEPOSIT_DEADLINE_AUTO_CANCEL` 設定不再影響新版程式。下方 2026-10-21 開關內容保留作歷史記錄，已被此政策取代。
- 歷史失敗釋放通知暫不自動補送，以免已還原的訂位被錯報取消；既有記錄仍保留待人工核對。
- 變更須安全部署並確認舊工作停止才會生效；此前已取消的訂位不會自動還原。

### 訂位 — 未付訂金不再自動取消＋歷史紀錄一鍵還原 (2026-10-21)
- 訂金逾期 Cron 預設不再取消訂位（ADR-012）；提醒照舊。要恢復舊行為：Vercel 設 `DEPOSIT_DEADLINE_AUTO_CANCEL=true` 後 Redeploy
- 後台「歷史紀錄」：已取消／沒來的訂位可一鍵還原（時段被佔則拒絕、防連點、冪等、不傳 LINE），並可篩選「未付訂金自動取消」
- 對客文案（含繳費通知話術）不再承諾「逾期自動釋放」；付款頁逾期項目標示「已逾期（不會自動取消）」
- 開關關閉時，LINE Pay 線上付款開放到訂位開始時間為止
- 時段衝突檢查與 DB 約束一致：「沒來」不再佔用時段
- 無 DB migration、無資料變更

### Admin — 包廂現況：真實格局 3D 圖＋現場點餐・延長・結帳 (2026-10-14)
- 新頁 `/admin/floor`（底部導覽「包廂」）：大安店依平面圖做成 3D 店面（three.js，從櫃台看過去；包廂、櫃台、茶水區、休息區、廁所、辦公室、入口），尺寸依圖面標註（202／211／218／226／434 cm）與面積換算，櫃台等位置以 OpenCV 偵測照片牆線對位；其他分店或不支援 WebGL 時用簡易立體圖；手機預設清單
- 依狀態著色：空房／快到了／客人還沒到／使用中／快到時間／超時，每 30 秒更新；畫面用語改為店員日常說法（例：「收好錢了，結帳」「超時補收」）
- 包廂對照：包廂1–4 → 教室1–4、會議室 → 教室5（名稱比對忽略空白與國字數字）；對不上時人數最多的放會議室、其餘依名稱排序
- 點包廂開結帳面板：快速點餐（分類＋點一下加入，有選項才展開）、數量 ±、出餐；`−30分／+30分／+1小時／補超時（以 30 分計）／自訂結束時間`，不可壓到同包廂下一組
- 帳單＝包廂費（依目前起訖時間與平日/假日費率，含延時）＋餐費−已付訂金；「結帳並完成」記錄已收並把訂位轉為已完成
- 延時只改 `end_time`（不改 `total_price`、不推 LINE 訂金請求），僅限已報到且未結帳；DB 防重疊 constraint 仍是最後防線；操作寫入 ops log
- 無 DB migration

### Admin — 核准訂金時記錄匯款日期與末五碼 (2026-09-29)
- 「一鍵核准訂金」改為「核准訂金」表單：銀行匯款必填匯款日期＋帳號末五碼；LINE Pay／現金必填備註
- 已付訂金顯示「🏦 09/28 匯款・末五碼 12345」，可「修改付款資料」（不重發 LINE 通知）
- 客人自行回報的銀行轉帳在「付款審核」核准後，末五碼與回報日（台北日期）也寫入同樣欄位
- 新欄位 `reservations.deposit_paid_on`、`deposit_last_five`（migration `migration-reservations-deposit-transfer-info.sql`，predeploy）

### Guest — LINE 確認準時到店後一鍵查詢 (#351) (2026-09-18)
- 出席確認 API 回傳既有 `lookup_token`；確認頁與 D-1 提醒／確認成功 Flex 優先連到 `/book/query?token=`
- 修復官方帳號 WebView 無 session 電話時，`?code=` 無法自動查到訂位的問題；不開放 code-only 公開查詢
- 計畫：`docs/plans/2026-09-18-line-confirm-visit-lookup-token-fix.md`

### Guest — 付款查詢下一步一致性 (2026-09-11)
- 已回報付款、待店家確認時，不再顯示重複付款／回報操作；補件或狀態不明時提示先確認。
- 查詢卡片與手機底部付款操作使用同一後端狀態判斷；只有已確認收款才顯示訂金已收取。
- 付款頁返回網址不再顯示付款成功；LINE 通知失敗不改變付款狀態，沿用既有通知流程。
- [範圍、驗收與回復方式](docs/releases/2026-09-11-payment-next-step.md)

### Security — npm override pins for high-severity transitive deps (2026-09-05)
- Pin `fast-uri`, `browserslist`, `undici`, `postcss`, `sharp`, and `brace-expansion` (v1/v5 lines) via `package.json` overrides
- `npm audit` reports 0 vulnerabilities on the updated lockfile; no product behavior change

### Ops — LINE Pay Vercel sandbox env gate (2026-08-15)
- Allowlisted GitHub Action inspects production LINE Pay env names/presence and may set only `LINE_PAY_API_BASE_URL=https://sandbox-api-pay.line.me`
- `restore-fixed-link` removes sandbox/dynamic LINE Pay env so guests keep the existing fixed LINE Pay URL
- Does not print or rotate channel keys and does not run a payment test

### 訂金到期公式改為「訂位前留白」，不再「訂位後起算」(2026-08-14)
- `computeDepositDeadline` 從 `min(建立訂位+24hr, 訂位開始時間)` 改為 `max(建立訂位+48hr, 訂位開始前6hr)` 並以訂位開始時間封頂（ADR-011）
- 修正：提前多天訂位的客人不再被逼隔天就要繳訂金；臨時訂位的客人也有最低 6 小時繳費空間
- 同步更新三處客服話術 fallback 文案（`booking-policy.ts`／`payment-message.ts`／`line-cards.ts`）

### Guest UI — Taste Skill home redesign (2026-07-24)
- 安裝 [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill)（`design-taste-frontend` / `redesign-existing-projects` / `high-end-visual-design`）
- 客人首頁改為 full-viewport hero、服務說明改不對稱編號列表；保留 Warm Artisan 品牌色票（見 `docs/internal/design/TASTE_SKILL_ADOPTION.md`）

### Admin UI — Unified AdminShell (2026-07-24)
- 新增 `AdminShell`（sticky header + 底部場控導覽：今日／付款／首頁／等位／儀表）
- 後台首頁改為「今日營運」優先入口 + 「系統工具」列表；今日場控／付款審核／儀表板／等位／登入對齊 stone/amber
- 選取態與連結改離冷色 `blue-*`（付款審核 ring → amber）

### Commercial Maturity A — Loop 2 (2026-07-15)
- #213 merged (`f7d81f2`); production deploy blocked by Vercel Hobby daily quota [FACT]
- Fix `migration-ops-events.sql` `schema_migrations.name` (unblocks KPI table apply)
- Maturity migrate workflow Environment name → **`Production`** (case-correct)

### Commercial Maturity A — Loop 1b converge (2026-07-15)
- SSOT 對齊：Evidence／Gaps／CAPABILITY_GAPS；memory rate limit 標為 **degraded**（A 級需 Upstash）
- 受控遷移：`production-maturity-migrate.yml`（Environment `production` + APPLY + preflight/apply/probes，不印 secrets）
- `/admin/today`：分店 ACL、partial errors、Taipei window、task hops、E2E 驗收
- North Star **contracts**（分子／分母／時區／窗／完整度／對帳）暴露於 `/api/admin/north-star`
- Backup：sha256 + manifest + retention + 隔離 restore drill

### Commercial Maturity A — Loop 1 (2026-07-15)
- **Stripe 二元化**：大安 `stripeEnabled=false`；新增 `GET /api/payment/status`；訂位頁僅在 server `stripe_enabled` 時開 Modal（消除 503 半成品入口）
- **Rate limit**：Upstash 未設定時改記憶體 sliding window（production 不再 fail-open）；`/api/booking-health` 回報 `rate_limit_mode`
- **今日場控**：`/admin/today` + `GET /api/admin/today`（時間軸／未付／審核／候補／一鍵撥號）
- **取消／退費模型**：`cancel-refund-policy` + `POST /api/refund-request` + `migration-refund-requests.sql`（不自動退款）
- **Funnel**：擴充 step／submit 事件；E2E mock 改半小時格以修復 CI
- **備份演練**：`npm run db:backup` / `db:restore-drill`；`docs/ops/BACKUP_RESTORE_DRILL.md`
- **Rubric SSOT**：`COMMERCIAL_MATURITY_RUBRIC.md` + frozen baseline + gaps + evidence（整體仍誠實評為未達 A）

### Security — Catalog RLS harden (2026-07-15 audit)
- **後台目錄寫入**改走 `SUPABASE_SERVICE_ROLE_KEY`（branches／rooms／settings／legacy reservation helpers），不再用公開 anon key 突變資料
- 新增 `supabase/migration-rls-catalog-read-only.sql`：anon 僅 SELECT；**部署程式後須在 Supabase 執行**
- `getAdminContext` 在需登入但 session 無效時回傳零權限 `none`，不再誤升為 owner
- `headersAdmin` 缺少 service role 時改為拋錯，禁止靜默降級 anon
- 競爭力審計報告：`docs/internal/executive/COMPETITIVE_AUDIT_2026-07-15.md`

### Guest (CX-006)
- Waitlist confirm page (`/book/waitlist/confirm`): full zh/en/ja i18n + language switcher

### Guest (CX-007)
- Query page (`/book/query`): sticky bottom payment CTA on mobile when deposit unpaid
- Telemetry: `payment_sticky_viewed`, `payment_sticky_line_pay_click`, `payment_sticky_line_official_click`

### Guest (CX-008) — PR #189
- **忘記訂位代號**：客人可透過電話＋訂位日期找回訂位，不需要 6 碼訂位代號。主要驗證仍維持 phone+code，找回功能作為備用方案。
- 同步更新 package-lock.json 以符合 Stripe 依賴完整性。

### Staff (ADM-002)
- Replace `alert()` / `window.prompt()` in `ReservationList` with mobile-friendly toast + prompt dialog
- Cron `job_runs` degrades gracefully when Supabase API key is invalid (CI + misconfigured env)

### Docs — PR #183
- 建立 `docs/git-convention.md` — branch 命名規則 + Conventional Commits 規格
- 建立 `docs/code-review-guide.md` — review 優先級、流程、標準與文化
- 更新 `.github/PULL_REQUEST_TEMPLATE.md` — 全面性 PR 模板（含測試／安全／文件／部署 checklist）

### Payment — Stripe 支付 UI 整合（PR #185）
- **付款流程**：新增 `PaymentForm` + `PaymentModal` Stripe Elements 付款元件
- **API**：`POST /api/payment/create-intent` 建立 Stripe PaymentIntent、`POST /api/payment/confirm-deposit` 確認付款
- **Webhook**：`POST /api/webhooks/stripe` 處理付款成功／失敗／退款事件
- **資料表**：`payment_intents` migration 記錄每筆付款狀態
- **訂位流程**：假日訂位自動彈出付款確認，分店控制（僅大安啟用）

### Payment — Server 端 amount 驗證（B-02）
- **金額防竄改**：在 `POST /api/payment/create-intent` 加入 server 端 amount 驗證，防止客戶端竄改付款金額
- 驗證金額與分店訂金設定一致，不符則拒絕請求
- 與測試案例 `route.test.ts`（158 行）確保覆蓋

### Payment Security (PR #187)
- **Server-side amount validation** on `POST /api/payment/create-intent`: validates `amount` against `getBranchDepositConfig(branchId).defaultDepositAmount` before calling Stripe API (B-02 fix). Prevents client-side payment amount tampering — malicious users can no longer pass arbitrary amounts. Adds 6 test cases covering edge cases (zero, negative, mismatched, unknown branch). 2 files changed (+168/-0). Backward-compatible — frontend unchanged.

---

## [2.2.0] — 2026-07-10 (pending)

### Security — RBAC foundation (Wave 2)
- `admin_users` table + email/password login (legacy `ADMIN_PASSWORD` still works)
- Roles: owner, branch_manager, staff, finance
- `requirePermission()` helper + `/api/admin/me` + user management APIs
- `/admin/users` UI

### Operations
- `docs/ENGINEERING_DASHBOARD.md` — CTO Operating System SSOT
- `docs/IMPLEMENTATION_TRUTH.md` — enforced vs planned capabilities
- `docs/RBAC.md`

**Migration required:** `supabase/migration-phase7-rbac.sql`

### Wave 2b (pending)
- `requirePermission` on all `/api/admin/payments/*` routes

---

## [2.1.0] — 2026-07-10

Shipped via Wave 1 (cherry-pick from phase2, one deployable unit).

### Security

- Guest auth: phone + booking_code required for lookup/cancel/reschedule (closes #67)
- `guestLookup` rate limit (10/min) on guest APIs
- IDOR prevention via `verifyGuestBookingById`

### Reliability
- P1-2 PostgreSQL exclusion constraint for double-booking prevention (ADR-010)
- `SlotConflictError` maps Postgres `23P01` → HTTP 409
- Booking code collision retry (up to 3 attempts)

### Product
- P1-3 Waitlist CTA when rooms/slots unavailable; deep-link prefill on waitlist form

### Correctness
- P1-4 Timezone audit: server pricing uses `isWeekendDate` / `toTaipei` (Asia/Taipei)

### Operations
- P1-5 gitleaks blocking in CI; `schema_migrations` table; `docs/MIGRATIONS.md`
- Booking route `loading.tsx` + `error.tsx`

---

## [RC3-P0] — 2026-07-10

### Security
- Admin auth deny-by-default in production when `ADMIN_PASSWORD` unset (`isAdminAuthRequired`)
- Protect `POST /api/branches`, `POST/PATCH/DELETE /api/rooms`, `POST /api/reservations/recurring`
- `GET /api/diagnose` admin-only
- Guest `POST /api/reservations`: force `status=pending`, server-side `computeReservationTotalPrice`
- `/api/booking-health` public minimal response; detailed diagnostics require admin session

### Added
- `docs/ENGINEERING_ASSESSMENT.md` — principal engineering audit
- `computeReservationTotalPrice()` / `isWeekendDate()` in `booking-utils`

### Tests
- Admin auth production fail-closed, expanded `isAdminOnlyApiPath` coverage, price computation tests

---

## [RC2-P2] — 2026-07-09

### Security
- Admin-only API paths: GET `/api/reservations`, POST `send-line`, POST `recurring/admin`, PATCH/DELETE `branches/[id]`, PATCH `/api/settings`
- `isAdminOnlyApiPath()` middleware expansion

### Operations
- Post-merge `verify-production` GitHub Actions workflow
- Release index, deploy-gap incident record, RUNBOOK recovery section

---

## [RC2-P1] — 2026-07-09

### Security
- `PATCH`/`DELETE` `/api/reservations/[id]` 需 admin session（middleware + handler）
- 新增 `requireAdminApiAuth()` 共用守衛

### Added
- Phase A 付款稽核結構化日誌（`logDepositStatusChange`）
- ADR-009、RC2-P1  release 文件、部署事故紀錄

### Tests
- +17 Vitest（auth、audit log PII guard）

詳見 [docs/releases/RC2-P1.md](./docs/releases/RC2-P1.md)。

---

## [RC1] — 2026-07-09

### Added
- 後台付款審核佇列（`/admin/payments`、`payment_events`）
- 分店驅動客人付款 UI、`payment-log.ts`、CSV 對帳 MVP
- Dependabot、gitleaks、CI `npm audit`、Playwright smoke

### Fixed
- 訂金到期 Cron 涵蓋 `confirmed` 未付款（#55）

詳見 [docs/releases/RC1.md](./docs/releases/RC1.md)。

---

## [1.1.0] — 2026-05-16

### Added
- **Sentry Error Monitoring**：自動捕捉 server/client 錯誤，Session Replay，global-error 友善錯誤頁
- **API Rate Limiting**：Upstash Redis sliding window，分層限流（登入 5/min、訂位 5/min、查詢 30/min）
- **GitHub Actions CI**：PR 自動跑 Lint + Build，main 分支保護規則
- **D-7 客人提醒**：有綁定 LINE 的客人，訂位 7 天前自動收到個人提醒
- **等位清單（Waitlist）**：時段滿時可加入等位，有人取消自動 LINE 通知第一位等位者
- **後台營收報表**：月份趨勢圖（Recharts）、包廂使用率、熱門時段、一鍵匯出 CSV
- **分店 LINE 群組 ID 資料庫設定**：移除硬編碼「大安店」，各分店獨立設定群組 ID，支援多分店

### Fixed
- Supabase 手動備份腳本（PowerShell）+ 每週自動排程設定說明

### Infrastructure
- 完整文件套件：CLAUDE.md、CHANGELOG、ARCHITECTURE、DECISIONS、ENV、GLOSSARY、LINE、RUNBOOK
- PR Template（.github/PULL_REQUEST_TEMPLATE.md）

---

## [1.0.0] — 2026-05-09

### Added
- 付款關鍵字可在後台自訂（預設保留，可新增/刪除）
- 問句自動排除：訊息含「嗎」「？」「如何」等不觸發付款偵測

### Fixed
- LINE 群組通知與客人個人通知時間顯示從 UTC 修正為台灣時間（Asia/Taipei）

---

## [0.9.0] — 2026-04-24

### Added
- 訂位表單加入 LINE Login 綁定，提高通知綁定率
- 客人傳圖片自動視為付款截圖，觸發已付訂金標記
- 後台診斷端點（`/api/admin/diagnose-line`）：查詢兩個 token 狀態與本月用量

### Fixed
- 拆分群組 Bot 與客人 Bot 為獨立 LINE channel（`LINE_CHANNEL_ACCESS_TOKEN` vs `LINE_CUSTOMER_ACCESS_TOKEN`）
- 確認訂位時若無金額，自動從房間定價計算，不再卡關
- 重複電話客人自動繼承已綁定的 `line_user_id`
- 付款偵測改為關鍵字比對，避免一般聊天誤觸發群組通知

### Added（付款自動化）
- 後台一鍵手動發送 LINE 繳費通知按鈕
- 客人付款後系統自動標記 `is_deposit_paid`、群組同步收到通知
- 無訂位時群組自動發送貓咪訊息（隨機 5 則）

---

## [0.8.0] — 2026-04-22

### Added
- 後台公休日設定，前台自動封鎖無法訂位
- 包廂訂位最少 2 小時限制

---

## [0.7.0] — 2026-04-17

### Changed
- 所有訂位（平日/假日）均收取訂金（原僅週末/國定假日）

---

## [0.6.0] — 2026-04-01

### Added
- 自助點餐系統：菜單瀏覽、購物車、訂單送出、QR 桌位牌
- 廚房列印站（Star WebPRNT，58mm 熱感紙）
- `print-bridge` 本機列印橋接服務

---

## [0.5.0] — 2026-03-06

### Added
- 訂金追蹤系統（`is_deposit_paid`）
- 訂位查詢頁面顯示匯款方式說明、截圖上傳引導
- 包廂說明同意勾選框、人數範圍設定

### Changed
- 取消政策更新為 48 小時前可取消並退訂金

---

## [0.4.0] — 2026-02-24

### Added
- LINE 明日訂位自動提醒（每日台灣時間 20:00 推播到群組）
- Vercel Cron Job 設定（`vercel.json`）
- 後台儀表板訂位時間軸視圖，標記已通知狀態

---

## [0.3.0] — 2026-02-10

### Fixed
- 時區問題全面修正（Vercel UTC → Asia/Taipei）
- 時段選項改為 0.5 小時間隔

### Improved
- 後台管理 UX 全面優化
- 包廂圖片顯示修正

---

## [0.2.0] — 2026-02-05

### Added
- LINE 群組通知：新訂位、後台確認後自動推播
- 包廂圖片支援（Supabase Storage）
- 訂位狀態預設為 `pending`（需後台確認）
- `/api/version` 部署確認端點

### Fixed
- Next.js 15.1.9 升級（CVE-2025-66478 安全修補）
- 台灣時區可用時段計算修正

---

## [0.1.0] — 2026-02-05

### Added
- 初始版本：昇昇咖啡包廂訂位系統
- 客人端：選分店/包廂/時段、填資料預約、查詢與取消
- 後台：訂位列表、包廂管理、儀表板
- Supabase PostgreSQL + Realtime
- Vercel 部署
