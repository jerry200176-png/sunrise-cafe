# GitHub Triage Registry

**Updated:** 2027-01-01 23:36 CST  
**Gate:** BLOCK

Curated issue/PR actions. Bot cannot close — Founder executes [`FOUNDER_ACTION_LIST.md`](./FOUNDER_ACTION_LIST.md).

---

## Issues

| # | Title | Action | Status |
|--:|-------|--------|--------|
| 53 | Payment flow optimization | **KEEP** P1 | open — needs OUTCOME_LOG |
| 54 | Production Excellence epic | **KEEP** epic | open |
| 61 | AI workflow docs | **DEFER** P3 | open — tracked in CAPABILITY_GAPS |
| 63 | PaymentProvider abstraction | **DEFER** P3 | open — no gateway contract |
| 95 | Founder ops batch | **KEEP** P0 | open — migrations + secrets |
| 99 | Integrated deposit capture | **KEEP** strategic | open |

## Pull requests

_All triaged PRs closed 2026-07-11. Non-dependabot open: 1._

## Branches

Remote should be: `main` only (+ short-lived `cursor/*` during agent runs).  
Delete merged `cursor/*` after PR merge.

---

## GitHub Hygiene Audit
_Generated: 2027-01-01 23:39 CST

**Repository:** jerry200176-png/sunrise-cafe

### Open Issues (24)

| # | Title | Recommended action | Evidence |
|--:|-------|-------------------|----------|
| 738 | chore(deps): 每週由修復排程把 Dependabot 套件 PR 收成一張人工 PR（# | REVIEW — assign P0–P3 via Work Gate | |
| 731 | 後台改訂位時段：沒通知客人、沒記改前改後、提醒沒重排 | REVIEW — assign P0–P3 via Work Gate | |
| 728 | retire: Node 20 in two migration workflows | REVIEW — assign P0–P3 via Work Gate | |
| 726 | 線上訂位設定最晚要提前多久 | REVIEW — assign P0–P3 via Work Gate | |
| 725 | 可以只關閉某個包廂的某幾個小時 | REVIEW — assign P0–P3 via Work Gate | |
| 724 | 現場客入座：一鍵把包廂佔起來 | REVIEW — assign P0–P3 via Work Gate | |
| 708 | 每週備份加上「還原得回來」的自動證明 | REVIEW — assign P0–P3 via Work Gate | |
| 702 | 自動更新套件的 PR 永遠是紅的：機器人不會更新發版核准清單 | REVIEW — assign P0–P3 via Work Gate | |
| 685 | simplify: 收掉沒人用的「等位／候補」功能 | REVIEW — assign P0–P3 via Work Gate | |
| 678 | 介面改版計劃：木質紙感「可愛」視覺語言（參考日式 POS 介面） | REVIEW — assign P0–P3 via Work Gate | |
| 631 | 訂位與付款共用同一把 row lock（#437 剩下的競態設計） | REVIEW — assign P0–P3 via Work Gate | |
| 609 | 分店資料欄位權限收斂（承接 #520／#530） | REVIEW — assign P0–P3 via Work Gate | |
| 606 | Epic：回頭客計畫（顧客名單・優惠券・AI 客服設定） | REVIEW — assign P0–P3 via Work Gate | |
| 605 | Phase 5：分眾群發、生日訊息、推薦好友 | REVIEW — assign P0–P3 via Work Gate | |
| 604 | Phase 4：集點與會員等級 | REVIEW — assign P0–P3 via Work Gate | |
| 603 | Phase 2：優惠券（先試 LINE 內建券，再決定自建） | REVIEW — assign P0–P3 via Work Gate | |
| 602 | Phase 1：顧客名單（由訂位紀錄彙總，唯讀） | REVIEW — assign P0–P3 via Work Gate | |
| 601 | Phase 3：AI 客服與關鍵字回覆改成後台可設定 | REVIEW — assign P0–P3 via Work Gate | |
| 600 | Phase 0：量測與需求訪談（決定回頭客計畫做不做） | REVIEW — assign P0–P3 via Work Gate | |
| 589 | LINE 聊天室按鈕訂位（選包廂／日期／時段後帶入 /book） | REVIEW — assign P0–P3 via Work Gate | |
| 493 | [proposal][UX] 六項互動改進：完成反饋、勾選聯動、疊卡、吸附劃線、慣性與圓形轉場 | REVIEW — assign P0–P3 via Work Gate | |
| 476 | 包廂現況（3D）收尾 | REVIEW — assign P0–P3 via Work Gate | |
| 461 | Sunrise 沒有定期備份：每週加密備份＋還原演練（含備份專用唯讀帳號） | REVIEW — assign P0–P3 via Work Gate | |
| 441 | 加點失敗重試可能重複加（add_items 要做成可安全重試） | REVIEW — assign P0–P3 via Work Gate | |

### Open Pull Requests (5, draft: 1, non-dependabot: 1)

| # | Branch | Action | Reason |
|--:|--------|--------|--------|
| 744 | dependabot/npm_and_yarn/isaacs/nonrecursive-glob-match-1.1.14 | REVIEW | Dev deps only; patch minors if CI green |
| 742 | dependabot/npm_and_yarn/dev-dependencies-8c2112edae | REVIEW | Dev deps only; patch minors if CI green |
| 741 | dependabot/npm_and_yarn/production-dependencies-610f76a8fc | **CLOSE** | Major bumps (lucide 1.x, types 26) — DL-012 |
| 740 | dependabot/npm_and_yarn/minimatch-11.0.31 | REVIEW | Dev deps only; patch minors if CI green |
| 714 | claude/461-backup-ro-role | **CLOSE** | Superseded ghost/phase draft; content on main |

### Remote branches (69 total, cursor/*: 0)

```
chore/cloud-db-backup
chore/cloud-skills-sessionstart
chore/install-grill-me-skill
chore/retire-print-bridge
chore/task-SUNRISE-437-20261012
chore/task-SUNRISE-CLOSEOUT-20261011-docs
chore/task-SUNRISE-CLOUD-PROV-20261014
chore/task-production-approval-gate
chore/task-rate-limit-durable-20260905
chore/task-reservation-preorder-docs
ci/db-backup-restore-drill
claude/461-backup-ro-role
dependabot/github_actions/github-actions-4af230c318
dependabot/npm_and_yarn/dev-dependencies-2ed5c53b23
dependabot/npm_and_yarn/dev-dependencies-64a328c07e
dependabot/npm_and_yarn/dev-dependencies-819d358fce
dependabot/npm_and_yarn/dev-dependencies-8c2112edae
dependabot/npm_and_yarn/isaacs/nonrecursive-glob-match-1.1.14
dependabot/npm_and_yarn/minimatch-11.0.31
dependabot/npm_and_yarn/multi-82fcdb39e7
```

### Bot permissions
✅ Bot closed issue #738 (reopen if unintended)
