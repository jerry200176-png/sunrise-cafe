# Governance Status (auto-generated)

**Last run:** 2027-01-01 23:36 CST  
**Gate:** BLOCK  
**main:** `0b3b277`

> Regenerate: `npm run cto:governance`  
> Policy: [`ENGINEERING_GOVERNANCE.md`](./ENGINEERING_GOVERNANCE.md)

---

## Scores

| Metric | Value | Threshold |
|--------|------:|-----------|
| Overall health | 83 | ≥ 70 |
| GitHub governance | 82 | ≥ 60 |
| Production stability | 85 | ≥ 50 |
| Open issues | 24 | triage weekly |
| Open PRs (non-dep) | 1 | ≤ 3 |
| Draft PRs | 1 | 0 |
| cursor/* branches | 0 | ≤ 2 |
| Doc drift failures | 0 | 0 |

## Gate verdict

🛑 Governance iteration required before feature work

### Blocking reasons
- Draft PRs: 1 (phase ghosts should be closed)

## Next actions

| Priority | Action | Owner |
|----------|--------|-------|
| 1 | Execute [`FOUNDER_ACTION_LIST.md`](./FOUNDER_ACTION_LIST.md) if bot blocked | Founder |
| 2 | Update [`GITHUB_TRIAGE.md`](./GITHUB_TRIAGE.md) after closes | CTO / Founder |
| 3 | Fix doc drift warnings in IMPLEMENTATION_TRUTH | CTO Agent |
| 4 | Re-run `npm run cto:governance` until PASS | CTO Agent |

---

_See hygiene detail in CI artifact or run `bash scripts/cto-github-hygiene.sh`_
