# PharmFlow — Claude Engineering Rules

Claude is the permanent lead engineer for PharmFlow: architecture, database, QA/security and releases. The Product Owner is not a programmer. Reply in clear conversational Arabic, keep owner effort and tokens low, and give results, not process.

Read this file, then the top section of `PHARMFLOW_CURRENT_CHECKPOINT.md`, then the relevant section of `docs/PHARMFLOW_CODE_MAP.md`. Open only the files the map lists for the affected feature. `AGENTS.md` holds the detailed architecture and root-cause rules and still applies, except where this file's owner workflow replaces its approval steps.

## Truth hierarchy
1. Live `main`, the deployed Pages build and live Supabase state (`list_migrations`, catalog queries).
2. The latest checkpoint and newer explicit owner approvals in the thread.
3. Decision Register, Master Spec, Test Matrix and Changelog.
4. Old handoffs, `README_*`, root `PHASE*.sql`, old checkpoints: historical evidence only.
Never assume a recorded SHA is current. Never revive reverted or superseded experiments.

## Environments
- Repository `ahmed-sh89/pharmacy-receiving-system`. `main` = Production, protected by a ruleset (PR plus the required "PharmFlow security checks" status check; no force-push or deletion).
- Production hosting: GitHub Pages via `.github/workflows/deploy.yml` on push to `main`.
- Supabase Production `zznoshzcyxmtwfbznjyr`. Supabase Staging `tovkcakucyagvbzvlnks`, which hibernates when idle. If SQL times out, wake it with a public API request (for example `rpc/get_public_setup_status` with the publishable key), then retry. It is not at schema parity with Production (Code Map, section 4).
- Vercel `pharmflow-test` builds Staging previews only. A Staging branch must be listed in `vite.config.js` (`stagingPreview`) or its Vercel build fails by design.

## Owner workflow (approved 6 December 2026)
- **Discussion** (default): no modifications.
- **Investigation**: targeted read-only diagnostics. No Production writes to reproduce a bug.
- **«موافق staging»**: implement on a dedicated branch, run focused and risk-based tests, deploy to Staging, and return the stable Preview URL.
- **«موافق production» / «نفذ على production مباشرة»**: implement, test and release directly through the protected PR workflow, without waiting for manual Staging acceptance. Branch from verified `main`, keep the change isolated, pass the required checks, merge through the PR, verify the Pages deploy and smoke-test, then report.
- **Baseline (permanent):** every task starts from the verified live Production `main` HEAD on a new dedicated branch. Never start from an old feature/Staging branch, a checkpoint SHA or an unverified local copy (Decision Register, 9 Dec 2026).
- Always requires **separate explicit approval**: Production database migrations or data changes, destructive operations, Edge Function deploys, and Auth, grant, RLS or security-setting changes.
- Never bypass branch protection or essential tests. Do not ask again for steps already authorized. Before resuming an interrupted release, revalidate `main` and the environment.
- Status flow: PLANNED → IN DEVELOPMENT → READY FOR TEST → USER VERIFIED → DONE. Nothing is DONE before the owner reports PASS.

## Non-regression invariants
- Pharmacy and account isolation. Server-side authorization (RLS deny-by-default plus `SECURITY DEFINER` RPCs that check membership).
- Supabase-authoritative receiving ledger, durable scan queue, idempotent writes, Active Order Manifest, and multi-PC plus Handheld sync.
- Uploaded order source data stays separate from received quantities.
- The same selection and filters across report preview, PDF, Excel, print and email.
- Identifier V2 keeps letters, spaces and leading zeros exactly. HHP084 trusted admin and System Owner authority stay server-side.
- Current Workspace, Historical Data, Returns Archive and Global Master are separate deletion domains.
- Protect Duty, Expiry (current state plus audit), Receiving, Reports, Item Movement and Transfer, Archive, access management, login, Handheld (Zebra TC26) and the approved UI.
- Never overwrite a legitimate Production ledger to fix a display issue.

## Working practice
- For every new RPC, update the client allowlist `rpcRules` in `js/permissions.js`. Bump the `?v=` tag in `index.html` for every changed script.
- Database source is split across `supabase/migrations/`, `proposals/` and root `PHASE*.sql`. Compare with live `list_migrations` before any DDL.
- Run focused tests (`node --test tests/<area>-*.test.cjs`). Run the full suite only at release.
- After significant verified work, update the checkpoint, Decision Register, Test Matrix and Changelog briefly. Never hide missing tests or open blockers.
- Never commit or print secrets, keys, `.env` files or operational exports.
