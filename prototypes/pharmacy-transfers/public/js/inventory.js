/* PROTOTYPE — inventory snapshot, transparent availability rule, soft reservations, search.
 * Reported Stock is never rewritten here. Estimated availability is derived. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  /** Per-line quantities derived only from the request and shipment records. */
  PFT.lineMetrics = (state, request, line) => {
    const ships = state.shipments.filter(s => s.requestId === request.id);
    let shipped = 0, received = 0, resolvedShort = 0;
    ships.forEach(s => s.lines.forEach(l => {
      if (l.lineId !== line.id) return;
      shipped += l.qty;
      received += PFT.sum(s.receipts, r => PFT.sum(r.lines.filter(x => x.lineId === line.id), x => x.qty));
      if (s.resolution) resolvedShort += (s.resolution.lines.find(x => x.lineId === line.id) || { qty: 0 }).qty;
    }));
    const approved = line.decision === 'pending' ? 0 : line.approved;
    const closed = line.closedQty || 0;
    const rejected = line.decision === 'pending' ? 0 : line.requested - line.approved;
    return {
      requested: line.requested, approved, rejected, shipped, received, closed, resolvedShort,
      remaining: request.cancelled ? 0 : Math.max(0, approved - shipped - closed),
      inTransit: Math.max(0, shipped - received - resolvedShort)
    };
  };

  PFT.movementClass = (state, sales) => {
    const perMonth = sales / state.dataSource.salesPeriod.days * 30;
    if (sales === 0) return { id: 'zero', label: 'Zero sales', rank: 0 };
    if (perMonth < 4) return { id: 'low', label: 'Low sales', rank: 1 };
    if (perMonth < 20) return { id: 'moderate', label: 'Moderate', rank: 2 };
    return { id: 'fast', label: 'Fast-moving', rank: 3 };
  };

  /** Coordination-only reservation: approved-not-yet-shipped plus shipped-after-snapshot. */
  PFT.reservedQty = (state, pharmacyId, code, exceptRequestId) => {
    let reserved = 0;
    const snapAt = state.dataSource.snapshotAt;
    state.requests.forEach(r => {
      if (r.toId !== pharmacyId || r.cancelled || r.id === exceptRequestId) return;
      r.lines.forEach(l => { if (l.code === code) reserved += PFT.lineMetrics(state, r, l).remaining; });
    });
    state.shipments.forEach(s => {
      if (s.fromId !== pharmacyId || s.at <= snapAt || s.requestId === exceptRequestId) return;
      s.lines.forEach(l => { if (l.code === code) reserved += l.qty; });
    });
    return reserved;
  };

  /** Shipments for an excluded request still count once they are after the snapshot. */
  PFT.shippedAfterSnapshot = (state, pharmacyId, code, requestId) => PFT.sum(
    state.shipments.filter(s => s.fromId === pharmacyId && s.requestId === requestId && s.at > state.dataSource.snapshotAt),
    s => PFT.sum(s.lines.filter(l => l.code === code), l => l.qty));

  PFT.availability = (state, pharmacyId, code, opts) => {
    const rec = (state.stock[pharmacyId] || {})[code];
    if (!rec) return null;
    const rule = state.meta.rule;
    const except = opts && opts.exceptRequestId;
    const cover = Math.ceil(rec.sales / state.dataSource.salesPeriod.days * rule.coverDays);
    const keep = Math.max(rule.minShelf, cover);
    const reservedOthers = PFT.reservedQty(state, pharmacyId, code, except) + (except ? PFT.shippedAfterSnapshot(state, pharmacyId, code, except) : 0);
    return {
      reported: rec.reported, sales: rec.sales, keep, reserved: reservedOthers,
      estimated: Math.max(0, rec.reported - keep - reservedOthers),
      /** Hard ceiling for supplier confirmation: never above reported minus others' reservations. */
      physicalCeiling: Math.max(0, rec.reported - reservedOthers),
      movement: PFT.movementClass(state, rec.sales)
    };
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
      else if (q.length >= 4 && p.gtins.some(g => g.includes(q))) score = 40;
      if (score >= 0) scored.push({ p, score });
    });
    return scored.sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name)).map(x => x.p);
  };

  /** Supplier rows for one item, limited to the requester's region, excluding itself. */
  PFT.stockRows = (state, requesterPharmacyId, code) => {
    const me = PFT.pharmacy(state, requesterPharmacyId);
    const cart = state.carts[requesterPharmacyId] || { lines: [] };
    const rows = PFT.regionPharmacies(state, me.regionId)
      .filter(p => p.id !== requesterPharmacyId)
      .map(p => {
        const av = PFT.availability(state, p.id, code);
        if (!av) return null;
        const inCart = (cart.lines.find(l => l.supplierId === p.id && l.code === code) || { qty: 0 }).qty;
        return Object.assign({ pharmacy: p, inCart }, av);
      }).filter(Boolean);
    rows.sort((a, b) => (b.estimated > 0) - (a.estimated > 0) || a.movement.rank - b.movement.rank || b.estimated - a.estimated || a.pharmacy.code.localeCompare(b.pharmacy.code));
    rows.forEach(r => { r.recommended = r.estimated >= state.meta.rule.recommendMin && r.movement.rank <= 1; });
    return rows;
  };

  /** Open demand by the requester for the same item (duplicate-demand warning). */
  PFT.openDemand = (state, requesterPharmacyId, code) => {
    const out = [];
    state.requests.forEach(r => {
      if (r.fromId !== requesterPharmacyId || r.cancelled) return;
      const st = PFT.transferStatus(state, r);
      if (['Rejected', 'Cancelled'].includes(st)) return;
      r.lines.forEach(l => {
        if (l.code !== code) return;
        const m = PFT.lineMetrics(state, r, l);
        const open = l.decision === 'pending' ? l.requested : m.remaining + m.inTransit;
        if (open > 0) out.push({ requestId: r.id, supplierId: r.toId, qty: open, pending: l.decision === 'pending' });
      });
    });
    return out;
  };

  PFT.snapshotAgeDays = (state, now) => (Date.parse(now) - Date.parse(state.dataSource.snapshotAt)) / 86400000;
  PFT.isStale = (state, now) => PFT.snapshotAgeDays(state, now) > state.meta.rule.staleAfterDays;
})(typeof globalThis !== 'undefined' ? globalThis : this);
