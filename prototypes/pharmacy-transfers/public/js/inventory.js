/* PROTOTYPE V2 — Stock and Sales snapshots, Transfer Policy, soft commitments, search.
 * Reported Stock is never rewritten by transfers. Suggested Qty is derived, never stored. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  /** Per-line quantities derived only from request, revision and shipment records. */
  PFT.lineMetrics = (state, request, line) => {
    let shipped = 0, received = 0, resolvedShort = 0;
    state.shipments.forEach(s => {
      if (s.requestId !== request.id) return;
      s.lines.forEach(l => {
        if (l.lineId !== line.id) return;
        shipped += l.qty;
        received += PFT.sum(s.receipts, r => PFT.sum(r.lines.filter(x => x.lineId === line.id), x => x.qty));
        if (s.resolution) resolvedShort += (s.resolution.lines.find(x => x.lineId === line.id) || { qty: 0 }).qty;
      });
    });
    const pending = line.decision === 'pending';
    const instructed = PFT.sum(line.revisions || [], r => r.qty);
    const approved = pending ? 0 : line.approved + instructed;
    const closed = line.closedQty || 0;
    return {
      requested: line.requested, approved, decided: pending ? 0 : line.approved, instructed,
      rejected: pending ? 0 : Math.max(0, line.requested - approved) + closed,
      shipped, received, closed, resolvedShort,
      remaining: request.cancelled ? 0 : Math.max(0, approved - shipped - closed),
      inTransit: Math.max(0, shipped - received - resolvedShort)
    };
  };

  PFT.stockOf = (state, pid, code) => { const v = (state.stockData.records[pid] || {})[code]; return v == null ? null : v; };
  PFT.salesOf = (state, pid, code) => { const v = (state.salesData.records[pid] || {})[code]; return v == null ? null : v; };

  /** Coordination-only commitments; they never change ERP stock. */
  PFT.commitments = (state, pid, code, exceptRequestId) => {
    let c = 0;
    const snapAt = state.stockData.snapshotAt;
    state.requests.forEach(r => {
      if (r.toId !== pid || r.cancelled || r.id === exceptRequestId) return;
      r.lines.forEach(l => {
        if (l.code !== code) return;
        if (l.decision === 'pending') { if (r.origin === 'bulk') c += l.requested; return; }
        c += PFT.lineMetrics(state, r, l).remaining;
      });
    });
    state.shipments.forEach(s => {
      if (s.fromId !== pid || s.at <= snapAt) return;
      s.lines.forEach(l => { if (l.code === code) c += l.qty; });
    });
    return c;
  };

  /** Transparent provisional policy (documented as a demo assumption). */
  PFT.policyCalc = (state, pid, code, opts) => {
    opts = opts || {};
    const policy = opts.policy || state.policy;
    const stock = PFT.stockOf(state, pid, code);
    const sales = PFT.salesOf(state, pid, code);
    if (stock == null) return null;
    const days = state.salesData.period.days;
    const committed = PFT.commitments(state, pid, code, opts.exceptRequestId);
    const effective = Math.max(0, stock - committed);
    if (sales == null) return { stock, sales: null, committed, effective, retained: null, suggested: null, avgDaily: null, missingSales: true };
    const avgDaily = sales / days;
    const retained = Math.max(policy.minUnits, Math.ceil(avgDaily * policy.coverDays));
    return { stock, sales, committed, effective, retained, avgDaily, suggested: Math.max(0, effective - retained), missingSales: false };
  };

  PFT.regionPharmacies = (state, regionId) => state.pharmacies.filter(p => p.regionId === regionId);

  PFT.searchProducts = (state, query) => {
    const q = String(query || '').trim();
    if (!q) return [];
    const lower = q.toLowerCase();
    const scored = [];
    state.products.forEach(p => {
      let score = -1;
      if (p.code === q) score = 100;
      else if (p.gtins.includes(q)) score = 95;
      else if (p.code.startsWith(q)) score = 80;
      else if (p.name.toLowerCase().startsWith(lower)) score = 70;
      else if (p.name.toLowerCase().includes(lower)) score = 60;
      if (score >= 0) scored.push({ p, score });
    });
    return scored.sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name)).map(x => x.p);
  };

  PFT.cartQty = (state, requesterId, supplierId, code) => ((state.carts[requesterId] || { lines: [] }).lines.find(l => l.supplierId === supplierId && l.code === code) || { qty: 0 }).qty;

  /** Supplier rows for one item within the requester's region. */
  PFT.stockRows = (state, requesterId, code) => {
    const me = PFT.pharmacy(state, requesterId);
    return PFT.regionPharmacies(state, me.regionId).filter(p => p.id !== requesterId).map(p => {
      const c = PFT.policyCalc(state, p.id, code);
      if (!c) return null;
      const inCart = PFT.cartQty(state, requesterId, p.id, code);
      const canAdd = c.suggested == null ? 0 : Math.max(0, c.suggested - inCart);
      return Object.assign({ pharmacy: p, inCart, canAdd }, c);
    }).filter(Boolean).sort((a, b) => (b.suggested || 0) - (a.suggested || 0) || a.pharmacy.code.localeCompare(b.pharmacy.code));
  };

  PFT.openDemand = (state, requesterId, code) => {
    const out = [];
    state.requests.forEach(r => {
      if (r.fromId !== requesterId || r.cancelled) return;
      r.lines.forEach(l => {
        if (l.code !== code) return;
        const m = PFT.lineMetrics(state, r, l);
        const open = l.decision === 'pending' ? l.requested : m.remaining + m.inTransit;
        if (open > 0) out.push({ requestId: r.id, supplierId: r.toId, qty: open });
      });
    });
    return out;
  };

  PFT.ageDays = (iso, now) => (Date.parse(now) - Date.parse(iso)) / 86400000;
  PFT.freshness = (state, iso, now) => {
    const d = PFT.ageDays(iso, now);
    return d > state.policy.staleAfterDays ? 'Stale' : d > 1 ? 'Ageing' : 'Fresh';
  };
  PFT.isStale = (state, now) => PFT.freshness(state, state.stockData.snapshotAt, now) === 'Stale';
})(typeof globalThis !== 'undefined' ? globalThis : this);
