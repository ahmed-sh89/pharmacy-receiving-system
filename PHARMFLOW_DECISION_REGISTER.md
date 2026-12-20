# Decision Register — B10 Clean17

1. Supabase remains authoritative.
2. Startup authority has exactly one in-flight owner; concurrent callers reuse it.
3. Background polling must not race initial authority hydration.
4. Local persistence heartbeat is not evidence of a cloud data change.
5. Compatibility cloud snapshot writes require a changed workspace signature.
6. Immediate transaction writes and Active Order structural writes remain unchanged.


## 2026-12-09 — Permanent development baseline (owner rule)

1. Production `main` is the authoritative starting point for every new task: read and verify the live `main` HEAD (and the Pages `/version.json`) first, then create a dedicated branch from that exact commit.
2. Implement only the approved scope. Test in the separate Staging environment (its own Supabase, data, credentials and Vercel Preview configuration) unless the owner explicitly approves direct Production.
3. Release only through a protected-branch PR with the required checks and approval; never push to `main`. Record the resulting Production commit and deployed version.
4. Never start from an outdated feature branch, stale Staging branch, old checkpoint SHA or unverified local copy. Production and Staging data are never copied or mixed.
5. When no feature is under development, Staging runs the same approved application code as Production plus only its Staging configuration.

## 2026-12-09 — Order Cycle Identity, counters and startup (owner approved «موافق staging»)

1. **Order Cycle Identity (approved business rule):** an order that leaves the Active Order Manifest and is uploaded again with the same number is a new, independent cycle. It starts from zero and never inherits earlier-cycle receipts. Earlier receipts are never deleted; they stay in the ledger tied to their cycle (`order_cycle_id`, or server time against the cycle window).
2. The server owns cycle boundaries (manifest trigger, server clock); the browser is never a competing source of truth.
3. Extra Items and Receiving Activity are operational counters: archived orderless receipts and earlier-cycle receipts are excluded; history stays in History/Archive/Reports. Neither shows a value before the archive for the current pharmacy is loaded.
4. Startup renders once after authority; passive refreshers never repeat reads already loaded for the pharmacy.
5. (Owner review, 01:46 UTC) Every entry into the Active Order Manifest opens a new cycle, atomically with that manifest write; revise keeps the cycle. Old-cycle balances can never be used by correct/cancel/allocate (server guard). Backfill uses server evidence only (owner approved 02:42 UTC): browser `importedAt` and manifest `updated_at` are never cycle evidence; already-active orders start at the migration's server time, and earlier receipts go to LEGACY (review unless proven older than a recorded Finalize).
6. Reset keeps its approved behaviour (deletes Current Workspace ledger rows). (Owner approved 02:02 UTC) Every row Reset deletes is preserved in the Reset Receipt Archive (Historical Data domain), detected by a transaction-bound server marker, and removed only by Delete All Historical Data. Ordinary, single-order and historical deletions are never archived.

## 2026-12-08 — Receiving Delta V4 (owner approved «موافق staging»)

1. Startup loads only current-workspace ledger rows: orders in the Active Order Manifest (computed server-side, normalized like `normalizeOrderNumber`) plus every orderless/Unassigned row with no time limit. Closed-order history stays in the table and in Archive/History screens.
2. V4 is a new, separate read RPC. V3 stays unchanged and is the automatic fallback.
3. Resume uses `safe_cursor` = min(pass horizon from in-progress transactions, last keyset). Re-read rows are deduplicated by `transaction_id`. The function fails closed when the horizon cannot be seen.
4. No historical data is deleted, moved or rewritten. TO-000555528 gets no special handling.

## 2026-12-09 — Parallel startup authority (owner approved, Staging)

1. Independent startup reads run in parallel; every dependent gate (session, context, permissions before Receiving reads, manifest before ledger apply) is kept.
2. A prefetched first V4 page is used only for the same scope and cursor, within 15 s, and only when its manifest revision and workspace generation equal the applied ones.
3. A claimed admin assignment that the context does not reflect reloads context and permissions before the UI is available.

## 2026-10-13 — Expiry Scan Round 1 and deferred Inventory filter

Approved Scan presentation replaces five cards with only current authenticated session Items Scanned and Total Quantity in a compact header; underlying definitions are unchanged. Session receipt rows remain individual captures, displaying only their actual persisted serial. No multi-serial inference, quantity-based serial count or schema change.

Approved next Inventory refinement: hierarchical Year → January–December selection supporting multiple months across multiple years. Deferred until Product Owner accepts Scan Round 1. Inventory filters/selection/Resolve/Restore and printed shelf checkbox are unchanged in Round 1.


## 2026-10-13 — Expiry Round 2

Two top-level workspaces; Review outside tabs. Batch-centric session projection retains raw serials. All group mutations disabled until separately approved atomic membership-validated server correction. Inventory Year→months remains deferred.


## 2026-10-14 — Approved Enterprise Expiry refinement

Enterprise tabs with subtle active background/3px underline replace segmented buttons. One toolbar; session metrics hidden in Inventory. Serial input/raw data retained. Session exact six-column order; canonical state grouping/current signed session retained. Group writes disabled pending separate atomic RPC approval.


## 2026-10-14 — Final focused polish / Serial-safe group review

Purple reserved primarily for active Enterprise tab; neutral/blue scan/search/actions. Batch|Serial|Expiry(Month+Year)|Quantity. Group quantity additions must be serial-free distinct audit-linked contributions, never multiplied original Serial. New RPC remains unapproved/unapplied.

## 2026-10-17 — Global Master Group integrity
1. Use exactly six Groups. Store `HomeHealth`; display `Home Health` consistently.
2. Require Group only when creating a genuinely new Global Item. Existing-item linking and Needs Review remain Group-free.
3. Normalize category fallback only when it exactly validates as an approved main Group. Preserve subordinate category fields.
4. Preserve `PFTEST002` and `PFTEST003` unresolved. The Product Owner confirmed National Day Gift Card `9999982` was intentionally deleted through Settings; it is absent and excluded from classification. Do not restore, reclassify, or investigate its deletion further unless a new material integrity issue appears.
5. Gate B code may be prepared locally. Production SQL and app release each require separate explicit approval.


## 2026-12-06 — Claude engineering ownership and owner workflow

1. Claude is the permanent engineering owner. `CLAUDE.md` is the concise operating file, and `docs/PHARMFLOW_CODE_MAP.md` is the investigation index.
2. Command levels: Discussion (no changes); Investigation (read-only); «موافق staging» (implement, test, deploy to Staging, return the Preview URL); «موافق production» / «نفذ على production مباشرة» (implement, test and release through the protected PR workflow without manual Staging acceptance).
3. Production database changes, destructive operations, Edge Function deploys and security or permission changes always need separate explicit approval.
4. Branch protection and essential tests are never bypassed. Already-authorized steps are not re-requested. Interrupted releases are revalidated before resuming.


## 2026-12-20 — Receiving → Expiry refinements and release

1. Expiry month/year are chosen from the Expiry capture dropdowns (no typed MM/YYYY) on Desktop and Handheld.
2. The custom alert range uses the Receiving History calendar (any date, multi-year) plus a one-step complete calendar year.
3. The Expiry card state always derives from the live Last Scan; a previous item's batch/date/status is never shown, and a late Expiry answer never changes the current item.
4. Handheld CLEAR is a visual reset only: transient indicators (saved acknowledgement, Expiry chip/button) must disappear; saved Receiving data is never touched.
5. Owner approved the vite 8.4.4 / linkedom 0.18.15 update so the required security check passes.

## 2026-12-19 — Receiving → Expiry quick integration

1. The Expiry Alert period is one server-side setting per pharmacy (Desktop and Handheld share it); pharmacy administrators with Expiry write change it. Default 6 months. Preset periods include already expired batches; Custom is an inclusive From/To date range.
2. The alert belongs to the scanned Batch expiry (Last Scan), never to the product alone.
3. Add to Expiry is optional and never part of Receiving: it calls only the existing Expiry capture RPCs, never Receiving writers, and Receiving never waits for it.
4. Each add is a new Expiry operation (additive). A lost response may only be retried with the same operation id and identical payload. Within one Receiving batch, only the quantity not yet added is proposed.
5. Source: GS1 adds keep the exact scan (`scan_format` GS1); manual adds use the item identifier (`scan_format` PLAIN). No new identity model.

