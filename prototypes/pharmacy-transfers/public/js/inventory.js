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
        // V3.2 reservation, first come first served: an unanswered request reserves its quantity until it is
        // answered, cancelled or its reservation expires (coordination only; real stock stays in the ERP).
        if (l.decision === 'pending') { if (!r.reservationExpiredAt) c += l.requested; return; }
        c += PFT.lineMetrics(state, r, l).remaining;
      });
    });
    state.shipments.forEach(s => {
      if (s.fromId !== pid || s.at <= snapAt) return;
      s.lines.forEach(l => { if (l.code === code) c += l.qty; });
    });
    return c;
  };

  /** Hours an unanswered request keeps its reservation (supervisor setting, default 24). Bulk requests never expire. */
  PFT.reservationHours = (state) => (state.policy.reservationHours == null ? 24 : state.policy.reservationHours);
  PFT.reservationUntil = (state, r) => new Date(Date.parse(r.reservedAt || r.createdAt) + PFT.reservationHours(state) * 3600000).toISOString();
  PFT.dueReservations = (state, nowIso) => state.requests.filter(r => r.origin !== 'bulk' && !r.cancelled && !r.reservationExpiredAt && r.lines.some(l => l.decision === 'pending') && PFT.reservationUntil(state, r) <= nowIso);
  /** Releases expired reservations and tells both pharmacies (run before every action and periodically). */
  PFT.expireReservations = (state, ctx) => {
    const due = PFT.dueReservations(state, ctx.now);
    due.forEach(r => {
      r.reservationExpiredAt = ctx.now;
      const h = PFT.reservationHours(state);
      PFT.audit(state, ctx, { requestId: r.id, type: 'RESERVATION_EXPIRED', detail: `انتهى حجز الكمية بعد ${h} ساعة دون رد من الصيدلية ${PFT.pLabel(state, r.toId)}. عادت الكمية متاحة لباقي الصيدليات، ويمكن للصيدلية المحوِّلة الرد إذا كان الرصيد ما زال يسمح.` });
      PFT.notify(state, Object.assign({}, ctx, { accountId: 'SYSTEM' }), [PFT.accountForPharmacy(state, r.fromId), PFT.accountForPharmacy(state, r.toId)], { type: 'RESERVATION_EXPIRED', requestId: r.id, title: 'انتهى حجز الكمية', body: `${r.id}: مرّت ${h} ساعة دون رد، فعادت الكمية المحجوزة متاحة للجميع.` });
    });
    return due.length;
  };

  /** Availability-rule templates (V3.1). The default is an illustrative assumption, not the supervisor's real rule. */
  PFT.TEMPLATES = Object.freeze({
    sales: { label: 'بحسب المبيعات', desc: 'يُحتفظ في الصيدلية بما يغطي متوسط المبيعات لعدد أيام التغطية، والباقي متاح للتحويل.' },
    consumption: { label: 'بحسب الاستهلاك', desc: 'مثل «بحسب المبيعات» لكن على الاستهلاك الكلي (مبيعات + صرف داخلي). بيانات الاستهلاك هنا محاكاة.' },
    idle: { label: 'رصيد راكد فقط', desc: 'لا يُتاح للتحويل إلا الصنف الذي لم يُبع خلال الفترة، بعد ترك الحد الأدنى.' }
  });
  PFT.PERIODS = Object.freeze([60, 90, 180]);
  /** Units sold (or consumed) in the chosen period. Only the 60-day sales are loaded data; 90/180 days and
   * consumption are simulated from them (deterministic), as documented in the handoff pack. */
  PFT.usageOf = (state, pid, code, template, periodDays) => {
    const s = PFT.salesOf(state, pid, code);
    if (s == null) return null;
    const base = state.salesData.period.days;
    const days = periodDays || base;
    let u = template === 'consumption' ? s * PFT.hashFactor('c|' + pid + code, 1.05, 1.35) : s;
    if (days !== base) u = u / base * days * PFT.hashFactor('p' + days + '|' + pid + code, 0.85, 1.15);
    return template === 'consumption' || days !== base ? Math.round(u) : s;
  };
  const fullPolicy = (state, p) => Object.assign({ template: 'sales', periodDays: state.salesData.period.days, categoryCover: {}, overrides: {} }, p || state.policy);
  PFT.coverFor = (state, code, policy) => { const P = fullPolicy(state, policy), cat = (PFT.product(state, code) || {}).category; return P.categoryCover && P.categoryCover[cat] != null ? P.categoryCover[cat] : P.coverDays; };

  /** Transparent availability calculation for one pharmacy and item, with the supervisor's manual override. */
  PFT.policyCalc = (state, pid, code, opts) => {
    opts = opts || {};
    const P = fullPolicy(state, opts.policy);
    const stock = PFT.stockOf(state, pid, code);
    const sales = PFT.salesOf(state, pid, code);
    if (stock == null) return null;
    const committed = PFT.commitments(state, pid, code, opts.exceptRequestId);
    const effective = Math.max(0, stock - committed);
    const cover = PFT.coverFor(state, code, P), usage = PFT.usageOf(state, pid, code, P.template, P.periodDays);
    const ov = P.overrides ? P.overrides[pid + '|' + code] : null;
    const out = { stock, sales, committed, effective, cover, template: P.template, periodDays: P.periodDays, usage, category: (PFT.product(state, code) || {}).category, override: ov || null, overridden: false };
    let calc;
    if (usage == null) calc = { retained: null, suggested: null, avgDaily: null, missingSales: true };
    else {
      const avgDaily = usage / P.periodDays;
      const retained = P.template === 'idle' ? (usage > 0 ? stock : P.minUnits) : Math.max(P.minUnits, Math.ceil(avgDaily * cover));
      calc = { avgDaily, retained, suggested: Math.max(0, effective - retained), missingSales: false };
    }
    Object.assign(out, calc, { computed: calc.suggested });
    if (ov) Object.assign(out, { suggested: Math.min(ov.qty, effective), overridden: true, missingSales: false });
    return out;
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
      const reserved = PFT.sum(state.requests.filter(r => r.toId === p.id && !r.cancelled && !r.reservationExpiredAt), r => PFT.sum(r.lines.filter(l => l.code === code && l.decision === 'pending'), l => l.requested));
      const canAdd = c.suggested == null ? 0 : Math.max(0, c.suggested - inCart);
      return Object.assign({ pharmacy: p, inCart, canAdd, reserved }, c);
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
