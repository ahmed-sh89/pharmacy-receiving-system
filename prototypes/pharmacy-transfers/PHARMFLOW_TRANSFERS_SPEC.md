# PharmFlow — Pharmacy Transfers Prototype V2 · Specification and Delivery Record

Status: **READY FOR PRODUCT OWNER PROTOTYPE V2 REVIEW** · Not User Verified · Not Production Ready · Not Done.
Branch: `prototype/pharmacy-transfers` (never merged into `main`). V1 recovery point: commit `4ee14d4`. Preview: https://pharmflow-test-git-prototype-pharmacy-transfers-fhyh2xtskz-3504.vercel.app
This document belongs to the prototype only. It does not change PharmFlow checkpoints, the Decision Register, the Test Matrix or the Changelog.

## 1. Scope and isolation
- Self-contained entry point. No Supabase, auth, RLS, RPC, Edge Function, migration, ERP, Google Sheets or OneDrive connection. No real accounts or company data. No paid services.
- CSP `connect-src 'none'` + `net-guard.js` (blocks and records cross-origin fetch, XHR, WebSocket, EventSource and beacon).
- Browser persistence under `pharmflow.prototype.pharmacyTransfers.` (`state.v5`, versioned; older prototype keys removed on load).
- Build guard (`vite.config.js`, this branch only) publishes only this folder for the branch Preview and fails on backend hosts or keys.

## 2. Terminology and language
- Layout, navigation, titles, headers, KPIs, buttons, statuses, item names and codes: **English, LTR**.
- Notifications, success and error messages, validation, reasons, admin actions, admin states, supervisor instructions and confirmations: **Arabic**, RTL only inside the Arabic text; codes, TO numbers and figures stay LTR (`<bdi dir="ltr">`).
- "Stock" is used everywhere (the Arabic word رصيد is not used).
- Screens: Find Stock · Transfer Cart · Incoming Transfers · Outgoing Transfers · Transfer History. Supervisor: Overview · Transfers · Pharmacies · Bulk Transfer · Data Management.
- Statuses: Pending Transfer · Awaiting Delivery · Completed · Rejected (+ Cancelled). Receiving: Not Transferred · Awaiting Delivery · Partially Received · Received.

## 3. Design system
- KPI cards in the Expiry style: 5px side accent; accent, value and icon in one semantic colour; tinted icon tile; hover and active states; count-up on change; clickable filters.
- Semantic colours: navy identity · blue navigation/info · green add/approve/success · red delete/reject/error · amber pending/warning · purple transfer/transport · teal receiving.
- Green plus (Add, Add Row) and red trash (remove line, group, bulk row) everywhere.
- Target 1366×768 at 75–100%: compact tables, centred numeric columns, no clipped navigation, progressive disclosure (expandable rows, drawers, inline forms), 150–250 ms transitions, `prefers-reduced-motion` honoured.

## 3a. Supervisor / Pharmacy split, direct links and mobile (owner request, 7 Dec 2026)
- A prominent two-sided switch at the top: **Pharmacy (blue, الصيدليات)** and **Supervisor (navy, المشرف)**, plus a coloured screen bar under the header ("Pharmacy Screen · 100 — Pharmacy A" / "Supervisor Screen") with an Arabic description. The supervisor side uses navy accents in the navigation.
- Inside the Pharmacy screen the account menu lists only pharmacies. Direct links: `#supervisor`, `#pharmacy` or `#pharmacy-300` open that screen straight away.
- First-run welcome hint (Arabic) explains the prototype and offers "Pharmacy Screen" or "Supervisor Screen"; it can be reopened from the ⓘ button.
- Phones (≤760px, checked at 390×844): navigation becomes a ☰ slide-in menu, tables become labelled cards, request details open full-screen, the Mini Cart becomes a bottom cart bar (count + units, safe-area aware) that opens a bottom sheet, KPIs show two per row, filters stack. No horizontal overflow on any of the 10 screens. The 1366×768 desktop layout is unchanged.

## 3b. Arabic-first labels, transfer journey and Outgoing layout (owner feedback, 7 Dec 2026)
- Arabic is now the primary label for navigation, page titles, KPIs, table headers, status chips and main buttons; a small English name stays beneath for reference. The layout stays LTR; codes, TR/TO/BT numbers, item codes and digits stay LTR. No language switcher.
- Every screen has a one-line Arabic hint (`K.HINT`) explaining what to do there.
- Journey stepper on each transfer (Incoming, Outgoing, details drawer): الطلب ← الموافقة (أو مرفوض / ملغي) ← التحويل برقم TO ← الاستلام, with the current step highlighted. Derived only from existing selectors (no new state).
- Outgoing: clear gaps between pharmacy groups, a coloured group header with the pharmacy code badge, separated transfer rows, no double teal stripe, fixed and aligned columns across groups, the Status and Receiving columns merged into the journey, and a two-line «تأكيد الاستلام» button that is never clipped.
- Welcome modal is shorter, in Arabic, and shows the 4-step journey.
- Checked with no clipping or overflow at 1280×720, 1366×768, 1422×800 and 1600×900 (≈ 100%, 90%, 80% zoom), and on mobile 390×844.

## 3c. V3 — final supervisor link (owner-approved change set, 7 Dec 2026)
1. "Transfer Cart" is now «قائمة الطلب» everywhere (mobile bar «قائمة الطلب (n)», submit «إرسال الطلبات»).
2. Flow shown in 3 steps, طلب ← تحويل ← استلام. The supplier reviews, reduces or rejects and enters the TO in one screen. Rejection is a side status «مرفوض: السبب» (`K.journey`, `K.sideStatus`).
3. «ابدأ تجربة جديدة» (with confirmation) clears requests, TOs, notifications and bulk batches, and restores the original Stock (`PFT.createEmptyState`, `store.freshTrial`). The «الآن» banner (`guideBar`) states the next step and switches to the right screen: requester → supplier → receipt → supervisor.
4. Pharmacies are 3-digit codes «صيدلية 001…010» (internal ids P001/A001). No names, no real company codes. Schema bumped to v6, so old browser data is discarded.
5. Simple receiving (`PFT.receiveShipment`): «استلمت كل الكمية», or «استلمت كمية مختلفة» (actual quantity plus an optional note). Either way the TO closes as received; the actual received quantity counts. A shortage shows as «استلام أقل بـ n», and the supervisor is notified. There is no dispute workflow (legacy `receiveTransfer` and `resolveDiscrepancy` stay in the domain but are not used by the UI).
6. Benefit measurement (`outcomes.js`, simulated sales):
   - Sold since receipt is compared with received, classified at 14 and 30 days as مُباع بالكامل, مُباع جزئياً or لم يتحرك (before 14 days: قيد القياس).
   - The supervisor screen «أثر التحويلات» shows idle transfers, utilization per pharmacy (sold ÷ received) and a repeated-shortage report.
   - At request time a coverage warning appears when the order-list quantity exceeds the requester's need for the cover days (warning only, never blocks).
   - The real version needs periodic sales data, and the result is approximate.
7. Direction header «من صيدلية ← إلى صيدلية» (`K.route`) on transfer headers only: Incoming and Outgoing, the drawer, history, the supervisor register, overview, bulk review and notifications. There is no arrow on item rows. It turns vertical on narrow mobile.

Handoff pack (Arabic) in `docs/`: 01 one-page guide, 02 technology-independent spec V3, 03 proposed data tables (SharePoint Lists / Excel), 04 how to reuse the ideas in the current dashboard (minimal and stronger paths, plus a ready AI prompt).

## 3d. V3.1 — supervisor directives and adjustable availability rule (owner approval, 8 Dec 2026)
1. **«توجيه من المشرف»** (`directives.js`, `state.directives`, schema v7): a separate high-priority record that acts on the transfer itself.
   - Four actions only, each with a note and an optional due date: نفذ التحويل (EXECUTE), حوّل كمية معينة (QTY), أعد فتح الطلب (REOPEN), ألغِ الطلب (CANCEL).
   - Effects: EXECUTE/QTY approve the open gap as revisions awaiting a TO once the supplier has decided (stock-checked); before a decision, QTY pre-fills the decision workspace. REOPEN uncancels, or resets an undecided-without-TO request to «طلب» (old decision kept in line history), or reopens closed/non-transferred quantity after a TO. CANCEL only before any TO (reason «بقرار من المشرف», not selectable by pharmacies).
   - Status derived, never typed: جديد ← تم الاطلاع (`ackDirective`) ← تم التنفيذ (TO after the directive and nothing remaining). A newer directive supersedes an open one.
   - Pharmacy: persistent red banner until «تم الاطلاع», «بأمر المشرف» badge, directive transfers listed first in Incoming, sidebar «توجيهات المشرف» with counter. Supervisor: four buttons in the transfer drawer and register detail row, status per directive, the same follow-up list. High-priority red notification. Every directive and acknowledgement is audited with the supervisor's name and time. Reset and fresh trial clear directives. The «الآن» banner offers the directive path after submission.
2. **«معادلة المتاح»** (new supervisor screen; the policy card moved out of Data Management). Levels 1 and 2 only, no free-form formulas:
   - Parameters: coverage days, sales period 60/90/180 days, minimum kept units, optional coverage days per category (fictional categories added to products).
   - Templates: بحسب المبيعات (default, unchanged numbers), بحسب الاستهلاك, رصيد راكد فقط. 90/180-day sales and consumption are deterministic simulations derived from the 60-day data.
   - Per-item breakdown for a chosen pharmacy (stock, usage, daily average, coverage, kept, committed, available now → new) and a manual per-item override (`setOverride`, audited, removable). Policy history keeps before/after of all parameters.
   - The UI and docs state clearly that the current formula is an illustrative assumption, not the supervisor's real rule. Questions for the supervisor are in `docs/05_أسئلة_للمشرف_عن_معادلة_المتاح.md`.

## 3e. V3.2 — cumulative quantities, latest status, reservation, undo before TO (owner approval, 8 Dec 2026)
1. **Cumulative quantities:** every shipment has its own new TO; per-item Requested · Transferred · Received · Remaining (requested − received − in transit). The drawer header shows «مطلوب 20 · استُلم 10 + 3 = 13 · متبقي 7» (`K.totalsLine`). A directive quantity can never exceed the remaining (requested − shipped).
2. **Status from the latest state** (`requestRow.label`, KPIs keep the 5 exclusive statuses): «بانتظار تحويل الكمية الإضافية» after a directive reopens a shipped request; «مكتمل» when received = requested; «مكتمل جزئيًا» when nothing is pending but a remainder exists. An old rejection reason on a reopened line stays in history only, marked «أُعيد بتوجيه من المشرف». Notification titles come from current totals (`PFT.progressTitle`): «اكتمل الطلب (4 من 4)», «تم استلام 1 من 3، المتبقي 2».
3. **Reopen:** only a supervisor directive reopens; the request returns automatically as incoming work for the sending pharmacy, for the remainder only, fulfilled by a new TO. The requester cannot reopen (it creates a new request).
4. **Before a TO:** the sending pharmacy can «تراجع عن القبول» (`undoAcceptance`: back to awaiting response, quantities editable, reservation renewed) or «إلغاء الطلب» (`supplierCancel`, mandatory reason from `SUPPLIER_CANCEL_REASONS`, requester told it can create a new request). After a TO: refused (`HAS_TO`). The requester keeps «إلغاء طلبي» while unanswered.
5. **«إجراء إداري» removed completely** (domain ops, UI, seed, notifications, tests). The supervisor directive is the single intervention. Seed TR-000122 shows the cumulative case (Fevadol deferred, second TO for 3, received, the last 3 closed).
6. **Reservation, first come first served:** an unanswered request reserves its quantity from the sender's availability (`commitments`), so others see «متاح الآن» reduced and «محجوز n لطلبات أسبق». Released on rejection/reduction, cancellation or TO; expires after `policy.reservationHours` (default 24, 1–168, editable in «معادلة المتاح») via `expireReservations`, which runs before every action and every minute, notifying both pharmacies. A directive on an unanswered request renews its reservation (priority change). Bulk requests never expire. Coordination only; real stock lives in the ERP.
7. Schema v9 (v10 in 3f). Owner-only questions file (`docs/05_…`) stays outside the supervisor pack; the pack is `docs/PharmFlow_Transfers_V3.2_Pack.zip`.

## 3f. V3.3 — clean start and plain supervisor wording (owner request, 8 Dec 2026)
1. **No seeded supervisor requests** (schema v10): first entry shows no red banner and no requests in «طلبات المشرف». The banner appears normally when the supervisor sends one during the demo.
2. **Wording:** the UI says «طلب من المشرف» / «طلبات المشرف» (sidebar, badge, drawer section), never «توجيه». Actions: «تنفيذ التحويل», «تحويل كمية محددة», «إعادة فتح الطلب», «إلغاء الطلب».
3. **No note/justification field.** A request is the action plus optional timing: «بدون موعد», «اليوم», «قبل تاريخ» (date picker; none for cancel). Text = `PFT.directiveText(d, today)`, e.g. «من المشرف: تنفيذ التحويل اليوم», «من المشرف: تحويل 3 وحدات قبل نهاية 12 ديسمبر». Used in the banner, drawer, lists, notification title and audit. Internal code names (`directive*`) are unchanged.

## 4. Pharmacy workflow
**Find Stock.** The search field is the dominant element (code, barcode or name). Compact KPIs: Your Stock, Your Sales, Available Pharmacies. Table: Pharmacy · Stock · Sales (period) · Suggested Qty · Requested Qty · Add. Movement, reserved, badges, bars and Action Required cards were removed. Missing sales shows a warning and no recommendation; Add is disabled when Suggested is 0.

**Mini Cart.** ~25% of the screen on the right, collapsible; pharmacy code + name, items and quantities, summary, quick remove, Review Cart. Same state as the Transfer Cart.

**Transfer Cart.** KPIs Pharmacies · Unique Items · Total Units. One collapsible group per pharmacy with a side accent; columns Item Code · Item Name · Requested Qty (direct input showing the maximum) · Remove. Actions: Continue Searching, Submit All Requests, Submit to one pharmacy, Clear Cart (confirmation). Each supplier/destination pair becomes exactly one request; submission is idempotent per draft.

**Incoming Transfers.** KPIs (Action Required, Pending Transfer, Completed, Rejected, All) and a table (Request + date, Requesting Pharmacy, Items, Requested Units, Status, Open) with action-required rows first.
**Approve & Transfer workspace** (one step): Item Code · Name · Stock · Requested · Transfer Qty (defaults to requested) · Difference · Reason. Approve All and Reject All. Zero difference green, negative red. A difference needs either "سيتم التحويل لاحقاً" (deferred, still approved) or one of الكمية غير كافية / الصنف غير متوفر / الصنف مطلوب للصيدلية / قرب انتهاء الصلاحية / الصنف تالف / سبب آخر ("سبب آخر" requires text; extra notes optional). A TO Number is required only when units are transferred; full rejection needs no TO. Rejected, deferred, closed and per-TO quantities are stored separately; several TOs per request (split shipments) are supported; over-transfer is refused.
**Completion.** The supplier's task is Completed once every accepted unit has a TO and anything remaining is closed with a reason. Receiving is tracked separately.
**Driver tracking (optional, per TO).** Waiting for Driver → Mark as Picked Up (time + operator, Arabic notification). It never blocks completion or receiving, never adds to counters, and shows "Pickup not recorded" instead of claiming no pickup happened.

**Outgoing Transfers.** KPIs (To Receive, Pending Transfer, Awaiting Delivery, Completed, Rejected), grouped by supplying pharmacy; Requested, Transferred, Rejected with Arabic reasons, copyable TO references, receiving state; View Details and Confirm Transfer Received. Receiving workspace per TO: Code · Name · Transferred · Received · Difference; Receive All Items; partial confirmation; discrepancy documentation.

**Transfer History.** Clickable KPIs, one unified search (item code or name, pharmacy, request, TO), From/To dates, All/Incoming/Outgoing, status filter, expandable rows, TO copy; By Transfer and By Item modes; Excel, PDF and Print use the same filtered rows.

**Notifications.** Header bell with unread count, All/Unread, Mark all read, coloured icons, Arabic relative time, navigation to the request. Toasts with a side accent, max 4. Field-level Arabic errors. Sidebar counters for actionable work only (Cart, Incoming, Outgoing). Optional sound (off by default).

## 5. TO Number rule (provisional)
`TO-` followed by digits only, no fixed length, stored as an exact string (leading zeros kept), uppercased, unique across all transfers, copyable, never auto-generated. Typing a TO is the employee's confirmation of the ERP transaction, not ERP verification.

## 6. Quantity rules
- **Suggested Qty is a strict maximum** for pharmacy requests and is cumulative with the cart (15 in cart, limit 20 → only 5 more). Validated during typing, on add, on edit, before submit and after policy or data changes (cart lines over the new limit block submission with an Arabic message).
- Per line: approved = decided + supervisor/review additions; remaining = approved − transferred − closed; rejected = requested − approved + closed; in transit = transferred − received − documented differences.
- Supplier confirmation and instructions can never exceed **effective stock** (Stock − other commitments).
- Commitments = open remaining of other requests + pending bulk lines + TOs registered after the current Stock snapshot. A new snapshot already reflects those TOs, so there is no double deduction.

## 7. Transfer Policy formula
`Avg Daily = Sales ÷ actual period days` · `Retained = max(Min Units, ⌈Avg Daily × Coverage Days⌉)` · `Effective = Stock − commitments` · `Suggested = max(0, Effective − Retained)`.
V3.1: this is the default template «بحسب المبيعات» and an illustrative assumption; templates, sales period, per-category coverage and manual overrides are in section 3d. Defaults: Coverage 30 days, Min Units 2 (ranges 0–180 and 0–500). "Rounded up" is applied to the product Avg Daily × Coverage Days (assumption). Missing sales → warning, no recommendation. Live preview per item, explicit confirmation, history preserved, carts revalidated.

## 8. Supervisor
- **Overview:** 6 KPIs (Total Requests, Pending Transfer, Awaiting Delivery, Completed, Rejected, Active Pharmacies), status donut (clickable), Pharmacy Overview (pending supplier actions, outstanding receiving, sent, received, fulfillment), Recent Transfers, one period selector. The horizontal bar chart was removed.
- **Transfers register:** Date (with waiting time), Request, From, To, Requested Qty, Transferred Qty, Status, Receiving; expandable details with lines, reasons, TO references; filters (search, pharmacy, dates, period, status, focus); sort by newest or waiting time; Excel/PDF/Print.
- **«إجراء إداري»** (one contextual button): إضافة ملاحظة · طلب توضيح · إعادة مراجعة الطلب · توجيه بالتحويل · تسجيل ملاحظة رقابية. States: قيد المراجعة · بانتظار الرد · تم الإجراء. An instruction shows Stock, Sales, original requested quantity, rejection reason and Suggested; exceeding Suggested needs a reason, exceeding effective stock is refused. The supplier answers with a TO (instruction becomes تم الإجراء automatically) or a documented reason. Review answers can raise quantities (kept with history) or keep the decision. Audit notes are internal (no notification, hidden from pharmacies).
- The supervisor cannot register a TO, confirm a transfer or delete history (enforced in the domain layer, not only the UI).
- **Pharmacies:** Pharmacy · Requests Sent · Requests Received · Pending · Fulfillment Rate. Fulfillment Rate = transferred ÷ originally requested units over finalized supplier decisions, or N/A. Detail view: KPIs, donut, Stock & Sales search, rejected items and reasons, recent activity, admin actions.

## 9. Bulk Transfer
- One-to-one, many-to-one, one-to-many and many-to-many, multiple items per pair. Table editor (green Add Row, red Delete) with Source Stock and Suggested, "Fill destination → Apply to all rows".
- Excel import (`.xlsx/.xls/.csv`, ≤2 MB, columns Item Code · From Pharmacy · To Pharmacy · Qty · Over Reason) and a downloadable fictional template.
- Full validation in Arabic per row: unknown item or pharmacy, region, same source and destination, positive whole quantities, duplicates, cumulative allocation of the same source units against effective stock, over-Suggested requires a reason. **No silent partial submission:** any error blocks the whole batch.
- Review step, then one request per source/destination pair under a `BT-00001` parent; idempotent per draft. Child requests behave like ordinary requests (supplier confirms with TO; requester cannot cancel).
- Batch detail: KPIs, operational completion (finalized supplier decisions) separate from fulfillment (transferred ÷ requested units), pairs with TOs and receiving, outstanding actions, Excel/PDF/Print.

## 10. Data Management
Separate Stock Data and Sales Data cards (last update, snapshot/period, records, missing, freshness). Simulated Upload Stock, Upload Sales, Upload Combined File and Sync Now, plus "Simulate a failed update" and "Age snapshot (demo)". Update History. A failure keeps the last successful snapshot. Updates never change transfer records. The data adapter (`PFT.dataAdapter.produce`) is replaceable for a future Excel / Google Sheets / OneDrive read-only source.

## 11. Permissions (demo)
| Action | Requesting pharmacy | Supplying pharmacy | Supervisor |
|---|---|---|---|
| Cart, submit, cancel before response | ✓ (not bulk) | – | – |
| Approve/transfer, TO, close remaining, pickup | – | ✓ | ✗ |
| Receive, document discrepancy | ✓ | – | ✗ |
| Admin actions, bulk, data updates, policy | – | – | ✓ (own region) |
| Answer clarification / review / instruction | – | ✓ | – |

## 12. Mock assumptions and limitations
- Single fictional region (R-C), 10 pharmacies, 12 products, 60-day sales period; P900 has no Mounjaro sales (missing-sales demo).
- Accounts are switched from the header; there is no real sign-in. Multi-tab sync uses the browser `storage` event only.
- Excel import reads the first sheet only. PDF uses the browser print dialog ("Save as PDF").
- Times use the browser clock; the seed is generated relative to first load.
- Not implemented (out of prototype scope): server persistence, real authorization, ERP verification of TO numbers, email delivery, Handheld layout, multi-region supervisors.

## 13. Test results (7 December 2026)
- `node --test prototypes/pharmacy-transfers/tests/domain.test.cjs` → **26/26 pass** (V3.2 removes the three admin-action tests and adds 13e reservation, 13f cumulative quantities/status/notices, 13g undo and cancel before TO; V3.1 adds 13c supervisor directives and 13d availability rule; V3 adds simple receiving with shortage mark and benefit measurement; seed coherence, search, policy formula, missing sales, strict cumulative Suggested, idempotent per-supplier submit, policy revalidation, TO rule, combined approval, split TOs, closure, optional pickup, receiving and discrepancy, admin actions and permissions, instruction decline, review and internal audit, bulk validation and creation, fulfillment rate, data updates without double deduction, history/export selector, atomic store and namespaced reset, isolation scan).
- `node prototypes/pharmacy-transfers/tests/e2e.cjs <url>` → **34/34 pass** (V3.2: points 22–23 now cover the directive instead of the admin action; point 34 cumulative totals, reservation, undo/cancel before TO; V3.1: point 33 directive path inside the guided trial plus the availability rule; points 30–31 now cover 14 screens; V3: point 17 simple receiving, point 32 guided fresh trial end to end): points 1–30 at 1366×768 (point 18 also asserts no clipped Outgoing buttons/chips, Arabic labels and the journey stepper) plus point 31 on mobile 390×844 (welcome hint, ☰ menu, switch, card tables, full-screen details, cart sheet, no overflow on 10 screens). Desktop flow (one consolidated flow across pharmacy, supplier and supervisor accounts; no horizontal overflow on all 10 screens; all requests same-origin; no blocked requests; no console errors).
- Main PharmFlow build (`npx vite build`) unchanged; `tests/security-source-hardening.test.cjs` and `tests/startup-staging-build.test.cjs` pass.

## 14. Next action
Product Owner reviews the V2 Preview and reports PASS or change requests. Production design (database tables, RLS, RPCs, ERP verification) starts only after explicit owner approval.
