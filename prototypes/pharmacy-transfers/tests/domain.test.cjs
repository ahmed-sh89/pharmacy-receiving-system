/* Pharmacy Transfers PROTOTYPE V2 — business-rule tests (node --test). Fictional data only. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const ROOT = path.join(__dirname, '..');
const JS = path.join(ROOT, 'public', 'js');
['core', 'inventory', 'cart', 'transfer', 'supervisor', 'bulk', 'selectors', 'outcomes', 'directives', 'data-source', 'seed', 'store'].forEach(f => require(path.join(JS, f + '.js')));
const P = globalThis.PFT;

const T0 = Date.parse('2026-12-07T08:00:00.000Z');
function harness() {
  let t = T0;
  const clock = () => new Date((t += 60000)).toISOString();
  const mem = {};
  Object.defineProperties(mem, {
    getItem: { value: k => (Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null) },
    setItem: { value: (k, v) => { mem[k] = String(v); } },
    removeItem: { value: k => { delete mem[k]; } }
  });
  const store = P.createStore({ clock, storage: mem });
  store.load();
  const run = (acc, op, input) => store.run(op, acc, input);
  return { store, mem, run, s: () => store.state, now: () => new Date(t).toISOString() };
}
const C = (s, name) => s.products.find(p => p.name.startsWith(name)).code;
const fails = (fn, code) => assert.throws(fn, e => e instanceof P.DomainError && e.code === code, 'expected ' + code);
const req = (s, id) => s.requests.find(r => r.id === id);
/** A supplier for P001 with a positive Suggested Qty for the code. */
const supplierFor = (s, code, min) => P.stockRows(s, 'P001', code).find(r => r.suggested >= (min || 1));
/** Creates a fresh request P001 -> supplier and returns its id. */
function newRequest(h, name, qty) {
  const s = h.s(), code = C(s, name), r = supplierFor(s, code, qty);
  assert.ok(r, 'fixture supplier for ' + name);
  h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: r.pharmacy.id, code, qty });
  const id = h.run('A001', 'submitCart', { requesterId: 'P001', draftId: h.s().carts.P001.draftId }).requests[0];
  return { id, sup: r.pharmacy.id, supAcc: 'A' + r.pharmacy.code, code };
}

test('01 seed is coherent: statuses, KPIs, bulk batch and next references', () => {
  const { s, now } = harness();
  const rows = P.visibleRequests(s(), 'SUP').map(r => P.requestRow(s(), r));
  assert.deepEqual(P.supervisorKpis(rows), { total: 17, pending: 4, delivery: 2, completed: 8, rejected: 2, cancelled: 1, active: 9 });
  assert.equal(s().bulks[0].id, 'BT-00001');
  assert.equal(s().bulks[0].requestIds.length, 4, 'one request per source/destination pair');
  assert.equal(s().meta.seq.request, 132);
  assert.deepEqual(P.counters(s(), 'A001'), { cart: 0, incoming: 1, outgoing: 2, directives: 0 });
  assert.ok(s().pharmacies.every((p, i) => p.code === String(i + 1).padStart(3, '0') && p.name === 'صيدلية ' + p.code) && s().pharmacies.length === 10, 'pharmacies are صيدلية 001…010');
  assert.ok(!/HHP/.test(JSON.stringify(s())), 'no real company codes');
  assert.ok(s().shipments.every(sh => /^TO-\d+$/.test(sh.to)), 'TO Number references only');
  assert.ok(!JSON.stringify(s()).includes('IIM'), 'no IIM references remain');
  assert.ok(now());
});

test('02 search: exact code, name, barcode; codes are strings', () => {
  const { s } = harness();
  assert.equal(P.searchProducts(s(), '1078456')[0].name, 'Panadol Extend');
  assert.equal(P.searchProducts(s(), 'brufen')[0].code, '1023654');
  assert.equal(P.searchProducts(s(), s().products[5].gtins[0])[0].name, 'Mounjaro 5 mg');
  assert.ok(s().products.every(p => typeof p.code === 'string'));
});

test('03 policy formula: Avg Daily, Retained, Effective, Suggested', () => {
  const { s } = harness();
  const st = s(), code = '1078456', pid = 'P005';
  const c = P.policyCalc(st, pid, code);
  const stock = st.stockData.records[pid][code], sales = st.salesData.records[pid][code];
  const avg = sales / st.salesData.period.days;
  const retained = Math.max(st.policy.minUnits, Math.ceil(avg * st.policy.coverDays));
  assert.equal(c.retained, retained);
  assert.equal(c.effective, Math.max(0, stock - c.committed));
  assert.equal(c.suggested, Math.max(0, c.effective - retained));
  const p2 = P.policyCalc(st, pid, code, { policy: { coverDays: 0, minUnits: 0 } });
  assert.equal(p2.suggested, c.effective, 'zero policy retains nothing');
});

test('04 missing sales: warning, no recommendation, Add refused', () => {
  const h = harness(), s = h.s(), code = C(s, 'Mounjaro');
  const c = P.policyCalc(s, 'P009', code);
  assert.equal(c.missingSales, true); assert.equal(c.suggested, null);
  const row = P.stockRows(s, 'P001', code).find(r => r.pharmacy.id === 'P009');
  assert.equal(row.canAdd, 0);
  fails(() => h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: 'P009', code, qty: 1 }), 'MISSING_SALES');
});

test('05 Suggested Qty is a strict cumulative maximum (add and edit)', () => {
  const h = harness(), s = h.s(), code = C(s, 'Panadol');
  const r = supplierFor(s, code, 3);
  const max = r.suggested;
  h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: r.pharmacy.id, code, qty: max - 1 });
  assert.throws(() => h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: r.pharmacy.id, code, qty: 2 }), e => e.code === 'OVER_SUGGESTED' && e.message.includes('يمكنك إضافة 1 فقط') && e.field === 'qty');
  h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: r.pharmacy.id, code, qty: 1 });
  assert.equal(h.s().carts.P001.lines.length, 1, 'same item + pharmacy never duplicates a line');
  assert.equal(h.s().carts.P001.lines[0].qty, max);
  fails(() => h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: r.pharmacy.id, code, qty: 1 }), 'OVER_SUGGESTED');
  const line = h.s().carts.P001.lines[0];
  fails(() => h.run('A001', 'setCartQty', { requesterId: 'P001', lineId: line.id, qty: max + 1 }), 'OVER_SUGGESTED');
  fails(() => h.run('A001', 'setCartQty', { requesterId: 'P001', lineId: line.id, qty: 0 }), 'INVALID_QTY');
  const zero = P.stockRows(s, 'P001', code).find(x => x.suggested === 0);
  if (zero) fails(() => h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: zero.pharmacy.id, code, qty: 1 }), 'NO_SUGGESTED');
});

test('06 submit: one request per supplier, per-pharmacy submit, idempotent', () => {
  const h = harness(), s = h.s();
  const a = C(s, 'Panadol'), b = C(s, 'Brufen');
  const r1 = supplierFor(s, a, 1), r2 = P.stockRows(s, 'P001', b).find(x => x.suggested >= 1 && x.pharmacy.id !== r1.pharmacy.id);
  h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: r1.pharmacy.id, code: a, qty: 1 });
  h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: r2.pharmacy.id, code: b, qty: 1 });
  const draft = h.s().carts.P001.draftId;
  const one = h.run('A001', 'submitCart', { requesterId: 'P001', draftId: draft, supplierId: r1.pharmacy.id });
  assert.equal(one.requests.length, 1);
  assert.equal(h.s().carts.P001.lines.length, 1, 'other pharmacy stays in cart');
  const again = h.run('A001', 'submitCart', { requesterId: 'P001', draftId: draft, supplierId: r1.pharmacy.id });
  assert.equal(again.duplicate, true);
  const rest = h.run('A001', 'submitCart', { requesterId: 'P001', draftId: h.s().carts.P001.draftId });
  assert.equal(rest.requests.length, 1);
  assert.equal(h.s().notifications.filter(n => n.type === 'NEW_REQUEST' && rest.requests.concat(one.requests).includes(n.requestId)).length, 2);
});

test('07 policy change revalidates carts and blocks over-limit submit', () => {
  const h = harness(), s = h.s(), code = C(s, 'Panadol');
  const r = supplierFor(s, code, 2);
  h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: r.pharmacy.id, code, qty: r.suggested });
  h.run('SUP', 'setPolicy', { coverDays: 30, minUnits: 500 });
  const issues = P.cartIssues(h.s(), 'P001');
  assert.equal(Object.keys(issues).length, 1);
  fails(() => h.run('A001', 'submitCart', { requesterId: 'P001', draftId: h.s().carts.P001.draftId }), 'OVER_SUGGESTED');
  assert.equal(h.s().policyHistory.length, 1);
  fails(() => h.run('A001', 'setPolicy', { coverDays: 1, minUnits: 1 }), 'FORBIDDEN');
  fails(() => h.run('SUP', 'setPolicy', { coverDays: 400, minUnits: 1 }), 'INVALID_POLICY');
});

test('08 TO Number: TO- + digits, no fixed length, uppercase, unique, stored as string', () => {
  const { s } = harness();
  assert.deepEqual(P.validateTo(s(), 'TO-1'), { ok: true, value: 'TO-1' });
  assert.equal(P.validateTo(s(), ' to-000562999 ').value, 'TO-000562999');
  assert.equal(P.validateTo(s(), 'TO-0000000000123').value, 'TO-0000000000123', 'leading zeros kept');
  assert.equal(P.validateTo(s(), 'TO-12A').ok, false);
  assert.equal(P.validateTo(s(), 'IIM-123').ok, false);
  assert.equal(P.validateTo(s(), '').ok, false);
});

test('09 combined approval + transfer: defer, reasons, Other text, TO rules, ceilings', () => {
  const h = harness();
  const { id, supAcc, code } = newRequest(h, 'Panadol', 2);
  const r = req(h.s(), id), lid = r.lines[0].id;
  fails(() => h.run(supAcc, 'confirmTransfer', { requestId: id, to: 'TO-9001', lines: [{ lineId: lid, transferQty: 1 }] }), 'REASON_REQUIRED');
  fails(() => h.run(supAcc, 'confirmTransfer', { requestId: id, to: 'TO-9001', lines: [{ lineId: lid, transferQty: 1, diff: 'OTHER' }] }), 'REASON_TEXT_REQUIRED');
  fails(() => h.run(supAcc, 'confirmTransfer', { requestId: id, to: '', lines: [{ lineId: lid, transferQty: 2 }] }), 'INVALID_TO');
  fails(() => h.run(supAcc, 'confirmTransfer', { requestId: id, to: 'TO-000562401', lines: [{ lineId: lid, transferQty: 2 }] }), 'DUPLICATE_TO');
  fails(() => h.run(supAcc, 'confirmTransfer', { requestId: id, to: 'TO-9001', lines: [{ lineId: lid, transferQty: 3 }] }), 'OVER_REQUESTED');
  fails(() => h.run('A001', 'confirmTransfer', { requestId: id, to: 'TO-9001', lines: [{ lineId: lid, transferQty: 2 }] }), 'FORBIDDEN');
  fails(() => h.run('SUP', 'confirmTransfer', { requestId: id, to: 'TO-9001', lines: [{ lineId: lid, transferQty: 2 }] }), 'FORBIDDEN');
  const res = h.run(supAcc, 'confirmTransfer', { requestId: id, to: 'to-9001', lines: [{ lineId: lid, transferQty: 1, diff: 'DEFER' }] });
  assert.equal(res.kind, 'PARTIAL'); assert.equal(res.shipment.to, 'TO-9001');
  const row = P.requestRow(h.s(), req(h.s(), id));
  assert.equal(row.totals.remaining, 1, 'deferred quantity stays approved and open');
  assert.equal(row.totals.rejected, 0, 'deferred is not rejected');
  assert.equal(row.status, 'Pending Transfer');
  assert.equal(row.supplier, 'Pending Transfer');
  assert.ok(code);
});

test('10 full rejection needs no TO; split shipments; supplier completion is separate from receiving', () => {
  const h = harness();
  const a = newRequest(h, 'Panadol', 1);
  h.run(a.supAcc, 'rejectAll', { requestId: a.id, reason: 'NEEDED_LOCALLY' });
  assert.equal(P.overallStatus(h.s(), req(h.s(), a.id)), 'Rejected');
  assert.equal(h.s().shipments.filter(x => x.requestId === a.id).length, 0);
  const b = newRequest(h, 'Brufen', 3);
  const lid = req(h.s(), b.id).lines[0].id;
  h.run(b.supAcc, 'confirmTransfer', { requestId: b.id, to: 'TO-7001', lines: [{ lineId: lid, transferQty: 1, diff: 'DEFER' }] });
  fails(() => h.run(b.supAcc, 'transferRemaining', { requestId: b.id, to: 'TO-7002', lines: [{ lineId: lid, qty: 3 }] }), 'OVER_TRANSFER');
  h.run(b.supAcc, 'transferRemaining', { requestId: b.id, to: 'TO-7002', lines: [{ lineId: lid, qty: 1 }] });
  h.run(b.supAcc, 'transferRemaining', { requestId: b.id, to: 'TO-7003', lines: [{ lineId: lid, qty: 1 }] });
  const row = P.requestRow(h.s(), req(h.s(), b.id));
  assert.deepEqual(row.tos, ['TO-7001', 'TO-7002', 'TO-7003']);
  assert.equal(row.supplier, 'Completed', 'supplier task completed once every accepted unit has a TO');
  assert.equal(row.status, 'Awaiting Delivery');
  assert.equal(row.receiving, 'Awaiting Delivery');
  assert.equal(row.supplierAction, false);
});

test('11 close remaining with reason; rejected/deferred/closed stay distinct', () => {
  const h = harness();
  const b = newRequest(h, 'Brufen', 3);
  const lid = req(h.s(), b.id).lines[0].id;
  h.run(b.supAcc, 'confirmTransfer', { requestId: b.id, to: 'TO-7101', lines: [{ lineId: lid, transferQty: 1, diff: 'DEFER' }] });
  fails(() => h.run(b.supAcc, 'closeRemaining', { requestId: b.id, reason: '' }), 'REASON_REQUIRED');
  h.run(b.supAcc, 'closeRemaining', { requestId: b.id, reason: 'NEAR_EXPIRY' });
  const t = P.requestTotals(h.s(), req(h.s(), b.id));
  assert.equal(t.remaining, 0); assert.equal(t.closed, 2); assert.equal(t.rejected, 2); assert.equal(t.shipped, 1);
});

test('12 driver pickup is optional: no counters, never blocks receiving', () => {
  const h = harness();
  const b = newRequest(h, 'Panadol', 2);
  const lid = req(h.s(), b.id).lines[0].id;
  h.run(b.supAcc, 'confirmTransfer', { requestId: b.id, to: 'TO-7201', lines: [{ lineId: lid, transferQty: 2 }] });
  const sh = h.s().shipments.find(x => x.to === 'TO-7201');
  const before = P.counters(h.s(), b.supAcc);
  assert.equal(P.driverStatus(sh), 'Waiting for Driver');
  h.run('A001', 'receiveTransfer', { shipmentId: sh.id, lines: [{ lineId: lid, qty: 2 }] });
  assert.equal(P.driverStatus(h.s().shipments.find(x => x.id === sh.id)), 'Pickup not recorded', 'never claims a pickup did not happen');
  assert.deepEqual(P.counters(h.s(), b.supAcc), before);
  const c = newRequest(h, 'Brufen', 1);
  h.run(c.supAcc, 'confirmTransfer', { requestId: c.id, to: 'TO-7202', lines: [{ lineId: req(h.s(), c.id).lines[0].id, transferQty: 1 }] });
  const sh2 = h.s().shipments.find(x => x.to === 'TO-7202');
  h.run(c.supAcc, 'markPickedUp', { shipmentId: sh2.id });
  assert.equal(h.s().notifications.filter(n => n.type === 'PICKED_UP' && n.shipmentId === sh2.id && n.to === 'A001').length, 1);
  fails(() => h.run(c.supAcc, 'markPickedUp', { shipmentId: sh2.id }), 'ALREADY_PICKED');
});

test('13 simple receiving: all quantity, or a different quantity that closes the TO with a shortage mark', () => {
  const h = harness();
  const b = newRequest(h, 'Panadol', 3);
  const lid = req(h.s(), b.id).lines[0].id;
  h.run(b.supAcc, 'confirmTransfer', { requestId: b.id, to: 'TO-7301', lines: [{ lineId: lid, transferQty: 3 }] });
  const sh = () => h.s().shipments.find(x => x.to === 'TO-7301');
  fails(() => h.run('A001', 'receiveShipment', { shipmentId: sh().id, mode: 'different', lines: [{ lineId: lid, qty: 4 }] }), 'OVER_RECEIPT');
  fails(() => h.run(b.supAcc, 'receiveShipment', { shipmentId: sh().id, mode: 'all' }), 'FORBIDDEN');
  const r = h.run('A001', 'receiveShipment', { shipmentId: sh().id, mode: 'different', lines: [{ lineId: lid, qty: 2 }], note: 'عبوة تالفة' });
  assert.deepEqual(r, { received: 2, short: 1 });
  assert.equal(P.shipmentOutstanding(sh()), 0, 'TO closes as received');
  assert.equal(P.shipmentShort(sh()), 1, 'shortage mark = transferred − actually received');
  assert.equal(P.shipmentLine(sh(), lid).received, 2, 'actual received quantity is what counts');
  const row = P.requestRow(h.s(), req(h.s(), b.id));
  assert.equal(row.status, 'Completed'); assert.equal(row.receiveAction, false); assert.equal(row.receiving, 'Received');
  fails(() => h.run('A001', 'receiveShipment', { shipmentId: sh().id, mode: 'all' }), 'ALREADY_RECEIVED');
  assert.ok(h.s().notifications.some(n => n.to === 'SUP' && n.type === 'RECEIVED' && n.shipmentId === sh().id), 'supervisor is told about a shortage');
  const rep = P.shortageReport(h.s(), 'R-C').find(g => g.pharmacyId === b.sup);
  assert.ok(rep && rep.units >= 1);
  const b2 = newRequest(h, 'Panadol', 2);
  const l2 = req(h.s(), b2.id).lines[0].id;
  h.run(b2.supAcc, 'confirmTransfer', { requestId: b2.id, to: 'TO-7302', lines: [{ lineId: l2, transferQty: 2 }] });
  const sh2 = h.s().shipments.find(x => x.to === 'TO-7302');
  h.run('A001', 'receiveShipment', { shipmentId: sh2.id, mode: 'all' });
  assert.equal(P.shipmentShort(h.s().shipments.find(x => x.id === sh2.id)), 0);
});

test('13b benefit measurement: 14/30-day classes, utilization, coverage warning, simulated and deterministic', () => {
  const { s, now } = harness();
  const list = P.outcomes(s(), { regionId: 'R-C' }, now());
  const measured = list.filter(o => o.checkpoint);
  assert.ok(measured.some(o => o.cls === 'full') && measured.some(o => o.cls === 'partial') && measured.some(o => o.cls === 'idle'), 'all three classes in the demo');
  assert.ok(list.some(o => o.cls === 'measuring'), 'recent receipts are still being measured');
  assert.ok(list.every(o => o.sold <= o.received && o.sold >= 0));
  assert.deepEqual(P.outcomes(s(), { regionId: 'R-C' }, now()).map(o => o.sold), list.map(o => o.sold), 'same result on every render');
  const u = P.utilization(list);
  assert.equal(u.rate, Math.round(u.sold / u.received * 100));
  assert.equal(u.full + u.partial + u.idle, u.measured);
  const cov = P.coverageNeed(s(), 'P001', '1078456');
  assert.equal(cov.target, Math.ceil(110 / 60 * 30));
  assert.equal(cov.need, Math.max(0, cov.target - cov.own - cov.open));
});

test('13c supervisor directives: 4 actions, acknowledgement, derived status, history, supersede, reset', () => {
  const h = harness();
  // V3.3: the seed has no supervisor requests, so no red banner on first entry.
  assert.equal(P.unseenDirectives(h.s(), 'P001').length, 0);
  const b = newRequest(h, 'Brufen', 3);
  const lid = req(h.s(), b.id).lines[0].id;
  fails(() => h.run('A001', 'issueDirective', { requestId: b.id, type: 'EXECUTE' }), 'FORBIDDEN');
  fails(() => h.run('SUP', 'issueDirective', { requestId: b.id, type: 'X' }), 'BAD_TYPE');
  fails(() => h.run('SUP', 'issueDirective', { requestId: b.id, type: 'EXECUTE', due: '2020-01-01' }), 'BAD_DUE');
  // QTY on a pending request: stored and prefilled, no state change.
  const d1 = h.run('SUP', 'issueDirective', { requestId: b.id, type: 'QTY', note: 'حوّل 2', lines: [{ lineId: lid, qty: 2 }] });
  assert.equal(P.directiveStatus(h.s(), d1), 'new');
  assert.equal(req(h.s(), b.id).lines[0].decision, 'pending');
  const n = h.s().notifications.filter(x => x.type === 'DIRECTIVE' && x.directiveId === d1.id);
  assert.equal(n.length, 1); assert.equal(n[0].priority, 'high'); assert.equal(n[0].to, b.supAcc);
  // V3.3 wording: action + timing only, no free-text note.
  assert.equal(n[0].title, 'من المشرف: تحويل 2 وحدة');
  assert.ok(!('note' in d1), 'no justification text is stored');
  const today = h.now().slice(0, 10), later = new Date(Date.parse(today) + 5 * 86400000).toISOString().slice(0, 10);
  assert.equal(P.directiveText({ type: 'EXECUTE', lines: [], due: today, at: today + 'T09:00:00Z' }, today), 'تنفيذ التحويل اليوم');
  assert.equal(P.directiveText({ type: 'EXECUTE', lines: [], due: null, at: today + 'T09:00:00Z' }, today), 'تنفيذ التحويل');
  assert.equal(P.directiveText({ type: 'QTY', lines: [{ qty: 3 }], due: later, at: today + 'T09:00:00Z' }, today), 'تحويل 3 وحدات قبل نهاية ' + P.arDate(later));
  assert.equal(P.arDate('2026-12-12'), '12 ديسمبر');
  fails(() => h.run('A001', 'ackDirective', { directiveId: d1.id }), 'FORBIDDEN');
  h.run(b.supAcc, 'ackDirective', { directiveId: d1.id });
  assert.equal(P.directiveStatus(h.s(), P.directivesOf(h.s(), b.id)[0]), 'seen');
  // Supplier sends 1 with DEFER → remaining open; EXECUTE then opens the full requested qty.
  h.run(b.supAcc, 'confirmTransfer', { requestId: b.id, to: 'TO-7501', lines: [{ lineId: lid, transferQty: 1, diff: 'INSUFFICIENT' }] });
  assert.equal(P.directiveStatus(h.s(), P.directivesOf(h.s(), b.id)[0]), 'done', 'a TO after the directive with nothing left = executed');
  fails(() => h.run('SUP', 'issueDirective', { requestId: b.id, type: 'CANCEL' }), 'HAS_TO');
  const d2 = h.run('SUP', 'issueDirective', { requestId: b.id, type: 'EXECUTE', note: 'نفذ الباقي' });
  assert.equal(P.requestTotals(h.s(), req(h.s(), b.id)).remaining, 2, 'EXECUTE approves the gap, awaiting TO');
  assert.equal(P.activeDirective(h.s(), b.id).id, d2.id);
  h.run(b.supAcc, 'transferRemaining', { requestId: b.id, to: 'TO-7502', lines: [{ lineId: lid, qty: 2 }] });
  assert.equal(P.directiveStatus(h.s(), P.directivesOf(h.s(), b.id)[1]), 'done');
  fails(() => h.run('SUP', 'issueDirective', { requestId: b.id, type: 'EXECUTE' }), 'NOTHING_TO_DO');
  // CANCEL then REOPEN of a pending request.
  const c = newRequest(h, 'Panadol', 2);
  h.run('SUP', 'issueDirective', { requestId: c.id, type: 'EXECUTE' });
  h.run('SUP', 'issueDirective', { requestId: c.id, type: 'CANCEL', note: 'تم التوفير من المخزن' });
  const ds = P.directivesOf(h.s(), c.id);
  assert.equal(ds[0].supersededBy, ds[1].id, 'a newer directive supersedes the open one');
  assert.equal(req(h.s(), c.id).cancelled.reason, 'SUPERVISOR');
  assert.equal(P.overallStatus(h.s(), req(h.s(), c.id)), 'Cancelled');
  fails(() => h.run('SUP', 'issueDirective', { requestId: c.id, type: 'EXECUTE' }), 'CANCELLED');
  fails(() => h.run('A001', 'cancelRequest', { requestId: newRequest(h, 'Brufen', 1).id, reason: 'SUPERVISOR' }), 'REASON_REQUIRED');
  h.run('SUP', 'issueDirective', { requestId: c.id, type: 'REOPEN' });
  assert.equal(req(h.s(), c.id).cancelled, null);
  assert.equal(P.overallStatus(h.s(), req(h.s(), c.id)), 'Pending Transfer');
  // REOPEN of a rejected request returns it to the decision step.
  const r = newRequest(h, 'Brufen', 2);
  h.run(r.supAcc, 'rejectAll', { requestId: r.id, reason: 'NEEDED_LOCALLY' });
  h.run('SUP', 'issueDirective', { requestId: r.id, type: 'REOPEN', note: 'راجعوا الرصيد مرة أخرى' });
  assert.equal(req(h.s(), r.id).respondedAt, null);
  assert.ok(req(h.s(), r.id).lines.every(l => l.decision === 'pending' && l.history.length === 1));
  // Every directive is in the history with the supervisor's name.
  const log = h.s().audit.filter(a => a.type === 'DIRECTIVE' && a.requestId === r.id);
  assert.equal(log.length, 1); assert.ok(log[0].detail.includes('من المشرف') && log[0].detail.includes('إعادة فتح الطلب')); assert.ok(log[0].operator);
  // Reset and fresh trial clear directives.
  h.store.freshTrial(); assert.equal(h.s().directives.length, 0);
  h.store.reset(); assert.equal(h.s().directives.length, 0);
});

test('13d availability rule: templates, sales period, per-category coverage, manual override, breakdown', () => {
  const h = harness();
  const s = h.s(), code = '1078456';
  const base = P.policyCalc(s, 'P002', code);
  assert.equal(base.template, 'sales'); assert.equal(base.periodDays, 60); assert.equal(base.cover, 30);
  assert.equal(base.retained, Math.max(2, Math.ceil(base.sales / 60 * 30)), 'default = current illustrative rule');
  fails(() => h.run('A001', 'setPolicy', { coverDays: 30, minUnits: 2 }), 'FORBIDDEN');
  fails(() => h.run('SUP', 'setPolicy', { coverDays: 30, minUnits: 2, periodDays: 45 }), 'INVALID_POLICY');
  fails(() => h.run('SUP', 'setPolicy', { coverDays: 30, minUnits: 2, template: 'free' }), 'INVALID_POLICY');
  h.run('SUP', 'setPolicy', { coverDays: 30, minUnits: 2, periodDays: 180, categoryCover: { 'مسكنات': 45 } });
  const c2 = P.policyCalc(h.s(), 'P002', code);
  assert.equal(c2.cover, 45, 'category coverage wins'); assert.equal(c2.periodDays, 180);
  assert.equal(c2.retained, Math.max(2, Math.ceil(c2.usage / 180 * 45)));
  assert.equal(P.policyCalc(h.s(), 'P002', code).usage, c2.usage, 'simulated usage is deterministic');
  h.run('SUP', 'setPolicy', { coverDays: 30, minUnits: 2, periodDays: 60, template: 'idle', categoryCover: {} });
  const rows = P.DEMO_PRODUCTS.map(p => P.policyCalc(h.s(), 'P008', p[0])).filter(x => x && !x.missingSales);
  assert.ok(rows.every(x => (x.usage > 0 ? x.suggested === 0 : x.suggested === Math.max(0, x.effective - 2))), 'idle stock only');
  h.run('SUP', 'setPolicy', { coverDays: 30, minUnits: 2, template: 'sales' });
  h.run('SUP', 'setOverride', { pharmacyId: 'P002', code, qty: 1, note: 'محجوز لعميل' });
  const o = P.policyCalc(h.s(), 'P002', code);
  assert.ok(o.overridden); assert.equal(o.suggested, Math.min(1, o.effective)); assert.equal(o.computed, base.suggested);
  h.run('SUP', 'setOverride', { pharmacyId: 'P002', code, qty: '' });
  assert.equal(P.policyCalc(h.s(), 'P002', code).overridden, false);
  assert.equal(h.s().policyHistory.length, 3);
  assert.ok(h.s().audit.filter(a => a.type === 'POLICY_OVERRIDE').length === 2);
});

test('13e reservation: first come first served, other pharmacies see the rest, expiry with notices, directive renews, rejection releases', () => {
  const h = harness();
  const code = C(h.s(), 'Brufen');
  const r0 = P.stockRows(h.s(), 'P001', code).filter(r => r.suggested >= 2).sort((a, b) => b.suggested - a.suggested)[0];
  const sup = r0.pharmacy.id, supAcc = 'A' + r0.pharmacy.code, other = h.s().pharmacies.find(p => p.id !== 'P001' && p.id !== sup).id;
  const before = P.policyCalc(h.s(), sup, code).suggested;
  h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: sup, code, qty: before });
  const id = h.run('A001', 'submitCart', { requesterId: 'P001', draftId: h.s().carts.P001.draftId }).requests[0];
  const seen = () => P.stockRows(h.s(), other, code).find(r => r.pharmacy.id === sup);
  assert.equal(seen().suggested, 0, 'the whole available quantity is reserved for the earlier request');
  assert.equal(seen().committed >= before, true);
  assert.throws(() => h.run('A' + other.slice(1), 'addToCart', { requesterId: other, supplierId: sup, code, qty: 1 }), e => e instanceof P.DomainError);
  // Expiry: no answer within the configured hours → released, both pharmacies notified.
  h.run('SUP', 'setPolicy', { coverDays: 30, minUnits: 2, reservationHours: 2 });
  req(h.s(), id).createdAt = new Date(Date.parse(h.now()) - 3 * 3600000).toISOString();
  h.run('A001', 'markAllRead' in P ? 'markAllRead' : 'addToCart', 'markAllRead' in P ? {} : { requesterId: 'P001', supplierId: other, code: C(h.s(), 'Panadol'), qty: 1 });
  assert.ok(req(h.s(), id).reservationExpiredAt, 'reservation expired');
  const notes = h.s().notifications.filter(n => n.type === 'RESERVATION_EXPIRED' && n.requestId === id).map(n => n.to).sort();
  assert.deepEqual(notes, ['A001', supAcc].sort());
  assert.equal(seen().suggested, before, 'quantity available again for others');
  // A supervisor directive renews the reservation (priority change).
  h.run('SUP', 'issueDirective', { requestId: id, type: 'EXECUTE' });
  assert.equal(req(h.s(), id).reservationExpiredAt, null);
  assert.equal(seen().suggested, 0);
  // Rejection releases immediately.
  h.run(supAcc, 'rejectAll', { requestId: id, reason: 'NEEDED_LOCALLY' });
  assert.equal(seen().suggested, before);
  fails(() => h.run('SUP', 'setPolicy', { coverDays: 30, minUnits: 2, reservationHours: 0 }), 'INVALID_POLICY');
});

test('13f cumulative quantities: new TO per shipment, totals never double count, status and notices from the latest state', () => {
  const h = harness();
  const b = newRequest(h, 'Brufen', 4);
  const lid = req(h.s(), b.id).lines[0].id;
  h.run(b.supAcc, 'confirmTransfer', { requestId: b.id, to: 'TO-7701', lines: [{ lineId: lid, transferQty: 2, diff: 'INSUFFICIENT' }] });
  h.run('A001', 'receiveShipment', { shipmentId: h.s().shipments.find(x => x.to === 'TO-7701').id, mode: 'all' });
  assert.equal(P.requestRow(h.s(), req(h.s(), b.id)).label, 'Partially Completed');
  fails(() => h.run('SUP', 'issueDirective', { requestId: b.id, type: 'QTY', lines: [{ lineId: lid, qty: 3 }] }), 'OVER_GAP');
  h.run('SUP', 'issueDirective', { requestId: b.id, type: 'QTY', lines: [{ lineId: lid, qty: 2 }] });
  const row = P.requestRow(h.s(), req(h.s(), b.id));
  assert.equal(row.label, 'Pending Additional', 'reopened: waiting for the additional quantity');
  assert.equal(row.supplierAction, true, 'back as incoming work for the sending pharmacy');
  h.run(b.supAcc, 'transferRemaining', { requestId: b.id, to: 'TO-7702', lines: [{ lineId: lid, qty: 2 }] });
  assert.match(h.s().notifications.filter(n => n.to === 'A001' && n.requestId === b.id).slice(-1)[0].title, /تم تحويل كامل الطلب \(4 من 4\)/);
  h.run('A001', 'receiveShipment', { shipmentId: h.s().shipments.find(x => x.to === 'TO-7702').id, mode: 'all' });
  const t = P.requestTotals(h.s(), req(h.s(), b.id));
  assert.deepEqual([t.requested, t.shipped, t.received, t.shipments.length], [4, 4, 4, 2], '2 + 2 = 4, two TOs');
  assert.equal(P.requestRow(h.s(), req(h.s(), b.id)).label, 'Completed');
  assert.match(h.s().notifications.filter(n => n.to === b.supAcc && n.requestId === b.id).slice(-1)[0].title, /اكتمل الطلب \(4 من 4\)/);
  // Final partial without any directive: «مكتمل جزئيًا» with the remainder.
  const c = newRequest(h, 'Panadol', 3);
  const lc = req(h.s(), c.id).lines[0].id;
  h.run(c.supAcc, 'confirmTransfer', { requestId: c.id, to: 'TO-7703', lines: [{ lineId: lc, transferQty: 1, diff: 'INSUFFICIENT' }] });
  h.run('A001', 'receiveShipment', { shipmentId: h.s().shipments.find(x => x.to === 'TO-7703').id, mode: 'all' });
  assert.match(h.s().notifications.filter(n => n.to === c.supAcc && n.requestId === c.id).slice(-1)[0].title, /تم استلام 1 من 3، المتبقي 2/);
  assert.equal(P.requestRow(h.s(), req(h.s(), c.id)).label, 'Partially Completed');
});

test('13g before a TO: undo acceptance or cancel with a reason; requester cancels only while unanswered; no undo after a TO', () => {
  const h = harness();
  const b = newRequest(h, 'Brufen', 2);
  const lid = req(h.s(), b.id).lines[0].id;
  fails(() => h.run(b.supAcc, 'undoAcceptance', { requestId: b.id }), 'NOT_DECIDED');
  h.run(b.supAcc, 'confirmTransfer', { requestId: b.id, to: '', lines: [{ lineId: lid, transferQty: 0, diff: 'DEFER' }] });
  fails(() => h.run('A001', 'cancelRequest', { requestId: b.id, reason: 'NO_LONGER_NEEDED' }), 'ALREADY_RESPONDED');
  fails(() => h.run('A001', 'undoAcceptance', { requestId: b.id }), 'FORBIDDEN');
  h.run(b.supAcc, 'undoAcceptance', { requestId: b.id });
  assert.equal(req(h.s(), b.id).respondedAt, null);
  assert.ok(req(h.s(), b.id).lines.every(l => l.decision === 'pending'));
  assert.equal(h.s().notifications.filter(n => n.type === 'UNDO_ACCEPT' && n.to === 'A001').length, 1);
  h.run(b.supAcc, 'confirmTransfer', { requestId: b.id, to: '', lines: [{ lineId: lid, transferQty: 0, diff: 'DEFER' }] });
  fails(() => h.run(b.supAcc, 'supplierCancel', { requestId: b.id }), 'REASON_REQUIRED');
  h.run(b.supAcc, 'supplierCancel', { requestId: b.id, reason: 'S_NOT_AVAILABLE' });
  assert.equal(req(h.s(), b.id).cancelled.side, 'supplier');
  assert.equal(P.cancelLabel(req(h.s(), b.id).cancelled), 'الصنف غير متوفر فعلياً عند التجهيز');
  assert.match(h.s().notifications.filter(n => n.to === 'A001' && n.requestId === b.id).slice(-1)[0].body, /يمكنك إنشاء طلب جديد/);
  const c = newRequest(h, 'Brufen', 2);
  h.run(c.supAcc, 'confirmTransfer', { requestId: c.id, to: 'TO-7801', lines: [{ lineId: req(h.s(), c.id).lines[0].id, transferQty: 1, diff: 'DEFER' }] });
  fails(() => h.run(c.supAcc, 'undoAcceptance', { requestId: c.id }), 'HAS_TO');
  fails(() => h.run(c.supAcc, 'supplierCancel', { requestId: c.id, reason: 'S_NOT_AVAILABLE' }), 'HAS_TO');
});

test('17 bulk validation: duplicates, same pharmacy, region, cumulative over-allocation, reasons', () => {
  const { s } = harness();
  const st = s(), code = C(st, 'Panadol');
  const eff = P.policyCalc(st, 'P007', code).effective, sug = P.policyCalc(st, 'P007', code).suggested;
  let v = P.validateBulk(st, 'SUP', [{ code, from: '007', to: '001', qty: 1 }, { code, from: '007', to: '001', qty: 1 }]);
  assert.ok(v.rows[1].errors.some(e => e.includes('مكرر')));
  v = P.validateBulk(st, 'SUP', [{ code, from: '007', to: '007', qty: 1 }]);
  assert.ok(!v.ok);
  v = P.validateBulk(st, 'SUP', [{ code, from: '007', to: '001', qty: eff }, { code, from: '007', to: '002', qty: 1 }]);
  assert.ok(v.rows.every(r => r.errors.some(e => e.includes('يتجاوز المتاح فعلياً'))), 'cumulative allocation across destinations');
  v = P.validateBulk(st, 'SUP', [{ code, from: '007', to: '001', qty: sug + 1 }]);
  if (sug + 1 <= eff) { assert.ok(v.rows[0].needsReason); assert.ok(!v.ok); v = P.validateBulk(st, 'SUP', [{ code, from: '007', to: '001', qty: sug + 1, overReason: 'احتياج' }]); assert.ok(v.ok); }
  v = P.validateBulk(st, 'SUP', [{ code: '999', from: '123', to: '001', qty: 'x' }]);
  assert.equal(v.rows[0].errors.length >= 3, true);
});

test('18 bulk create: BT parent, one request per pair, idempotent, no partial submission', () => {
  const h = harness(), st = h.s();
  const a = C(st, 'Panadol'), b = C(st, 'Brufen');
  const pick = (code) => P.regionPharmacies(st, 'R-C').map(p => ({ p, c: P.policyCalc(st, p.id, code) })).find(x => x.c && x.c.suggested >= 2).p.code;
  const src = pick(a), src2 = pick(b);
  const dests = ['001', '002', '003', '004'].filter(d => d !== src && d !== src2);
  const rows = [{ code: a, from: src, to: dests[0], qty: 1 }, { code: b, from: src2, to: dests[0], qty: 1 }, { code: a, from: src, to: dests[1], qty: 1 }];
  fails(() => h.run('SUP', 'createBulk', { draftId: 'X1', rows: rows.concat([{ code: a, from: src, to: src, qty: 1 }]) }), 'INVALID_BULK');
  assert.equal(h.s().bulks.length, 1, 'invalid batch created nothing');
  const res = h.run('SUP', 'createBulk', { draftId: 'X2', rows, title: 'Test' });
  assert.equal(res.bulk.id, 'BT-00002');
  const pairs = new Set(rows.map(r => r.from + '>' + r.to)).size;
  assert.equal(res.bulk.requestIds.length, pairs);
  assert.ok(res.bulk.requestIds.every(id => req(h.s(), id).origin === 'bulk' && req(h.s(), id).bulkId === 'BT-00002'));
  assert.equal(h.run('SUP', 'createBulk', { draftId: 'X2', rows }).duplicate, true);
  fails(() => h.run('A001', 'createBulk', { draftId: 'X3', rows }), 'FORBIDDEN');
  const sum = P.bulkSummary(h.s(), res.bulk);
  assert.equal(sum.kpis.pending, pairs); assert.equal(sum.operationalPct, 0);
  const child = req(h.s(), res.bulk.requestIds[0]);
  fails(() => h.run('A' + PFT.pharmacy(h.s(), child.fromId).code, 'cancelRequest', { requestId: child.id, reason: 'NO_LONGER_NEEDED' }), 'BULK_REQUEST');
});

test('19 fulfillment rate = transferred ÷ requested over finalized decisions, else N/A', () => {
  const { s } = harness();
  const rows = P.visibleRequests(s(), 'SUP').map(r => P.requestRow(s(), r));
  assert.equal(P.fulfilmentRate(s(), 'P010', rows).rate, null);
  const fr = P.fulfilmentRate(s(), 'P003', rows);
  assert.ok(fr.rate >= 0 && fr.rate <= 100);
});

test('20 data updates: failure keeps snapshot, success never touches transfers, no double deduction', () => {
  const h = harness();
  const b = newRequest(h, 'Panadol', 2);
  h.run(b.supAcc, 'confirmTransfer', { requestId: b.id, to: 'TO-7601', lines: [{ lineId: req(h.s(), b.id).lines[0].id, transferQty: 2 }] });
  const beforeEff = P.policyCalc(h.s(), b.sup, b.code).effective;
  const snap = h.s().stockData.snapshotAt, reqs = JSON.stringify(h.s().requests), ships = JSON.stringify(h.s().shipments);
  const fail = h.run('SUP', 'runDataUpdate', { method: 'UPLOAD_STOCK', simulateFailure: true });
  assert.equal(fail.status, 'Failed'); assert.equal(h.s().stockData.snapshotAt, snap);
  h.run('SUP', 'runDataUpdate', { method: 'UPLOAD_COMBINED' });
  assert.notEqual(h.s().stockData.snapshotAt, snap);
  assert.equal(JSON.stringify(h.s().requests), reqs); assert.equal(JSON.stringify(h.s().shipments), ships);
  assert.equal(P.policyCalc(h.s(), b.sup, b.code).effective, beforeEff, 'shipped units are deducted once');
  fails(() => h.run('A001', 'runDataUpdate', { method: 'SYNC' }), 'FORBIDDEN');
});

test('21 history filters and exports share one selector (search by TO, item, pharmacy)', () => {
  const { s, now } = harness();
  const byTo = P.historyRows(s(), 'A001', { search: 'TO-000562460' }, now());
  assert.deepEqual(byTo.map(r => r.req.id), ['TR-000121']);
  const incoming = P.historyRows(s(), 'A001', { direction: 'Incoming' }, now());
  assert.ok(incoming.every(r => r.req.toId === 'P001'));
  const items = P.historyByItem(s(), P.historyRows(s(), 'A001', {}, now()), 'panadol');
  assert.ok(items.length && items.every(x => x.name === 'Panadol Extend'));
  const waiting = P.historyRows(s(), 'SUP', { sort: 'waiting' }, now());
  assert.equal(waiting[0].status, 'Pending Transfer');
});

test('22 store: failed operation is atomic; reset clears only the prototype namespace', () => {
  const h = harness();
  h.mem['other.app.key'] = 'keep';
  const before = JSON.stringify(h.s());
  assert.throws(() => h.run('A001', 'addToCart', { requesterId: 'P001', supplierId: 'P009', code: C(h.s(), 'Mounjaro'), qty: 1 }));
  assert.equal(JSON.stringify(h.s()), before);
  h.store.reset();
  assert.equal(h.mem['other.app.key'], 'keep');
  assert.ok(Object.keys(h.mem).filter(k => k !== 'other.app.key').every(k => k.startsWith(P.STORAGE_NAMESPACE)));
});

test('23 isolation: prototype sources contain no backend endpoints or network clients', () => {
  const files = fs.readdirSync(JS).map(f => path.join(JS, f)).concat([path.join(ROOT, 'index.html'), path.join(ROOT, 'public', 'styles.css')]);
  for (const f of files) {
    const t = fs.readFileSync(f, 'utf8');
    assert.ok(!/supabase\.(co|in)|zznoshzcyxmtwfbznjyr|tovkcakucyagvbzvlnks|sb_publishable_|createClient\(|https?:\/\//.test(t), 'no backend reference in ' + path.basename(f));
    if (path.basename(f) !== 'net-guard.js') assert.ok(!/\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/.test(t), 'no network client in ' + path.basename(f));
  }
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes("connect-src 'none'"));
  const vendor = path.join(ROOT, 'public', 'vendor', 'sheetjs-0.20.3', 'xlsx.full.min.js');
  const sha = require('node:crypto').createHash('sha256').update(fs.readFileSync(vendor)).digest('hex');
  assert.ok(sha.startsWith('cc015130aa8521e7f088'), 'vendored SheetJS is the vetted build');
});
