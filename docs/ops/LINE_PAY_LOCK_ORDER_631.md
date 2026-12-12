# LINE Pay 訂金回呼鎖序核對

[設計與現有路徑](https://github.com/jerry200176-png/sunrise-cafe/issues/631#issuecomment-7657485473) · [#631](https://github.com/jerry200176-png/sunrise-cafe/issues/631)

## 交付邊界

R3，正式執行屬 F1。這份核對包不會執行正式 SQL。上線前要分別取得確切 SQL 的審查和執行時的正式資料庫核對。未確認備份與可還原性前，維持暫停。

- 應用程式基準為 `909717e0248f74a67e4623d1c5e99b2f22f8280d`。正式操作日重新核對目前部署的版本和資料庫專案。
- 目標為昇昇咖啡正式資料庫的 `public.finalize_line_pay_payment(uuid,text,jsonb,jsonb)`。共用測試庫、預覽環境及未核實專案都不能作為正式目標。
- 候選檔為 `supabase/migration-line-pay-reservation-lock-order.sql`，SHA-256 為 `82a9a22a6bc58f20a1d742b9877592108f9f5fd337fedb5694adbe85b22b50d9`。不沿用舊提案的雜湊。
- 生效時替換一個函式與登記一個版本。保留函式簽名、owner、執行權限和通知鍵。套用本身不回補付款、不改訂位、不送通知。後續回呼以訂位、付款順序取鎖，先重驗關聯再入帳。已付款重試取回同一筆通知，通知資料矛盾時整筆回滾。

## 隔離驗收

使用非 root 帳號，在 Linux 安裝專案鎖定的 Node 套件，將 PostgreSQL 16 的 `initdb` 和 `pg_ctl` 放入 PATH。測試在私有暫存目錄建立一次性叢集，關閉 TCP，只連本機 socket。只使用合成資料，不提供正式環境變數。

```sh
node scripts/test-line-pay-lock-order.mjs
sha256sum supabase/migration-line-pay-reservation-lock-order.sql
node scripts/test-line-pay-lock-order.mjs --candidate
```

第一行實測原版的 `40P01` 和 `42702`。候選檔就緒後再執行後兩行。測試會比對雜湊，驗證重複套用、執行權限、等待中改綁、重複回呼、已取消或失效的付款、已付款補缺通知、錯配通知、寫入失敗和還原原函式。任一失敗就保留舊版。

## 正式執行前

1. Founder 核對完整 SQL 及上述雜湊。依 [MIGRATIONS](../MIGRATIONS.md) 僅 Founder 能在對應 PR 標記 `founder-approved-sql`。檔案一旦變動就重新審查。通過 CI 和獨立審查後僅登記為手動 SQL，無自動執行器。
2. 操作人核對正式專案識別、正式版本、部署來源及寫入者。確認兩個 20260813 LINE Pay 版本、唯一通知鍵與現行函式定義，若與已審查基準有差異就停止。確認沒有其他發版、付款批次或資料修補並行。
3. 取得最新加密備份及獨立還原驗證，依 [還原演練](PREMIGRATION_ARTIFACT_OFFLINE_DRILL.md) 留存時間、雜湊及演練結果。將原函式定義、owner、權限、參數與設定完整保存到受控位置，連同版本登記原狀供回復。GitHub 僅留去識別結果。
4. 取得當次執行授權，記錄正確專案、合併 SHA、備份復原點、執行時段、操作人及核准依據。核對雜湊後由指定操作人在已驗明的專案執行整份 SQL 一次。保留原交易與逾時限制。若已登記相同版本，先比對實際定義，切勿盲目覆蓋。

## 驗證與回復

- 核對登記 `20261213-line-pay-reservation-lock-order` 恰一筆、函式定義吻合、簽名和權限不變。核對版本與預約健康狀態。僅以既有監控檢視自然發生的回呼結果及重送，不建立正式測試訂位或付款。
- 若交易未提交，回滾並重查原狀。若已提交且驗證失敗，暫停後續發布。經核准的操作人在同一交易內回復事前保存的函式定義，僅在該版登記由本次新增且版本與檔名完全吻合時回復這一筆登記。核對 owner、權限、設定和版本。原有的死結與重送錯誤會再次存在。
- 還原函式不會撤銷已發生的付款或已寄送的通知。異常付款由原有對帳流程處理，不自動重送、退款或補帳。

本次不改逾期規則、已取消訂位收款政策、人工對帳或 Stripe 流程。平台呼叫和實際發送仍在資料庫交易之外。
