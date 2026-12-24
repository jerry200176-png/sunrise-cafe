#!/usr/bin/env bash
# Fast pre-push checks (seconds, no npm install): the CI steps that most often cost a round and need no
# node_modules. .claude/hooks/prepush_guard.py runs this list before every agent `git push`.
# Heavy steps and anything that needs node_modules (lint, vitest, typecheck, build, gitleaks, verify:migrations,
# verify:production-workflow) stay in CI. Add a new fast check here, not in the hook, and only one that runs
# files under scripts/ with no installed package: the hook runs this list before the push is approved.
# Skip once, only when a check itself is broken: SKIP_PREPUSH=1 git push
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
base="$(git merge-base origin/main HEAD 2>/dev/null)" || { echo "agent-prepush: skip (no origin/main; git fetch origin main)"; exit 0; }
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
fail=0
bad() { echo "FAIL  $1"; tail -n 25 <"$log"; fail=1; }

python3 -B scripts/check-rulebook.py >"$log" 2>&1 || bad rulebook
node scripts/check-additive-sql.mjs --base "$base" >"$log" 2>&1 || bad 'additive-sql (F1: Founder label founder-approved-sql)'
node scripts/run-production-migration-phase.mjs --check >"$log" 2>&1 || bad migration-plan
node scripts/check-actions-pinned.mjs >"$log" 2>&1 || bad actions-pinned
# Same check as CI's last step and the release after merge: scripts/code-only-manifest.json must list this PR.
python3 -B -I scripts/code-only-release.py check-pr "$(git rev-parse origin/main)" >"$log" 2>&1 \
  || bad 'release approval list (update scripts/code-only-manifest.json, or merge main)'

# The release after merge refuses any baseline that is not the live version (12/23-24: three releases were refused
# because the baseline stayed one version behind). Catch it here. No answer from the site = skip, the release still checks.
live="$(curl -fsS -m 10 https://sunrise-cafe-six.vercel.app/api/version 2>/dev/null | python3 -B -I -c 'import json,sys; print(json.load(sys.stdin)["commit"])' 2>/dev/null)"
want="$(sed -n 's/^APPROVED_BASELINE = "\([0-9a-f]\{40\}\)"$/\1/p' scripts/code-only-release.py)"
if [[ "$live" =~ ^[0-9a-f]{40}$ ]] && [ "$live" != "$want" ]; then
  echo "live=$live baseline=$want" >"$log"
  bad 'release baseline is not the live version (set APPROVED_BASELINE and the manifest baseline to the live commit, list every file changed since it)'
fi

[ "$fail" = 0 ] || { echo "agent-prepush: fix the FAIL lines above, commit, push again."; exit 1; }
echo "agent-prepush: OK"
