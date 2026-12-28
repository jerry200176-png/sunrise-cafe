# 備份專用唯讀帳號 backup_ro（#461，草案，尚未套用）

日期 2026-12-28｜作者 Claude（Anthropic）｜依據 #461（Founder 12/28 決定 A）

套用前要 Founder 核准 [`scripts/backup/backup-ro-role.sql`](../../scripts/backup/backup-ro-role.sql) 的確切內容。合併這份文件不會改正式資料庫。

## 備份實際讀什麼
`weekly-db-backup.yml` → `pre-migration-backup.sh`：`pg_dump --schema=public`（結構＋資料）。不讀 `auth`、`storage` 或其他 schema。

## 拿得到與拿不到
- 可以：讀 `public` 所有表與序號（含客人資料），不受列級安全限制（`BYPASSRLS`）。沒有它 `pg_dump` 會直接失敗；逐表加政策行不通（`pg_dump` 照樣報錯），改用 `--enable-row-security` 則會默默漏列。
- 不可以：寫入、刪除、改結構、建角色。沒有用 `pg_read_all_data`（它會連 `auth`、`storage` 一起讀）。
- 仍有的權限：PostgreSQL 給所有人的預設（建暫存表、呼叫開放給所有人的函式）。用 repo 的 SQL 建出的資料庫裡，它能呼叫的自訂函式只有唯讀的 `get_blocked_slots` 和兩支 trigger 函式。正式庫可能不同，套用後用下面第 3 步查。
- 這個密碼等於能讀全部客人資料，保管等級同資料庫密碼。

## Founder 步驟（核准後；密碼不經過 AI）
0. 先查（唯讀，不會改東西）：`SELECT current_setting('server_version'), rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = 'postgres';`
   預期版本 16 以上、兩欄都是 `t`。PostgreSQL 15 以前只有超級使用者能給 `BYPASSRLS`，第 1 步可能被拒絕；被拒絕時整份不生效，先停下，不要改 SQL 硬試。
1. SQL Editor 整份執行 `backup-ro-role.sql`。
2. 設密碼：`ALTER ROLE backup_ro PASSWORD '<自己產生的長密碼>';`（不要存成 SQL Editor 片段）。
3. 查它能呼叫哪些函式，預期只有上面三支；多出來的先停下：
   ```sql
   SELECT p.proname, p.prosecdef FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege('backup_ro', p.oid, 'execute')
     AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e');
   ```
4. GitHub 建 environment `db-backup`（只允許 `main`），放 secret `BACKUP_DB_URL`：Session pooler（5432）連線字串，使用者是 `backup_ro.<project-ref>`。

## 接到備份工作（secret 建好後另開 PR）
`weekly-db-backup.yml` 的 backup job 加 `environment: db-backup`，改用 `BACKUP_DB_URL`，拿掉 `SUPABASE_DB_URL` 與 `VERCEL_TOKEN`。手動跑一次，確認 `tables_with_data` 與 restore proof 和前一次相符。

## 回退
備份工作改回原連線（revert 那張 PR），再執行 [`backup-ro-role.rollback.sql`](../../scripts/backup/backup-ro-role.rollback.sql)。

## 驗證了什麼、沒驗證什麼
`src/lib/backup-ro-role.test.ts` 在丟棄式 PostgreSQL 16（假資料，模擬 Supabase 的非超級使用者 `postgres`）驗證：完整匯出且可還原、不能寫、漏列或讀不到時明確失敗、新表自動納入、回退。
沒驗證：Supabase 正式環境本身（`postgres` 能否授予 `BYPASSRLS`、pooler 登入、`public` 裡是否有別人擁有的表）。這些在套用當下或第一次備份就會明確失敗，不會默默少資料。
