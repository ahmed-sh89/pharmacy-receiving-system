# PharmFlow Code Map

Index for targeted investigations. Read the section for the affected feature, then open only the listed owners. Verified against `main` at `13a07197a1e112cefa654d450334a8c6bac3561f` and the Production database on 6 December 2026 (Riyadh). Line counts are approximate and only indicate size.

Legend: **[V]** verified in this onboarding from source or live read-only queries. **[C]** carried from earlier documentation, not rechecked.

## 1. Runtime entry and loading [V]

- `index.html` is the only runtime entry. It loads classic scripts in a fixed order that share globals (`AppState`, `AuthState`, `authRpc`, ...). There are no ES module imports except `js/expiry-top-motion.js`.
- Loaded from the repository root: **`ui.js`** (about 10,300 lines) and **`cloud-workspace.js`** (about 2,900 lines).
- **Not loaded, do not edit by mistake:** root `app.js`, root `auth.js`, `js/ui.js`, `js/cloud-workspace.js`, `js/firebase.js` (empty), and the nested `pharmacy-receiving-system-main/` copy. Root `PHASE*.sql`, `README_*.txt` and old checkpoint files are historical.
- Workers, loaded with `new Worker`: `js/excel-parser-worker.js` (supplier and order XLSX), `js/item-transfer-worker.js` with `js/item-transfer-parser.js`, and `js/global-items-export-worker.js`.
- Vendored parser: `js/vendor/sheetjs-0.20.3/xlsx.full.min.js` (SEC-001). jsPDF and qrcodejs load from cdnjs with SRI hashes.
- Cache busting uses a `?v=` tag per script in `index.html`. Bump the tag of every script you change.
- `js/supabase.js` holds the Production project URL. Staging previews swap configuration at build time in `vite.config.js` (see section 5).

## 2. Feature ownership

| Area | Canonical owners | Main RPCs and tables | Tests (`tests/`) |
|---|---|---|---|
| Startup, routing, shell | `js/app.js`, `js/router.js` (routes `expiry`, `item-movement`, `settings` plus the main views), `js/app-version.js` (update banner), `js/config.js` | `get_my_app_context` | `consolidated-startup`, `startup-*` |
| Local state, durable queues | `js/state.js` (`AppState`, local persistence), root `cloud-workspace.js` (manifest/generation reconcile, durable transaction upload queue, ledger delta), `js/pharmflow-next.js`, `js/data-layer.js` (thin facade) | `get_pharmflow_workspace_generation`, `list_pharmflow_cloud_transactions_delta_v3`, `append_pharmflow_receiving_action_v4`, `append_pharmflow_cloud_transaction_v2`, `save_pharmflow_cloud_workspace_guarded` | `active-orders-*`, `receiving-*`, `close-order-safety` |
| Orders and upload | `js/orders.js`, `js/excel.js`, `js/excel-security.js` | `register_pharmflow_order_upload`, `save_pharmflow_order_source_items_v2`, `get_pharmflow_order_source_items_v2`, `list_pharmflow_orders`, `delete_pharmflow_order_complete` | `manage-orders-*`, `order-*` |
| Active Order Manifest | root `cloud-workspace.js`, `js/receiving.js`, `js/receiving-recovery.js`, `js/receiving-release.js` | `get_pharmflow_active_order_manifest_v3`, `..._meta_v1`, `save_pharmflow_active_order_manifest_v4`, `close_pharmflow_active_order_v1` (guarded since PR #77), `discard_pharmflow_active_order` | `active-order-close-guard`, `active-orders-authority` |
| Receiving and scanning | `js/receiving.js`, `js/scanner.js`, root `ui.js` (Receiving UI, part of the Handheld UI), `js/session.js` (projections, finalization) | `append_pharmflow_receiving_action_v4`, `revise_pharmflow_receiving_order_v1`, `cancel_pharmflow_extra_receipt_v1`, `correct_pharmflow_extra_receipts_v1`, `patch_pharmflow_item_priorities_v2`, `finalize_pharmflow_receiving_workspace_v1`, `atomic_reset_pharmflow_current_workspace_v4` | `receiving-*`, `extra-items-*` |
| Needs Review / unknown GTIN | `js/needs-review.js`, root `ui.js` | `create_pharmflow_needs_review_v6`, `list_pharmflow_needs_review_v4`, `request_pharmflow_needs_review_resolution_v5`, `set_pharmflow_needs_review_qty_v3`, bucket `pharmflow-needs-review` (private) | `needs-review-*` |
| Global GTIN / Identifier V2 | `js/master-gtin.js`, `js/identifier-service.js` (HHP084 trusted admin rule), `js/settings-workspace.js`, `js/global-items-export*.js` (Owner Export V2) | `search_pharmflow_global_items_v3`, `resolve_pharmflow_identifier_v2`, `add_/correct_/remove_pharmflow_global_identifier_v2`, `..._pharmacy_identifier_v2`, `create_pharmflow_global_item_v2`, `get_pharmflow_master_cache_page_v2`, `owner_export_global_items_page_v2`; tables `pharmflow_global_items_v2`, `pharmflow_global_item_identifiers_v2` | `global-*`, `export-v2*`, `identifier-*` |
| Reports, Excel, PDF, email | `js/reports.js` (preview, Excel, PDF and print share one selection), `js/orders.js` (discrepancy email, WO wrapping), `js/excel.js` | `get_pharmflow_receiving_groups_v1`, `list_pharmflow_finalized_archives` | `reports-*`, `receiving-email-*` |
| Receiving History, Item Movement, Item Transfer | `js/receiving-history.js`, `js/item-transfer-staging.js` (despite the name, it is the live transfer import), `js/item-transfer-worker.js`, `js/settings-workspace.js` (module toggle) | `search_pharmflow_item_movement_v1`, `search_pharmflow_transfer_history_v2`, `import_pharmflow_transfer_history_v1`, `list_/delete_pharmflow_transfer_imports_*`, `get_pharmflow_movement_source_batch_v1`, `list_pharmflow_movement_archives_v1`, `list_pharmflow_new_item_history_v1` | `receiving-history-*`, `item-movement-*`, `item-transfer-*` |
| Archive and Returns Archive | `js/session.js`, `js/app.js`, `js/reports.js` | `save_pharmflow_finalized_archive`, `list_pharmflow_finalized_archives`, `delete_all_pharmflow_historical_data_v2`, `verify_pharmflow_historical_state_v2` | `historical-*` |
| Expiry | `js/expiry.js`, `js/expiry-desktop-v2.js`, `js/expiry-operation.js`, `js/expiry-evidence.js`, `js/expiry-active-session.js`, `js/expiry-capture-store.js` (IndexedDB drafts), `js/expiry-inventory-*.js` | `reserve_pharmflow_expiry_capture_v1`, `save_pharmflow_expiry_capture_v3`, `save_pharmflow_expiry_desktop_capture_v1`, `list_pharmflow_expiry_capture_receipts_v1`, `query_/mutate_/summary_pharmflow_expiry_inventory_v1`, `resolve_pharmflow_expiry_review_v2`; Edge `pharmflow-expiry-photo-cleanup` with the scheduled GitHub workflow | `expiry-*` (about 90 files) |
| Receiving → Expiry quick add | `js/receiving-expiry-quick.js`, `css/receiving-expiry-quick.css`; hooks in root `ui.js` `refreshLastScan`, reuses `pfhDatePicker` (`js/receiving-history.js`) and the Expiry `pfSelect` look, Handheld ack rule in `css/receiving-surface.css`, `js/receiving.js` `receiveParsedBarcode`, `js/handheld-runtime.js` `hhWorkerIsEditing` | `get_/save_pharmflow_expiry_alert_setting_v1`, table `pharmflow_expiry_alert_settings_v1`; writes via `save_pharmflow_expiry_desktop_capture_v1` / `save_pharmflow_expiry_session_capture_v2` | `receiving-expiry-quick` |
| Duty | `js/duty.js`, `js/duty-model.js`, `js/duty-schedule.js`, `js/duty-controls.js`, `js/duty-reports.js` | `get_pharmflow_duty_foundation_v1`, `get_pharmflow_duty_schedule_v1`, `save_pharmflow_duty_schedule_v2`, `manage_pharmflow_duty_directory_v2`, `save_pharmflow_duty_employee_v3`, `apply_pharmflow_duty_preset_v1`; tables `pharmflow_duty_*` | `duty-*` (about 35 files) |
| Handheld | `js/handheld-runtime.js` (hardware input, focus, readiness), `js/scanner.js`, root `ui.js`, `js/auth-viewport.js` | `list_pharmflow_handheld_receiving_history_v1` | `handheld-*` |
| Auth, sessions, permissions | `js/auth.js` (email or pharmacy-code sign-in, temporary password, `identityEpoch`), `js/permissions.js` (client RPC→permission map `rpcRules`, which only supplements the server), `js/header-account-*.js` | `get_my_pharmflow_permissions_v1`, `owner_set_pharmflow_permissions_v3`, `get_my_pharmacy_access_status_v1`, `owner_provision_pharmacy_v3`, `owner_delete_empty_pharmacy_v1`, `pharmflow_has_live_session_v1` (SEC-007 gate); Edge `pharmflow-code-sign-in`, `pharmflow-password-admin`, `pharmflow-password-admin-settings-rc` | `auth-*`, `security-*`, `pharmacy-*` |

## 3. Supabase (Production `zznoshzcyxmtwfbznjyr`) [V 6 Dec 2026]

- Postgres 17.6 (`17.6.1.155`), status `ACTIVE_HEALTHY`, region ap-south-1.
- `public` schema: 59 tables, **all with RLS enabled**. There are 27 policies, and none is `USING (true)`. 47 tables have RLS and no policy. That means direct client access is denied and access goes only through `SECURITY DEFINER` RPCs. This deny-by-default design is intentional.
- 281 public functions. Every `SECURITY DEFINER` function pins `search_path`. Server authorization lives in `pharmflow_auth_private.require_receiving_compat(...)` and related helpers.
- `anon` holds no table grants. It can EXECUTE **29 public functions** (24 of them `SECURITY DEFINER`), for example `append_pharmflow_cloud_transaction`, `finalize_pharmflow_order`, `clear_pharmflow_cloud_workspace`, `save_pharmflow_cloud_workspace`, `list_pharmflow_orders` and `save_pharmacy_needs_review`. The bodies sampled call the server authorization helper, which rejects a missing `auth.uid()`. This is SEC-009 (least privilege), not a confirmed exposure.
- Edge Functions: `pharmflow-code-sign-in` v3 (verify_jwt false, by design for sign-in), `pharmflow-password-admin` v11, `pharmflow-password-admin-settings-rc` v7, `pharmflow-expiry-photo-cleanup` v8 (verify_jwt false, authorizes internally). The source is in `supabase/functions/`.
- Storage: one private bucket, `pharmflow-needs-review`. One `pg_cron` job.
- Advisors report leaked-password protection disabled (SEC-006), the anon/authenticated `SECURITY DEFINER` executable warning (SEC-009), and RLS without policy at INFO level (expected).
- RPC compatibility: of 183 RPC names referenced by loaded scripts, 176 exist in Production. The 7 missing names are legacy. Five appear only in the `js/permissions.js` allowlist: `open_/close_/correct_/list_pharmflow_expiry_session_v1` and `get_pharmflow_expiry_capture_operation_v1`. Two are destructive legacy actions that fail closed if invoked: `delete_pharmacy_master_gtin` (`js/orders.js`) and `delete_all_pharmacy_expiry_captures` (`js/expiry.js`).

### Migration source drift [V]

Production lists 95 applied migrations. `supabase/migrations/` holds 56 files. Several Production migrations live only in `proposals/staging/` or in release documents, not in `supabase/migrations/`: `item_movement_module`, `batch_legacy_movement_items`, `receiving_history_transfers_release`, `sec007_production_trusted_session_gate_20261028` and `owner_export_global_items_v2_before_statement`. Older history is in root `PHASE*.sql`. Before any database work, compare against `list_migrations` on the live project. Never trust the folder alone.

### Receiving ledger read (Delta V4, Staging only since 8 Dec 2026)
- RPC `list_pharmflow_workspace_transactions_delta_v4(p_pharmacy_id, p_after_created_at, p_after_transaction_id, p_limit, p_pass_horizon)` → jsonb `{rows, has_more, next_cursor, safe_cursor, pass_horizon, active_orders, manifest_revision, workspace_generation}`. Source `supabase/migrations/20261209000000_receiving_workspace_delta_v4.sql`.
- Client: root `cloud-workspace.js` → `pullCloudWorkspaceTransactions` → `pullReceivingLedgerDeltaV4` (fallback V3 loop). State `receivingCursorMode`, `receivingCursorKey`, `receivingDeltaV4Unavailable`. Tests `tests/receiving-delta-v4-*.test.cjs`.

## 4. Staging (`tovkcakucyagvbzvlnks`) [V 6 Dec 2026, after functional sync]

- Hibernates when idle. Wake it with a public API request (for example `rpc/get_public_setup_status` with the publishable key), then retry SQL. Postgres 17.11.
- Separate from Production: different project ref and URL. Staging configuration is injected only for Vercel preview branches listed in `vite.config.js`.
- Security posture: all public tables have RLS, every `SECURITY DEFINER` function pins `search_path`, `anon` has no table grants. `anon` can EXECUTE 14 `SECURITY DEFINER` functions, a strict subset of Production's 24 (Staging was not widened).
- **Functional sync applied on 6 December 2026 (owner approval «موافق على تحديث بيئة Staging فقط»).** Staging-only migrations `staging_sync_20261206_*`; definitions copied from the Production catalog; no Production data copied; no Staging data changed. Rollback source: `staging_sync_backup.objects_20261206` (schema revoked from all API roles).
  - Expiry capture cancellation: 3 nullable columns plus `operations_status_check` (adds `CANCELLED`) and `operations_cancellation_check` on `pharmflow_expiry_private.operations` (202 rows compatible).
  - Added RPCs (authenticated only): `cancel_pharmflow_expiry_capture_v1`, `correct_pharmacy_expiry_current_state_v1`, `list_pharmflow_handheld_receiving_history_v1`, `remove_pharmflow_settings_identifier_v1`, `create_pharmflow_global_item_and_learn_v1`, `learn_pharmflow_identifier_v2`, `update_my_pharmacy_name`.
  - Added RLS policies: `pharmacies_select`, `members_select`, `profiles_self_select`, `profiles_self_update`, `pf_receiving_workspace_history_select`, `pf_receiving_history_items_select`.
  - 32 older RPC bodies replaced with Production's; verified by whitespace-insensitive hash. `learn_pharmflow_identifier_v2` and `list_pharmflow_handheld_receiving_history_v1` differ from Production only in SQL comments.
  - Edge Functions: `code-sign-in`, `password-admin` and `password-admin-settings-rc` sources are identical to Production; `pharmflow-expiry-photo-cleanup` was redeployed with Production's source (Staging v2). Secrets unchanged. The test-only `pharmflow-sec004-isolated-acceptance-20261028` remains (no cleanup authorized).
- **Remaining 7 objects applied manually by the owner on 6 December 2026** with `proposals/staging/staging-sync-20261206-remaining.sql` at commit `250062b` (SQL Editor; the Supabase MCP destructive-statement confirmation never reached the owner). Active Order close guard (`close_pharmflow_active_order_v1`, new `clear_pharmflow_active_order_manifest_v2`), `remove_pharmflow_global_identifier_v2`, `remove_pharmflow_pharmacy_identifier_v2`, and Production return types for `count_pharmflow_needs_review_v2`, `deactivate_pharmacy_expiry_worker`, `save_pharmacy_expiry_worker`. The same script removed an excess `service_role` grant from the 7 RPCs added earlier.
- **Verified after the sync:** body plus ACL hash of the 12 changed RPCs equals Production's; all 46 synced RPCs grant only `authenticated` (four have stricter Staging ACLs than Production, kept); anon calls are refused (`42501`); 0 public tables without RLS; 27 policies. Authenticated end-to-end flows were not exercised (no Staging test login used).
- **Intentionally not synced:** `delete_unused_pharmflow_global_item_v1`, the Global Master import RPCs, `bootstrap_system_owner`, `create_pharmacy_member_invite`, `delete_pharmacy_expiry_capture` (they need the 16 legacy Production tables absent from Staging); photo-lifecycle triggers and private functions; trigger and column-shape differences (`pharmacy_members`, `photo_cleanup_jobs`, `system_owners`, `management_request`). Migration history names still differ from Production.
- Preview: `https://pharmflow-test-git-claude-staging-sync-20261206-fhyh2xtskz-3504.vercel.app` (`version.json` reports `environment: staging`, `supabaseRef: tovkcakucyagvbzvlnks`). Its branch only adds itself to `stagingPreview` and is never merged.

## 5. Deployment [V]

- **Production = GitHub Pages**, workflow `.github/workflows/deploy.yml` on push to `main`. It builds with Vite, then `scripts/build-pages-artifact.cjs` publishes an allowlisted artifact (SEC-010). The last deploy was `13a0719` on 4 December 2026, successful.
- `main` ruleset "PharmFlow Production Main Protection" (active) requires a PR and the "PharmFlow security checks" status check (strict), and blocks deletion and force-push. **Required approvals: 0.** The repository-admin role can bypass through a PR.
- PR checks on `main`: "PharmFlow security checks" (required), "Session security boundaries", "Duty readiness checks" (not required). Other workflows are bound to historical branches.
- **Vercel `pharmflow-test`** (team `fhyh2xtskz-3504`) is used only for Staging previews. Automatic Production deploys are off (`vercel.json`). `vite.config.js` fails any Vercel build whose branch is not listed in its hardcoded staging-preview list, so hotfix branches show `ERROR` deployments on purpose. The last READY preview was 16 November 2026 (`feature/item-movement-module-staging`). **A new Staging branch must be added to that list in `vite.config.js` to get a working Preview.** The default domains `pharmflow-test.vercel.app` and `pharmflow-test-git-main-...` still exist (SEC-002: check the target before sharing).

## 6. Tests [V]

- `npm test` runs `node --test tests/*.test.cjs` (about 210 files). Browser runners (`*.browser.cjs`) use Playwright. Database tests use `@electric-sql/pglite` or `pg`.
- Run focused files: `node --test tests/<area>-*.test.cjs`. A full run is reserved for releases.
- Duty UI fixtures that depend on the calendar month use `tests/fixtures/duty-fixed-clock.cjs` (deterministic clock from 15 November 2026). Use it for any new test that relies on today's month.
- `tests/duty-release-isolation.test.cjs` pins git blob hashes of protected files, including `PHARMFLOW_CURRENT_CHECKPOINT.md` and `PHARMFLOW_CHANGELOG.md`, through per-release JSON manifests in `docs/`. Any release that edits a pinned file must add or update its manifest (for example `docs/claude-onboarding-docs-release.json`).

## 7. Cross-module regression hotspots

- Root `ui.js` mixes Receiving, Handheld and Needs Review UI, so any change there needs Receiving and Handheld checks.
- `identityEpoch` (auth) is read by 11 modules. Changing session or identity handling affects Duty, Expiry, Movement, export and the cloud queue.
- `js/permissions.js` `rpcRules` must list every new RPC, or the client blocks it.
- Report selection must stay identical across preview, Excel, PDF, print and email (`js/reports.js`, `js/orders.js`).
- Expiry drafts (IndexedDB) and their retry are tied to session scope. See the 4 December hotfix.
