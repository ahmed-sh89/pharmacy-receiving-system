## Receiving → Expiry refinements, TC26 fixes and release — 20 December 2026

| Check | Result |
|---|---|
| `tests/receiving-expiry-quick.test.cjs` (adds: stale alert follows live scan, `[hidden]` CSS root cause, late answer isolation, Month/Year dropdowns, calendar range + 2027 + multi-year) | PASS 19/19 |
| CI suites + release isolation vs `main` | No new failure |
| `npm audit --audit-level=low`, `npm run build` | 0 vulnerabilities, PASS |
| Staging Preview `f75d947`, Chromium Desktop 1440 + TC26 viewport 360×640 | PASS (dropdowns, 2027, multi-year save, stale alert hidden, CLEAR resets, 5+3=8, focus) |
| Physical Zebra TC26 / owner acceptance | PASS — owner, 20 Dec 2026 |

## Receiving → Expiry quick integration — 19 December 2026 (Staging)

| Check | Result |
|---|---|
| `tests/receiving-expiry-quick.test.cjs`: 3/6/12 months, custom range + 2027, shared setting Desktop/Handheld, different Batches, GS1, manual (no 2D), 5 then 3, double click/retry idempotency, Expiry failure leaves Receiving byte-identical, permission gating, wiring, migration | PASS 14/14 |
| Staging API with the QA account: setting save/get/conflict/invalid range; anon, other pharmacy and direct table denied; GS1 5 + same-id retry + 3 = 8 (2 events); manual PLAIN add | PASS 18/18 |
| Staging Preview, real Chromium, Desktop 1440×900 and TC26 viewport 360×640: alert in card, card height and page scroll unchanged, no input focused on Handheld open, focus back to scanner, double click → one add | PASS |
| Full suite vs `main` e24ca3f | No new failure (pre-existing failures unchanged); release-isolation pins updated |
| Physical Zebra TC26 | NOT TESTED — owner |
| Owner functional test on Staging Preview | PENDING |

## Final closure — 9 December 2026

| Check | Result |
|---|---|
| Owner manual test on Production `aee60f1`: scan → X → re-upload of TO-000446603 starts at zero | USER VERIFIED — PASS |
| Read-only audit: old cycle `CLOSED`, distinct new cycle, old rows keep their cycle, 0 rows in the new cycle, Reset archive rows intact, no Reset/deletion after 16:30:42 UTC | PASS |
| Page load performance on Production | USER VERIFIED — ACCEPTED |
| Order Cycle Identity / Page Load Performance | DONE |

## Order Cycle Identity browser fix — 9 December 2026

| Check | Result |
|---|---|
| `tests/receiving-order-cycle-client.test.cjs`: scan → X → re-upload zero immediately/after sync; stale cycle map not trusted; two devices; reload + offline reload; server rows preserved; offline queue DEFER/HOLD, never sent into new cycle, not discarded; Close with pending receipts; Receive Order with another order active; V3 fallback unchanged; Handheld durable scan context; wiring and script versions | PASS 10/10 |
| Regression set (79 files: receiving, startup, cloud, close order, handheld, hydration, release, session, orders, reset, archive, reports, permissions) | No new failure vs `main` 7d322d0 (same pre-existing failures) |
| Owner verification on Production | PENDING |

## Production release — 9 December 2026

| Check | Result |
|---|---|
| HHP084 TO-000574613 / TO-000574437 before migration: received, ledger 872/3,299 and 469/687, no duplicates, no receipts after finalize, archive = ledger | PASS |
| Production after migration: 11 function bodies = Staging (md5), 5 triggers enabled, RLS on / no client grants, 0 stamped receipts, ledger unchanged, advisors expected only | PASS |
| Backfill: HHP084 orders LEGACY (no review); HHP107 TO-000440008 BACKFILL_UNRESOLVED + LEGACY, 43 units kept | As designed; HHP107 awaits owner review |
| Owner operational verification on Production | PENDING |

## Startup, counters, Order Cycle Identity — Staging — 9 December 2026

| Check | Result |
|---|---|
| `tests/receiving-order-cycle-database.test.cjs` (PGlite, real migration files): re-upload → new cycle, zero inherited, old row unchanged; Finalize/Close/Reset end reasons and re-upload at zero; revise keeps cycle when file id changes; entry after a missed exit still opens a new cycle; client-forged cycle id replaced; correct/cancel/allocate-style negative rows cannot use earlier-cycle balance (rolls back); strict backfill: unproven earlier receipts excluded even with an old importedAt, LEGACY unchanged, review RPC, guard blocks their use; receipts older than Finalize need no review; active order without receipts unaffected; post-migration uploads start at server time; isolation; RLS/grants/V4 contract; manual script single transaction, refuses re-run, records version/name/statements, full rollback on failure | PASS 15/15 |
| Staging live checks (read-only, 9 Dec 2026): 11 function bodies = repository (md5); 5 triggers enabled; new tables RLS on / no client grants; backfill counts 4/6/1; `pharmflow_orders` no client grants or policies; finalize/reset bodies = repository; advisors: no unexpected findings | PASS |
| Application-level lifecycle, Reset archive and archive-clear tests on Staging | PASS (9 Dec, test pharmacy PFQA-CYCLE, real Chromium on the Preview) |
| Item Movement after upload (immediate, Ordered Quantity, no receipt needed) | PASS (9 Dec, Staging app) |
| Startup permission read in parallel (`tests/startup-permissions-early.test.cjs`) | PASS 9/9; related set 381/388, the 7 failures also fail on `main` |
| Page load main vs branch, same data, 5 reloads | 4.00 → 1.61 s (no throttle); 7.21 → 5.67 s (300 ms + 4x CPU) |
| `tests/receiving-reset-archive-database.test.cjs` (PGlite, real repository Reset v4 and historical-delete bodies): Reset clears ledger/V4 and archives every row once with all original fields + cycle; window attribution for legacy rows; ordinary/single-order/historical deletes and non-reset generation updates never archive; marker bound to the transaction (later transactions, second Reset); failed Reset leaves nothing; first-ever Reset; re-upload after Reset at zero and archive excluded from balances/V4; read RPC paging/filter/isolation/permission, RLS/grants; Delete All Historical Data clears and verifies; migration stops on deployed-body drift; RESET reason only with the transaction marker (reset_at=now() alone or another pharmacy's Reset → CLOSED); RPC returns full original_row; Delete All Historical Data across three pharmacies (target only, no re-archive, others byte-identical, repeat idempotent); Reset of an already received order records RESET while Finalize/Close keep FINALIZED/CLOSED; marker never set by normal init (generation 0, ON CONFLICT DO NOTHING), timestamp/reset_at-only/increment-only/+2 updates or non-Reset initial shapes; first and later Reset mark and archive | PASS 15/15 |
| Focused + regression subset (72 files: receiving, startup, permissions, archive, reports, orders, release, hydration, session, security, auth) | 525 pass; 19 fail — the same 19 tests fail on the unchanged baseline (environment); no new failure. Release-isolation pins updated for this change set |
| Browser bench (Playwright Chromium, mocked Supabase 250 ms RTT, 4 orders / 199 items / 5 archives), median of 5 refreshes | 4 orders, no throttle: 1.38 s → 1.32 s; 4 orders, 6x CPU throttle (slow PC): 2.62 s → 2.16 s (no orders, same throttle: 2.05 s); long tasks after ready ~10 → 0 |
| Duplicate requests per refresh (bench) | finalized_archives 5 → 1, list_pharmflow_orders 6 → 1, master_cache_meta 3 → 1, permissions 1, V4 1 |
| Startup renders per refresh (bench) | refreshReceivingTable 11 → 3, refreshEntireUI effective renders 5 → 1 |

The archive read now starts with the receiving authority, so counters are final at first paint without an extra round trip. Owner measurement on the real Preview is the acceptance test.

## Delta V4 single-snapshot migration — Staging — 9 December 2026

| Check | Result |
|---|---|
| PGlite: both migrations applied in order; scope, tab/space normalization, closed orders excluded but stored, isolation, keyset pagination, safe_cursor, late commit, single-statement assertion | PASS 6/6 (test fix: the tab case used a literal backslash-t, now a real tab) |
| Client, startup and receiving suites (delta-v4 client, startup-parallel, startup-hydration, hydration-lifecycle, simplification, unassigned, critical-repair, consolidation) | PASS 85/85 |
| History, reports, archive, extra, handheld and sync suites | 220/224; the same 4 failures exist without this change |
| Staging live: migration recorded, deployed body, ACL, V4 vs V3 (11 = 11, 0 missing, 0 extra), pages 4+4+3, isolation (own allowed; other pharmacy, expired token, unknown session denied 42501) | PASS (read-only, rolled back) |
| Staging security advisors after migration | No new findings |

## Startup parallelization — READY FOR TEST (Staging) — 9 December 2026

| Check | Result |
|---|---|
| `tests/startup-parallel.test.cjs`: regular user, admin already in context, newly claimed admin (reload before continue), pending flows and password change stay serial, expired/failed session, bootstrap order, one-wave authority reads, failed generation/manifest never ready, account switch during the wave, permission gate unchanged | PASS 11/11 |
| `tests/receiving-delta-v4-client.test.cjs` prefetch cases: matching page used once, manifest/generation change discards page, other scope/cursor/old/failed prefetch ignored, V3 fallback skips prefetch (plus two-device sync) | PASS 20/20 |
| Existing startup/hydration/auth suites | No new failures versus `main` |
| Real-browser timing with simulated latency (same synthetic order, 300 receipts) | 350 ms: 2.40 s → 1.34 s; 500 ms: 3.31 s → 1.83 s; received quantity identical (300) |
| Owner test from Riyadh on https://pharmflow-test-git-claude-project-thread-vu9x5j-fhyh2xtskz-3504.vercel.app | PENDING |

## Receiving Delta V4 — READY FOR TEST (Staging) — 8 December 2026

| Check | Result |
|---|---|
| SQL contract in PGlite (`tests/receiving-delta-v4-database.test.cjs`): scope, normalization, closed orders excluded, pagination, safe_cursor, late commit, additive-only | PASS 5/5 |
| Client reader (`tests/receiving-delta-v4-client.test.cjs`): 1,000-row pages, one rebuild, delta resume, late commit after 3 and 10 minutes behind more than one page, order activation and mid-pass scope change, lagging local manifest, V3 fallback (PGRST202, horizon), fail-closed errors, account switch, two-device convergence with activation and closure, V3/V4 quantity equivalence, allowlist and `?v=` | PASS 16/16 |
| Existing startup/hydration suites (V3 fallback pinned) | PASS |
| Full suite | Same failures as `main` before the change (all pre-existing, unrelated) plus none new after the release-manifest update |
| Staging RPC: V4 vs V3 on the real Staging ledger (pharmacy 1111) | 11 = 11 orderless rows; 0 missing, 0 extra, 0 field differences; pages 4+4+3 = 11 distinct |
| Staging isolation | own pharmacy allowed; other pharmacy, expired token, unknown session denied (42501); anon has no EXECUTE |
| Performance (read-only EXPLAIN on Production data) | 112 ms first load, about 2 ms delta (V3 path: 27 requests, about 12 s) |
| No database writes for testing | Confirmed: all Staging checks ran in rolled-back transactions; no ledger test rows |
| Owner UI test on Preview https://pharmflow-test-git-claude-project-thread-vu9x5j-fhyh2xtskz-3504.vercel.app | PENDING |

## Staging functional sync — USER VERIFIED / DONE (tested scope) — 6 December 2026

| Check | Result |
|---|---|
| Staging RPC bodies, RLS and grants versus Production | PASS: changed RPCs hash-identical (body plus ACL); grants authenticated-only; anon refused (42501); no table without RLS |
| Edge Functions | PASS: match Production |
| Owner functional acceptance on the Staging preview | **ALL PASS** (owner, 6 December 2026) |
| Production database and runtime | Unchanged (read-only queries only) |

Documented legacy differences remain (legacy-table RPCs, photo-lifecycle triggers, column shapes, migration-history names). Details: Code Map section 4.

## Claude onboarding verification — 6 December 2026

Read-only. No application tests were run, and no data was written.

| Check | Result |
|---|---|
| GitHub access, `main` SHA | PASS: `13a0719`, ruleset active |
| Pages deploy for `13a0719` | PASS (Actions, 4 December) |
| Production Supabase health, migrations, RLS, Edge Functions | PASS: healthy, 95 migrations, all public tables have RLS, 4 functions active |
| Production RPC compatibility (183 referenced names) | PASS with 7 legacy names missing (allowlist-only or fail-closed) |
| Staging Supabase SQL and migrations | AVAILABLE, NOT AT PARITY at onboarding; resolved by the 6 December sync (see above) |
| Vercel access | PASS: project `pharmflow-test` readable; last READY preview 16 November |
| Duty readiness CI | **PASS locally after the test-only fix**: date-dependent fixtures now use a deterministic clock; 132/132, also with the clock simulated at March 2027 |
| Expiry save recovery (PR #79) exactly-once retry | **PENDING OWNER TEST** |

## Duty KPI / Today polish — READY FOR USER TEST — 9 November 2026

PR #53 only, branch fix/duty-exchange-staging-20261109-v2. Verified start d97d60417f53659d34782953a67c48c3b2a542db; Production main c68a940fecd9d40b57b625769e9a4654991b6010 unchanged. Existing USER VERIFIED acceptance retained.

Consolidated label/value grid spacing; symmetric Total tracks center number independently, unchanged 26px bar. Today now one line without weekday, 12px bold, Saudi date/highlight unchanged. No business/persistence/backend/data changes. Four-zoom Chromium before/after PASS: exact cell/header/KPI/grid geometry, centered Total ≤0.1px, text gaps, no overflow, zero writes. 24 focused PASS; both existing browser runners PASS; full Duty 120 PASS / 1 historical FAIL / 1 optional SKIP. Preview build PASS. [Exact files, root causes and visual evidence](docs/duty/KPI_TODAY_POLISH_20261109.md). Final source/READY Preview/CI identity pinned in PR #53.

Next: owner visual acceptance. Stop at Staging; no Production merge/deploy.

## Duty final grid separators — READY FOR USER TEST — 9 November 2026

Existing Draft PR #53 only, branch `fix/duty-exchange-staging-20261109-v2`; starting HEAD `c47a9c05339875bc2a4efbbcef23181a98994358`. Production main `c68a940fecd9d40b57b625769e9a4654991b6010` unchanged. Prior Duty interaction, Exchange, Ctrl+Drag/range separation, Today, toolbar/paging, KPI/Total and Reports styling are now explicitly **USER VERIFIED PASS**.

Consolidated owning 1px grid borders: vertical #91abc4, daily horizontal #cbd9e6; removed redundant employee-border override. Application changes only CSS and cache key. Calendar Settings behavior accepted unchanged: reverse saved Public Holiday configuration there with Save, not Schedule Undo.

New Chromium before/after at 75/80/90/100% PASS: exact unchanged 180-cell/grid/header/KPI/scroll geometry and special-day backgrounds; no overflow, 0 writes. Existing Exchange/interaction and Today/Reports browser runners PASS. Full Duty 120 PASS / 1 retained historical snapshot FAIL / 1 optional SKIP (122); auth/session/security regressions 63 PASS. Both builds PASS. No backend/calculation/data/Production changes. Final source/READY Preview/CI identity pinned in PR #53.

[Exact root cause, files, tests, before/after evidence and owner checks](docs/duty/GRID_SEPARATORS_20261109.md). Next: owner visual acceptance. Only after acceptance, separate read-only Production release readiness review; no merge/deploy authorized.

## Duty final layout correction — 9 November 2026

**READY FOR USER TEST**, existing PR #53; starting 6be3bb2. [Root-cause corrections, before/after geometry/screenshots at 75/80/90%, all-six-zoom results and explicit narrow fallback](docs/duty/LAYOUT_REFINEMENTS_20261109.md).

28 focused PASS; full Duty 120 PASS / 1 historical snapshot FAIL / 1 optional SKIP; auth/session 42 PASS. Existing Exchange and Today/Reports Chromium runners PASS unchanged. New browser runner verifies 67/70/75/80/90/100% on 1366×768 and 1280×720 / OS 125%, plus 1024px fallback: no overlaps, compact pagination, contained Today badge, 2×2 KPIs, 26px Total within 64px KPI section, no measured text overflow, full-row immediate hover and selected distinction, zero writes. No historical failing checks altered/disabled. Owner Windows visual acceptance pending; original functional acceptance preserved.

## Duty final UI refinements — 9 November 2026

Original interaction/Exchange/Ctrl+Drag/Undo/Redo/Refresh: **USER VERIFIED PASS** at 67b5ce0 (explicit Product Owner report). New range separation, Today display and Reports list: **STAGING READY FOR USER TEST**. [Actual tests, six zoom screenshots and three owner steps](docs/duty/UI_REFINEMENTS_20261109.md).

4 new UI/clock tests PASS; complete Duty 118 PASS / 1 retained historical FAIL / 1 optional SKIP; related auth/session 42 PASS. Existing Exchange and new UI Chromium runners PASS. Midnight/month/range/Friday/Holiday/keyboard/scroll/outside/Escape/focus/geometry checks PASS, zero synthetic UI writes. No failing check disabled. Actual Windows owner UI acceptance remains pending.

## Duty interaction / Exchange — 9 November 2026

Status: **STAGING READY FOR USER TEST**, not USER VERIFIED/DONE. [Actual test matrix, result boundaries and owner steps](docs/duty/EXCHANGE_STAGING_20261109.md#actual-verification).

New lifecycle, one-request bidirectional save, complete payload/manual metadata, invalid/third selections, failed exchange and stale Undo tests PASS. Isolated SQL rollback, rules and permission tests PASS. Real Chromium pointer/drag, repeated navigation, idle-resume and document reload PASS using synthetic mocked server. Windows native zoom and hosted multi-PC acceptance pending. Duty suite retains one independently reproduced historical snapshot failure and one optional skip; related suite retains one independently reproduced historical CSS expectation failure. No failing check hidden or disabled.

## Final focused Staging refinements — 28 October 2026

READY FOR USER TEST — PRODUCTION UNCHANGED. Repeated-fingerprint blocker replaced with transactional V2 revision/count-once export and chunked XLSX Worker. Export Data moved beside Create; normal Loading text simplified with capsule unchanged; System Owner display Administrator only. 35 focused tests/builds and full-size 56,588/78,164 SQL/XLSX integrity checks PASS. Windows/browser-scale acceptance remains pending. Staging migration `20261028022820_owner_export_revision_stream_v2` only; actual Master 17/22 preserved, fixtures rolled back, SEC-007 unchanged. Production proposals/rollback refreshed, no promotion. Full evidence: `docs/staging-final-20261028/IMPLEMENTATION.md`.

## Accepted improvements selective release preparation — 28 October 2026

PREPARED FOR PRODUCTION APPROVAL — NOT DEPLOYED. HOLD: accepted Owner export has a Production-scale performance blocker; do not approve the full five-feature bundle yet. Product Owner marks Reports/search/filters/performance, Refresh/navigation, capsule/Reconnecting behavior, Owner Excel and compact Access actions USER VERIFIED — PASS on Staging. Production main stays `08843e42399b8830af6f0eb0773f04e0269cf0b6`.

Branch `release/accepted-improvements-prep-20261028` starts from Production and selectively carries accepted runtime only. Staging Vite binding/exception is excluded; Production config, Pages workflow, SEC-007, password handlers and Vercel main block unchanged. One export RPC apply/rollback is PREPARED ONLY under `proposals/accepted-improvements-release/`, not applied migrations. No Production database/Auth/Edge/business-data or main/deployment change.

Actual Global Master 56,588/78,164; current exporter makes 183 pages with repeated full-data hashing. Read-only fingerprint sample 2,321.66ms → estimated 7.1min hashing per complete export, not a full-run timing. Synthetic full-size workbook/count/text test PASS; server scalability remains a blocker. Exact gate, tests, deployment/rollback sequence and next approval decision: [release preparation](docs/releases/ACCEPTED_IMPROVEMENTS_PREP_20261028.md). Next: approve focused Staging export optimization or explicitly exclude export from this bundle. DATA-001, Azinc, Pharmacy Code and SEC-009 remain excluded.

## Production selective security release — 28 October 2026

Status: DEPLOYED — READY FOR USER VERIFICATION. Security program NOT CLOSED.
Approved source e7c53750ebc6eedf07c4fa11db5543e1578f13cf plus approved main-only Vercel Git block 7a4d33398ca2c1a6a5cbc6d2ec2198695443ead2 merged via PR #31. Runtime release merge c7000c6065cbaf7b5e72cb5051d055bc9f3e7c26; Pages run 40608374725 successful. Later documentation-only commits retain identical runtime files except the deployed SHA stamp; exact final served SHA belongs in the execution result.
Vercel root config contains only git.deploymentEnabled.main=false; unspecified Preview branches remain enabled. No automatic Vercel deployment exists for the release main merge. Existing retired aliases/routing unchanged.
Production backend from previous authorized phase: password-admin v6 and settings-rc v4; exact approved source, SDK2.118.0, JWT true; unauthenticated requests401. SEC-007 migration20261028001737 applied; fixed body MD5 99bda52f1b8577ac07f5c0d81bdbd8f7, postgres owner, ACL and execution settings unchanged. Neither backend deployment nor migration repeated during continuation.
Production Pro confirmed; Leaked Password Protection DISABLED per Supabase advisory and unchanged. SEC-006 remains OPEN pending separate policy approval/verification. SEC-009 unapplied.
Focused push CI40608264523 and PR CI40608269505 successful; 41 tests/build/audit zero. Local build and41 tests PASS. Live official Pages HTML SHA/Production binding/SRI/scripts/CSS/Worker/parser/font and source-artifact exclusions checked; exact counts recorded in execution report. Signed-out browser startup reaches Sign in; no application-origin error observed (one browser-extension metadata error is unrelated).
NO authenticated Production browser session available: actual login/session restoration, Receiving/existing orders/Manage Orders, Reports/export flows, Expiry/Needs Review, Settings and cross-pharmacy/isolation acceptance NOT newly performed. No operational writes/password changes/test identities. Physical Zebra and actual multi-PC sync remain pending. Prior owner Staging smoke PASS retained only for tested scope.
SEC-002/003/005/006/009/012/013 remain outstanding; no whole-audit closure. EXPIRY-SAVE-001 OPEN; PERF-001/UX-001 deferred. Production runtime business logic/config and operational data preserved. Exact next action: Product Owner non-destructive signed-in Production smoke; report PASS or failing screen. No repeated password test or database administration requested.

# 2026-10-27 — Production publication verified

**DEPLOYED — READY FOR USER TEST.** Not USER VERIFIED or DONE.

Runtime release commit `4c9de95ee88e79dc86bac7bbd97d7ef1663cb198`; previous Production/rollback `b618af9e0e55f30a616fd7e09eec9392ca6764c1`. Accepted Staging `12764f8044acc83108ea0d31d6cc6ac6891ae3b8`; integration branch `release/receiving-security-production-20261027`. GitHub Pages run40500905826 completed successfully. Live Production version.json matches runtime release; Production Supabase `zznoshzcyxmtwfbznjyr`, original CSP/build guard retained. This follow-up changes documentation only; its own served deployment SHA is recorded in the durable final release report.

Integrated99 focused tests, three isolated Chromium regressions, Production build and actual main/nested Pages-path Worker parsing checks PASS. Live main/nested parser/Worker/security/modal/config assets match tested bytes. Actual Production browser reaches Sign In. No signed-in Production session available: Receiving/Manifest/order quantities/Needs Review/Expiry inside an authenticated account, operational writes and live second-PC synchronization are NOT newly verified. Product Owner accepted Staging scope remains recorded. No database writes/migrations or operational changes performed. No rollback needed.

Exact Product Owner smoke: sign in on Production; confirm existing Receiving orders/quantities, open Manage Orders and verify saved assignment indicators, then open Needs Review and Expiry and refresh. No reset/reimport/reassignment or artificial receiving write is needed. Observe the next legitimate receiving action separately. If an operational regression appears, use the documented normal reverting-commit rollback; no force push/data restoration. Existing unrelated scheduled photo-cleanup failures require separate investigation and were not changed here.

---

# 2026-10-27 — Approved Production Receiving/security release preparation

Production integration base/rollback `b618af9e0e55f30a616fd7e09eec9392ca6764c1`; accepted Staging `12764f8044acc83108ea0d31d6cc6ac6891ae3b8`. Integration branch `release/receiving-security-production-20261027`. Product Owner authorized conditional publication; this entry records pre-publication gates. Final publication verification is recorded in the release handoff and subsequent checkpoint closure. Not USER VERIFIED or DONE on Production.

Selective approved Receiving consolidation/Needs Review provenance, SheetJS CE0.20.3 vendored parser/secure Worker/limits, file-picker permission race, fast Manifest restoration and compact per-order Handheld assignment. Production Supabase/CSP/build guards/Auth/Expiry/Global GTIN/package lock/workflow preserved. No migrations, backend changes or live operational mutations. Original source rows/receiving ledger preserved; no archive backfill.

Integrated source99 Node tests PASS; real supplier totals12/62 and source lines preserved. Three isolated Chromium suites PASS; Production configuration build PASS. Pages-path/main+nested entry actual Worker/CSP checks recorded in release evidence. Fixtures are isolated, no live authenticated writes or second-PC verification claimed. Product Owner Staging acceptance retained, including Needs Review relinking; explained test-mapping notice not reopened.

Rollback: normal reverting commit to the base frontend tree/config, never force push or database restore. Current Production dependencies202 definitions unchanged from preflight; no migration needed. Pages deployment40309394685 successfully published rollback SHA. Existing scheduled photo-cleanup failures are separate from successful Pages deployment and were not modified.

---

# 2026-10-26 — Approved Inventory Production promotion

Starting Production/rollback: `ca7d575066af3f82c849511718aa113f58c377cd`. Accepted Staging implementation: `8240d267302f6057de7b9d4c33a8fbeeca627e47`. Product Owner confirmed eight KPIs/filtering, corrected Actions, persistent selection, three-second save emphasis, real edit persistence and repeated Actions. Prior authenticated Staging HOLD is removed by this explicit acceptance. Final deployment SHA is recorded in delivery and Pages metadata.

Selective integration onto verified current main: Desktop Inventory JS, filter helper, CSS, cache versions and focused tests. Production Supabase/CSP/build configuration retained. Auth, permissions, Sleep/Wake, Receiving, Handheld and database contracts unchanged. No migrations or live inventory edits. EXPIRY-PERF-01: approximately two-second Edit/Delete confirmation latency accepted as non-blocking; deferred, not implemented.

Root cause fixed: refresh replaced Actions buttons while busy; resetting only the flag left DOM buttons disabled. Mutation-state transitions now synchronize current controls. Stable row_id selection and three-second static blue success emphasis preserve selection through rendering, pagination and filtering; failures never flash. Existing frozen requests/version checks remain; duplicate/stale completion guarded.

Focused verification: 91 PASS/one existing native multi-connection SKIP; Chromium isolated repeated-edit and KPI suites PASS; Production build/syntax/diff checks PASS. Known baseline Group-label and missing-history negative-control failures remain outside the selected passing suite; no full-suite green claim. Local PostgreSQL/mock readback complements Product Owner Staging acceptance; no automated Production quantity writes.

Release status after successful deployment: DEPLOYED — AWAITING PRODUCT OWNER VERIFICATION. Verify served SHA, exact approved assets and Production project configuration before claiming deployment. Rollback frontend via a new reverting commit to the starting Production tree, preserving database/data. Next Product Owner check: Production Inventory shows eight KPIs; select a Product Name and verify persistent highlight, open/cancel Actions and check filters/navigation. Observe the next legitimate operational save for responsive Actions and three-second highlight; do not create an artificial Production edit. Not USER VERIFIED or DONE.

---

# B10 Clean17 Test Matrix

## 2026-10-11 Final Expiry candidate — Staging Preview

- [x] Candidate code commit `10af4f27c48d323d51dd6f4b819fca3416c855fd` deployed to Vercel Preview `dpl_8fXEzLivCJi9MrniMykmRaMLUpe8` (READY, target Preview/null); Staging project URL remains `https://tovkcakucyagvbzvlnks.supabase.co`.
- [x] HHP084 account `tc26-expiry@example.invalid` (staff) matched by read-only Staging membership to synthetic pharmacy ID `11111111-1111-4111-8111-111111111111`; Preview reached ONLINE / READY / SYNCED.
- [x] Needs Review stayed enabled with count 2 after 30 seconds idle.
- [x] Existing authorized private Storage image fetched, decoded, and opened in viewer. Its content is a solid red placeholder fixture; this is not a representative camera-photo PASS. Two pending cases/four photos/four Storage object rows were unchanged.
- [x] Same-pharmacy transient refresh handling, private URL/auth/timeout, image decode success/failure/timeout, pharmacy-local Resolve contract, delete/cleanup contract, worker fencing, and retry fixtures pass.
- [x] Desktop tab keyboard focus uses `preventScroll`; Excel export reuses server-side search results and local Inventory filters.
- [x] Focused GS1, scanner, operation retry, session recovery, and Desktop/Handheld-path tests pass.
- [ ] Real new camera-photo display and automatic Resolve/Delete/retake Storage cleanup remain for synthetic live acceptance. Existing HHP cases are unchanged; scheduler stays paused.
- [ ] Synthetic Staging Resolve/Delete, retake photo cleanup, retry fencing, isolation, and unchanged Receiving/Global Master/Expiry side-effect counts remain to verify. Scheduler stays paused until pass.
- [ ] Physical Zebra acceptance remains with Product Owner.
- [ ] No approved Expiry PDF/report specification found in supplied source records; current Excel export verified only by implementation and regression fixtures.

## 2026-10-11 Staging connectivity recovery

- [x] Startup compatibility RPC signatures and role grants inspected in Staging.
- [x] Active Order Manifest/workspace/Receiving delta read contracts verified present and pharmacy-scoped.
- [x] Authenticated branch Preview smoke: Synthetic-B reaches ONLINE / SYNCED; initial RPC 404s absent.
- [x] Pharmacy-local Expiry review resolution fixture: one mapping, state, event, and audit; retry does not duplicate; conflicting mapping stays pending.
- [x] Staging write RPC fixture: membership isolation, authenticated-only grants, no direct table write, idempotent transaction append.
- [x] Staging pre/post read-only counts show no changes to review, current state, events, operations, photos, cleanup jobs, or Receiving transactions.
- [x] The connectivity-only Preview `e95583ed48313866d0bf271b5aecdc3b2e2f2812` was verified at that checkpoint; it is superseded by final acceptance candidate `10af4f27c48d323d51dd6f4b819fca3416c855fd` above.
- [x] Existing SYNTHETIC-B account rechecked after final Preview deployment: Expiry, Needs Review, Receiving, and Settings load; HHP084 account still requires a separate authorized session.
- [ ] Physical Desktop/Zebra acceptance remains with Product Owner.
- [ ] Real private Storage Resolve/Delete cleanup remains a separate acceptance gate; scheduler stays paused.

**Known full-suite baseline:** 31 passed / 10 failed; the same 10 known failures were present at base `c62a25a`.

- [ ] Sign in reaches correct pharmacy workspace.
- [ ] Refresh shows Preparing PharmFlow then returns to workspace without Complete Access/sign-in regression.
- [ ] One visible idle tab for 30 seconds shows no startup RPC burst pattern.
- [ ] save_pharmflow_cloud_workspace_guarded does not repeat from unchanged local autosave.
- [ ] PC receiving transaction remains immediate and quantities remain correct.
- [ ] Handheld receiving remains synchronized.
- [ ] Active Order Manifest remains correct after refresh.
- [ ] Hidden tab produces no periodic cloud reads.


## 2026-10-13 — Expiry Round 2

Focused 157/0/1; full 606/43/1 versus recovered baseline 601/44/1, no new failing names; build PASS. Local single-capture history 5→7→9→5 PASS; complete group contract BLOCKED. Actual requested visual sizes UNVERIFIED. See docs/expiry-round2-verification.md.


## 2026-10-14 — Approved Enterprise Expiry refinement

Enterprise round focused161PASS/0FAIL/1SKIP; full610PASS/43existingFAIL/1SKIP, identical failure names against606/43/1; buildPASS. Local SQL proposal validates atomic5+2→7→9→5 and rollback/idempotence/scope only; native independent concurrency and requested visual size remain unverified.


Verified runtime de845b5c0e813747054495a07de68af3e61b8201 READY on pharmflow-test Preview. New browser login wall prevents authenticated visual QA;1363x936 available,1366x768/larger UNVERIFIED. No Supabase changes.


## Authenticated visual follow-up — 2026-10-14

Login blocker cleared. Actual1363x936 inspected with8screenshots, tabs/hover/search/recognized/warning/GS1Serial/Inventory verified at that size. Exact1366x768/larger and populated session actions remainUNVERIFIED. No source/deployment/database change; liveSHAcd3fbafcce6dc8102500787a7c7141e42c11aa3d. Backend approval stillpending. See docs/expiry-enterprise-visual-qa.md.


## 2026-10-14 — Final focused polish / Serial-safe group review

Fast final round: focusedUI72PASS/0FAIL; localDB34PASS/0FAIL/1nativeconcurrencySKIP; buildPASS. Latest fullbaseline610/43/1 not rerun. Serial-safe group increase and same-pharmacy different owner checks added. Actualnewvisual check pending.


## 2026-10-14 — Four final Desktop visual corrections

Start remote/deployed09371ceab10d9da5cd7e6c2afa775a436c07f2f6 confirmed; Product Owner has verified prior grouping/Edit/Delete/search/synchronization. Outer3px brand accent, restrained table separation, success→READY after2500ms with version guard, fixed center350–420px search. Persistent Active Item/errors/Review unaffected; no search/group/business/backend changes.93focusedPASS/0FAIL/buildPASS. Candidate deploy and actual viewport evidence in delivery report; exact1366x768 remains UNVERIFIED if browser cannot resize. Staging only; Production untouched.


## 2026-10-14 — Expiry Desktop final closure candidate

Starting verified remote/Staging5949bd8275bfc949f014bc01789947af811a6c3f. Local8ba95280111731a8ddd6edae35a8d5f9d9e14afa preserved. Serial→Batch→Expiry→Year→Quantity, separate Year label, neutral editable Serial. Old Inventory row selector replaced with confirmed ACK state identity in canonical Session renderer;1000ms per-group flash, guarded timers, search preservation, reduced motion.98 focused tests PASS/0FAIL/0SKIP; production build PASS. Manual+GS1 payload mapping, grouped actions, metrics, search, scanner and2500ms success guards covered. No SQL/RPC/Supabase changes. Browser verification/release evidence recorded separately after deployment; exact1366×768 and populated-session flash screenshots pending availability. READY FOR USER TEST.


### Final closure actual verification

99 focused PASS / 0 FAIL / 0 SKIP; build PASS. Confirmed-session and loaded operation-membership guards prevent late ACK from flashing another session or stale projection. Actual authenticated Staging browser1363×936: Serial→Batch→Expiry→Year→Quantity verified, Year visible, Serial editable with normal focus, neutral Serial247/249/251 vs white Batch, input values distinct, Clear restores scanner focus. Search420×36 centered inside existing card1099×251.796875; no clipping/overlap/height increase. Global input theme precedence corrected only for unfocused Desktop Serial. Exact1366×768 UNVERIFIED: no supported viewport resize. Populated-session new/incremented row flash screenshots UNVERIFIED: authenticated current session has0 rows and this task prohibits Supabase modifications. Unit coverage verifies both groups, repeated timers, same-batch distinct identities, filtering and unchanged metrics; no browser saves performed. No Production, database, RPC, migration, or other workstream changes. READY FOR USER TEST. Final deployed SHA is recorded in the delivery report.

## 2026-10-17 — Global Master Group Gate B
See `PHARMFLOW_GLOBAL_GROUP_GATE_B_TEST_MATRIX.md` for the detailed 17-case status. Automated focused checks and build are recorded there. Live Supabase behavior, Production migration/deployment, handheld acceptance, and Product Owner acceptance remain NOT RUN.

## 2026-10-18 — Expiry Needs Review V2
- [x] Local PostgreSQL-engine tests: six Groups, authorized Global link/create, local-only resolve, retry, conflict rollback, cross-pharmacy denial, seven Receiving boundaries.
- [x] Live Staging rollback-only tests: six Groups, original capture metadata/quantity, retry, local-only B, unauthorized creation, cross-pharmacy denial. All synthetic writes rolled back.
- [x] DOM tests: existing selection, original barcode, exact Group dropdown, no creation for local-only account, frozen uncertain retry.
- [x] Existing Desktop/Handheld capture and operation tests; build. Historical baseline failures remain separately recorded.
- [x] Desktop candidate browser: Resolve Now -> existing item, code/name lookup, original barcode, required-field validation, existing-code conflict retains Pending, Save for Review -> Create & Resolve, inventory rows and preserved old identifier. 1363x936 viewport.
- [x] Handheld mode rendered existing scan/photo/save actions without Resolve Now; source and automated capture/photo regression verified.
- [ ] Physical TC26 scan/camera/throughput and native Handheld/1366x768 viewports remain Product Owner acceptance; desktop-sized emulation is not device verification.


## 2026-10-28 — Consolidated selective Production preparation

All Staging improvements through97c7385 are Product Owner USER VERIFIED within tested scenarios. Production main/served08843e4 unchanged. Production-based release includes accepted startup, ExportV2, labels/Loading/Access, Reports, final Receiving toolbar and canonical Group.51 focusedPASS/buildPASS; final guarded SQL apply/rollback2PASS; full-size56588/78164 XLSX183requests. Live Supabase preflight unavailable (Unknown tool); concurrent writer lock impact and full-size Windows/Excel limits remain OPEN gates. No deployment or migration. Authoritative inventory, hashes, limitations, release/rollback/smoke sequence: docs/releases/ACCEPTED_IMPROVEMENTS_PREP_20261028.md. PREPARED FOR PRODUCTION APPROVAL — NOT DEPLOYED; final approval blocked pending gates.


## 2026-10-28 — Resumed export blocker correction

Production read-only schema/RLS/SEC007 compatibilityPASS after correcting malformed connection identifier. Staging migration20261028141551 switches revision triggers to BEFORE STATEMENT;17Items/22Identifiers/revision1 preserved. Owner/non-owner/revoked/session/mutation/rollback checksPASS. Existing real PostgreSQL concurrency proof reused;6 affected testsPASS,51 priorPASS retained. Production apply/rollback revised to BEFORE, no runtime/UI changes. Windows Chrome/Excel full-size result remainsOPEN. Details/hashes: docs/releases/ACCEPTED_IMPROVEMENTS_PREP_20261028.md. No Production writes/merges/deployments.


## 2026-10-28 — Production release deployed

READY FOR USER VERIFICATION. Approved3648a277 merged via PR33; runtimeab05fb5a5cfc2b1dc2cf35dabd9c8c5619c960ad, Pages40726680723SUCCESS. Production migration20261028162904 BEFORE STATEMENT applied/verified. Master56588/78164 counts and complete content hashes unchanged; SEC007/RLS/ACL preserved. Owner/non-owner/revoked read-only SQL checksPASS. Windows synthetic full-size Excel USER VERIFIED/PASS. CI/build/securityPASS. Actual signed-in Production UI/export smokePENDING; no USER VERIFIED DONE claim. No operational/Auth/Edge changes, no Vercel main deployment and no rollback. Details: docs/releases/PRODUCTION_DEPLOYMENT_20261028.md. This follow-up is documentation-only, runtime/SQL unchanged.


## 2026-10-29 — Multi-order hotfix

86 focused offline tests PASS, including: 100+34/131 -> 100/31; actual 4 then +127 -> +96/+31; one search/card/Dashboard item 134/131/3; duplicate same-Order source lines consolidated; separate report Orders retained; overflow only after 134/setting enabled; aggregate decrement and explicit correction/Undo attribution; existing 131/0 unchanged by reads/planning; selected/empty Handheld scope; split queue retry and two-client ledger convergence. Build PASS. Owner real Production/Zebra acceptance pending. Legacy Needs Review quantity v5 mock failures reproduced on unchanged main; excluded from passing count. Evidence: docs/releases/RECEIVING_MULTI_ORDER_HOTFIX_20261029.md.
