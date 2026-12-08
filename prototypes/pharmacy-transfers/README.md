# PharmFlow · Pharmacy Transfers — interactive prototype V2

Status: **READY FOR PRODUCT OWNER PROTOTYPE V2 REVIEW** · Not User Verified · Not Production Ready · Not Done.

An isolated, high-fidelity prototype of inter-pharmacy transfers with fictional data (Pharmacies 100–950, Pharmacy A–J, one Supervisor).
Full requirements, rules and test results: [`PHARMFLOW_TRANSFERS_SPEC.md`](PHARMFLOW_TRANSFERS_SPEC.md). V1 recovery point: commit `4ee14d4`.

## Isolation
- Lives only on branch `prototype/pharmacy-transfers`; never merged into `main`.
- Own entry point (`index.html`). It loads none of PharmFlow's auth, sync, Supabase or operational scripts.
- No network: CSP `connect-src 'none'` plus `public/js/net-guard.js`, which blocks and records any cross-origin call.
- Local persistence only, under the `pharmflow.prototype.pharmacyTransfers.` localStorage namespace (schema `state.v5`; older prototype schemas are discarded). Reset removes only those keys.
- Excel uses the repository's vetted SheetJS 0.20.3 copy under `public/vendor/`, loaded lazily from the same origin.
- The only shared-file change is `vite.config.js` **on this branch**: when Vercel builds this branch (or `PHARMFLOW_PROTOTYPE=pharmacy-transfers` is set) the build publishes this folder alone and fails if any backend URL or key appears in the output. Every other build is unchanged.

## Structure (`public/js`)
Domain (no DOM, no storage): `core` · `inventory` (Stock/Sales, policy, commitments) · `cart` · `transfer` (approval + TO, receiving) ·
`supervisor` (availability rule, overrides) · `bulk` · `selectors` (statuses, KPIs, history) · `outcomes` (benefit) · `directives` (V3.1 supervisor directives) · `data-source` (replaceable adapter) · `seed` · `store`.
Presentation: `ui-kit` · `app-core` · `views-pharmacy` · `views-workspace` · `views-supervisor` · `exports` · `app`.

## Run and test locally
```
PHARMFLOW_PROTOTYPE=pharmacy-transfers npx vite build && PHARMFLOW_PROTOTYPE=pharmacy-transfers npx vite preview --port 4317
node --test prototypes/pharmacy-transfers/tests/domain.test.cjs
node prototypes/pharmacy-transfers/tests/e2e.cjs http://localhost:4317/ [screenshotDir]
```

## Screens and links
Top switch: **Pharmacy** (blue) / **Supervisor** (navy). Direct links: `<preview>/#supervisor`, `<preview>/#pharmacy-001`. Works on phones (☰ menu, card tables, order-list sheet). A welcome hint appears on first open (ⓘ to reopen). The supervisor handoff pack (Arabic) is in `docs/`.

## Demo walkthrough (V3)
1. Press **«ابدأ تجربة جديدة»** (top bar; ☰ menu on phones). All requests are cleared and Stock goes back to the original.
2. Follow the yellow **«الآن»** banner:
   - صيدلية 001 searches `1078456`, adds a quantity and opens «قائمة الطلب» → «إرسال الطلبات».
   - The banner switches to the supplying pharmacy, which reviews, reduces or rejects (with a reason) and enters a TO (e.g. `TO-000570001`).
   - Back at صيدلية 001: «استلمت كل الكمية» or «استلمت كمية مختلفة».
   - Finally the supervisor sees the completed journey.
3. **Supervisor**: Overview, Transfers («استلام أقل بـ n» marks, «طلب من المشرف», cumulative totals line), Pharmacies, **طلبات المشرف** (جديد ← تم الاطلاع ← تم التنفيذ), **أثر التحويلات** (simulated sold-after-receipt, idle transfers, utilization, repeated shortages), Bulk Transfer, **معادلة المتاح** (templates, parameters, per-item breakdown, manual override; illustrative assumption), Data Management.
   - The seeded demo has no supervisor requests, so there is no red banner on first entry; it appears when a request is sent during the demo.
4. The reset icon restores the full fictional demo data set (17 requests).

## Removing the prototype
1. Delete the branch: `git push origin --delete prototype/pharmacy-transfers`.
2. Delete its Vercel Preview deployment(s) in the `pharmflow-test` project (Deployments → filter by branch → Delete). No alias, domain or setting was changed.
3. In any browser used for the demo, use the in-app Reset, or clear site data for the Preview URL.
Nothing exists in `main`, Production, Staging, Supabase or GitHub Pages, so nothing else needs to be undone.
