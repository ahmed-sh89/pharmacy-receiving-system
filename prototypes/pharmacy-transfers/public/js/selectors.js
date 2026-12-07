/* PROTOTYPE — derived statuses and aggregations. Every number shown in the UI comes from here. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  PFT.TRANSFER_STATUSES = ['Pending', 'Approved', 'Partially Approved', 'Partially Transferred', 'Completed', 'Rejected', 'Cancelled'];
  PFT.RECEIPT_STATUSES = ['Not Yet Shipped', 'Awaiting Receipt', 'Partially Received', 'Received', 'Not Applicable'];

  PFT.requestTotals = (state, req) => {
    const t = { requested: 0, approved: 0, rejected: 0, shipped: 0, received: 0, closed: 0, remaining: 0, inTransit: 0, resolvedShort: 0, pendingLines: 0 };
    req.lines.forEach(l => {
      const m = PFT.lineMetrics(state, req, l);
      Object.keys(m).forEach(k => { if (k in t) t[k] += m[k]; });
      if (l.decision === 'pending') t.pendingLines += 1;
    });
    t.shipments = state.shipments.filter(s => s.requestId === req.id);
    t.fulfillment = t.requested ? Math.round(t.received / t.requested * 100) : 0;
    return t;
  };

  PFT.transferStatus = (state, req) => {
    if (req.cancelled) return 'Cancelled';
    if (req.lines.some(l => l.decision === 'pending')) return 'Pending';
    const t = PFT.requestTotals(state, req);
    if (t.approved === 0) return 'Rejected';
    if (t.remaining === 0) return 'Completed';
    if (t.shipped > 0) return 'Partially Transferred';
    return req.lines.every(l => l.decision === 'approved') ? 'Approved' : 'Partially Approved';
  };

  PFT.receiptStatus = (state, req) => {
    const st = PFT.transferStatus(state, req);
    const t = PFT.requestTotals(state, req);
    if (t.shipped === 0) return ['Rejected', 'Cancelled', 'Completed'].includes(st) ? 'Not Applicable' : 'Not Yet Shipped';
    if (t.received === 0 && t.resolvedShort === 0) return 'Awaiting Receipt';
    if (t.inTransit > 0 || t.remaining > 0) return 'Partially Received';
    return 'Received';
  };

  PFT.shipmentReceiptStatus = (sh) => {
    const shipped = PFT.sum(sh.lines, l => l.qty);
    const rec = PFT.sum(sh.receipts, r => PFT.sum(r.lines, l => l.qty));
    if (rec === 0) return 'Awaiting Receipt';
    if (rec + (sh.resolution ? PFT.sum(sh.resolution.lines, l => l.qty) : 0) < shipped) return 'Partially Received';
    return rec < shipped ? 'Received · Discrepancy' : 'Received';
  };

  /** Who must act next, for supervisor clarity. */
  PFT.nextAction = (state, req) => {
    const st = PFT.transferStatus(state, req);
    const t = PFT.requestTotals(state, req);
    if (st === 'Pending') return { pharmacyId: req.toId, label: 'Respond to request' };
    if (req.reconsideration && req.reconsideration.status === 'open') return { pharmacyId: req.toId, label: 'Answer reconsideration' };
    if (t.remaining > 0) return { pharmacyId: req.toId, label: t.shipped ? 'Ship remaining in IIM' : 'Ship in IIM' };
    if (t.inTransit > 0) return { pharmacyId: req.fromId, label: 'Confirm receipt' };
    return null;
  };

  /** Request summary row reused by lists, history and the supervisor table. */
  PFT.requestRow = (state, req) => {
    const t = PFT.requestTotals(state, req);
    return {
      req, totals: t, transfer: PFT.transferStatus(state, req), receipt: PFT.receiptStatus(state, req), next: PFT.nextAction(state, req),
      from: PFT.pharmacy(state, req.fromId), to: PFT.pharmacy(state, req.toId),
      itemCount: req.lines.length, iims: t.shipments.map(s => s.iim)
    };
  };

  PFT.visibleRequests = (state, accountId) => {
    const a = PFT.account(state, accountId);
    if (!a) return [];
    if (a.role === 'supervisor') return state.requests.filter(r => r.regionId === a.regionId);
    return state.requests.filter(r => r.fromId === a.pharmacyId || r.toId === a.pharmacyId);
  };

  const byNewest = (a, b) => (a.req.createdAt < b.req.createdAt ? 1 : a.req.createdAt > b.req.createdAt ? -1 : 0);

  /** Filter keys are shared by Action Required, KPIs and list pages. */
  PFT.FILTERS = {
    'awaiting-response': r => r.transfer === 'Pending',
    'awaiting-shipment': r => r.totals.remaining > 0 && r.totals.shipped === 0 && !r.req.cancelled,
    'awaiting-iim': r => r.totals.remaining > 0 && r.totals.shipped > 0,
    'awaiting-receipt': r => r.totals.inTransit > 0,
    'review': r => !!r.req.flagged || (r.req.reconsideration && r.req.reconsideration.status === 'open'),
    'approved-open': r => ['Approved', 'Partially Approved', 'Partially Transferred'].includes(r.transfer),
    'completed': r => r.transfer === 'Completed',
    'rejected': r => r.transfer === 'Rejected',
    'with-rejections': r => r.totals.rejected > 0 && r.transfer !== 'Rejected',
    'flagged': r => !!r.req.flagged,
    'discrepancy': r => r.totals.shipments.some(s => s.resolution || PFT.shipmentReceiptStatus(s) === 'Partially Received'),
    'all': () => true
  };
  PFT.FILTER_LABELS = {
    'awaiting-response': 'Awaiting response', 'awaiting-shipment': 'Approved · awaiting shipment', 'awaiting-iim': 'Partially transferred · awaiting IIM',
    'awaiting-receipt': 'Awaiting receipt', 'review': 'Requires review', 'approved-open': 'Approved / awaiting transfer', 'completed': 'Completed',
    'rejected': 'Rejected requests', 'with-rejections': 'With rejected items', 'flagged': 'Flagged', 'discrepancy': 'Receipt discrepancies', 'all': 'All'
  };

  PFT.incoming = (state, pharmacyId, filter) => state.requests.filter(r => r.toId === pharmacyId).map(r => PFT.requestRow(state, r))
    .filter(PFT.FILTERS[filter || 'all']).sort(byNewest);
  PFT.outgoing = (state, pharmacyId, filter) => state.requests.filter(r => r.fromId === pharmacyId).map(r => PFT.requestRow(state, r))
    .filter(PFT.FILTERS[filter || 'all']).sort(byNewest);

  /** Outgoing grouped by supplier: independent requests stay separate inside a group. */
  PFT.groupByPharmacy = (rows, key) => {
    const m = new Map();
    rows.forEach(r => { const p = r[key]; if (!m.has(p.id)) m.set(p.id, { pharmacy: p, rows: [] }); m.get(p.id).rows.push(r); });
    return [...m.values()].sort((a, b) => a.pharmacy.code.localeCompare(b.pharmacy.code));
  };

  /** Group by item: which pharmacies supplied the same product, with quantities per stage. */
  PFT.groupByItem = (state, rows, key) => {
    const m = new Map();
    rows.forEach(r => r.req.lines.forEach(l => {
      if (!m.has(l.code)) m.set(l.code, { product: PFT.product(state, l.code), parts: [], totals: { requested: 0, approved: 0, shipped: 0, received: 0 } });
      const g = m.get(l.code);
      const lm = PFT.lineMetrics(state, r.req, l);
      g.parts.push({ row: r, line: l, metrics: lm, pharmacy: r[key] });
      ['requested', 'approved', 'shipped', 'received'].forEach(k => { g.totals[k] += lm[k]; });
    }));
    return [...m.values()].sort((a, b) => a.product.name.localeCompare(b.product.name));
  };

  PFT.actionRequired = (state, accountId) => {
    const a = PFT.account(state, accountId);
    if (!a) return [];
    const rows = PFT.visibleRequests(state, accountId).map(r => PFT.requestRow(state, r));
    if (a.role === 'supervisor') {
      return [
        { key: 'review', view: 'transfers', label: 'Requests requiring review', count: rows.filter(PFT.FILTERS.review).length, tone: 'warning' },
        { key: 'discrepancy', view: 'transfers', label: 'Receipt discrepancies', count: rows.filter(PFT.FILTERS.discrepancy).length, tone: 'danger' }
      ];
    }
    const inc = rows.filter(r => r.req.toId === a.pharmacyId);
    const out = rows.filter(r => r.req.fromId === a.pharmacyId);
    return [
      { key: 'awaiting-response', view: 'incoming', label: 'Incoming requests awaiting your response', count: inc.filter(PFT.FILTERS['awaiting-response']).length, tone: 'primary' },
      { key: 'awaiting-shipment', view: 'incoming', label: 'Approved quantities awaiting shipment', count: inc.filter(PFT.FILTERS['awaiting-shipment']).length, tone: 'warning' },
      { key: 'awaiting-iim', view: 'incoming', label: 'Transfers awaiting IIM confirmation', count: inc.filter(PFT.FILTERS['awaiting-iim']).length, tone: 'warning' },
      { key: 'awaiting-receipt', view: 'outgoing', label: 'Shipments awaiting your receipt', count: out.filter(PFT.FILTERS['awaiting-receipt']).length, tone: 'success' },
      { key: 'review', view: 'incoming', label: 'Requests requiring review', count: inc.filter(PFT.FILTERS.review).length + out.filter(PFT.FILTERS.flagged).length, tone: 'danger' }
    ];
  };

  PFT.supervisorKpis = (state, accountId, rows) => {
    const a = PFT.account(state, accountId);
    rows = rows || PFT.visibleRequests(state, accountId).map(r => PFT.requestRow(state, r));
    const active = new Set();
    rows.forEach(r => { active.add(r.req.fromId); active.add(r.req.toId); });
    return [
      { key: 'all', label: 'Total Requests', value: rows.length, tone: 'navy' },
      { key: 'awaiting-response', label: 'Pending', value: rows.filter(PFT.FILTERS['awaiting-response']).length, tone: 'primary' },
      { key: 'approved-open', label: 'Approved / Awaiting Transfer', value: rows.filter(PFT.FILTERS['approved-open']).length, tone: 'warning' },
      { key: 'completed', label: 'Completed Transfers', value: rows.filter(PFT.FILTERS.completed).length, tone: 'success' },
      { key: 'rejected', label: 'Rejected Requests', value: rows.filter(PFT.FILTERS.rejected).length, tone: 'danger', hint: `${rows.filter(PFT.FILTERS['with-rejections']).length} other requests have rejected items` },
      { key: 'pharmacies', label: 'Active Pharmacies', value: [...active].length, tone: 'navy', hint: `of ${PFT.regionPharmacies(state, a.regionId).length} in region` }
    ];
  };

  PFT.statusDistribution = (rows) => PFT.TRANSFER_STATUSES.map(s => ({ status: s, count: rows.filter(r => r.transfer === s).length }));
  PFT.receiptDistribution = (rows) => PFT.RECEIPT_STATUSES.map(s => ({ status: s, count: rows.filter(r => r.receipt === s).length }));

  PFT.pharmacyActivity = (state, regionId) => PFT.regionPharmacies(state, regionId).map(p => {
    const rows = state.requests.filter(r => r.fromId === p.id || r.toId === p.id).map(r => PFT.requestRow(state, r));
    const out = rows.filter(r => r.req.fromId === p.id), inc = rows.filter(r => r.req.toId === p.id);
    const decided = inc.filter(r => r.req.respondedAt);
    const reqUnits = PFT.sum(decided, r => r.totals.requested), appUnits = PFT.sum(decided, r => r.totals.approved);
    return {
      pharmacy: p, outgoing: out.length, incoming: inc.length,
      mustAct: rows.filter(r => r.next && r.next.pharmacyId === p.id).length,
      approvalRate: reqUnits ? Math.round(appUnits / reqUnits * 100) : null,
      unitsSent: PFT.sum(inc, r => r.totals.shipped), unitsReceived: PFT.sum(out, r => r.totals.received),
      hasAccount: !!PFT.accountForPharmacy(state, p.id)
    };
  });

  /** Transfer History search across every preserved record. */
  PFT.historyRows = (state, accountId, f) => {
    f = f || {};
    const a = PFT.account(state, accountId);
    const q = (s) => String(s || '').trim().toLowerCase();
    return PFT.visibleRequests(state, accountId).map(r => PFT.requestRow(state, r)).filter(row => {
      const r = row.req;
      const direction = a.role === 'supervisor' ? null : (r.toId === a.pharmacyId ? 'incoming' : 'outgoing');
      row.direction = direction;
      if (f.direction && direction && f.direction !== direction) return false;
      if (f.pharmacy && r.fromId !== f.pharmacy && r.toId !== f.pharmacy) return false;
      if (f.from && r.createdAt.slice(0, 10) < f.from) return false;
      if (f.to && r.createdAt.slice(0, 10) > f.to) return false;
      if (f.code && !r.lines.some(l => l.code.includes(String(f.code).trim()))) return false;
      if (f.name && !r.lines.some(l => q(PFT.product(state, l.code).name).includes(q(f.name)))) return false;
      if (f.ref && !q(r.id).includes(q(f.ref))) return false;
      if (f.iim && !row.iims.some(i => i.includes(String(f.iim).trim()))) return false;
      if (f.transfer && row.transfer !== f.transfer) return false;
      if (f.receipt && row.receipt !== f.receipt) return false;
      if (f.filter && PFT.FILTERS[f.filter] && !PFT.FILTERS[f.filter](row)) return false;
      if (f.search) {
        const s = q(f.search);
        const hay = [r.id, row.from.code, row.to.code, row.from.name, row.to.name, ...row.iims, ...r.lines.map(l => l.code + ' ' + PFT.product(state, l.code).name)].join(' ').toLowerCase();
        if (!hay.includes(s)) return false;
      }
      return true;
    }).sort(byNewest);
  };

  PFT.timeline = (state, requestId) => state.audit.filter(e => e.requestId === requestId).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id.localeCompare(b.id)));

  PFT.notificationsFor = (state, accountId) => state.notifications.filter(n => n.to === accountId).sort((a, b) => (a.at < b.at ? 1 : -1));
  PFT.unreadCount = (state, accountId) => state.notifications.filter(n => n.to === accountId && !n.read).length;
  PFT.markRead = (state, accountId, ids) => state.notifications.forEach(n => { if (n.to === accountId && (!ids || ids.includes(n.id))) n.read = true; });
})(typeof globalThis !== 'undefined' ? globalThis : this);
