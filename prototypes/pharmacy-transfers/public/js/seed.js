/* PROTOTYPE — fictional demo region. Every name, code, GTIN and quantity is invented.
 * The scenario is built by running the real domain operations, so every status,
 * reservation, notification and audit event is consistent by construction. */
(function (root) {
  'use strict';
  const PFT = root.PFT;
  PFT.SCHEMA = 3;

  function ean13(base12) {
    const s = base12.split('').reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0);
    return base12 + ((10 - (s % 10)) % 10);
  }
  function lcg(seed) { let x = seed; return () => (x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296; }

  const PRODUCTS = [
    ['0010234', 'Panadol Extend 665 mg · 18 tablets'], ['0010561', 'Fevadol 500 mg · 24 tablets'], ['0021007', 'Lorinase Allergy · 10 tablets'],
    ['0003418', 'Brufen 400 mg · 30 tablets'], ['0031290', 'Augmentin 1 g · 14 tablets'], ['0040077', 'Nexium 40 mg · 14 tablets'],
    ['0018802', 'Ventolin Inhaler 100 mcg'], ['0052310', 'Zyrtec 10 mg · 20 tablets'], ['0007715', 'Omega-3 1000 mg · 60 capsules'],
    ['0060142', 'Voltaren Emulgel 1% · 50 g'], ['0012009', 'Otrivin Adult Nasal Spray 0.1%'], ['0049931', 'Glucophage 500 mg · 50 tablets'],
    ['0071450', 'Concor 5 mg · 30 tablets'], ['0005508', 'Telfast 180 mg · 15 tablets'], ['0083321', 'Vitamin D3 50,000 IU · 4 capsules'],
    ['0090017', 'Mucosolvan Syrup 15 mg/5 ml · 100 ml']
  ];

  function baseState(now) {
    const snapshotAt = new Date(Date.parse(now) - 20 * 3600000).toISOString();
    const days = 60;
    const to = snapshotAt.slice(0, 10);
    const from = new Date(Date.parse(to) - (days - 1) * 86400000).toISOString().slice(0, 10);
    const pharmacies = [
      { id: 'P084', code: '084', name: 'North Plaza', regionId: 'R-C' },
      { id: 'P100', code: '100', name: 'City Center', regionId: 'R-C' },
      { id: 'P112', code: '112', name: 'Garden District', regionId: 'R-C' },
      { id: 'P200', code: '200', name: 'Harbor Road', regionId: 'R-C' },
      { id: 'P305', code: '305', name: 'West Gate', regionId: 'R-W' }
    ];
    const accounts = [
      { id: 'SUP', role: 'supervisor', regionId: 'R-C', label: 'Regional Supervisor', operator: 'Demo Supervisor' },
      ...['084', '100', '112', '200'].map(c => ({ id: 'A' + c, role: 'pharmacy', pharmacyId: 'P' + c, regionId: 'R-C', label: 'Pharmacy ' + c, operator: 'Demo Pharmacist ' + c }))
    ];
    const products = PRODUCTS.map(([code, name], i) => ({ code, name, gtins: [ean13('62999' + String(4100000 + i * 731).padStart(7, '0'))] }));
    const rnd = lcg(20261207);
    const stock = {};
    pharmacies.forEach(p => {
      stock[p.id] = {};
      products.forEach(pr => {
        if (rnd() < 0.08) return;
        const k = rnd();
        const sales = k < 0.25 ? 0 : k < 0.5 ? 1 + Math.floor(rnd() * 6) : k < 0.8 ? 8 + Math.floor(rnd() * 28) : 45 + Math.floor(rnd() * 115);
        stock[p.id][pr.code] = { reported: Math.floor(rnd() * 48), sales };
      });
    });
    Object.assign(stock.P084['0010234'] = stock.P084['0010234'] || {}, { reported: 4, sales: 96 });
    stock.P100['0010234'] = { reported: 22, sales: 0 };
    stock.P112['0010234'] = { reported: 30, sales: 18 };
    stock.P200['0010234'] = { reported: 14, sales: 3 };
    stock.P305['0010234'] = { reported: 40, sales: 0 };
    stock.P200['0003418'] = { reported: 26, sales: 2 };
    stock.P100['0003418'] = { reported: 18, sales: 61 };
    stock.P112['0031290'] = { reported: 16, sales: 0 };
    return {
      schema: PFT.SCHEMA, createdAt: now,
      meta: { seq: { request: 115, shipment: 40, audit: 0, notif: 0 }, rule: { minShelf: 2, coverDays: 30, staleAfterDays: 3, recommendMin: 2 }, iim: { prefix: '2-00', minDigitsAfterPrefix: 1 } },
      regions: [{ id: 'R-C', name: 'Central Demo Region' }, { id: 'R-W', name: 'West Demo Region' }],
      pharmacies, accounts, products, stock,
      dataSource: { sourceId: 'demo-workbook', snapshotAt, lastUpdate: snapshotAt, salesPeriod: { from, to, days },
        imports: [{ id: 'IMP-0001', at: new Date(Date.parse(snapshotAt) - 7 * 86400000).toISOString(), by: 'Regional Supervisor', source: 'Demo workbook (fictional, in-browser)', pharmacies: 5, products: 16, snapshotAt: new Date(Date.parse(snapshotAt) - 7 * 86400000).toISOString(), period: { from, to, days }, status: 'Success' },
          { id: 'IMP-0002', at: snapshotAt, by: 'Regional Supervisor', source: 'Demo workbook (fictional, in-browser)', pharmacies: 5, products: 16, snapshotAt, period: { from, to, days }, status: 'Success' }] },
      carts: {}, requests: [], shipments: [], notifications: [], audit: []
    };
  }

  PFT.createSeedState = (nowIso) => {
    const now = nowIso || new Date().toISOString();
    const state = baseState(now);
    state.meta.seq.import = 2;
    const at = (h) => new Date(Date.parse(now) - h * 3600000).toISOString();
    const ensure = (sup, code, qty) => {
      const r = state.stock[sup][code] = state.stock[sup][code] || { reported: 0, sales: 0 };
      r.sales = Math.min(r.sales, 4);
      r.reported = Math.max(r.reported, qty + 14);
    };
    const C = (n) => PRODUCTS.find(p => p[1].startsWith(n))[0];
    const scenario = [
      ['P200', 'P084', [['Fevadol', 3]]], ['P200', 'P112', [['Brufen', 6], ['Zyrtec', 4]]], ['P084', 'P112', [['Panadol', 5], ['Omega', 4]]],
      ['P100', 'P084', [['Nexium', 6], ['Ventolin', 3], ['Voltaren', 4]]], ['P200', 'P100', [['Augmentin', 5]]],
      ['P084', 'P100', [['Telfast', 6], ['Otrivin', 5], ['Glucophage', 8]]], ['P112', 'P200', [['Concor', 5], ['Vitamin', 3]]],
      ['P084', 'P200', [['Mucosolvan', 4], ['Zyrtec', 3]]], ['P100', 'P084', [['Lorinase', 4], ['Brufen', 5]]]
    ];
    scenario.forEach(([, sup, lines]) => lines.forEach(([n, q]) => ensure(sup, C(n), q)));
    const ctx = (acc, h) => ({ accountId: acc, now: at(h) });
    const acc = (pid) => 'A' + pid.slice(1);
    const submit = (i, h) => {
      const [from, sup, lines] = scenario[i];
      lines.forEach(([n, q]) => PFT.setCartLine(state, ctx(acc(from), h + 0.2), { requesterId: from, supplierId: sup, code: C(n), qty: q }));
      return PFT.submitCart(state, ctx(acc(from), h), { requesterId: from, draftId: state.carts[from].draftId }).requests[0];
    };
    const req = (id) => state.requests.find(r => r.id === id);
    const L = (id, n) => req(id).lines.find(l => l.code === C(n)).id;
    const all = (id) => req(id).lines.map(l => ({ lineId: l.id, approved: l.requested }));
    const R = PFT.REASONS;

    const t116 = submit(0, 216); PFT.cancelRequest(state, ctx('A200', 214), { requestId: t116, reason: 'SOURCED_ELSEWHERE', note: '' });
    const t117 = submit(1, 192); PFT.respondToRequest(state, ctx('A112', 190), { requestId: t117, decisions: all(t117) });
    PFT.createShipment(state, ctx('A112', 186), { requestId: t117, iim: '2-0012501', lines: [{ lineId: L(t117, 'Brufen'), qty: 6 }, { lineId: L(t117, 'Zyrtec'), qty: 2 }] });
    PFT.closeRemaining(state, ctx('A112', 185), { requestId: t117, reason: 'NEAR_EXPIRY', note: 'Remaining Zyrtec units expire within 45 days.' });
    PFT.confirmReceipt(state, ctx('A200', 170), { shipmentId: state.shipments[0].id, lines: [{ lineId: L(t117, 'Brufen'), qty: 6 }, { lineId: L(t117, 'Zyrtec'), qty: 2 }] });

    const t118 = submit(2, 168); PFT.respondToRequest(state, ctx('A112', 165), { requestId: t118, decisions: all(t118) });
    const s118 = PFT.createShipment(state, ctx('A112', 160), { requestId: t118, iim: '2-0012533', lines: all(t118).map(l => ({ lineId: l.lineId, qty: l.approved })) });
    PFT.confirmReceipt(state, ctx('A084', 140), { shipmentId: s118.id, lines: all(t118).map(l => ({ lineId: l.lineId, qty: l.approved })) });

    const t119 = submit(3, 120);
    PFT.respondToRequest(state, ctx('A084', 117), { requestId: t119, decisions: [
      { lineId: L(t119, 'Nexium'), approved: 4, reason: R[3].id, note: 'Two units held for a regular patient.' },
      { lineId: L(t119, 'Ventolin'), approved: 0, reason: 'NEAR_EXPIRY', note: 'Batch expires within 60 days.' },
      { lineId: L(t119, 'Voltaren'), approved: 4 }] });
    PFT.createShipment(state, ctx('A084', 112), { requestId: t119, iim: '2-0012547', lines: [{ lineId: L(t119, 'Nexium'), qty: 4 }, { lineId: L(t119, 'Voltaren'), qty: 4 }] });

    const t120 = submit(4, 96); PFT.rejectEntireRequest(state, ctx('A100', 93), { requestId: t120, reason: 'LOCAL_SALES', note: 'Seasonal demand at City Center.' });

    const t121 = submit(5, 72); PFT.respondToRequest(state, ctx('A100', 70), { requestId: t121, decisions: all(t121) });
    const s1 = PFT.createShipment(state, ctx('A100', 66), { requestId: t121, iim: '2-0012560', lines: [{ lineId: L(t121, 'Telfast'), qty: 6 }, { lineId: L(t121, 'Otrivin'), qty: 3 }] });
    PFT.confirmReceipt(state, ctx('A084', 50), { shipmentId: s1.id, lines: [{ lineId: L(t121, 'Telfast'), qty: 5 }, { lineId: L(t121, 'Otrivin'), qty: 3 }] });
    PFT.createShipment(state, ctx('A100', 30), { requestId: t121, iim: '2-0012574', lines: [{ lineId: L(t121, 'Otrivin'), qty: 2 }] });

    const t122 = submit(6, 48);
    PFT.respondToRequest(state, ctx('A200', 44), { requestId: t122, decisions: [{ lineId: L(t122, 'Concor'), approved: 5 }, { lineId: L(t122, 'Vitamin'), approved: 2, reason: 'INSUFFICIENT_STOCK', note: '' }] });
    submit(7, 20);
    submit(8, 6);

    PFT.addComment(state, ctx('SUP', 90), { requestId: t120, text: 'Noted. Pharmacy 200, please check Pharmacy 112 for Augmentin before the weekend.' });
    PFT.setFlag(state, ctx('SUP', 100), { requestId: t119, flagged: true, note: 'Verify Ventolin batch expiry handling with Pharmacy 084.' });
    PFT.requestReconsideration(state, ctx('SUP', 26), { requestId: t122, note: 'Pharmacy 112 has an ongoing patient need for Vitamin D3. Please re-check available stock.' });

    state.notifications.forEach(n => { if (Date.parse(n.at) < Date.parse(now) - 36 * 3600000) n.read = true; });
    state.carts = {};
    ['P084', 'P100', 'P112', 'P200'].forEach(p => PFT.ensureCart(state, p));
    return state;
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
