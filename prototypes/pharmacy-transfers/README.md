# PharmFlow · Pharmacy Transfers — interactive prototype

Status: **READY FOR PRODUCT OWNER PROTOTYPE REVIEW** — not Production ready, not User Verified, not Done.

An isolated, high-fidelity prototype of inter-pharmacy transfers: single-item stock search, smart cart,
independent requests per supplier, line-level approval with reasons, multiple IIM shipments per request,
per-shipment receipt, notifications, history and a supervisor dashboard. All data is fictional.

## Isolation
- Lives only on branch `prototype/pharmacy-transfers`; never merged into `main`.
- Own entry point (`prototypes/pharmacy-transfers/index.html`). It loads none of PharmFlow's auth, sync, Supabase or operational scripts.
- No network: CSP `connect-src 'none'` plus `public/js/net-guard.js`, which blocks and records any cross-origin call.
- Local persistence only, under the `pharmflow.prototype.pharmacyTransfers.` localStorage namespace. Reset removes only those keys.
- The only shared-file change is `vite.config.js` **on this branch**: when Vercel builds the Preview of this branch (or `PHARMFLOW_PROTOTYPE=pharmacy-transfers` is set), the build publishes this folder alone and fails if any backend URL or key appears in the output. Every other build is unchanged.

## Structure (`public/js`)
`core` (ids, reasons, audit, notifications, guards) · `inventory` (snapshot, availability rule, soft reservations, search) ·
`cart` · `approval` · `shipments` (IIM shipments, closure, receipts, discrepancies) · `supervisor` · `selectors` (statuses, KPIs, history) ·
`data-source` (replaceable mock adapter) · `seed` (fictional region built through the real operations) · `store` (atomic local persistence) ·
`ui-kit` + `app` (presentation). Business logic is free of DOM and storage, ready for a future server-side port.

## Run and test locally
```
PHARMFLOW_PROTOTYPE=pharmacy-transfers npx vite build && PHARMFLOW_PROTOTYPE=pharmacy-transfers npx vite preview --port 4317
node --test prototypes/pharmacy-transfers/tests/domain.test.cjs
node prototypes/pharmacy-transfers/tests/e2e.cjs http://localhost:4317/
```

## Demo walkthrough
1. Pharmacy 084 → Find Stock → search `0010234`. Add 3 from 100, 2 from 200, 5 from 112. Search `Brufen` and `Concor`, add from 200. Submit.
2. Switch account (top right) → Pharmacy 200 → Incoming Requests → open the request: Full / partial / Reject with reasons → Submit response.
3. In the same request enter an IIM number such as `2-0012584`, choose quantities, Confirm shipment. Repeat with another number for the rest.
4. Switch to Pharmacy 084 → bell or Outgoing Requests → confirm receipt per shipment (partial receipts allowed).
5. Switch to Supervisor → Overview KPIs, Transfers filters, open a request to comment, flag or request reconsideration. Data Management simulates a snapshot refresh.
6. The reset icon (top right, type RESET) restores the fictional seed.

## Removing the prototype
1. Delete the branch: `git push origin --delete prototype/pharmacy-transfers`.
2. Delete its Vercel Preview deployment(s) in the `pharmflow-test` project (Deployments → filter by branch → Delete). No alias, domain or setting was changed.
3. In any browser used for the demo, use the in-app Reset, or clear site data for the Preview URL.
Nothing exists in `main`, Production, Staging, Supabase or GitHub Pages, so nothing else needs to be undone.
