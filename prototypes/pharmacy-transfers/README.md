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
`supervisor` (admin actions, policy) · `bulk` · `selectors` (statuses, KPIs, history) · `data-source` (replaceable adapter) · `seed` · `store`.
Presentation: `ui-kit` · `app-core` · `views-pharmacy` · `views-workspace` · `views-supervisor` · `exports` · `app`.

## Run and test locally
```
PHARMFLOW_PROTOTYPE=pharmacy-transfers npx vite build && PHARMFLOW_PROTOTYPE=pharmacy-transfers npx vite preview --port 4317
node --test prototypes/pharmacy-transfers/tests/domain.test.cjs
node prototypes/pharmacy-transfers/tests/e2e.cjs http://localhost:4317/ [screenshotDir]
```

## Screens and links
Top switch: **Pharmacy** (blue) / **Supervisor** (navy). Direct links: `<preview>/#supervisor`, `<preview>/#pharmacy-100`. Works on phones (☰ menu, card tables, cart sheet). A welcome hint appears on first open (ⓘ to reopen).

## Demo walkthrough
1. **Pharmacy 100** → Find Stock → search `1078456` (Panadol Extend). Add quantities up to Suggested Qty; the Mini Cart updates on the right. Search `Brufen` and add from another pharmacy.
2. Review Cart → edit quantities → Submit to one pharmacy, or Submit All Requests.
3. Switch account (top right) to the supplying pharmacy → bell or Incoming Transfers → open the request → adjust Transfer Qty, choose a reason for any difference, enter a TO Number (e.g. `TO-000570001`) → Confirm Transfer. Deferred quantities get another TO later. Mark as Picked Up is optional.
4. Switch back to Pharmacy 100 → Outgoing Transfers → Confirm Transfer Received → receive all, or partially and document the difference.
5. **Supervisor** → Overview (click KPIs or the donut), Transfers (expand a row → «إجراء إداري»), Pharmacies, Bulk Transfer (table editor or Excel import), Data Management (simulated updates and Transfer Policy).
6. The reset icon (top right) restores the fictional seed.

## Removing the prototype
1. Delete the branch: `git push origin --delete prototype/pharmacy-transfers`.
2. Delete its Vercel Preview deployment(s) in the `pharmflow-test` project (Deployments → filter by branch → Delete). No alias, domain or setting was changed.
3. In any browser used for the demo, use the in-app Reset, or clear site data for the Preview URL.
Nothing exists in `main`, Production, Staging, Supabase or GitHub Pages, so nothing else needs to be undone.
