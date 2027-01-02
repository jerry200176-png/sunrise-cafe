# Code-only production release

Unpaid reservations must remain booked and the group bot should not send an
empty reminder. Both changes are application-only. The current deployment
workflow replays historical database migrations before and after every deploy;
it can run postdeploy SQL even if deployment did not finish. That coupling is
the cause of the release block. This candidate pauses the legacy migration job
and introduces a separate code-only deployment path. It does not execute
migrations; future database changes require their own reviewed path. The
existing Verify Production workflow runs as a required child of this release:
its migration drift check uses PostgREST GETs and a catalog SELECT, not
migration execution. Its failure triggers the same recovery job.

On a protected `main` push, the workflow verifies the required checks on the
merged PR head and verifies that its tree equals the checked-out merge tree.
It records and uploads the current production deployment ID and version before
one Git-source create request. A one-use manifest rejects any unreviewed file,
including migrations and schema changes; a later release needs a separately
reviewed baseline and manifest. It verifies the new deployment, `/api/version`,
the home page and `/api/booking-health`, then preserves the existing 15-minute
runtime watch. The watch also sends the existing unauthenticated PATCH to a
fixed synthetic reservation ID and expects HTTP 401; this is a real HTTP
request and may touch rate limiting or logging, not an entirely read-only probe.
A separate recovery job downloads the baseline record and tries
to restore that deployment after a failure. It will not roll back an unrelated
deployment. A known in-flight candidate can be cancelled; an unknown result is
reported as unknown rather than retried or claimed successful.

## Reference practices

- [Vercel Create Deployment](https://vercel.com/docs/rest-api/deployments/create-a-new-deployment)
  supports Git source and a precise commit SHA; the
  [rollback API](https://vercel.com/docs/rest-api/projects/point-production-traffic-to-a-previous-production-deployment-by-id)
  selects the recorded prior deployment.
- [Google SRE release engineering](https://sre.google/sre-book/release-engineering/)
  separates repeatable release processes from database migrations and makes
  rollback and release identity explicit. No external code was copied.

## Subsequent same-tab add-item warning candidate

This candidate proposes baseline `e9376a0d28f87b98b8bc03303645237d0dc8d7f8`
and a replacement one-use manifest for its ten reviewed application, test,
and research-document files. It makes no migration, verification, watch, or
rollback behavior changes. Production must have completed verification and
still match this baseline before release. It remains a draft pending CI and
independent exact-head review; no deployment is authorized by preparing it.
See `2026-11-anonymous-tab-add-warning-research.md` for its privacy,
false-positive, storage-failure and recovery limits.

## Subsequent terminal identity observation candidate

This candidate proposes baseline `5b364a477552c8f54fe2a9c2ba3fe23320436d5d`
and a separately reviewed one-use manifest for the watcher, its test, and
research evidence. A final unknown version now fails the watch, which can
trigger the existing code-only recovery; this is a release behavior change,
not just a display change. Recovery checks the retained candidate identity,
but its alias check and subsequent rollback are not atomic. See
`2026-11-watch-terminal-unknown-research.md` for the observed race, effects,
and limits. The previous deployment must have completed verification and
production must still match this baseline before release. Preparing this
candidate does not deploy it or authorize a migration.

## Subsequent offline backup tooling candidate

This candidate proposes baseline `47134930ef9cbb8849ad4a1267cae91c711a6c5c`
and an exact one-use manifest for the reviewed offline tools, documentation,
and synthetic tests. New script files are mode 100644; invoke shell and Python
entrypoints through `bash` or `python3`. No release guard was relaxed. It does
not add or change a backup workflow, execute a
backup, or enable a migration. A merge to main still triggers the existing
code-only production deployment and its recovery behavior: these files being
unused by runtime does not make the merge itself deployment-free. Before any
release, the prior deployment must have completed verification and production
must still match this baseline. A reported single public-only isolated restore
is partial evidence, not a verified complete Supabase recovery; see the backup
contract and #485 for limitations and remaining work.

## Operational limits

### Subsequent guest booking and preorder candidate

The guest booking and preorder candidate proposes baseline
`f2f40918a771fc2199178484b3f7e1c5b5e4f8b2` and a replacement one-use
manifest covering the 25 reviewed booking, preorder, policy, and test files.
It does not authorize any migration or change the deployment, health, or
rollback workflow. Release is conditional on the preceding admin list
deployment's completed verification and on production still matching this
baseline. This candidate is prepared locally and has not been deployed.

### Subsequent admin list candidate

The admin list projection candidate proposes baseline
`1d08784952211716f4cb37cf99324958b7e2a8ff` and a replacement one-use manifest
covering only the seven reviewed admin list files. It does not authorize any
migration or change the deployment, health, or rollback workflow. Release is
conditional on the preceding report deployment's completed verification and
on the production version still matching this baseline. The v2 projection is
opt-in; old clients and realtime retain their existing contract. This candidate
is prepared locally and has not been deployed.

### Subsequent report-only candidate

The report recovery candidate proposes the separately reviewed baseline
`b5c44d5b002276148cfea82708b740ac1b01825a` and a replacement one-use manifest
covering the three report PR files. It does not authorize any migration or
change the deployment, health, or rollback workflow. The baseline must still
be the healthy production version when this candidate is actually released;
if production has changed, prepare a new reviewed baseline and manifest.
This candidate is prepared locally and has not been deployed.

### Add-items warning candidate

The staff add-items warning candidate proposes baseline
`6d7fd7d2be736f64e48c85cedfaa5da81ea38773` and a separately reviewed one-use
manifest. Its code changes do not execute a migration or alter release,
verification, watch or rollback behavior. The baseline must be the healthy
production version at release; a different baseline requires new review.
See `2026-11-add-items-ui-warning.md` for the limits of this partial mitigation.

- Production deployment creation serves traffic when ready; unlike a staged
  production build, health verification occurs immediately after traffic moves.
  Preview and production would be different builds/environments, so a preview
  would not prove the production build.
- GitHub Actions must have the existing `VERCEL_TOKEN` with deployment and
  rollback rights; a missing or rejected token fails before a successful
  release. Listing deployments does not prove write rights.
- The site and Git source, production database schema and RPCs, prior workers,
  and real notification delivery are not established by synthetic tests. The
  health probes do not create reservations or payments and cannot prove those
  flows end to end.
- Migration drift diagnostics use `limit=0` for column and table existence
  probes to avoid transferring customer rows. An isolated PostgREST 12.2.12
  and PostgreSQL 17 test returned 200 for an existing column and 42703 for a
  missing column; production's exact server version has not been verified.
- A create request whose response is lost is never repeated. Recovery watches
  the alias for a bounded period and rolls back only the exact deployment ID
  retained from the create response as a commit-bound job output or artifact.
  Conflicting records are rejected. A matching source SHA alone cannot prove
  ownership; a missing candidate ID requires immediate manual investigation.
  When the candidate ID is known, recovery attempts to
  cancel an in-progress build. Vercel documents a maximum build time of
  [45 minutes](https://vercel.com/docs/builds); an unknown create is observed
  for 50 minutes, but a build queue can add time. A Vercel request may complete
  after that period, or the
  runner/recovery job may itself fail. These cases remain **unknown** and must
  be inspected immediately; they are not a verified rollback. Where Vercel's
  deployment response does not expose the expected Git source fields, an
  unrecorded candidate cannot be safely identified by metadata alone.
- If automated recovery fails or is interrupted, use the documented
  [Vercel rollback procedure](https://vercel.com/docs/deployments/rollback-production-deployment)
  immediately to restore the prior production deployment recorded in the
  `code-only-baseline-<run>-<attempt>` artifact; then verify alias and health.
  This restores application code only and does not reverse database writes.
- Alias checks and a subsequent rollback are not atomic. An independent writer
  can race them; the code refuses to replace an observed unrelated deployment.
  Repository concurrency serializes this workflow only.


## #503 本次程式碼發布範圍

此候選保留舊 deploy/migrate workflow 的首個 job 固定停用及完整依賴鏈，不觸發正式遷移；變更僅準備未來可審查的 legacy 加密備份 gate、診斷收斂及測試。phase CLI 的本機 manifest 和 upload metadata 檢查不證明來源、實際保留或可還原；其他 runner 與歷史 ref 不在此 gate 範圍。此 legacy `.dump.age` 格式不等同 #521 的離線 v1 加密 tar 契約。

本次 manifest 精確列出所有非 manifest 的變更，包括停用 workflow 的 blob。兩個備份 shell 檔改為 100644，repository workflow 和測試均以 `bash scripts/...` 呼叫；release verifier 維持全部 100644 並拒絕符號連結與未列路徑。已經在 repository 外直接執行舊 producer 的使用者必須改用 `bash scripts/pre-migration-backup.sh ...`；repo 無法盤點外部呼叫者。新 baseline 與檔案雜湊僅適用此候選，並不授權實際遷移或備份。


## 暫停 maturity migration 入口

此版本只暫停現有手動 maturity migration 入口：guard 以無權限固定訊息失敗，四個下游 job 固定停用；保留歷史腳本且不執行 SQL、資料庫寫入或正式備份。不能據此推論已驗證其他 migration 入口、備份來源或還原。manifest 包含 workflow 原文 blob、文件和合成測試，批准基準僅用於此版本；程式發布不授權執行 migration。


## #489 pin 升級與合成 recovery canary

此候選更新 19 個現有 workflow 的 checkout／setup-node／upload-artifact 固定版本，維持 #558 maturity、#549 migration、#554 LINE Pay 停用條件並保留 #537 已合入文件；新增僅 PR 執行、`contents: read` 且不取得 `actions: read` 或使用者 secrets 的合成 artifact／fake recovery canary。GitHub CI 上下載與本地合成測試不證明正式 Git push、伺服器 expiry、ZIP digest 或實際 rollback／備份還原；現有 v4 下載 digest mismatch 仍僅警告。

本次 manifest 列入每個變更的 workflow 精確 blob、文件及測試；所有檔案維持 100644。若其他 PR 先合併，須重新製作 manifest 並複核，不能借用舊的發布核准。回復應以新 PR 撤回本次 action pin 與 canary，保持所有 migration／LINE Pay 暫停並依當時發布 gates 檢查；不會恢復消失的 artifact。

## #434 後台清單查詢候選

正式版查核於 2026-12-07 指向 `9e70be9e9226da80da010f73fc1b51be19fcb631`。
這是本次候選的基準。Manifest 記錄後台訂單和訂位 v2 查詢與測試的
五個 Git blob。沿用既有程式碼發布驗證與回滾；若基準或檔案改變，
須重新核對清單與審查。此候選尚未發布，正式查詢與店內印表機仍待查核。

## #487 限流逾時候選

正式版與主分支核對皆為 `ece65d515676c2ef2113b39e4e5f5be12b9647a0`。
程式碼清單綁定限流模組、合成測試及操作說明的三個 Git blob。Upstash
回報逾時時沿用既有單執行個體配額，正常回應維持既有流程。部署驗證、
回滾與資料庫流程沿用既有規則。啟用分散式限流仍由 #487 的現有決策追蹤。

## #631 Stripe 訂金重試候選

正式站 `/api/version` 與主分支在 2026-12-09 核對為 `b6ff42d59d9781e204a114f73ed35896fa06e5f5`。
本次發布清單綁定 Stripe webhook 路由與兩種資料庫失敗的回歸測試。發布前重新核對正式版本、檔案雜湊與審查結果。
如需回復，依既有發布流程回到原正式版本。LINE Pay 的交易修正另由 #631 追蹤。

## #471 明日提醒查核候選

正式站 `/api/version` 與主分支在 2026-12-09 核對為 `d5d1670f5486ca563b99cad0c4d027aad052d607`。
本次發布清單綁定唯讀診斷與回歸測試。管理端查核保留最新紀錄，也回傳台北當日主要排程的結果及客人訊息計數。
沿用既有部署驗證及回退流程。LINE 收件裝置送達仍由 #471 追蹤。

## LINE 聊天室訂位的包廂卡片放照片

正式站 `/api/version` 與主分支在 2026-12-10 核對為 `c18a6c3de1005a377694d7a91f7a1ccd7a912109`。
本次發布清單綁定 LINE 包廂卡片與回歸測試：卡片用既有的 `rooms.image_url` 顯示包廂照片，只放 https 的 JPEG／PNG。
沒有資料庫變更。沿用既有部署驗證及回退流程。

## LINE 聊天室訂位：按錯可以改、按鈕回應更快

正式站 `/api/version` 與主分支在 2026-12-10 核對為 `805899d71b72da28a800e7dc353d8abdefbb27b4`。
本次發布清單綁定 LINE 訂位選單、訂位回覆、LINE webhook 路由、LINE 傳送模組與回歸測試：每一步多了「改開始時間／換一天／改時長／換包廂」按鈕；
按訂位按鈕時不再先讀付款關鍵字，並顯示 LINE 內建的讀取動畫。沒有資料庫變更。沿用既有部署驗證及回退流程。

## #441 加點 SQL 的一次性套用 workflow

正式站 `/api/version` 與主分支在 2026-12-11 核對為 `650e8d571da0249fe512974b157fa6732b2cc9bc`。
本次發布清單綁定 `apply-migration-add-items-idempotency.yml`（只能手動 dispatch、需輸入確認字）、#441 的 SQL 與回退檔、migration plan 登記與 sha256 測試。
發布本身不執行 SQL，也不改 app 行為；SQL 由操作者 dispatch 該 workflow 套用（先加密備份），之後才合併 app PR #646。

## #461 每週加密備份

正式站 `/api/version` 與主分支在 2026-12-12 核對為 `7fcdefb97c8a8e35488b8dff86cf0086e41d3214`。
本次發布清單綁定 `weekly-db-backup.yml`（只做 `pg_dump`，重用 `pre-migration-backup.sh`，沒有加密收件人就停；密文保留 35 天；失敗開單），以及讓離線還原工具認得 `weekly` 檔名的三個檔與說明。
Founder 2026-12-12 同意每週備份。不改 app 行為，沒有資料庫變更。回退：revert 此 PR，排程即停止。

## #653 合併前核對正式基準

2026-12-13 核對 Vercel 正式網域及 GitHub 部署紀錄，仍在 `25204d2ea63d2f3dcaa683c3afbcd9e0e10ed911`。主線 `f28658932a01ebb901e51f021952e5da743d5711` 已合併排程測試，發布程序在建立部署前中止。原本本機與 CI 把清單內的基準值當作核對依據，沒有發現沿用前次的版本與核准。

- 一般發版時，`APPROVED_BASELINE` 和清單的 `baseline` 都填已確認的正式版本。PR 目標分支的版本必須相同。
- 本次主線比已確認的正式版多一筆提交，另填 `review_base` 固定這次審查所用的主線版本。核准範圍仍從正式版本起算，包含先前未發布的測試。本機從 origin/main 取值，PR 由 GitHub 事件提供。日後兩者一致時移除這個欄位。
- 對照實際變更的路徑、內容及檔案模式，移除上次的五項核准。正式流程繼續比對實際部署，版本不符就停止。回復程式時也要依當下已驗證版本重建清單。

未調整預約、付款、排程、資料庫、權限或正式核准方式。

## #589 LINE 客服的回覆範圍與結果

2026-12-13 07:40 UTC 核對公開版本、Vercel 部署與主線，三者同為 `909717e0248f74a67e4623d1c5e99b2f22f8280d`。本輪涵蓋 LINE 客服、訊息入口、兩份測試、說明及變更紀錄。人工與付款入口不變。清單只適用於該主線，發布前須核對當時的正式版本，其他變更先發布即須更新清單。未查詢明細、變更正式開關或執行 SQL。

## #589 台北日曆日

在 2026-12-14 核對公開版本 `/api/version` 與主線均為 `ebbc8f3cc58e198ac4182fa2cb721eb595e05ce6`。本輪只含日期工具、回歸測試與變更紀錄，清單綁定該版本和三個檔案的 Git blob。發布前使用原流程再驗證版本及核准範圍。未執行正式部署，未更動 SQL、付款、身分或排程。

## #471 LINE 客人通知隔離與 409 受理驗證

在 2026-12-15 核對公開版本 `/api/version` 與主線均為 `b0a0c8e1ad59379a361e29cbb36d2c296bc48013`。本輪涵蓋 LINE 客人／群組推播、D-1 提醒排程、三份回歸測試與變更紀錄，清單綁定該版本與七個檔案的 Git blob。未更動 SQL、付款、身分或外部排程。

## #691 Next.js 15.5.31 安全修補

2026-12-21 核對公開 `/api/version`，正式版與主線同為 `2823dd8d0f477afc770e5134f7c7812a5093950f`。清單與基準只綁定該版本，核准檔案為 `package.json` 與 `package-lock.json`（只升級 next 與 @next/* 套件）。不改預約、付款、排程、資料庫、權限。回退：revert 該 PR。

## 程式碼掃描安全小修

2026-12-22 核對公開 `/api/version`，正式版與主線同為 `7d29b522db96773a44c146bb2acd4e2dc9f2b328`。清單綁定該版本與七個檔案的 Git blob：訂位代碼亂數、內部信件腳本與測試、舊連線測試腳本、測試套件 parse5 的鎖定版本、變更紀錄。不改預約規則、付款、排程、資料庫、權限。回退：revert 該 PR。

## 12/24 補發版：結帳尾差修正、es-toolkit 漏洞修補、套件例行更新

2026-12-24 核對公開 `/api/version`，正式版是 `c31dac990883e06052cc6bb060c5c3050a0dceba`，主線多三筆（#696、#701、#705）。#696 合併時基準沒有跟著正式版前進，所以 12/23 起三次自動發版都在建立部署前被擋下，沒有產生任何部署。本次把基準改成已確認的正式版，清單列出這三筆的全部檔案；`review_base` 是審查時的主線。#696 的資料庫函式先前已在正式環境套用並唯讀驗證，本次發版只送程式。不改預約規則、付款、排程、權限。回退：照既有流程退回上一個部署。

## 推送前檢查：發版基準要等於線上版本

2026-12-24 補發版成功後核對公開 `/api/version`，正式版與主線同為 `65ee83c16336bcb65e43617636c8494d28b71422`。基準與清單綁定該版本。本次只加一項推送前檢查（`scripts/agent-prepush.sh`）：基準不等於線上版本就擋下並說明怎麼改；連不到站台時略過，發版時仍會再核對。不改預約、付款、排程、資料庫、權限。回退：revert 該 PR。

## #708 每週備份的還原證明

2026-12-24 `634f0b42a8ab1236ede2d48a2363651b837ddfbb` 的自動發版成功，並通過 `/api/version` 與主線一致的檢查；主線同為該版本。基準與清單綁定該版本。本次只改每週備份工作、備份腳本、新增的還原證明腳本、測試與演練文件。不改 app 行為、預約、付款、資料庫、權限；migration 前的備份行為不變。回退：revert 該 PR。

## #476 沒來的時段重新開放

本次只改已訂時段的查詢條件、儀表板包廂數、對應的健康檢查說明文字與測試。不改計價、付款、資料庫、權限。 #710 發版後基準改為 `dff15a4847e02ea669b9eb633748b6d95aa2918a`（2026-12-28 主線版本；發版時正式站必須仍是這一版，否則重做基準與清單）。回退：revert 該 PR。

## 客人自行取消時通知店員群組（#721）

2026-12-28 核對公開 `/api/version`，正式版 `873434f2a98c5d79294907726f650328d4342c08` 與主線內容相同。清單綁定該版本與五個檔案：取消流程補推店員群組、新的取消卡片、對應測試。只有客人自行取消會推，店員後台取消不推；推播失敗不影響取消；每次取消各用一把新的重送鍵（取消後還原再取消仍會通知），重複取消由狀態檢查擋下。不改預約規則、付款、排程、資料庫、權限。回退：revert 該 PR。

## 改期時依新時段重算金額（#722）

2026-12-28 核對公開 `/api/version`，正式版 `0cd38421e0292a37b486a3eda2d6de10a8e86cdf` 與主線內容相同。清單綁定該版本與四個檔案：改期流程、對應測試、本文件、發版腳本基準。只有「目前金額等於舊時段牌價」時才依新時段牌價重算，人工改過的金額不動；已付訂金的訂位不重算（結帳以總額一半抵訂金，改動會讓已付金額失真），仍由店員處理。不改付款規則、排程、資料庫、權限。回退：revert 該 PR。
## 後台改訂位時段：通知客人、記改前改後、重排提醒（#731）

2026-12-28 核對公開 `/api/version`，正式版 `65bab391fc6d1e65679e4b80a3953616662af8c4` 與主線相同。清單綁定該版本與五個程式檔：後台編輯路由、改期流程、店員群組卡片與對應測試。未到店的訂位在後台改時段改走既有的改期流程；已入座、已結束或同一次編輯又取消的維持直接寫入。不改付款規則、訂金期限算法、排程、資料庫結構、權限。回退：revert 該 PR。

## #601 AI 客服答不了時不回

本次只改 LINE AI 客服沒有可用回答時的回覆行為、測試與說明。不改 AI 開關、金鑰、預約、付款、資料庫、權限。 #732 發版後基準改為 `a4cf007a532ea398360701022fe11f87d26661ec`（2026-12-28 主線版本；發版時正式站必須仍是這一版，否則重做基準與清單）。回退：revert 該 PR。

## 重做基準與清單的程式

一般情況（主線就是線上版本）不用手抄：分支併完主線、工作區乾淨時，跑 `python3 -B scripts/sunrise-rebase-manifest.py 分支名稱`。它只列這個分支自己改的檔案，跑完上述核對與測試，不提交、不推送。主線有還沒上線的變更時它會停下來，仍照上面 #653 的做法手動列，因為那會核准別張 PR 的檔案。

## 規則索引（給 AI 查）

本次只加規則索引與它的檢查程式，不改 app 行為、預約、付款、排程、資料庫、權限。 #719 發版後基準改為 `23634bfb8cdc4cffde0a37f6b14a807418b6f1a8`（2026-12-28 主線版本；發版時正式站必須仍是這一版，否則重做基準與清單）。回退：revert 該 PR。

## README 更新（heartbeat #238）

2026-12-28 併入主線後重新核對公開 `/api/version`，正式版與主線同為 `bdcb03e8ee7eb035111706e8d6c92cb73a31aa67`（#733）。基準與清單改綁定該版本。本次只改 `README.md`，不改 app 行為、預約、付款、資料庫、權限。回退：revert 該 PR。

## #702 發版被擋時立刻開單

本次只改 `deploy-drift.yml` 的觸發時機與寬限條件，以及它的測試。發版流程本身、預約、付款、資料庫、權限都不變。2026-12-29 併入主線後對齊線上與主線版本 `9067c9bc8066159bbd50911a50fc849907e11982`（#737），基準與清單綁定該版本。回退：revert 該 PR。

## #728 兩個遷移 workflow 改用 Node 22

本次只改兩個 workflow 的 Node 版本，並把開發用套件 js-yaml 升到 4.3.3（GHSA-2xrw-5p2q-h55j）。停用的工作維持停用，沒有觸發任何遷移；app 行為、預約、付款、資料庫、權限都不變。2026-12-31 線上與主線同為 `eb3d81a5302ad7ee7cd2c9f185d27b6dea2560cb`，基準與清單綁定該版本。回退：revert 該 PR。

## #728 剩餘三個 workflow 改用 Node 22

本次將剩餘三個 workflow（`production-deploy-migrate.yml`、`apply-migration-line-reminder-deliveries.yml`、`send-line-reminder-backup.yml`）的 `node-version` 由 `"20"` 改為 `"22"`，全庫不再有 Node 20 workflow。未啟用任何停用工作、未觸發任何遷移；app 行為、預約、付款、資料庫、權限都不變。2027-01-02 線上與主線同為 `0b3b27742a4488e610c51ebddb8a24f43f740bd2`，基準與清單綁定該版本。回退：revert 該 PR。
