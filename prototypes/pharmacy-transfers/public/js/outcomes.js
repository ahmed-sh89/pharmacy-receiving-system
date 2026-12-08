/* PROTOTYPE V3 — benefit measurement (simulated). After a TO is received, the quantity the requesting
 * pharmacy sold since receipt is compared with the quantity it actually received. In this prototype the
 * "sales since receipt" are simulated from the requester's average daily sales (deterministic, no network).
 * A real version would need periodic sales data per pharmacy and item; the result is an approximation
 * because sold units cannot be traced to the transferred units themselves. */
(function (root) {
  'use strict';
  const PFT = root.PFT;
  PFT.OUTCOME_DAYS = Object.freeze([14, 30]);
  PFT.OUTCOME_LABEL = Object.freeze({ measuring: 'قيد القياس', full: 'مُباع بالكامل', partial: 'مُباع جزئياً', idle: 'لم يتحرك' });

  /** Stable pseudo-random factor in [0.6, 1.4] per TO line, so the simulation never changes between renders. */
  function factor(key) {
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
    return 0.6 + ((h >>> 0) % 1000) / 1000 * 0.8;
  }

  /** Simulated units sold by the requester `days` after receipt (never more than received). */
  PFT.simulatedSoldSince = (state, sh, line, received, days) => {
    const sales = PFT.salesOf(state, sh.toId, line.code);
    if (!sales || !received) return 0;
    const avg = sales / state.salesData.period.days;
    return Math.min(received, Math.floor(avg * days * factor(sh.id + line.lineId)));
  };

  /** One outcome per received TO line. */
  PFT.lineOutcome = (state, sh, line, now) => {
    const at = PFT.shipmentReceivedAt(sh);
    if (!at) return null;
    const received = PFT.shipmentLine(sh, line.lineId).received;
    if (!received) return null;
    const age = PFT.ageDays(at, now);
    const checkpoint = PFT.OUTCOME_DAYS.filter(d => age >= d).pop() || null;
    const sold = PFT.simulatedSoldSince(state, sh, line, received, checkpoint || Math.max(0, age));
    const cls = !checkpoint ? 'measuring' : sold >= received ? 'full' : sold > 0 ? 'partial' : 'idle';
    return { shipment: sh, line, code: line.code, receivedAt: at, ageDays: age, checkpoint, received, sold, cls, label: PFT.OUTCOME_LABEL[cls] };
  };

  /** All outcomes in a region (supervisor) or for one requesting pharmacy. */
  PFT.outcomes = (state, opts, now) => {
    const out = [];
    state.shipments.forEach(sh => {
      const req = state.requests.find(r => r.id === sh.requestId);
      if (!req || (opts.regionId && req.regionId !== opts.regionId) || (opts.pharmacyId && sh.toId !== opts.pharmacyId)) return;
      sh.lines.forEach(l => { const o = PFT.lineOutcome(state, sh, l, now); if (o) out.push(Object.assign(o, { req })); });
    });
    return out.sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : 1));
  };

  /** Utilization = sold ÷ received over measured lines (14 days or more since receipt); null when nothing is measured yet. */
  PFT.utilization = (list) => {
    const m = list.filter(o => o.checkpoint);
    const rec = PFT.sum(m, o => o.received), sold = PFT.sum(m, o => o.sold);
    return { measured: m.length, received: rec, sold, rate: rec ? Math.round(sold / rec * 100) : null,
      full: m.filter(o => o.cls === 'full').length, partial: m.filter(o => o.cls === 'partial').length, idle: m.filter(o => o.cls === 'idle').length,
      measuring: list.length - m.length };
  };

  /** Requester coverage need for the policy cover days: what it needs, minus its own Stock and quantities already requested. */
  PFT.coverageNeed = (state, pid, code) => {
    const P = state.policy, usage = PFT.usageOf(state, pid, code, P.template === 'consumption' ? 'consumption' : 'sales', P.periodDays || state.salesData.period.days);
    if (usage == null) return null;
    const avg = usage / (P.periodDays || state.salesData.period.days), cover = PFT.coverFor(state, code);
    const target = Math.ceil(avg * cover);
    const own = PFT.stockOf(state, pid, code) || 0;
    const open = PFT.sum(PFT.openDemand(state, pid, code), d => d.qty);
    return { target, own, open, need: Math.max(0, target - own - open), coverDays: cover };
  };

  /** Repeated shortages on receipt, grouped by the transferring pharmacy. */
  PFT.shortageReport = (state, regionId) => {
    const by = new Map();
    state.shipments.forEach(sh => {
      const req = state.requests.find(r => r.id === sh.requestId);
      const short = PFT.shipmentShort(sh);
      if (!req || req.regionId !== regionId || !short) return;
      const k = sh.fromId, g = by.get(k) || { pharmacyId: k, count: 0, units: 0, tos: [] };
      g.count += 1; g.units += short; g.tos.push(sh.to); by.set(k, g);
    });
    return [...by.values()].sort((a, b) => b.count - a.count || b.units - a.units);
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
