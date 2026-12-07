/* PROTOTYPE V2 — replaceable Stock / Sales data-source adapters (Hybrid: manual upload + read-only sync).
 * Everything is simulated in the browser. No Google, Microsoft, ERP or company account is connected.
 * A failed update keeps the last successful snapshot. Updates never touch transfer records. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  PFT.UPDATE_METHODS = [
    { id: 'UPLOAD_STOCK', label: 'Upload Stock', touches: ['stock'] },
    { id: 'UPLOAD_SALES', label: 'Upload Sales', touches: ['sales'] },
    { id: 'UPLOAD_COMBINED', label: 'Upload Combined File', touches: ['stock', 'sales'] },
    { id: 'SYNC', label: 'Sync Now (simulated)', touches: ['stock', 'sales'] }
  ];
  PFT.FUTURE_SOURCES = ['Excel upload', 'Google Sheets (read-only sync)', 'OneDrive / Excel Online (read-only sync)'];

  function lcg(seed) { let x = seed >>> 0; return () => (x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296; }

  /** Adapter contract: produce({ state, now, touches }) -> { stock?, sales? }. Fictional in-browser adapter only. */
  const demoAdapter = {
    produce({ state, now, touches }) {
      const out = {};
      if (touches.includes('stock')) {
        const prev = state.stockData.snapshotAt;
        const rec = JSON.parse(JSON.stringify(state.stockData.records));
        // The new snapshot reflects TOs registered after the previous snapshot, so commitments
        // stop counting them (no double deduction).
        state.shipments.forEach(s => {
          if (s.at <= prev) return;
          s.lines.forEach(l => { if (rec[s.fromId] && rec[s.fromId][l.code] != null) rec[s.fromId][l.code] = Math.max(0, rec[s.fromId][l.code] - l.qty); });
          s.receipts.forEach(r => r.lines.forEach(l => { rec[s.toId] = rec[s.toId] || {}; rec[s.toId][l.code] = (rec[s.toId][l.code] || 0) + l.qty; }));
        });
        out.stock = { snapshotAt: now, records: rec };
      }
      if (touches.includes('sales')) {
        const days = state.salesData.period.days;
        const to = now.slice(0, 10);
        const from = new Date(Date.parse(to) - (days - 1) * 86400000).toISOString().slice(0, 10);
        const rnd = lcg(Date.parse(now) / 1000);
        const rec = {};
        Object.keys(state.salesData.records).forEach(pid => {
          rec[pid] = {};
          Object.keys(state.salesData.records[pid]).forEach(code => {
            const v = state.salesData.records[pid][code];
            rec[pid][code] = v == null ? null : Math.max(0, Math.round(v * (0.85 + rnd() * 0.3)));
          });
        });
        out.sales = { period: { from, to, days }, records: rec };
      }
      return out;
    }
  };
  PFT.dataAdapter = demoAdapter;

  const count = (records) => PFT.sum(Object.values(records), m => Object.values(m).filter(v => v != null).length);
  PFT.dataSummary = (state, now) => ({
    stock: { lastUpdate: state.stockData.lastUpdate, snapshotAt: state.stockData.snapshotAt, records: count(state.stockData.records), pharmacies: Object.keys(state.stockData.records).length, freshness: PFT.freshness(state, state.stockData.snapshotAt, now) },
    sales: { lastUpdate: state.salesData.lastUpdate, period: state.salesData.period, records: count(state.salesData.records),
      missing: PFT.sum(Object.values(state.salesData.records), m => Object.values(m).filter(v => v == null).length), freshness: PFT.freshness(state, state.salesData.period.to + 'T23:59:59.000Z', now) },
    history: state.dataHistory.slice().reverse()
  });

  PFT.runDataUpdate = (state, ctx, { method, simulateFailure }) => {
    const a = PFT.requireSupervisor(state, ctx);
    const m = PFT.UPDATE_METHODS.find(x => x.id === method) || PFT.fail('BAD_METHOD', 'طريقة التحديث غير معروفة.');
    const entry = { id: PFT.nextId(state, 'import', 'UPD-', 4), at: ctx.now, by: a.label, method: m.label, touches: m.touches, simulated: true };
    if (simulateFailure) {
      Object.assign(entry, { status: 'Failed', note: 'ملف غير صالح (محاكاة). تم الاحتفاظ بآخر بيانات ناجحة دون تغيير.' });
      state.dataHistory.push(entry);
      PFT.audit(state, ctx, { requestId: null, type: 'DATA_FAILED', detail: `فشل تحديث البيانات (${m.label}) — تم الاحتفاظ بآخر لقطة ناجحة.` });
      return entry;
    }
    const out = demoAdapter.produce({ state, now: ctx.now, touches: m.touches });
    if (out.stock) state.stockData = Object.assign({}, state.stockData, out.stock, { lastUpdate: ctx.now });
    if (out.sales) state.salesData = Object.assign({}, state.salesData, out.sales, { lastUpdate: ctx.now });
    Object.assign(entry, { status: 'Success', stockRecords: out.stock ? count(out.stock.records) : null, salesRecords: out.sales ? count(out.sales.records) : null, salesPeriod: out.sales ? out.sales.period : null, snapshotAt: out.stock ? out.stock.snapshotAt : null });
    state.dataHistory.push(entry);
    PFT.audit(state, ctx, { requestId: null, type: 'DATA_UPDATED', detail: `تم تحديث البيانات (${m.label}، محاكاة).` });
    return entry;
  };

  /** Demo helper to show the stale warning deliberately. */
  PFT.ageStock = (state, ctx, { days }) => {
    PFT.requireSupervisor(state, ctx);
    state.stockData.snapshotAt = new Date(Date.parse(ctx.now) - days * 86400000).toISOString();
    PFT.audit(state, ctx, { requestId: null, type: 'DATA_AGED', detail: `عرض تجريبي: تاريخ لقطة Stock أصبح قبل ${days} أيام لإظهار تنبيه البيانات القديمة.` });
  };

  /** Live preview of a policy change for one item across region pharmacies (nothing is saved). */
  PFT.policyPreview = (state, accountId, code, policy) => {
    const a = PFT.account(state, accountId);
    return PFT.regionPharmacies(state, a.regionId).map(p => {
      const cur = PFT.policyCalc(state, p.id, code), next = PFT.policyCalc(state, p.id, code, { policy });
      return cur ? { pharmacy: p, cur, next } : null;
    }).filter(Boolean);
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
