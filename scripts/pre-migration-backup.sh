#!/usr/bin/env bash
# Pre-migration recovery point (Gap #4). Runs before every production migration
# phase in production-deploy-migrate.yml. FAILS CLOSED: any error exits non-zero
# so the migration step never starts.
#
# - pg_dump (custom format, compressed, schema=public: schema + data) via the same
#   SUPABASE_DB_URL the runners use. No new secret.
# - Verifies the dump: pg_restore --list must succeed and list public.reservations data.
# - The dump contains customer PII: never printed, never uploaded unencrypted.
#   BACKUP_AGE_RECIPIENT is mandatory: the workflow uploads only ciphertext.
# - Restore is Founder-only (RULEBOOK F2); see docs/RUNBOOK.md "Pre-migration backup".
#
# PROVE_RESTORE=1 (weekly backup only): before encryption, scripts/backup/prove-restore.sh restores the dump into
# a throwaway container (no network, no host directories, data in memory) and compares tables and rows. A failed
# or stalled proof still leaves the ciphertext to upload, then exits non-zero: a backup to investigate beats none.
#
# Test seam: PROOF_RUNNER is the same for the proof. PG_RUNNER is the command prefix that runs `pg_dump` / `pg_restore`
# (default: docker postgres:17, matching Supabase's major version; -i, no volumes).
set -euo pipefail

OUT_DIR="${BACKUP_OUT_DIR:-${RUNNER_TEMP:-/tmp}/db-backup}"
LABEL="${1:-premigration}"
PG_IMAGE="${PG_IMAGE:-postgres:17}"
MIN_BYTES="${BACKUP_MIN_BYTES:-1000}"

fail() { echo "::error::pre-migration backup FAILED ($1): migrations will not run" >&2; exit 1; }

[[ "${BACKUP_AGE_RECIPIENT:-}" =~ [^[:space:]] ]] || fail "BACKUP_AGE_RECIPIENT unset"
[[ -n "${SUPABASE_DB_URL:-}" ]] || fail "SUPABASE_DB_URL unset"
case "$SUPABASE_DB_URL" in *"[region]"*|*"[ref]"*|*placeholder*) fail "SUPABASE_DB_URL is a placeholder";; esac

if [[ -z "${PG_RUNNER:-}" ]]; then
  command -v docker >/dev/null 2>&1 || fail "docker unavailable"
  PG_RUNNER="docker run --rm -i -e SUPABASE_DB_URL $PG_IMAGE"
fi

umask 077
mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DUMP="$OUT_DIR/sunrise-cafe_${LABEL}_${STAMP}.dump"
trap 'rm -f "$DUMP" "$OUT_DIR/pg_dump.err" "$OUT_DIR/toc.list"' EXIT

# Connection string is read from the environment inside the runner, never on a command line we echo.
# shellcheck disable=SC2086
if ! $PG_RUNNER sh -c 'exec pg_dump "$SUPABASE_DB_URL" --schema=public --format=custom --compress=6 --no-password' >"$DUMP" 2>"$OUT_DIR/pg_dump.err"; then
  # stderr may echo connection details; surface only the first error class, not the content.
  rm -f "$DUMP" "$OUT_DIR/pg_dump.err"
  fail "pg_dump exit non-zero"
fi
rm -f "$OUT_DIR/pg_dump.err"

BYTES="$(wc -c <"$DUMP" | tr -d ' ')"
[[ "$BYTES" -ge "$MIN_BYTES" ]] || { rm -f "$DUMP"; fail "dump too small ($BYTES bytes)"; }

LIST="$OUT_DIR/toc.list"
# shellcheck disable=SC2086
$PG_RUNNER pg_restore --list <"$DUMP" >"$LIST" 2>/dev/null || { rm -f "$DUMP" "$LIST"; fail "pg_restore --list rejected the dump"; }
grep -Eq 'TABLE DATA public reservations( |$)' "$LIST" || { rm -f "$DUMP" "$LIST"; fail "dump lacks public.reservations data"; }
TABLES="$(grep -c 'TABLE DATA public ' "$LIST" || true)"
rm -f "$LIST"

PROOF=""
if [[ "${PROVE_RESTORE:-}" == 1 ]]; then
  PROOF_RUNNER="${PROOF_RUNNER:-docker run --rm -i --init --network none --log-driver none --read-only --tmpfs /tmp:rw,nosuid,size=4g --user postgres $PG_IMAGE}"
  # shellcheck disable=SC2086
  PROOF="$(timeout -k 10 "${PROOF_TIMEOUT:-240}" $PROOF_RUNNER bash -c "$(<"$(dirname "${BASH_SOURCE[0]}")/backup/prove-restore.sh")" <"$DUMP" 2>/dev/null)" || true
  PROOF="${PROOF:-restored=no stage=runner}"
fi

SHA="$(sha256sum "$DUMP" | cut -d' ' -f1)"
command -v age >/dev/null 2>&1 || fail "age missing"
# age diagnostics can echo a malformed recipient; log a fixed error instead.
age -r "$BACKUP_AGE_RECIPIENT" -o "$DUMP.age" "$DUMP" 2>/dev/null || { rm -f "$DUMP.age"; fail "age encryption failed"; }
[[ -s "$DUMP.age" ]] || { rm -f "$DUMP.age"; fail "encrypted dump missing or empty"; }
rm -f "$DUMP"
ENCRYPTED="true"
ARTIFACT="$DUMP.age"

MANIFEST="$OUT_DIR/manifest.json"
printf '{"label":"%s","created_at_utc":"%s","bytes":%s,"sha256":"%s","tables_with_data":%s,"encrypted":%s,"schema":"public","format":"pg_dump custom"}\n' \
  "$LABEL" "$STAMP" "$BYTES" "$SHA" "$TABLES" "$ENCRYPTED" >"$MANIFEST"

MSG="pre-migration backup OK: label=$LABEL bytes=$BYTES sha256=$SHA tables_with_data=$TABLES encrypted=$ENCRYPTED"
echo "$MSG"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  {
    echo "### Pre-migration backup ($LABEL)"
    echo "- size: $BYTES bytes, sha256 \`$SHA\`, tables with data: $TABLES"
    echo "- encrypted (age) archive prepared; upload confirmation is required before migrations"
  } >>"$GITHUB_STEP_SUMMARY"
fi
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  { echo "encrypted=$ENCRYPTED"; echo "artifact_path=$ARTIFACT"; echo "manifest_path=$MANIFEST"; } >>"$GITHUB_OUTPUT"
fi
if [[ -n "$PROOF" ]]; then
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then echo "- restore proof: $PROOF" >>"$GITHUB_STEP_SUMMARY"; fi
  [[ "$PROOF" == restored=yes* ]] || fail "restore proof: $PROOF"
  echo "restore proof OK: $PROOF"
fi
