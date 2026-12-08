/* PROTOTYPE V2 — fictional demo region. Every name, code, GTIN, TO number and quantity is invented.
 * The scenario is built by running the real domain operations, so statuses, commitments,
 * notifications and audit events are consistent by construction. */
(function (root) {
  'use strict';
  const PFT = root.PFT;
  PFT.SCHEMA = 8;

  function ean13(base12) {
    const s = base12.split('').reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0);
    return base12 + ((10 - (s % 10)) % 10);
  }
  function lcg(seed) { let x = seed; return () => (x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296; }

  PFT.DEMO_PRODUCTS = [
    ['1078456', 'Panadol Extend'], ['1012458', 'Fevadol 500 mg'], ['1023654', 'Brufen 400 mg'], ['1032547', 'Lorinase Tablets'],
    ['1054872', 'Augmentin 1 g'], ['1087456', 'Mounjaro 5 mg'], ['1065321', 'Nexium 40 mg'], ['1043298', 'Zyrtec 10 mg'],
    ['1091234', 'Ventolin Inhaler'], ['1019876', 'Vitamin D3 50,000 IU'], ['1036547', 'Otrivin Nasal Spray'], ['1071111', 'Glucophage 500 mg']
  ];
  /** Fictional item categories (used by per-category coverage days). */
  PFT.CATEGORIES = ['مسكنات', 'مضادات حيوية', 'أمراض مزمنة', 'حساسية وتنفس', 'جهاز هضمي', 'فيتامينات'];
  const CAT = { '1078456': 'مسكنات', '1012458': 'مسكنات', '1023654': 'مسكنات', '1032547': 'حساسية وتنفس', '1054872': 'مضادات حيوية', '1087456': 'أمراض مزمنة',
    '1065321': 'جهاز هضمي', '1043298': 'حساسية وتنفس', '1091234': 'حساسية وتنفس', '1019876': 'فيتامينات', '1036547': 'حساسية وتنفس', '1071111': 'أمراض مزمنة' };
  const CODES = ['001', '002', '003', '004', '005', '006', '007', '008', '009', '010'];

  function baseState(now) {
    const snapshotAt = new Date(Date.parse(now) - 18 * 3600000).toISOString();
    const days = 60;
    const to = new Date(Date.parse(now) - 86400000).toISOString().slice(0, 10);
    const from = new Date(Date.parse(to) - (days - 1) * 86400000).toISOString().slice(0, 10);
    const pharmacies = CODES.map((c, i) => ({ id: 'P' + c, code: c, name: 'صيدلية ' + c, regionId: 'R-C' }));
    const accounts = [{ id: 'SUP', role: 'supervisor', regionId: 'R-C', label: 'د. أحمد إبراهيم', operator: 'د. أحمد إبراهيم' }]
      .concat(pharmacies.map(p => ({ id: 'A' + p.code, role: 'pharmacy', pharmacyId: p.id, regionId: 'R-C', label: `صيدلية ${p.code}`, operator: `صيدلي تجريبي ${p.code}` })));
    const products = PFT.DEMO_PRODUCTS.map(([code, name], i) => ({ code, name, category: CAT[code], gtins: [ean13('62999' + String(5200000 + i * 913).padStart(7, '0'))] }));
    const rnd = lcg(20261207);
    const stock = {}, sales = {};
    pharmacies.forEach(p => {
      stock[p.id] = {}; sales[p.id] = {};
      products.forEach(pr => {
        if (rnd() < 0.06) return;
        const k = rnd();
        stock[p.id][pr.code] = 4 + Math.floor(rnd() * 46);
        sales[p.id][pr.code] = k < 0.25 ? 0 : k < 0.55 ? 1 + Math.floor(rnd() * 12) : k < 0.85 ? 14 + Math.floor(rnd() * 40) : 70 + Math.floor(rnd() * 90);
      });
    });
    // Readable showcase values for Panadol Extend.
    Object.assign(stock, {}); stock.P001['1078456'] = 3; sales.P001['1078456'] = 110;
    [['P002', 30, 6], ['P003', 26, 0], ['P004', 12, 18], ['P005', 34, 9], ['P006', 8, 40], ['P007', 40, 3], ['P008', 22, 12], ['P009', 15, 2], ['P010', 18, 55]]
      .forEach(([p, s, q]) => { stock[p]['1078456'] = s; sales[p]['1078456'] = q; });
    sales.P009['1087456'] = null; stock.P009['1087456'] = 20; // missing sales data → no recommendation
    return {
      schema: PFT.SCHEMA, createdAt: now,
      meta: { seq: { request: 115, shipment: 40, audit: 0, notif: 0, bulk: 0, admin: 0, import: 0 }, to: { prefix: 'TO-', minDigits: 1 } },
      policy: { template: 'sales', coverDays: 30, periodDays: days, minUnits: 2, categoryCover: {}, overrides: {}, staleAfterDays: 3, updatedAt: null, updatedBy: null }, policyHistory: [],
      pharmacies, accounts, products,
      stockData: { snapshotAt, lastUpdate: snapshotAt, records: stock },
      salesData: { period: { from, to, days }, lastUpdate: snapshotAt, records: sales },
      dataHistory: [], carts: {}, requests: [], shipments: [], bulks: [], directives: [], notifications: [], audit: []
    };
  }

  PFT.createSeedState = (nowIso) => {
    const now = nowIso || new Date().toISOString();
    const state = baseState(now);
    const at = (h) => new Date(Date.parse(now) - h * 3600000).toISOString();
    const ctx = (acc, h) => ({ accountId: acc, now: at(h) });
    const C = (n) => PFT.DEMO_PRODUCTS.find(p => p[1].startsWith(n))[0];
    const ensure = (sup, code, qty) => {
      state.stockData.records[sup][code] = Math.max(state.stockData.records[sup][code] || 0, qty + 16);
      state.salesData.records[sup][code] = Math.min(state.salesData.records[sup][code] == null ? 2 : state.salesData.records[sup][code], 6);
    };
    const acc = (pid) => 'A' + pid.slice(1);
    const scenario = [
      ['P003', 'P001', [['Fevadol', 3]]],
      ['P002', 'P003', [['Brufen', 6], ['Augmentin', 4]]],
      ['P001', 'P003', [['Panadol', 5], ['Lorinase', 4]]],
      ['P004', 'P001', [['Nexium', 6], ['Ventolin', 3], ['Brufen', 4]]],
      ['P002', 'P004', [['Augmentin', 5]]],
      ['P001', 'P002', [['Mounjaro', 6], ['Otrivin', 5], ['Glucophage', 8]]],
      ['P003', 'P005', [['Panadol', 10], ['Fevadol', 6], ['Brufen', 4]]],
      ['P001', 'P006', [['Zyrtec', 4], ['Vitamin', 3]]],
      ['P005', 'P001', [['Lorinase', 4], ['Brufen', 5]]]
    ];
    scenario.forEach(([, sup, lines]) => lines.forEach(([n, q]) => ensure(sup, C(n), q)));
    const submit = (i, h) => {
      const [from, sup, lines] = scenario[i];
      lines.forEach(([n, q]) => PFT.addToCart(state, ctx(acc(from), h + 0.2), { requesterId: from, supplierId: sup, code: C(n), qty: q }));
      return PFT.submitCart(state, ctx(acc(from), h), { requesterId: from, draftId: state.carts[from].draftId }).requests[0];
    };
    const R = (id) => state.requests.find(r => r.id === id);
    const L = (id, n) => R(id).lines.find(l => l.code === C(n)).id;
    const full = (id) => R(id).lines.map(l => ({ lineId: l.id, transferQty: l.requested }));
    const shipOf = (id, i) => state.shipments.filter(s => s.requestId === id)[i || 0];
    const recvAll = (sh, acc2, h) => PFT.receiveShipment(state, ctx(acc2, h), { shipmentId: sh.id, mode: 'all' });

    const t116 = submit(0, 230); PFT.cancelRequest(state, ctx('A003', 228), { requestId: t116, reason: 'SOURCED_ELSEWHERE' });

    const t117 = submit(1, 200);
    PFT.confirmTransfer(state, ctx('A003', 197), { requestId: t117, to: 'TO-000562401', lines: [{ lineId: L(t117, 'Brufen'), transferQty: 6 }, { lineId: L(t117, 'Augmentin'), transferQty: 2, diff: 'DEFER' }] });
    PFT.closeRemaining(state, ctx('A003', 190), { requestId: t117, reason: 'NEAR_EXPIRY', note: 'الكمية المتبقية تنتهي خلال 45 يوماً' });
    PFT.markPickedUp(state, ctx('A003', 188), { shipmentId: shipOf(t117).id });
    recvAll(shipOf(t117), 'A002', 180);

    const t118 = submit(2, 170);
    PFT.confirmTransfer(state, ctx('A003', 166), { requestId: t118, to: 'TO-000562433', lines: full(t118) });
    PFT.markPickedUp(state, ctx('A003', 164), { shipmentId: shipOf(t118).id });
    recvAll(shipOf(t118), 'A001', 150);

    const t119 = submit(3, 122);
    PFT.confirmTransfer(state, ctx('A001', 118), { requestId: t119, to: 'TO-000562447', lines: [
      { lineId: L(t119, 'Nexium'), transferQty: 4, diff: 'INSUFFICIENT', note: '' },
      { lineId: L(t119, 'Ventolin'), transferQty: 0, diff: 'NEAR_EXPIRY', note: 'Batch expires within 60 days' },
      { lineId: L(t119, 'Brufen'), transferQty: 4 }] });
    PFT.markPickedUp(state, ctx('A001', 110), { shipmentId: shipOf(t119).id });

    const t120 = submit(4, 98); PFT.rejectAll(state, ctx('A004', 95), { requestId: t120, reason: 'NEEDED_LOCALLY', note: '' });

    const t121 = submit(5, 74);
    PFT.confirmTransfer(state, ctx('A002', 71), { requestId: t121, to: 'TO-000562460', lines: [
      { lineId: L(t121, 'Mounjaro'), transferQty: 6 }, { lineId: L(t121, 'Otrivin'), transferQty: 3, diff: 'DEFER' }, { lineId: L(t121, 'Glucophage'), transferQty: 0, diff: 'DEFER', note: 'Next delivery day' }] });
    PFT.receiveShipment(state, ctx('A001', 52), { shipmentId: shipOf(t121).id, mode: 'different', lines: [{ lineId: L(t121, 'Mounjaro'), qty: 5 }, { lineId: L(t121, 'Otrivin'), qty: 3 }], note: 'عبوة ناقصة في الكرتونة' });
    PFT.transferRemaining(state, ctx('A002', 30), { requestId: t121, to: 'TO-000562474', lines: [{ lineId: L(t121, 'Otrivin'), qty: 2 }] });

    const t122 = submit(6, 60);
    PFT.confirmTransfer(state, ctx('A005', 57), { requestId: t122, to: 'TO-000562491', lines: [
      { lineId: L(t122, 'Panadol'), transferQty: 10 }, { lineId: L(t122, 'Fevadol'), transferQty: 0, diff: 'INSUFFICIENT' }, { lineId: L(t122, 'Brufen'), transferQty: 0, diff: 'NOT_AVAILABLE' }] });
    recvAll(shipOf(t122), 'A003', 40);

    const t123 = submit(7, 20);
    const t124 = submit(8, 5);

    // Supervisor bulk batch BT-00001: many-to-one, one-to-many and multiple items per pair.
    const bulkRows = [
      { code: C('Panadol'), from: '007', to: '001', qty: 6 }, { code: C('Brufen'), from: '007', to: '001', qty: 3 },
      { code: C('Panadol'), from: '008', to: '001', qty: 4 },
      { code: C('Augmentin'), from: '009', to: '002', qty: 3 }, { code: C('Augmentin'), from: '009', to: '003', qty: 2 }
    ];
    [['P007', 'Panadol', 9], ['P007', 'Brufen', 3], ['P008', 'Panadol', 4], ['P009', 'Augmentin', 5]].forEach(([p, n, q]) => ensure(p, C(n), q));
    const bt = PFT.createBulk(state, ctx('SUP', 46), { draftId: 'SEED-BT-1', rows: bulkRows, title: 'Weekend rebalancing' }).bulk;
    const [b1, , b3, b4] = bt.requestIds;
    PFT.confirmTransfer(state, ctx('A007', 40), { requestId: b1, to: 'TO-000562502', lines: full(b1) });
    PFT.confirmTransfer(state, ctx('A009', 38), { requestId: b3, to: 'TO-000562508', lines: full(b3) });
    PFT.markPickedUp(state, ctx('A009', 36), { shipmentId: shipOf(b3).id });
    recvAll(shipOf(b3), 'A002', 30);
    PFT.rejectAll(state, ctx('A009', 37), { requestId: b4, reason: 'NEAR_EXPIRY', note: '' });

    // Older completed transfers (received 20–35 days ago) so the benefit measurement has 14/30-day results:
    // one item that sells fast at the requester, one that sells slowly, one that does not sell there at all.
    const pick = (pid, test, not) => PFT.DEMO_PRODUCTS.map(p => p[0]).find(c => !(not || []).includes(c) && state.stockData.records[pid][c] != null && state.salesData.records[pid][c] != null && test(state.salesData.records[pid][c]));
    const old = [
      ['P004', 'P003', pick('P004', v => v >= 30), 6, 840, 'all'],
      ['P006', 'P002', pick('P006', v => v >= 3 && v <= 12), 6, 790, 'less'],
      ['P008', 'P005', '1019876', 5, 520, 'all'],
      ['P007', 'P003', '1043298', 4, 760, 'all']
    ].filter(o => o[2]);
    // Fictional slow movers: these two items do not sell at the requesting pharmacy (shows "لم يتحرك").
    state.salesData.records.P008['1019876'] = 0; state.stockData.records.P008['1019876'] = state.stockData.records.P008['1019876'] || 6;
    state.salesData.records.P007['1043298'] = 0; state.stockData.records.P007['1043298'] = state.stockData.records.P007['1043298'] || 5;
    old.forEach(([from, sup, code, qty, h, how], i) => {
      ensure(sup, code, qty);
      PFT.addToCart(state, ctx(acc(from), h + 0.2), { requesterId: from, supplierId: sup, code, qty });
      const id = PFT.submitCart(state, ctx(acc(from), h), { requesterId: from, draftId: state.carts[from].draftId }).requests[0];
      PFT.confirmTransfer(state, ctx(acc(sup), h - 3), { requestId: id, to: 'TO-00056' + String(2300 + i * 7), lines: full(id) });
      const sh = shipOf(id);
      if (how === 'less') PFT.receiveShipment(state, ctx(acc(from), h - 20), { shipmentId: sh.id, mode: 'different', lines: [{ lineId: sh.lines[0].lineId, qty: qty - 2 }], note: '' });
      else recvAll(sh, acc(from), h - 20);
    });

    // Administrative actions in each state.
    PFT.adminAction(state, ctx('SUP', 92), { requestId: t120, type: 'CLARIFY', text: 'يرجى توضيح سبب رفض Augmentin بالكامل.' });
    PFT.adminAction(state, ctx('SUP', 91), { requestId: t120, type: 'AUDIT', text: 'متابعة نمط رفض صيدلية 004 لأصناف المضادات الحيوية.' });
    PFT.adminAction(state, ctx('SUP', 100), { requestId: t119, type: 'REVIEW', text: 'يرجى مراجعة كمية Nexium، المبيعات لديكم منخفضة.' });
    PFT.adminAction(state, ctx('SUP', 36), { requestId: t122, type: 'INSTRUCT', text: 'يرجى تحويل 3 من Fevadol إلى صيدلية 003.', lines: [{ lineId: L(t122, 'Fevadol'), qty: 3 }], overReason: '' });
    PFT.adminAction(state, ctx('SUP', 150), { requestId: t118, type: 'NOTE', text: 'شكراً لسرعة التنفيذ.' });

    // Supervisor directives (V3.1): one already acknowledged, one new on the demo pharmacy 001.
    PFT.issueDirective(state, ctx('SUP', 16), { requestId: t123, type: 'QTY', note: 'حوّلوا 2 من Zyrtec فقط اليوم، والباقي مع التوريد القادم.', lines: [{ lineId: L(t123, 'Zyrtec'), qty: 2 }] });
    PFT.ackDirective(state, ctx('A006', 15), { directiveId: state.directives[0].id });
    PFT.issueDirective(state, ctx('SUP', 3), { requestId: t124, type: 'EXECUTE', note: 'الصيدلية 005 تحتاج الأصناف اليوم، يرجى التنفيذ قبل نهاية الوردية.', due: now.slice(0, 10) });

    state.notifications.forEach(n => { if (Date.parse(n.at) < Date.parse(now) - 36 * 3600000) n.read = true; });
    return finish(state);
  };

  /** "ابدأ تجربة جديدة": same pharmacies, items, Stock and sales as the original demo, with no requests,
   * TOs, notifications or bulk batches. Stock is a snapshot, so clearing transfers restores it fully. */
  PFT.createEmptyState = (nowIso) => {
    const demo = PFT.createSeedState(nowIso);
    const state = baseState(nowIso || new Date().toISOString());
    state.stockData = demo.stockData; state.salesData = demo.salesData;
    state.meta.trial = true;
    return finish(state);
  };

  function finish(state) {
    state.carts = {};
    state.pharmacies.forEach(p => PFT.ensureCart(state, p.id));
    state.dataHistory.push({ id: 'UPD-0001', at: state.stockData.snapshotAt, by: 'د. أحمد إبراهيم', method: 'Upload Combined File', touches: ['stock', 'sales'], simulated: true, status: 'Success',
      stockRecords: PFT.sum(Object.values(state.stockData.records), m => Object.keys(m).length), salesRecords: PFT.sum(Object.values(state.salesData.records), m => Object.values(m).filter(v => v != null).length), salesPeriod: state.salesData.period, snapshotAt: state.stockData.snapshotAt });
    state.meta.seq.import = 1;
    return state;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
