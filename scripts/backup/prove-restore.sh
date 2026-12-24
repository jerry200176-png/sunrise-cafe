#!/usr/bin/env bash
# Prove a pg_dump custom archive (stdin) can be restored: load it into a throwaway PostgreSQL that lives and
# dies inside this process, then compare tables and row counts with the archive itself.
# scripts/pre-migration-backup.sh runs it inside `docker run --rm --network none`; it needs only the server
# binaries on PATH. Never touches production: it takes no URL and listens on a private Unix socket only.
# Output is one fixed line of counts and yes/no. Tool messages can hold customer rows: they go to /dev/null.
# Not proven here: owners, GRANTs, realtime publications, roles, Auth and Storage.
set -euo pipefail
umask 077
exec 2>/dev/null
unset "${!PG@}" SUPABASE_DB_URL # no inherited setting may point psql or pg_restore anywhere else

CORE_TABLES="reservations rooms branches orders order_items"

W="$(mktemp -d)"
cleanup() { pg_ctl -D "$W/data" -m immediate stop >/dev/null || true; rm -rf -- "$W"; }
trap cleanup EXIT
fail() { echo "restored=no stage=$1"; exit 1; }

cat >"$W/dump"
initdb -D "$W/data" -U postgres -A trust --no-locale -E UTF8 >/dev/null || fail start
pg_ctl -D "$W/data" -w -l /dev/null -o "-c listen_addresses= -c unix_socket_directories=$W -c fsync=off" start >/dev/null || fail start
sql() { psql -X -qAt -v ON_ERROR_STOP=1 -h "$W" -U postgres -d postgres -c "$1" </dev/null; }

# Supabase provides these outside the dump (policies name the roles, no-overlap needs btree_gist); same stubs as
# restore-legacy-worker.sh. A role or extension missing here stops at stage=restore; it is not data loss.
sql "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_admin; CREATE ROLE backup_ro;
     CREATE EXTENSION btree_gist WITH SCHEMA public;" >/dev/null || fail prepare

pg_restore --list "$W/dump" >"$W/toc" || fail list
# The new database already has schema public.
grep -Ev '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public ' "$W/toc" >"$W/use" || fail list
pg_restore -h "$W" -U postgres -d postgres --use-list="$W/use" --no-owner --no-privileges \
  --exit-on-error --single-transaction "$W/dump" >/dev/null || fail restore

listed="$(grep -Ec '^[0-9]+; [0-9]+ [0-9]+ TABLE public ' "$W/toc")" || fail tables
restored="$(sql "SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','p')")" || fail tables
[[ "$listed" == "$restored" ]] || fail tables

# Rows per table as written in the archive: the lines between each COPY and its \. terminator.
pg_restore --data-only -f - "$W/dump" | awk '
  !t && /^COPY public\./ { t = $2; n = 0; next }
  t && $0 == "\\."       { print t, n; t = ""; next }
  t                      { n++ }' >"$W/rows" || fail rows
# Every ordinary table must have a data entry, even an empty one.
[[ "$(wc -l <"$W/rows")" -eq "$(sql "SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'")" ]] || fail rows
while read -r table rows; do
  [[ "$(sql "SELECT count(*) FROM ONLY $table")" == "$rows" ]] || fail rows
done <"$W/rows"

core=""
for table in $CORE_TABLES; do
  rows="$(awk -v t="public.$table" '$1 == t { print $2 }' "$W/rows")"
  [[ -n "$rows" ]] || fail core_table_missing
  core+=" $table=$rows"
done
echo "restored=yes tables=$restored/$listed rows_match=yes$core"
