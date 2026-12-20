# PharmFlow current checkpoint — 20 December 2026

## Receiving → Expiry quick integration — Production release — USER VERIFIED — DONE — 20 December 2026

- **Owner PASS:** 20 Dec 2026, 01:00 UTC, after Production `58cd636` (PR #89), including the TC26 checks. Next task starts from verified `main` HEAD.

- **Owner approval (20 Dec 2026, 00:31 UTC):** four refinements/fixes, Production release of the feature, the Production Expiry Alert migration, and (decision card 00:34 UTC) the vite 8.4.4 / linkedom 0.18.15 security update.
- **Month / Year:** the Add to Expiry modal uses the Expiry capture `pfSelect` dropdowns (Month 1–12 with short name, Handheld `01 · Jan`; Year = this year + 10, as the Expiry screen; a GS1 year outside that list is added so it is shown truthfully). No manual MM/YYYY typing. Full-width row, no truncation.
- **Custom Date Range:** Settings → Operators → Expiry Alert reuses the Receiving History calendar (`pfhDatePicker`, From / To, any past or future day, multi-year) plus a one-step "Full year" dropdown (last year … +10) that sets 1 Jan – 31 Dec. Editing stays Desktop-only (pharmacy administrators); Handheld reads the same shared setting.
- **Stale alert root cause:** on Handheld the alert and the action are moved out of their group; their `display` rule overrode the `[hidden]` attribute, so a hidden alert kept the previous item's text visible. A second path: repaints without an argument reused a cached scan. Fix: `[hidden]` wins (`display:none!important`), and the card state always derives from the live `AppState.workspace.lastScan`; a late Expiry answer for a previous item no longer touches the current item's tracking.
- **CLEAR root cause:** CLEAR already reset the Last Scan state, but `body.zebraDevice.zebraReceivingActive .handheldScanSavedAck{display:flex!important}` kept "SCANNED +1 · PACK SAVED" visible after it was set hidden (pre-existing), and the Expiry chip/button had the same `[hidden]` problem. Fix: `.handheldScanSavedAck[hidden]{visibility:hidden!important}` (no height change) plus the rules above. CLEAR remains UI-only (no Receiving/ledger/manifest call).
- **Tests:** `tests/receiving-expiry-quick.test.cjs` 19/19; release-isolation and CI suites: no new failure versus `main`; `npm audit` 0 vulnerabilities; build OK. Staging Preview `f75d947` (real Chromium, Desktop 1440 and TC26 360×640): dropdowns, 2027 full year, multi-year range 2026-10-15..2029-02-10 saved, stale alert hidden for an out-of-range item, CLEAR visibly resets, GS1 5 then 3 = 8 on the server, focus back to the scanner.
- **Production migration:** applied 20 Dec 2026 to `zznoshzcyxmtwfbznjyr` (recorded `20261220005010 expiry_alert_setting`, same file as Staging `20261219232455`); function bodies identical to Staging; RLS on, 0 client table grants, EXECUTE authenticated only, 0 rows (default 6 months). Expiry capture RPC contract compared Staging vs Production (same logic).
- **TC26:** verified by the owner (PASS).

## Receiving → Expiry quick integration — Staging — READY FOR TEST — 19 December 2026

- **Owner approval:** «Staging only» (19 Dec 2026, 23:18 UTC). Production untouched (code, database, settings).
- **Base:** verified `main` `e24ca3f`. Branch `claude/project-thread-us3o1i` (Staging only; carries a `vite.config.js` Staging allowance and must not be merged as-is).
- **Shared Expiry Alert period:** one row per pharmacy in new table `pharmflow_expiry_alert_settings_v1` (RLS on, no client grants). `get_pharmflow_expiry_alert_setting_v1` (Expiry read + member) and `save_pharmflow_expiry_alert_setting_v1` (Expiry write + pharmacy admin, revision guard `EXPIRY_ALERT_CONFLICT`). Modes 3 / 6 / 12 months (expiry ≤ today + N months, already expired included) or Custom From/To (inclusive, e.g. 2027-01-01..2027-12-31). Default until saved: 6 months. No generic pharmacy settings table existed (`AppState.settings` is device-local; Duty settings are Duty-only), so a dedicated table was needed. UI: Settings → Operators → Expiry Alert (pharmacy administrators, Desktop).
- **Staging migration:** `supabase/migrations/20261219232455_expiry_alert_setting.sql`, applied to Staging `tovkcakucyagvbzvlnks` only (recorded `20261219232455 expiry_alert_setting`). Verified: RLS on, no anon/authenticated table grants, EXECUTE authenticated only.
- **Receiving card:** `js/receiving-expiry-quick.js` + `css/receiving-expiry-quick.css`. A compact red warning (expiry date + remaining time) for the scanned Batch (`lastScan.expiry`, per Batch, not per product); Desktop in the Last Scan header row, Handheld on the Item Number row. Card height unchanged (Desktop 246.7 px harness, Handheld 297.3 px), no extra scroll.
- **Add to Expiry (optional):** shown only with Receiving write + Expiry write. GS1: exact scan kept device-locally at `receiveParsedBarcode`, re-parsed with the authoritative `ExpiryOperation.scanFacts`; Batch/expiry locked, quantity = current Receiving batch quantity minus what was already added in that batch. No 2D: manual MM/YYYY, Batch and quantity (`scan_format` PLAIN). Writes only through the existing signed-session RPCs (`save_pharmflow_expiry_desktop_capture_v1` / `save_pharmflow_expiry_session_capture_v2`), additive per Item/Batch/month, one operation id per add, exact-payload retry with a `reserve_…` commit check, single-flight against double click. No Receiving, ledger, manifest or order call. Failure shows a compact retry; Receiving continues.
- **Handheld:** modal opens without focusing an input (no soft keyboard), scanner focus guard pauses while it is open, focus returns to the scanner after add/cancel.
- **Tests:** `tests/receiving-expiry-quick.test.cjs` 14/14 PASS. Staging API (QA account `PFQA-CYCLE`): 18/18 PASS (setting save/get, 2027 range, conflict, invalid range, anon/other pharmacy/direct table denied, GS1 add 5 + retry same id (no duplicate) + separate add 3 = 8 with 2 audit events, manual PLAIN add). Real Chromium on the Staging Preview (Desktop 1440 and TC26 viewport 360×640): alert shown, double click added once, 5 then 3 = 8 (two GS1 events), manual mode, focus back to `barcodeInput` on Handheld. Full suite: no new failure versus `main` except the release-isolation pins updated in this change (manifest `docs/receiving/expiry-quick-staging.json`).
- **Not done / owner checks:** no physical TC26 test; the real Receiving scan → card path was exercised by unit/wiring tests, while Preview browser checks set the Last Scan directly (no Staging order was assigned to a Handheld). Staging test data added: QA pharmacy Expiry batches `QARX*`, `QAP*`, `QAH*` (FLUTAB 1036607).
- **Before Production:** separate approval for the migration on Production `zznoshzcyxmtwfbznjyr`; remove the `vite.config.js` Staging entry in the release branch.


## Final Production audit and closure — Order Cycle Identity and Page Load Performance — DONE — 9 December 2026

- **Production:** `main` = `aee60f1` (PR #87), GitHub Pages `/version.json` = `aee60f1`. Includes PR #86 (`7d322d0`: Order Cycle Identity, Reset Receipt Archive, startup performance) and the browser fix PR #87.
- **Order Cycle Identity: USER VERIFIED — DONE.** Owner manual PASS on Production after `aee60f1`. Read-only audit, Test 002, TO-000446603 (server data):
  - Owner test after the fix: cycle `11910546…` (UPLOAD 17:59:04 UTC) received 3 Triplex scans stamped with that cycle and ended `CLOSED` at 17:59:32 (X / Close Order). Re-upload opened a distinct cycle `c2ddd478…` at 17:59:51, still open, with 0 receipts.
  - The 3 earlier rows stay in the ledger with their original cycle; none is stamped with the new cycle.
  - Earlier report test: cycle `663203a3…` (3 Triplex, `CLOSED`) and cycle `4f2d1cf9…` (0 receipts, `RESET` 16:30:42). Those 3 rows are preserved in the Reset Receipt Archive with cycle `663203a3…` (`STAMPED`, all original fields).
  - Only one Reset marker exists in Production (Test 002, generation 43, 16:30:42); no Reset or deletion after it. Ledger total 13,500 rows (13,497 before the owner's tests + 3).
  - Known, unchanged: the registry row of TO-000446603 still says `received` from 23 Aug 2026 (pre-existing follow-up: a re-uploaded received order keeps its registry status).
  - Offline queue safety stays in force: queued scans are sent only into their own cycle, deferred while unverified, held for review (kept on the device, never discarded) when the cycle ended. No review screen for held scans yet.
- **Page Load Performance: USER VERIFIED — DONE** (owner accepted Production performance). No further performance work unless the owner reports a new issue or asks for it. Keep the accepted implementation and its tests.
- **Staging (Vercel `pharmflow-test`):** latest READY Staging build is `5fc4eac` (branch `claude/project-thread-vu9x5j`, PR #85 open and superseded; Staging Supabase `tovkcakucyagvbzvlnks`). It does not contain the PR #87 browser fix, and it carries the Staging-only `vite.config.js` allowance. `pharmflow-test.vercel.app` has no live deployment ("removed"). Staging database already has the Delta V4 and Order Cycle migrations (same 11 function bodies as Production); general schema drift remains (Code Map section 4).
- **Alignment (not done, needs approval):** create a Staging branch from `aee60f1` with only its `vite.config.js` Staging entry, build it on Vercel Preview, and close PR #85 as superseded. No database step is needed for `aee60f1`.
- **Next task starts from:** `main` `aee60f1edc02e53a78637c5eba5eca788c2ee177` (re-verify `main` HEAD first).

## Order Cycle Identity browser fix (X / Close Order → re-upload) — Production release — READY FOR TEST — 9 December 2026

- **Owner report:** pharmacy Test 002, order TO-000446603: 3 Triplex units scanned, X / Close Order, same file uploaded again → the 3 units showed again. Read-only diagnosis: the server was correct (cycle 1 `CLOSED`, cycle 2 opened at upload with 0 receipts, the 3 rows stamped cycle 1; later Reset archived them with cycle 1).
- **Root cause (browser, `cloud-workspace.js` + `js/state.js`):** the current-cycle filter counted every receipt when this PC did not know the order's cycle (fail open); `addReceivingTransaction` dropped `orderCycleId`/`syncCreatedAt`; the cycle map was read only at the next poll; Close kept the closed order's confirmed receipts in the browser copy.
- **Fix (owner approved direct Production, no database change):**
  - V4 filter fails closed: a confirmed receipt counts only with a verified current cycle (read for the same manifest revision, active orders and order file ids this PC shows; a re-upload has a new file id) and positive evidence (server cycle id, server save time inside the cycle, or the verified cycle recorded at scan time). V3 fallback unchanged.
  - `addReceivingTransaction` keeps `orderCycleId`, `syncCreatedAt`, `scanCycleId`, `cycleHold`.
  - New scans record `scanCycleId`. The cloud queue sends a receipt only into its own cycle: DEFER while the cycle is unverified, HOLD (kept in the device queue, never sent, never discarded, status "held for review") when the cycle ended or was replaced. Handheld durable scans keep the accepted cycle context; a changed cycle sets the scan to `held`.
  - Upload and Close read V4 immediately. Close flushes pending receipts first, then removes the closed order's confirmed receipts from the browser copy only (server ledger untouched) and holds any still pending.
  - The verified cycle map is cached per pharmacy (`pharmflow.orderCycles.v1.<pharmacy>`), so an offline reload of unchanged orders keeps its counts.
- Status: READY FOR TEST. Owner verification on Production pending. Known limit: held receipts have no review screen yet (visible only as the sync status count).

## Production release: Order Cycle Identity, Reset Receipt Archive, startup performance — Production DB applied, app release via PR #86 — READY FOR TEST — 9 December 2026

- **Owner approval:** Production release of the Staging-verified candidate `497b067` (owner PASS on Staging), excluding the Staging-only `vite.config.js`. Release branch `release/order-cycle-reset-archive-performance`, PR #86.
- **Pre-checks on Production (read-only, 9 Dec):** none of the new objects existed; `delete_all_pharmflow_historical_data_v2` md5 = `7b1afdeb…` (repository body); Reset v4, `finalize_pharmflow_order` and `finalize_pharmflow_receiving_workspace_v1` bodies = repository.
- **HHP084 (owner asked to finish first):** TO-000574613 and TO-000574437 were completed with Receive Order before the migration. Verified: both `received` (server `received_at` 14:55:32 UTC), ledger 872 rows / 3,299 units and 469 rows / 687 units, no duplicate transaction ids, no receipt after finalize, one finalized archive each, archive item history = ledger (325 and 204 items, 0 mismatches). After the migration: one closed `LEGACY` cycle each, no review, ledger unchanged.
- **Migrations applied on Production** (the connector records the apply time as version, so Production versions differ from the file names; nothing was re-run): `20261209151340 receiving_workspace_delta_v4`, `20261209151431 receiving_workspace_delta_v4_single_snapshot`, `20261209153920 receiving_order_cycle_identity`.
  - The cycle migration's working table now uses `ON COMMIT DROP` instead of a final `DROP TABLE pg_temp…` (same effect, it never held stored data; the explicit DROP made the connector ask for a confirmation it cannot show). Repository file updated to the applied text.
- **Production verification (read-only):** all 11 function bodies = Staging (md5); 5 triggers enabled; 3 new tables RLS on, no anon/authenticated grants; 42 cycles, 1 open; 0 stamped receipts; Reset archive empty; ledger counts unchanged; advisors: only the expected INFO (RLS, no policies) and WARN (authenticated SECURITY DEFINER RPCs with membership checks).
- **HHP107 TO-000440008 (review status, not classified as received, nothing deleted):** still active, last receipt 3 Sep 2026, 30 rows / 43 units, never finalized. Now `BACKFILL_UNRESOLVED` (`review_required`, `UNPROVEN_EARLIER_RECEIPTS`); the 43 units stay in the ledger under a closed `LEGACY` cycle and the current cycle shows 0 received until the owner decides. Listed by `list_pharmflow_order_cycle_review_v1`.
- Status: technical release READY FOR TEST. Not USER VERIFIED until the owner reports PASS on Production.

## Staging application tests, Item Movement check, startup permissions in parallel — READY FOR TEST on Staging — 9 December 2026

- **Owner approval (10:34 UTC):** dedicated Staging test account and pharmacy authorized. Created on Staging only: user `pfqa.cycle.20261209@example.com`, pharmacy `PFQA-CYCLE` "PF QA Order Cycle Test" (admin, Receiving/Expiry FULL, Item Movement FULL, Duty disabled). Credentials are in the project files, not in the repository.
- **Application tests (real Chromium against the Staging Preview, 9 Dec 10:40–10:55 UTC), all PASS:** upload → item appears in Item Movement immediately with the Ordered Quantity (10), before any receipt; receipts stamped with the order's current cycle; Receive Order → cycle `FINALIZED`, `received_at` server time; re-upload of the same number → new `UPLOAD` cycle starting at 0 (no inheritance), the other active order kept its 4; reload (V4) shows the same; Reset → 4 ledger rows archived with their exact cycles (`STAMPED`, `original_row` intact), open cycles ended `RESET`, ledger 0; archive read RPC: own pharmacy 4 rows, other pharmacy `PHARMFLOW_PERMISSION_DENIED`, anon denied, direct table denied; Delete Historical Data (typed DELETE) → archive, finalized archive and received orders of this pharmacy cleared, the active order kept, other pharmacies' rows unchanged.
- **Item Movement:** reads only `pharmflow_orders` + `pharmflow_order_source_items` (uploaded order data); the cycle/archive migration touches neither, so no regression. A file without an order date does not appear in the default date range (existing rule).
- **Startup fix (client only):** `get_my_pharmflow_permissions_v1` waited for `get_my_app_context` (one full round trip). `js/auth.js` now stores a per-user pharmacy hint and `js/permissions.js` `prefetch` sends the permission read together with the context read; `load()` uses it only when the server context confirms the same identity epoch, user and pharmacy (within 15 s), applies the same validation, and reads again on any failure. Hint removed on sign-out. No server or permission change.
- **Measured (same Staging pharmacy, 5 active orders / 202 lines, local builds of `main` and this branch, 5 reloads each, ready = loading screen gone and counters final):** no throttling 4.00 s → 1.61 s; 300 ms latency + 4x CPU 7.21 s → 5.67 s; startup RPCs 26 → 17. Remaining duplicate: `get_pharmflow_receiving_groups_v1` ×2.
- **Observations, not changed:** Delete Historical Data does not clear `pharmflow_receiving_workspace_history_v1` (Receiving History; unchanged function body). A saved order-picker selection of an order that is no longer active shows "0 Orders Selected" and corrections then do nothing until the scope is reset.
- Production untouched.

## Startup performance, archive-consistent counters, Order Cycle Identity — IN DEVELOPMENT on Staging — 9 December 2026

- **Owner approval:** «موافق staging» for four items (9 Dec 2026, 00:42 UTC).
- **Root cause of the 4-order / 199-item slowdown (browser profile, real Chromium, Staging-shaped data):** CPU on the page, not network or database. (1) `js/permissions.js` re-ran a full-document `querySelectorAll` + per-control rule match on every DOM mutation (1.2 s CPU at 6x CPU throttle); (2) `refreshReceivingTable` ran 11 times and `refreshEntireUI` 5 times during startup, behind the loading screen; (3) `restoreHistoricalArchive` ran 5 times (Reports retry timers at 400/1200/2500/5000 ms) and each emitted `archive:updated` → dashboard + full table rebuild; (4) `list_pharmflow_orders` 6×, `get_pharmflow_master_cache_meta_v2` 3×.
- **Fix (client):** startup render gate in `ui.js` (renders requested while booting are recorded; startup renders once after authority settles; `js/app.js`); permissions guard checks only inserted controls plus one trailing full pass per burst; single-flight archive (`js/session.js`), order registry (`js/orders.js`) and master meta (`js/master-gtin.js`) reads; passive timers use `{ifNotLoaded:true}`; unchanged archive no longer re-emits `archive:updated`.
- **Counters:** finalized archive is read in parallel with receiving authority (bounded 3 s) so the first dashboard render already uses it. Extra Items and Receiving Activity share `getOperationalReceivingLedger` (archived orderless receipts excluded, current order cycle only) and show `…` until the archive read for the current pharmacy settles.
- **Order Cycle Identity (approved rule), corrected after owner review:** migration `supabase/migrations/20261209030102_receiving_order_cycle_identity.sql` (renamed from `20261209020000` to the version Staging recorded; content unchanged) replaces the unapplied draft `20261209005500` (never applied anywhere).
  - Cycle event: an AFTER trigger on every Active Order Manifest write. An order entering the manifest always gets a new cycle (any stale open cycle is ended `SUPERSEDED_BY_UPLOAD`); an order leaving ends with `FINALIZED`, `RESET` or `CLOSED`; revise keeps the cycle.
  - The server always stamps `order_cycle_id` on insert (client values replaced).
  - Deferred guard `ORDER_CYCLE_BALANCE_EXCEEDED`: a negative order-bound row (correct/cancel/allocate) can never take its cycle's item balance below zero, so earlier-cycle quantity cannot leak.
  - Backfill strict fail-closed (owner approved 02:42 UTC): `importedAt` (browser clock, `js/excel.js:1519` → `js/utils.js:104`, stored as sent by save v4) and manifest `updated_at` are NOT used. Every already-active order opens its cycle at the migration's server time. Earlier receipts are excluded from the current cycle, attributed to a closed `LEGACY` cycle (ledger unchanged) and listed by `list_pharmflow_order_cycle_review_v1`, except those proven older than a recorded completion (`received_at`), which need no review. Active orders without receipts are unaffected. Limit: earlier cycles of one number are not separated from each other (one LEGACY window). Production note: apply when no receiving is in progress, or in-progress orders show zero until reviewed.
  - V4 fails closed for an active order without an open cycle.
- **Reset Receipt Archive (owner approved 02:02 UTC):** Reset (`atomic_reset_pharmflow_current_workspace_v4`, unchanged; repository body length equals live Staging) still deletes all Current Workspace ledger rows. In the same transaction, every deleted row is copied to `pharmflow_receiving_reset_archive_v1` (Historical Data domain, RLS on, no client grants). Each copy keeps all original fields (`original_row`), its order cycle (`STAMPED` / `CYCLE_WINDOW` / `ORDERLESS` / `NO_CYCLE`) and the reset generation/at/by.
  - Marker: a trigger on the generation row records the current transaction id (`pg_current_xact_id`) only when the generation increments and `reset_at` changes. A ledger DELETE archives only with a marker for the same pharmacy and transaction. Unique `(pharmacy, reset_xact, transaction_id)` gives exactly-once. The cycle end reason `RESET` uses the same marker (not `reset_at = now()`) and takes precedence over FINALIZED. Marker shapes: INSERT with generation 1 + reset_at, or UPDATE with generation +1 and a new reset_at (all non-Reset writers insert generation 0).
  - Read RPC `list_pharmflow_reset_receipt_archive_v1` (paged, order/date filters, Receiving read, member check; in `rpcRules`); returns the named fields and the full `original_row`.
  - `delete_all_pharmflow_historical_data_v2` now also deletes and verifies the archive. The migration stops if the deployed body differs from the repository body (md5 check).
  - Not read by V4, balances or counters.
  - Before this change, Reset permanently removed the receipts of unfinalized orders (no other queryable copy).
- **Staging DB (verified read-only, 9 Dec 2026 ~03:10 UTC):** applied by the owner as `20261209030102 receiving_order_cycle_identity` (`statements` not stored by that path). All 11 created/replaced function bodies match the repository byte for byte (md5). All 5 triggers are enabled. The 3 new tables have RLS on and no anon/authenticated grants. Backfill result: 4 `BACKFILL`, 6 `LEGACY`, 1 `BACKFILL_UNRESOLVED` (QA pharmacy `QA-LIFECYCLE-FINAL`, `UNPROVEN_EARLIER_RECEIPTS`). Archive and markers are empty. Security advisors add only the expected INFO (RLS without policies, deny-by-default) and the WARN for the two authenticated SECURITY DEFINER read RPCs (standard PharmFlow pattern, membership checked).
- **`received_at` provenance (live):** only `finalize_pharmflow_order` (`now()`) and `finalize_pharmflow_receiving_workspace_v1` (history `completed_at default now()`) write it. Their live bodies match the repository. `pharmflow_orders` has RLS on, no policies and no anon/authenticated grants, so it is SERVER-GENERATED.
- **Application tests:** done on 9 Dec with the authorized Staging test pharmacy (see the section above).
- **Manual Staging script:** `proposals/staging/20261209030102_receiving_order_cycle_identity_STAGING_MANUAL.sql`. Kept for reference; its guard refuses to run because the migration is applied.
- **Known follow-up:** the order registry row of a re-uploaded received order stays `received` (pre-existing; `js/excel.js` skips registration when a row exists).
- Production untouched.

## Delta V4 single-snapshot forward migration — applied on Staging — 9 December 2026

- New migration `supabase/migrations/20261209001447_receiving_workspace_delta_v4_single_snapshot.sql` (created with `supabase migration new`, file version renamed to the version Staging recorded). It replaces `list_pharmflow_workspace_transactions_delta_v4` so the Active Order Manifest and workspace generation are read in one SQL statement (scalar subqueries). Signature, response, `SECURITY DEFINER`, `search_path=''`, `VOLATILE`, grants and comment unchanged.
- `20261209000000_receiving_workspace_delta_v4.sql` restored to the version that was applied, so an applied migration is never edited.
- Staging `tovkcakucyagvbzvlnks`: recorded as `20261209001447 receiving_workspace_delta_v4_single_snapshot`; deployed body verified (one-statement read present, old two-statement read absent); EXECUTE authenticated only. Security advisors: no new findings (53/14/215/1 before and after).
- Known drift: Staging also records the earlier intermediate entries `..._active_array` and `..._materialized_scope` (applied via MCP before the repository file was finalized). Production needs only the two repository files, with separate owner approval.
- Production untouched.

## Startup parallelization — READY FOR TEST on Staging — 9 December 2026

- **Root cause (owner measurement 3.085 s refresh, Staging logs):** six dependent startup round trips (claim → context → permissions → generation → manifest → V4), about 350–500 ms each from Riyadh, while database time was about 48 ms in total.
- **Fix (client only, no migration):** `js/auth.js` `loadStartupAccessContext` runs the admin-assignment claim together with the context read (context and permissions reload before render when a claimed assignment is missing from the context; pending owner/registration/invite and password-change flows stay serial). Root `cloud-workspace.js` sends generation, manifest and the first V4 page together; the page is applied only after the manifest and only if its `manifest_revision` and `workspace_generation` match, otherwise it is read again. The permission gate and the client RPC guard are unchanged. The separate generation read is kept (it runs in parallel, so it costs no time, and it remains the source when V3 fallback is active).
- **Measured (real Chromium, simulated Riyadh latency, same data):** 350 ms per request: 2.40 s → 1.34 s ready; 500 ms per request: 3.31 s → 1.83 s. Startup waves: 6 → 3.
- Preview: https://pharmflow-test-git-claude-project-thread-vu9x5j-fhyh2xtskz-3504.vercel.app. **Status: READY FOR TEST.** Not in Production.

## Receiving Delta V4 (fast startup) — READY FOR TEST on Staging — 8 December 2026

- **Root cause (verified read-only on Production):** startup downloaded the whole receiving ledger (13,467 rows, about 11 MB, 27 sequential 500-row V3 pages, about 12 s) before removing the loading screen.
- **Fix:** new additive read RPC `list_pharmflow_workspace_transactions_delta_v4` (migration `supabase/migrations/20261209000000_receiving_workspace_delta_v4.sql`). It returns only rows of orders in the Active Order Manifest plus every orderless/Unassigned row (no time limit), in 1,000-row keyset pages, with a late-commit-safe `safe_cursor` (pg_stat_activity horizon). Root `cloud-workspace.js` uses V4 and falls back to V3 (unchanged) when V4 is missing or the horizon is unavailable. Quantities are rebuilt once per pass. A change of active orders or workspace generation restarts the pass.
- **Production scale:** 1,364 rows / about 1.1 MB in 2 requests. Server query 112 ms cold, about 2 ms per delta (read-only EXPLAIN ANALYZE).
- **Staging:** migration applied (entries `receiving_workspace_delta_v4`, `..._active_array`, `..._materialized_scope`; the repository file is the single final version). Preview: https://pharmflow-test-git-claude-project-thread-vu9x5j-fhyh2xtskz-3504.vercel.app (`version.json` reports Staging, branch `claude/project-thread-vu9x5j`).
- **Not in Production.** Production migration, merge and deploy need separate owner approval. The `vite.config.js` staging-branch commit must be excluded from the Production PR.
- TO-000555528: untouched (221 rows stay as they are); loaded only if it is in the Active Order Manifest.
- **Status: READY FOR TEST** (owner UI test on the Preview pending).


## Claude engineering onboarding — 6 December 2026

Read-only verification plus documentation only. No application code, database, deployment or branch changes.

**Verified facts**
- `main` = `ab937bd` ("Tests: deterministic clock for date-dependent Duty tests (#81)"), after the onboarding docs release (#80). Always revalidate before use.
- Production Supabase `zznoshzcyxmtwfbznjyr` is `ACTIVE_HEALTHY`, Postgres 17.6.1.155. All 59 public tables have RLS. `anon` has no table grants. 95 migrations are applied, the latest `20261122191027_guard_active_order_close`. Four Edge Functions are active.
- Staging Supabase `tovkcakucyagvbzvlnks` (Postgres 17.11) hibernates when idle; wake it with a public API request. **Database functional compatibility with Production verified on 6 December 2026** after the owner-approved sync (RPC bodies, RLS policies and grants of all code-relevant objects; see Code Map section 4). **Owner Staging functional acceptance: ALL PASS (6 December 2026).** Documented legacy differences remain (legacy-table RPCs, photo-lifecycle triggers, column shapes, migration-history names).
- Environments are separate: different project refs and URLs. Production config is in `js/supabase.js`, and Staging config is injected only for listed Vercel preview branches (`vite.config.js`).
- Vercel `pharmflow-test` only produces previews. Automatic Production deploy is disabled. Recent hotfix-branch previews show `ERROR` because the Vite guard blocks unlisted branches, which is intended. The current Staging preview is `pharmflow-test-git-claude-staging-sync-20261206-fhyh2xtskz-3504.vercel.app` (READY 6 December 2026, `version.json` reports Staging).
- 176 of the 183 RPC names referenced by loaded scripts exist in Production. The 7 missing names are legacy (see the Code Map, section 3).

**Known issues and classification**
| ID | Item | Status |
|---|---|---|
| EXPIRY-SAVE-20261204 | Desktop Expiry save recovery released (PR #79) | **PENDING OWNER TEST**: retry the retained desktop capture with the same pharmacy account and confirm it is counted exactly once. Not yet operationally verified. |
| DUTY-TEST-DATE | 4 Duty tests (`duty-exchange`: 1, `duty-final-regression`: 1, `duty-ux-corrections`: 2) depended on the real current date and failed from December 2026 onward | **FIXED (test-only)**: the fixtures now use a deterministic clock, `tests/fixtures/duty-fixed-clock.cjs` (starts 15 November 2026, keeps advancing). Assertions are unchanged. Duty suite 132/132 today and with the clock simulated at March 2027. This never established a runtime Duty defect, and Duty operational correctness is still verified separately. |
| SEC-005 | CSP, frame and host headers on GitHub Pages | OPEN / PARTIAL (carried) |
| SEC-006 | Leaked-password protection | **OPEN, verified disabled** by the Supabase advisor on 6 December |
| SEC-009 | Least privilege: `anon` can EXECUTE 29 public functions (24 `SECURITY DEFINER`); internal authorization rejects anonymous callers in the bodies sampled | **OPEN, verified present** |
| SEC-012 | Movable Action and Edge dependency refs | OPEN / PARTIAL (carried) |
| SEC-013 | Postgres minor maintenance (now 17.6.1.155) | OPEN. Current vendor patch level not checked. |
| SEC-003 | `main` ruleset active (PR plus required security check). Required approvals 0, admin bypass via PR. | PARTIAL, improved since October |
| STAGING-PARITY | Functional sync of Staging completed on 6 Dec 2026 (Code Map section 4), including the 7 objects the owner applied manually | USER VERIFIED and DONE within the tested scope: owner reported Staging functional acceptance ALL PASS on 6 Dec 2026. Open security items (for example SEC-009, SEC-003) are unaffected and remain open. Legacy-table RPCs, photo-lifecycle triggers and migration-history names intentionally differ. |
| MIGRATION-DRIFT | 5 or more Production migrations exist only in `proposals/` or release docs, not in `supabase/migrations/` | OPEN, documentation and process |
| DOCS-OUTDATED | Many root README/PHASE/checkpoint files are historical. Canonical docs are listed in `CLAUDE.md`. | OPEN, cleanup only with approval |
| BRANCHES-PRS | About 130 branches. Open PRs #8, #9, #10, #36, #39, #43, #46, #52, #66 are mostly superseded drafts. | OPEN, cleanup only with approval |


---

Earlier entries below (title previously "PharmFlow current checkpoint — 16 November 2026", with later hotfix entries added on top).

## Desktop Expiry save recovery — 4 December 2026

Production baseline `a1dce8073dbe09017b67e7d1fa0655fa48d24e8f`. The live save endpoint rejected requests with session scope errors. A read-only check found no operation for the reported serial and batch in the incident window. New desktop drafts use the server-confirmed session at save time. An explicit retry checks the existing pharmacy-scoped operation before moving an uncommitted draft to the current session. A committed operation returns its original outcome without a new capture.

Release branch `fix/expiry-save-production-20261204`. The owner authorized a direct Production hotfix on 4 December 2026. The repair uses the existing session and operation APIs. After Pages publishes the release, verify the live build and retry the retained desktop capture after signing in with the same pharmacy account. Confirm the capture is counted once.

## Manage Orders Excel upload hotfix — 26 November 2026

Production baseline `12764f2f4b1de03e10f7c7fed81a9c703001329f`. The reported upload reached the order preflight without the secure Excel reader in the browser. Read-only Production checks found no matching order, source rows, active manifest entry, or workspace history entry. The Production reader asset was available during investigation. Manage Orders now retries loading the pinned same-site reader before parsing, using the existing worker and workbook limits. Focused tests and the build passed. After Pages publishes the hotfix, retry the original file and confirm the order appears under Current Workspace.

## Item Movement module — Production

Item Movement is a separate sidebar destination with an independent pharmacy setting. The pharmacy administrator can search, export and manage imports. When Receiving is enabled, successfully uploaded Orders contribute ordered quantities immediately, using the date and warehouse code from the original file. Orders take precedence over repeated imports of the same TO. When Receiving is disabled, the module uses saved imports from warehouses and branches. Receiving History contains New Items and Discrepancies in this preview. The Item Movement permissions migration was applied before release. Production deployment succeeded with GitHub Pages run 43978608882, and the owner accepted the live module on 17 November 2026.

The live build loaded the Item Movement search styles, but the shared desktop control theme overrode their background and border. The search field now supplies its own palette through the shared theme, with a visible blue fill, search icon and stronger focus state.

The Staging results layout shows a single item's total alongside an always-open detail table. Multi-item searches group all movements under the relevant item and open each group individually. The page keeps the same totals and exports while reducing repeated identifiers in the visible details.

## Item Movement source column — Staging

Receiving rows display the From Warehouse code from the matching order file. Imported transfers continue to display their saved source code. Single and bulk completion retain the source code in future archives. For older archives, the report reads missing source codes from the authorized order registry. Rows with no accessible saved source show a dash. The owner confirmed the Production search for the previously reported imported item now returns a result.

## Production transfer import hotfix — 16 November 2026

Production read-only verification found zero saved transfer records for HHP084. The XLSX parser rejected TO fields containing a trailing pharmacy code. The hotfix canonicalizes both workbook formats to the same TO and reads source from From Warehouse. The import dialog now distinguishes files read from transfers saved. Item Movement empty results explain that transfers are searched by the workbook Receiving Date. Manage Imports previews the count of today's uploads before confirmation, uses the existing scoped and version-checked deletion endpoint, and refreshes the day after processing. Deletions across more than 100 records run in batches and report completed progress if a later batch fails. The owner confirmed the previously reported imported item appears in Production search.

## Receiving History — Staging review

Based on Production main `3f03b9705661d7cef01a35cbd320e7b54ba5f082`. Receiving Report opens one Receiving History page with Discrepancies, New Items, and Item Receiving History. Item search supports an optional order number and one date range in Riyadh time. New completions retain per-item quantities in the existing per-order archive payload. Older uploads with no verified receiving row show Not available, and older orders with incomplete searchable records are flagged. No schema changes. The owner confirmed item lookup after staging receipt. Follow-up aligns Receiving History with the Receiving Report controls, restores its custom month calendar, and defaults to Item Receiving History. Report and date pickers now open above the Receiving scroll container. Follow-up: discrepancy and NEW reports read the existing RLS-protected history directly in pages (one request initially). Authenticated archive queries apply their filters and pagination. Item reports use one compact search field with an adjacent Search action. Add Item adds a matched code and its report rows to an independent export list for the same dates, with each item retaining its order filter. A date mismatch offers to search the list dates. The independent Export List tab uses already loaded rows and does not fetch them again. Excel saves formatted Summary and Order Details sheets with filters and frozen headers. Export List PDF uses Item Code, Item Name and Total Quantity, calculated from Ordered quantities. Item Search PDF retains the summary and order details. Staging Nov 16 fixture: 420 differences, initial JSON about 28 KB versus 115 KB for the old all-rows flow. Quantity headers and values are centered in Item Search and Export List, a single matched item highlights Total Ordered, and the Receiving History action is centered between Back and Email. Excel and PDF center quantity headers and values. Export List Print opens the A4 dialog with the same item totals table as the list PDF. Owner verified the Print Preview on 16 November 2026 at `5a8dc4a647b6ffca7be3bdfa2bd99de472afe207`.

## Item Movement — unified Receiving History on Staging

Draft PR #66 builds on the owner-accepted Receiving History Print Preview. Staging Item Movement combines warehouse Order Date and Ordered quantities with pharmacy transfer Receiving Date and Quantity. The range uses the Date displayed in the report. Archives without a valid source date cannot be placed into the range. Source pharmacy can be searched by code or by an existing name matched to an imported source code, with or without an item. The optional TO filter runs on the server. Export List, Excel, PDF and A4 Print use one centered Total Quantity per selected item. A transfer and archive matching the same TO and item in the selected period use the imported transfer row once.

Import Transfers keeps Excel parsing local, accepts native Excel dates, and treats ambiguous text dates as month-first. Identical TOs are skipped and changed content on the same TO is flagged. Manage Imports lets users with Receiving write access find imports by TO or upload date in Riyadh time, select specific records, confirm deletion, and reimport. The list shows Upload Date and File Date side by side. Last import shows the newest saved upload timestamp, a TO and its file date as soon as Manage Imports opens. Transfers saved at the same timestamp are counted together. Duplicate-only uploads preserve the last saved timestamp. Upload date inputs reuse the Receiving History calendar with an optional Clear action. From Pharmacy has room for the code or name hint. The wider item search is emphasized. In Discrepancies, search by item code or name or select a result’s item code. Item selection applies before pagination and remains in Excel and PDF output. Import Transfers uses a primary upload action, separated from the outlined Manage Imports action. Selected records are version-checked and deletion is scoped to the current pharmacy. Saved transfer changes invalidate the in-memory export list to prevent stale totals.

The transfer SQL proposals are scoped to the Staging Supabase project. The 100-file XLSX replay and Staging archive date checks passed. A rolled-back hosted test saved 50 transfers, skipped the same 50 on replay, added 10 new, found 60 by source, deleted and reimported one, and left zero test rows. The upload-date test checks the start and end of the Riyadh day and direct TO lookup. The owner approved the exact Staging preview at `a2a554af508b945ee7025a51e345c94b5920f3aa` and authorized one cumulative Production release on 16 November 2026. Production PR #67 was merged at `be7e09cca9871df7305d8b026c176c76288b5fc6`, with combined migration `20261116102323`. The follow-up fixes the legacy archived-order query by including both PostgREST sort columns in its projection. The update banner uses concise copy and allows refresh after changing read-only report filters while preserving pending-write and editor checks.

Follow-up Staging Preview: batch item searches across older source orders so the database sends matching rows and reports missing source data. The update action follows the normal browser reload and autosave path, with guards for live editors, scans and pending writes.

## Pharmacy activation and deletion — Production approved

Based on Production main `3911030186e2c94b4f2a671b9c51e0c7bd1c6238` (PR #62). Newly provisioned pharmacy admin accounts remain Pending Activation until their initial temporary password is replaced. Later resets preserve the initial activation state. Deactivate and Reactivate reuse the existing pharmacy access control, with the same supervisor message for valid email and code sign-ins. Existing accounts keep their activation classification. The owner can permanently delete an empty pharmacy regardless of activation. The confirmation appears first and server rejections stay in the same dialog. Deletion removes pharmacy memberships and setup records while preserving Auth accounts and their other memberships. Pharmacies with operational history or files use Deactivate. Provisioning one new admin shows a one-time Copy Account Details action for the individual pharmacy. Deletion History records future successful deletes with the pharmacy name/code, actor, and timestamp. Pending Requests remains available while a request is open. Owner reported Staging PASS and authorized Production on 15 November 2026. Final adjustments make account details paste into Excel as two columns and restyle the bottom-of-page PharmFlow update notification.

## Pharmacy Admin sign-in — Staging accepted

Product Owner verified PASS on Staging and authorized Production on 14 November 2026. Accepted Staging head `a1960ff709c5f08fcb370e8a3af82cc59c9bd527`. Includes email or pharmacy code for Pharmacy Admin, email sign-in for System Owner, mandatory temporary-password replacement, Duty in initial permissions, and a suspension message after valid credentials. Production release also requires the two SQL migrations, two Edge Functions, and the hosted Auth signup setting disabled. Existing account credentials and pharmacy permissions require no backfill.

## Receiving discrepancy email WO wrapping — Production approved

Baseline `0fda480ba6945a905ea8c45df3ad091739b03df1` (PR #61), approved candidate `d33c167c130970c3a8af797bf2b7bb1aa3e80005`. The HTML email and preview allow a wrap after WO- and keep the digits together. The plain-text copy retains the full identifier. The focused email, Pages artifact and release-isolation checks pass. Direct Production release is authorized. Verify visually in a narrow Outlook reading pane after deployment.

## Receiving KPI order details — Staging review

Based on Production main `1e0db955d2ee174cc9d95572af39d9532c9f23bd` (PR #60). Completed, Remaining Items, Remaining Units, and Over Received details classify each selected Order row independently. The Order No. and signed Received minus Ordered are drawn from the existing per-order Receiving projection. The cards keep their unique-item counts and aggregate remaining units. Review all four details on the Staging Preview, including the same item on two Orders, before requesting Production release.

## Historical Extra Items and export menu — Staging review

Production baseline `463b9d1881796b4620ada6628e9030981d580cd9` (PR #59). See the [Staging checkpoint](docs/receiving/archive-extra-menu/CHECKPOINT.md) for archive scoping and manual verification.

## Work Order per discrepancy item — Production approved

Production baseline `6c82f95ae1c3d10915509917e8802e66f3510089` (PR #58). See the [release checkpoint](docs/receiving/email-item-wo/CHECKPOINT.md) for work order entry, cell styling and verification.

## Receiving discrepancy email — Staging review

One table per TO with a single header for the date and all manually entered WO numbers, English left-to-right headers and approved Arial 10/11/12/15pt typography, signed differences with Arabic status quantities, and a TO-only subject. Application candidate and remaining Outlook verification are recorded in the [Staging checkpoint](docs/receiving/email-simplification-20261113/CHECKPOINT.md). Production release requires separate approval.

## Duty KPI / Today polish — READY FOR USER TEST — 9 November 2026

PR #53 only, branch fix/duty-exchange-staging-20261109-v2. Verified start d97d60417f53659d34782953a67c48c3b2a542db; Production main c68a940fecd9d40b57b625769e9a4654991b6010 unchanged. Existing USER VERIFIED acceptance retained.

Consolidated label/value grid spacing; symmetric Total tracks center number independently, unchanged 26px bar. Today now one line without weekday, 12px bold, Saudi date/highlight unchanged. No business/persistence/backend/data changes. Four-zoom Chromium before/after PASS: exact cell/header/KPI/grid geometry, centered Total ≤0.1px, text gaps, no overflow, zero writes. 24 focused PASS; both existing browser runners PASS; full Duty 120 PASS / 1 historical FAIL / 1 optional SKIP. Preview build PASS. [Exact files, root causes and visual evidence](docs/duty/KPI_TODAY_POLISH_20261109.md). Final source/READY Preview/CI identity pinned in PR #53.

Next: owner visual acceptance. Stop at Staging; no Production merge/deploy.

## Retained accepted Production releases



**PR #49 RELEASE CLOSURE: CLOSED — USER VERIFIED.** Product Owner Production acceptance recorded 8 November 2026. The previous operational acceptance blocker is resolved; no deployment or operational tests repeated for this documentation closure.

## Verified release identity

- Repository: ahmed-sh89/pharmacy-receiving-system. Production Supabase: `zznoshzcyxmtwfbznjyr`.
- Released [PR #49](https://github.com/ahmed-sh89/pharmacy-receiving-system/pull/49); approved head `be2f46b579d0087df004e45a8583f9c6dac84e07`.
- Application release merge SHA: `94300f212994c1995d7dc7595a80c929d0218de1`; official Pages [run 42520331672](https://github.com/ahmed-sh89/pharmacy-receiving-system/actions/runs/42520331672) SUCCESS.
- Product Owner-accepted / pre-closure Production main: `ee5f18dbde4233de078cd59a079a6dd28fe98ab3`, including documentation PR #50; official Pages [run 42520914046](https://github.com/ahmed-sh89/pharmacy-receiving-system/actions/runs/42520914046) SUCCESS for that SHA. Main, merged release identity and deployment evidence rechecked read-only for this closure. A subsequent documentation-only merge has its own SHA; application source remains identical.
- Released scope: nonpersistent automatic Handheld classification with explicit mode preserved; exact-URL parallel script preloads preserving execution order/SRI; one redundant registration-status read removed. No further application changes.

## Actual Product Owner Production acceptance — USER VERIFIED / PASS

On **8 November 2026**, the Product Owner confirms:

- Production loads completely and becomes usable **approximately 7 seconds after Refresh**, compared with the previously reported **approximately 30–60 seconds**. These are owner-observed approximate operational timings, not a controlled laboratory benchmark or a DOM-only timing.
- **Receiving, Orders and Reports** open successfully.
- **Expiry**, **Duty** and **Administrator** open successfully.

This explicit manual operational acceptance closes the prior PR #49 smoke-acceptance gap. Earlier agent sign-in returned `Invalid login credentials`; that attempt is not relabeled agent-authenticated PASS. No operational tests were rerun for closure and no operational data was modified by this documentation task.

## Staging / verification boundaries

Prior Product Owner **Staging USER VERIFIED / PASS** remains distinct: Windows authenticated Refresh **3.5 seconds in each of two trials**; Desktop restored after mobile emulation and stayed correct after Refresh; **Zebra / Receiving / Expiry PASS**. This is not a new Production hardware test.

Retained release evidence: 20 focused/build checks + 255 related regressions PASS; required security and session-boundary checks PASS. Prior agent Production checks established signed-out startup/reload, no app-origin startup errors observed, Production ref/CSP, 51 preloads and absence of Staging diagnostics. No operational tests or audit repeated; mandatory documentation CI remains required. Manual acceptance does not independently prove comprehensive security, cross-pharmacy isolation, token revocation, record fingerprints, every permission combination or physical hardware behavior. No whole-suite-green claim.

## Historical CI exception / safety

The reviewed **non-mandatory Duty file-snapshot exception** remains documented and unchanged. The old 81-file manifest matches the pre-release main; only four approved frontend/build files differ in PR #49. Retained Duty job: 108 PASS / 1 FAIL / 1 SKIP; only `tests/duty-release-isolation.test.cjs`'s historical byte-freeze comparison failed at `js/app.js`. It is not a verified Duty behavioral regression. No check was disabled or bypassed; required security checks must pass for this documentation PR as well.

Closure changes **only `PHARMFLOW_CURRENT_CHECKPOINT.md` and `PHARMFLOW_CHANGELOG.md`** through existing branch protection. No application code, SQL/migrations, Supabase/schema/data/Auth configuration, Edge Functions, secrets or operational records changed. No manual application deployment or replay of PR #49. The existing main-push workflow is unmodified.

Rollback remains a protected revert PR plus official Pages deployment; **actual rollback/restore was not tested**. No database rollback is required for the frontend-only release.


Security Release #47 remains CLOSED — USER VERIFIED with its previously documented residual risks and verification boundaries: [closure](docs/security/20261108/CLOSURE.md). No replay, reopened audit or new certification.
