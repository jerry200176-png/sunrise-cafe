-- 備份專用唯讀帳號 backup_ro（#461）。草案：不會自動套用；套用屬權限變更，要 Founder 核准這份確切內容。
-- 由 Founder 在 Supabase SQL Editor（角色 postgres）整份執行一次。檔案裡沒有密碼，密碼另外設（見
-- docs/ops/BACKUP_READONLY_ROLE.md）。角色已存在時 CREATE ROLE 會報錯，整份不生效（不會默默改到舊帳號）。
BEGIN;

-- BYPASSRLS 是必要的：public 幾乎每張表都開了列級安全，沒有它 pg_dump 會直接失敗。
CREATE ROLE backup_ro WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION BYPASSRLS
  CONNECTION LIMIT 2;
ALTER ROLE backup_ro SET default_transaction_read_only = on; -- 防手誤；真正的限制是下面只給 SELECT

GRANT USAGE ON SCHEMA public TO backup_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO backup_ro;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO backup_ro;
-- 之後由執行者（postgres）新建的表與序號自動可讀。
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO backup_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO backup_ro;

COMMIT;
