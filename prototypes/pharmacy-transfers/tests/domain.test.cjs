/* Pharmacy Transfers PROTOTYPE — business-rule tests (node --test). Fictional data only. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const JS = path.join(__dirname, '..', 'public', 'js');
['core', 'inventory', 'cart', 'approval', 'shipments', 'supervisor', 'selectors', 'data-source', 'seed', 'store'].forEach(f => require(path.join(JS, f + '.js')));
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
  return { store, mem, run: (acc, op, input) => store.run(op, acc, input), s: () => store.state };
}
const code = (s, name) => s.products.find(p => p.name.startsWith(name)).code;
const expectFail = (fn, codeName) => assert.throws(fn, e => e instanceof P.DomainError && e.code === codeName);

test('seed is consistent: statuses derived from records, next ref TR-000125', () => {
  const { s } = harness();
  const st = s().requests.map(r => P.transferStatus(s(), r));
  assert.deepEqual(st, ['Cancelled', 'Completed', 'Completed', 'Completed', 'Rejected', 'Partially Transferred', 'Partially Approved', 'Pending', 'Pending']);
  assert.equal(s().meta.seq.request, 124);
  assert.equal(P.receiptStatus(s(), s().requests[3]), 'Awaiting Receipt', 'completed transfer can await receipt');
});

test('1-2 search one item across pharmacies, exact codes with leading zeros, region-limited', () => {
  const { s } = harness();
  assert.equal(P.searchProducts(s(), '0010234')[0].name.startsWith('Panadol Extend'), true);
  assert.ok(!P.searchProducts(s(), '10234').some(p => p.code === '0010234'), 'leading zeros are significant');
  const gt = s().products[0].gtins[0];
  assert.equal(P.searchProducts(s(), gt)[0].code, '0010234');
  const rows = P.stockRows(s(), 'P084', '0010234');
  assert.deepEqual(rows.map(r => r.pharmacy.code).sort(), ['100', '112', '200']);
  assert.ok(!rows.some(r => r.pharmacy.code === '305'), 'out-of-region pharmacy excluded');
  const z = rows.find(r => r.pharmacy.code === '100');
  assert.equal(z.sales, 0);
  assert.ok(z.estimated < z.reported, 'zero sales never makes every unit transferable');
  assert.equal(rows[0].pharmacy.code, '100', 'zero-sales pharmacy ranked first');
});

test('2-7 split one item across pharmacies, group cart by supplier, no duplicates, independent requests', () => {
  const { s, run } = harness();
  const pan = '0010234', bru = code(s(), 'Brufen');
  run('A084', 'setCartLine', { requesterId: 'P084', supplierId: 'P100', code: pan, qty: 3 });
  run('A084', 'setCartLine', { requesterId: 'P084', supplierId: 'P200', code: pan, qty: 2 });
  run('A084', 'setCartLine', { requesterId: 'P084', supplierId: 'P112', code: pan, qty: 5 });
  assert.equal(P.sum(s().carts.P084.lines.filter(l => l.code === pan), l => l.qty), 10);
  const upd = run('A084', 'setCartLine', { requesterId: 'P084', supplierId: 'P200', code: bru, qty: 2 });
  assert.equal(upd.updated, false);
  const again = run('A084', 'setCartLine', { requesterId: 'P084', supplierId: 'P200', code: bru, qty: 4 });
  assert.equal(again.updated, true, 'same product + supplier updates the line');
  const g = P.cartGroups(s(), 'P084');
  assert.equal(g.pharmacies, 3); assert.equal(g.items, 4); assert.equal(g.units, 14);
  assert.equal(g.groups.find(x => x.supplier.code === '200').lines.length, 2, 'different items share the same supplier group');
  assert.equal(P.cartGroups(s(), 'P100').items, 0, 'carts are per requesting account');
  expectFail(() => run('A084', 'setCartLine', { requesterId: 'P084', supplierId: 'P100', code: pan, qty: -1 }), 'INVALID_QTY');
  expectFail(() => run('A084', 'setCartLine', { requesterId: 'P084', supplierId: 'P100', code: pan, qty: 2.5 }), 'INVALID_QTY');
  expectFail(() => run('A084', 'setCartLine', { requesterId: 'P084', supplierId: 'P305', code: pan, qty: 1 }), 'OUT_OF_REGION');
  expectFail(() => run('A084', 'setCartLine', { requesterId: 'P084', supplierId: 'P100', code: pan, qty: 999 }), 'OVER_AVAILABLE');
  expectFail(() => run('A100', 'setCartLine', { requesterId: 'P084', supplierId: 'P100', code: pan, qty: 1 }), 'FORBIDDEN');
  const draft = s().carts.P084.draftId;
  const before = s().notifications.length;
  const res = run('A084', 'submitCart', { requesterId: 'P084', draftId: draft });
  assert.equal(res.requests.length, 3);
  assert.equal(res.requests[0], 'TR-000125');
  assert.equal(s().notifications.length, before + 3, 'one notification per supplying pharmacy');
  const dup = run('A084', 'submitCart', { requesterId: 'P084', draftId: draft });
  assert.equal(dup.duplicate, true, 'repeated submit returns the same requests');
  assert.equal(s().requests.length, 12);
  // 6-7: a new draft from the same supplier makes a new request; both grouped under the supplier
  run('A084', 'setCartLine', { requesterId: 'P084', supplierId: 'P200', code: pan, qty: 1 });
  const r2 = run('A084', 'submitCart', { requesterId: 'P084', draftId: s().carts.P084.draftId });
  const to200 = P.groupByPharmacy(P.outgoing(s(), 'P084', 'awaiting-response'), 'to').find(g => g.pharmacy.code === '200');
  assert.ok(to200.rows.length >= 2);
  assert.notEqual(r2.requests[0], res.requests[2]);
  const byItem = P.groupByItem(s(), P.outgoing(s(), 'P084', 'all'), 'to').find(g => g.product.code === pan);
  assert.ok(byItem.parts.length >= 4, 'group by item shows every supplying pharmacy of the same product');
});

function newRequest(h) {
  const { s, run } = h;
  const lines = [['Panadol', 'P112', 6], ['Brufen', 'P112', 4], ['Augmentin', 'P112', 5]];
  lines.forEach(([n, sup, q]) => run('A084', 'setCartLine', { requesterId: 'P084', supplierId: sup, code: code(s(), n), qty: q }));
  return run('A084', 'submitCart', { requesterId: 'P084', draftId: s().carts.P084.draftId }).requests[0];
}

test('8-10 supplier approval: full, partial, reject with reasons; caps and duplicate response blocked', () => {
  const h = harness(); const { s, run } = h;
  const id = newRequest(h);
  const req = () => s().requests.find(r => r.id === id);
  assert.equal(P.incoming(s(), 'P112', 'awaiting-response').some(r => r.req.id === id), true);
  const L = (n) => req().lines.find(l => l.code === code(s(), n)).id;
  expectFail(() => run('A084', 'respondToRequest', { requestId: id, decisions: [] }), 'FORBIDDEN');
  expectFail(() => run('A112', 'respondToRequest', { requestId: id, decisions: [{ lineId: L('Panadol'), approved: 6 }] }), 'LINE_UNDECIDED');
  expectFail(() => run('A112', 'respondToRequest', { requestId: id, decisions: [{ lineId: L('Panadol'), approved: 7 }, { lineId: L('Brufen'), approved: 4 }, { lineId: L('Augmentin'), approved: 0, reason: 'NEAR_EXPIRY' }] }), 'OVER_APPROVAL');
  expectFail(() => run('A112', 'respondToRequest', { requestId: id, decisions: [{ lineId: L('Panadol'), approved: 6 }, { lineId: L('Brufen'), approved: 2 }, { lineId: L('Augmentin'), approved: 0, reason: 'NEAR_EXPIRY' }] }), 'REASON_REQUIRED');
  expectFail(() => run('A112', 'respondToRequest', { requestId: id, decisions: [{ lineId: L('Panadol'), approved: 6 }, { lineId: L('Brufen'), approved: 2, reason: 'OTHER', note: '  ' }, { lineId: L('Augmentin'), approved: 0, reason: 'NEAR_EXPIRY' }] }), 'REASON_TEXT_REQUIRED');
  assert.equal(P.transferStatus(s(), req()), 'Pending', 'failed attempts change nothing (atomic)');
  const r = run('A112', 'respondToRequest', { requestId: id, decisions: [{ lineId: L('Panadol'), approved: 6 }, { lineId: L('Brufen'), approved: 2, reason: 'OTHER', note: 'Shelf display units only' }, { lineId: L('Augmentin'), approved: 0, reason: 'NEAR_EXPIRY', note: 'Batch expires soon' }] });
  assert.equal(r.kind, 'PARTIAL');
  assert.deepEqual(req().lines.map(l => l.decision), ['approved', 'partial', 'rejected']);
  assert.equal(P.transferStatus(s(), req()), 'Partially Approved', 'one rejected line does not reject the request');
  expectFail(() => run('A112', 'respondToRequest', { requestId: id, decisions: [] }), 'ALREADY_RESPONDED');
  const n = P.notificationsFor(s(), 'A084')[0];
  assert.equal(n.type, 'PARTIAL'); assert.equal(n.requestId, id);
  assert.equal(P.timeline(s(), id).filter(e => e.type === 'RESPONDED')[0].lines[2].reason, 'NEAR_EXPIRY');
});

test('11-16 IIM shipments: validation, multiple per request, split item, no over-transfer, receipt separate', () => {
  const h = harness(); const { s, run } = h;
  const id = newRequest(h);
  const req = () => s().requests.find(r => r.id === id);
  const L = (n) => req().lines.find(l => l.code === code(s(), n)).id;
  run('A112', 'respondToRequest', { requestId: id, decisions: [{ lineId: L('Panadol'), approved: 6 }, { lineId: L('Brufen'), approved: 4 }, { lineId: L('Augmentin'), approved: 5 }] });
  const before = P.availability(s(), 'P112', code(s(), 'Panadol')).reserved;
  assert.ok(before >= 6, 'approval creates a coordination reservation');
  expectFail(() => run('A112', 'createShipment', { requestId: id, iim: '3-0012584', lines: [{ lineId: L('Panadol'), qty: 1 }] }), 'INVALID_IIM');
  expectFail(() => run('A112', 'createShipment', { requestId: id, iim: '2-00AB', lines: [{ lineId: L('Panadol'), qty: 1 }] }), 'INVALID_IIM');
  expectFail(() => run('A112', 'createShipment', { requestId: id, iim: '2-0012584', lines: [{ lineId: L('Panadol'), qty: 7 }] }), 'OVER_TRANSFER');
  expectFail(() => run('A112', 'createShipment', { requestId: id, iim: '2-0012584', lines: [{ lineId: L('Panadol'), qty: 0 }] }), 'EMPTY_SHIPMENT');
  const s1 = run('A112', 'createShipment', { requestId: id, iim: '2-0012584', lines: [{ lineId: L('Panadol'), qty: 4 }, { lineId: L('Brufen'), qty: 4 }] });
  assert.equal(s1.iim, '2-0012584', 'reference kept exactly as a string');
  expectFail(() => run('A112', 'createShipment', { requestId: id, iim: '2-0012584', lines: [{ lineId: L('Panadol'), qty: 1 }] }), 'DUPLICATE_IIM');
  assert.equal(P.transferStatus(s(), req()), 'Partially Transferred');
  const s2 = run('A112', 'createShipment', { requestId: id, iim: '2-0012585', lines: [{ lineId: L('Panadol'), qty: 2 }, { lineId: L('Augmentin'), qty: 3 }] });
  assert.equal(P.lineMetrics(s(), req(), req().lines[0]).shipped, 6, 'one item split across two shipments');
  expectFail(() => run('A112', 'createShipment', { requestId: id, iim: '2-0012586', lines: [{ lineId: L('Panadol'), qty: 1 }] }), 'OVER_TRANSFER');
  expectFail(() => run('A112', 'closeRemaining', { requestId: id, reason: '' }), 'REASON_REQUIRED');
  run('A112', 'closeRemaining', { requestId: id, reason: 'DAMAGED', note: 'Two boxes crushed' });
  assert.equal(P.transferStatus(s(), req()), 'Completed', 'completed once remaining is closed with a reason');
  assert.equal(P.receiptStatus(s(), req()), 'Awaiting Receipt', 'transfer completion is separate from physical receipt');
  // 15: receipt per shipment, partial then complete; over-receipt blocked
  expectFail(() => run('A112', 'confirmReceipt', { shipmentId: s1.id, lines: [{ lineId: L('Panadol'), qty: 1 }] }), 'FORBIDDEN');
  expectFail(() => run('A084', 'confirmReceipt', { shipmentId: s1.id, lines: [{ lineId: L('Panadol'), qty: 5 }] }), 'OVER_RECEIPT');
  run('A084', 'confirmReceipt', { shipmentId: s2.id, lines: [{ lineId: L('Panadol'), qty: 2 }, { lineId: L('Augmentin'), qty: 3 }] });
  assert.equal(P.receiptStatus(s(), req()), 'Partially Received', 'receipt allowed before all shipments arrive');
  run('A084', 'confirmReceipt', { shipmentId: s1.id, lines: [{ lineId: L('Panadol'), qty: 3 }, { lineId: L('Brufen'), qty: 4 }] });
  assert.equal(P.shipmentReceiptStatus(s().shipments.find(x => x.id === s1.id)), 'Partially Received', 'short receipt is not silently complete');
  expectFail(() => run('A084', 'confirmReceipt', { shipmentId: s1.id, lines: [{ lineId: L('Panadol'), qty: 2 }] }), 'OVER_RECEIPT');
  run('A084', 'resolveDiscrepancy', { shipmentId: s1.id, reason: 'SHORT_CONFIRMED', note: '' });
  expectFail(() => run('A084', 'resolveDiscrepancy', { shipmentId: s1.id, reason: 'SHORT_CONFIRMED' }), 'ALREADY_RESOLVED');
  assert.equal(P.receiptStatus(s(), req()), 'Received');
  const t = P.requestTotals(s(), req());
  assert.deepEqual([t.requested, t.approved, t.shipped, t.received, t.closed], [15, 15, 13, 12, 2]);
  assert.equal(t.fulfillment, 80, 'demand fulfilment differs from operational completion');
  const types = P.notificationsFor(s(), 'A084').map(n => n.type);
  ['PARTIAL_TRANSFER', 'SHIPPED', 'CLOSURE', 'APPROVED'].forEach(x => assert.ok(types.includes(x), 'requester notified: ' + x));
  assert.ok(P.notificationsFor(s(), 'A112').some(n => n.type === 'RECEIPT'));
});

test('14-15 soft reservation prevents approving the same stock twice; refresh avoids double deduction', () => {
  const h = harness(); const { s, run } = h;
  const c = code(s(), 'Augmentin');
  const st = s().stock.P112[c]; st.reported = 10; st.sales = 0; // keep = 2, estimated 8
  run('A084', 'setCartLine', { requesterId: 'P084', supplierId: 'P112', code: c, qty: 8 });
  run('A100', 'setCartLine', { requesterId: 'P100', supplierId: 'P112', code: c, qty: 8 });
  assert.equal(P.availability(s(), 'P112', c).reserved, 0, 'unsent carts reserve nothing');
  const a = run('A084', 'submitCart', { requesterId: 'P084', draftId: s().carts.P084.draftId }).requests[0];
  const b = run('A100', 'submitCart', { requesterId: 'P100', draftId: s().carts.P100.draftId }).requests[0];
  const lid = (id) => s().requests.find(r => r.id === id).lines[0].id;
  run('A112', 'respondToRequest', { requestId: a, decisions: [{ lineId: lid(a), approved: 8 }] });
  expectFail(() => run('A112', 'respondToRequest', { requestId: b, decisions: [{ lineId: lid(b), approved: 8 }] }), 'OVER_STOCK');
  run('A112', 'respondToRequest', { requestId: b, decisions: [{ lineId: lid(b), approved: 2, reason: 'RESERVED' }] });
  assert.equal(P.availability(s(), 'P112', c).estimated, 0);
  run('A112', 'createShipment', { requestId: a, iim: '2-0099001', lines: [{ lineId: lid(a), qty: 8 }] });
  assert.equal(P.availability(s(), 'P112', c).reserved, 10, 'shipped quantity stays deducted until a new snapshot');
  assert.equal(s().stock.P112[c].reported, 10, 'reported stock is never rewritten by transfers');
  run('SUP', 'refreshSnapshot', { sourceId: 'demo-workbook' });
  assert.equal(s().stock.P112[c].reported, 2);
  assert.equal(P.availability(s(), 'P112', c).reserved, 2, 'after refresh only the unshipped approval remains reserved');
  run('SUP', 'ageSnapshot', { days: 5 });
  assert.equal(P.isStale(s(), new Date(T0 + 864e5).toISOString()), true);
  assert.equal(P.openDemand(s(), 'P100', c).length, 1, 'duplicate-demand warning source');
});

test('19-20 supervisor KPIs, filters, comments, reconsideration and flags (no silent rewrites)', () => {
  const { s, run } = harness();
  const rows = P.visibleRequests(s(), 'SUP').map(r => P.requestRow(s(), r));
  const k = Object.fromEntries(P.supervisorKpis(s(), 'SUP', rows).map(x => [x.key, x.value]));
  assert.deepEqual(k, { all: 9, 'awaiting-response': 2, 'approved-open': 2, completed: 3, rejected: 1, pharmacies: 4 });
  assert.equal(P.statusDistribution(rows).reduce((t, d) => t + d.count, 0), 9);
  assert.equal(rows.filter(P.FILTERS['with-rejections']).length, 2, 'item-level rejections are not counted as rejected requests');
  const t122 = 'TR-000122';
  expectFail(() => run('A084', 'requestReconsideration', { requestId: t122, note: 'x' }), 'FORBIDDEN');
  expectFail(() => run('SUP', 'respondToRequest', { requestId: 'TR-000123', decisions: [] }), 'FORBIDDEN');
  expectFail(() => run('SUP', 'createShipment', { requestId: t122, iim: '2-001', lines: [] }), 'FORBIDDEN');
  const line = s().requests.find(r => r.id === t122).lines.find(l => l.decision === 'partial');
  run('A200', 'answerReconsideration', { requestId: t122, revisions: [{ lineId: line.id, approved: 3 }], note: 'Found more stock' });
  const l2 = s().requests.find(r => r.id === t122).lines.find(l => l.id === line.id);
  assert.equal(l2.approved, 3); assert.equal(l2.history[0].approved, 2, 'previous decision preserved');
  run('SUP', 'addComment', { requestId: t122, text: 'Thanks' });
  run('SUP', 'setFlag', { requestId: t122, flagged: true, note: 'Check' });
  expectFail(() => run('SUP', 'setFlag', { requestId: t122, flagged: true, note: 'Check' }), 'NO_CHANGE');
  const types = P.timeline(s(), t122).map(e => e.type);
  ['RECONSIDERATION_REQUESTED', 'RECONSIDERATION_ANSWERED', 'ADMIN_COMMENT', 'FLAGGED'].forEach(x => assert.ok(types.includes(x)));
  assert.ok(P.notificationsFor(s(), 'A112').some(n => n.type === 'REVIEW'));
});

test('18 history filters by item code, name, ref, IIM, direction and status', () => {
  const { s } = harness();
  assert.equal(P.historyRows(s(), 'A084', { iim: '2-0012560' })[0].req.id, 'TR-000121');
  assert.ok(P.historyRows(s(), 'A084', { direction: 'incoming' }).every(r => r.req.toId === 'P084'));
  assert.ok(P.historyRows(s(), 'A084', { code: '0010234' }).length >= 1);
  assert.ok(P.historyRows(s(), 'A084', { name: 'ventolin' }).every(r => r.req.lines.some(l => l.code === code(s(), 'Ventolin'))));
  assert.equal(P.historyRows(s(), 'A084', { transfer: 'Rejected' }).length, 0);
  assert.equal(P.historyRows(s(), 'SUP', { transfer: 'Rejected' }).length, 1);
  assert.equal(P.historyRows(s(), 'A100', { ref: 'tr-000120' }).length, 1);
});

test('21-22 persistence across reload/account switch; reset clears only the prototype namespace', () => {
  const h = harness(); const { s, run, mem, store } = h;
  run('A100', 'setCartLine', { requesterId: 'P100', supplierId: 'P200', code: '0010234', qty: 1 });
  mem.setItem('PHARMFLOW_SIDEBAR_COLLAPSED', '1');
  const raw = JSON.parse(mem.getItem(store.KEY));
  assert.equal(raw.carts.P100.lines.length, 1, 'state persisted under the namespaced key');
  assert.ok(store.KEY.startsWith('pharmflow.prototype.pharmacyTransfers.'));
  store.reset();
  assert.equal(mem.getItem('PHARMFLOW_SIDEBAR_COLLAPSED'), '1', 'non-prototype keys untouched');
  assert.equal(s().carts.P100.lines.length, 0);
  assert.equal(s().requests.length, 9);
});

test('24 isolation: prototype sources contain no backend endpoints or network clients', () => {
  const files = fs.readdirSync(JS).map(f => path.join(JS, f)).concat([path.join(__dirname, '..', 'index.html')]);
  for (const f of files) {
    const t = fs.readFileSync(f, 'utf8');
    assert.ok(!/supabase\.(co|in)|zznoshzcyxmtwfbznjyr|tovkcakucyagvbzvlnks|sb_publishable_|createClient\(|https?:\/\//.test(t), 'no backend reference in ' + path.basename(f));
  }
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(html, /connect-src 'none'/);
  assert.ok(html.indexOf('net-guard.js') < html.indexOf('core.js'), 'network guard loads first');
});
