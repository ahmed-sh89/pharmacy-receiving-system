/* PROTOTYPE V2 — derived statuses and aggregations. Every number in the UI, notifications and exports
 * comes from these selectors, so dashboards, tables and exports always agree. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  /** Mutually exclusive overall statuses (sum = Total Requests). */
  PFT.STATUSES = ['Pending Transfer', 'Awaiting Delivery', 'Completed', 'Rejected', 'Cancelled'];
  PFT.RECEIVING = ['Not Transferred', 'Awaiting Delivery', 'Partially Received', 'Received', '—'];

  PFT.requestTotals = (state, req) => {
    const t = { requested: 0, approved: 0, rejected: 0, deferredOpen: 0, shipped: 0, received: 0, closed: 0, remaining: 0, inTransit: 0, resolvedShort: 0, pendingLines: 0 };
    req.lines.forEach(l => {
      const m = PFT.lineMetrics(state, req, l);
      ['requested', 'approved', 'rejected', 'shipped', 'received', 'closed', 'remaining', 'inTransit', 'resolvedShort'].forEach(k => { t[k] += m[k]; });
      if (l.decision === 'pending') t.pendingLines += 1;
    });
    t.deferredOpen = t.remaining;
    t.shipments = state.shipments.filter(s => s.requestId === req.id);
    t.fulfilment = t.requested ? Math.round(t.shipped / t.requested * 100) : 0;
    return t;
  };

  PFT.overallStatus = (state, req, t) => {
    if (req.cancelled) return 'Cancelled';
    if (req.lines.some(l => l.decision === 'pending')) return 'Pending Transfer';
    t = t || PFT.requestTotals(state, req);
    if (t.approved === 0) return 'Rejected';
    if (t.remaining > 0) return 'Pending Transfer';
    if (t.inTransit > 0) return 'Awaiting Delivery';
    return t.shipped > 0 ? 'Completed' : 'Rejected';
  };
  /** Supplier's operational task: completed once nothing authorized remains, regardless of delivery or driver. */
  PFT.supplierStatus = (state, req, t) => {
    if (req.cancelled) return 'Cancelled';
    if (req.lines.some(l => l.decision === 'pending')) return 'Pending Transfer';
    t = t || PFT.requestTotals(state, req);
    if (t.approved === 0 || (t.shipped === 0 && t.remaining === 0)) return 'Rejected';
    return t.remaining > 0 ? 'Pending Transfer' : 'Completed';
  };
  PFT.receivingStatus = (state, req, t) => {
    t = t || PFT.requestTotals(state, req);
    if (t.shipped === 0) return req.cancelled || (req.respondedAt && t.remaining === 0) ? '—' : 'Not Transferred';
    if (t.received === 0 && t.resolvedShort === 0) return 'Awaiting Delivery';
    if (t.inTransit > 0 || t.remaining > 0) return 'Partially Received';
    return 'Received';
  };
  PFT.shipmentStatus = (sh) => {
    const shipped = PFT.sum(sh.lines, l => l.qty), rec = PFT.sum(sh.receipts, r => PFT.sum(r.lines, l => l.qty));
    if (rec === 0 && !sh.resolution) return 'Awaiting Delivery';
    if (PFT.shipmentOutstanding(sh) > 0) return 'Partially Received';
    return rec < shipped ? 'Received · Difference' : 'Received';
  };
  PFT.driverStatus = (sh) => sh.pickup ? 'Picked Up by Driver' : (sh.receipts.length ? 'Pickup not recorded' : 'Waiting for Driver');

  /** Administrative tracking kept separate from physical transfer states. */
  PFT.adminSummary = (state, req) => {
    const visible = (req.admin || []).filter(a => a.type !== 'AUDIT');
    const states = visible.map(a => PFT.adminState(state, req, a));
    if (states.includes('review')) return 'review';
    if (states.includes('waiting')) return 'waiting';
    return visible.some(a => a.type !== 'NOTE') ? 'done' : null;
  };
  PFT.openAdminFor = (state, req) => (req.admin || []).filter(a => ['CLARIFY', 'REVIEW', 'INSTRUCT'].includes(a.type) && PFT.adminState(state, req, a) !== 'done');

  PFT.requestRow = (state, req) => {
    const t = PFT.requestTotals(state, req);
    const status = PFT.overallStatus(state, req, t);
    const supplier = PFT.supplierStatus(state, req, t);
    return {
      req, totals: t, status, supplier, receiving: PFT.receivingStatus(state, req, t), admin: PFT.adminSummary(state, req),
      partial: !req.cancelled && t.approved > 0 && t.shipped + t.remaining < t.requested,
      from: PFT.pharmacy(state, req.fromId), to: PFT.pharmacy(state, req.toId), itemCount: req.lines.length,
      tos: t.shipments.map(s => s.to), waitingDays: PFT.ageDays(req.createdAt, state.__now || req.createdAt),
      supplierAction: supplier === 'Pending Transfer' || PFT.openAdminFor(state, req).length > 0,
      receiveAction: t.shipments.some(s => PFT.shipmentOutstanding(s) > 0 && !s.resolution)
    };
  };

  PFT.visibleRequests = (state, accountId) => {
    const a = PFT.account(state, accountId);
    if (!a) return [];
    if (a.role === 'supervisor') return state.requests.filter(r => r.regionId === a.regionId);
    return state.requests.filter(r => r.fromId === a.pharmacyId || r.toId === a.pharmacyId);
  };
  const newest = (a, b) => (a.req.createdAt < b.req.createdAt ? 1 : a.req.createdAt > b.req.createdAt ? -1 : 0);

  /** Incoming: action-required first, then newest. */
  PFT.incoming = (state, pid) => state.requests.filter(r => r.toId === pid).map(r => PFT.requestRow(state, r))
    .sort((a, b) => (dirScore(state, b) - dirScore(state, a)) || (b.supplierAction - a.supplierAction) || newest(a, b));
  /** V3.1: transfers with a supervisor directive in force are listed first. */
  const dirScore = (state, r) => (PFT.activeDirective && PFT.activeDirective(state, r.req.id) ? 1 : 0);
  PFT.outgoing = (state, pid) => state.requests.filter(r => r.fromId === pid).map(r => PFT.requestRow(state, r))
    .sort((a, b) => (b.receiveAction - a.receiveAction) || newest(a, b));

  /** Sidebar counters: actionable work only (driver tracking never counts). */
  PFT.counters = (state, accountId) => {
    const a = PFT.account(state, accountId);
    if (!a || a.role !== 'pharmacy') return {};
    const pid = a.pharmacyId;
    return {
      cart: ((state.carts[pid] || { lines: [] }).lines).length,
      incoming: PFT.incoming(state, pid).filter(r => r.supplierAction).length,
      outgoing: state.shipments.filter(s => s.toId === pid && PFT.shipmentOutstanding(s) > 0 && !s.resolution).length,
      directives: PFT.unseenDirectives ? PFT.unseenDirectives(state, pid).length : 0
    };
  };

  PFT.inPeriod = (iso, period, now) => !period || period === 'all' || PFT.ageDays(iso, now) <= Number(period);

  PFT.supervisorKpis = (rows) => {
    const active = new Set();
    rows.forEach(r => { active.add(r.req.fromId); active.add(r.req.toId); });
    const c = (s) => rows.filter(r => r.status === s).length;
    return { total: rows.length, pending: c('Pending Transfer'), delivery: c('Awaiting Delivery'), completed: c('Completed'), rejected: c('Rejected'), cancelled: c('Cancelled'), active: active.size };
  };
  PFT.statusDistribution = (rows) => PFT.STATUSES.map(s => ({ status: s, count: rows.filter(r => r.status === s).length }));

  /** Fulfillment Rate: transferred ÷ originally requested units, over finalized supplier decisions only. */
  PFT.fulfilmentRate = (state, pid, rows) => {
    const fin = rows.filter(r => r.req.toId === pid && ['Completed', 'Rejected'].includes(r.supplier));
    const req = PFT.sum(fin, r => r.totals.requested), tr = PFT.sum(fin, r => r.totals.shipped);
    return { rate: req ? Math.round(tr / req * 100) : null, requested: req, transferred: tr, requests: fin.length };
  };

  PFT.pharmacyTable = (state, accountId, rows) => {
    const a = PFT.account(state, accountId);
    rows = rows || PFT.visibleRequests(state, accountId).map(r => PFT.requestRow(state, r));
    return PFT.regionPharmacies(state, a.regionId).map(p => {
      const sent = rows.filter(r => r.req.fromId === p.id), recv = rows.filter(r => r.req.toId === p.id);
      return {
        pharmacy: p, sent: sent.length, received: recv.length,
        pendingSupplier: recv.filter(r => r.supplierAction).length,
        pendingReceiving: state.shipments.filter(s => s.toId === p.id && PFT.shipmentOutstanding(s) > 0 && !s.resolution && rows.some(r => r.req.id === s.requestId)).length,
        transferredUnits: PFT.sum(recv, r => r.totals.shipped), fr: PFT.fulfilmentRate(state, p.id, rows)
      };
    });
  };

  /** Unified history filter used by the table, KPIs and every export. */
  PFT.historyRows = (state, accountId, f, now) => {
    f = f || {};
    const a = PFT.account(state, accountId);
    const s = String(f.search || '').trim().toLowerCase();
    return PFT.visibleRequests(state, accountId).map(r => PFT.requestRow(state, r)).map(row => {
      row.direction = a.role === 'supervisor' ? null : (row.req.toId === a.pharmacyId ? 'Incoming' : 'Outgoing');
      return row;
    }).filter(row => {
      const r = row.req;
      if (f.direction && row.direction && f.direction !== row.direction) return false;
      if (f.pharmacy && r.fromId !== f.pharmacy && r.toId !== f.pharmacy) return false;
      if (f.from && r.createdAt.slice(0, 10) < f.from) return false;
      if (f.to && r.createdAt.slice(0, 10) > f.to) return false;
      if (f.status && row.status !== f.status) return false;
      if (f.period && !PFT.inPeriod(r.createdAt, f.period, now)) return false;
      if (f.bulk && r.bulkId !== f.bulk) return false;
      if (f.only === 'supplierAction' && !row.supplierAction) return false;
      if (f.only === 'receiveAction' && !row.receiveAction) return false;
      if (f.only === 'admin' && !row.admin) return false;
      if (f.only === 'partial' && !row.partial) return false;
      if (s) {
        const hay = [r.id, r.bulkId, row.from.code, row.to.code, row.from.name, row.to.name, ...row.tos, ...r.lines.map(l => l.code + ' ' + PFT.itemName(state, l.code))].join(' ').toLowerCase();
        if (!hay.includes(s)) return false;
      }
      return true;
    }).sort(f.sort === 'waiting' ? ((x, y) => (x.status === 'Pending Transfer') === (y.status === 'Pending Transfer') ? (x.req.createdAt < y.req.createdAt ? -1 : 1) : (x.status === 'Pending Transfer' ? -1 : 1)) : newest);
  };

  /** By Item: every line movement of matching items across pharmacies (same filters). */
  PFT.historyByItem = (state, rows, search) => {
    const s = String(search || '').trim().toLowerCase();
    const out = [];
    rows.forEach(row => row.req.lines.forEach(l => {
      const name = PFT.itemName(state, l.code);
      if (s && !(l.code.includes(s) || name.toLowerCase().includes(s)) && ![row.req.id, row.from.code, row.to.code, ...row.tos].join(' ').toLowerCase().includes(s)) return;
      const m = PFT.lineMetrics(state, row.req, l);
      const tos = row.totals.shipments.filter(sh => sh.lines.some(x => x.lineId === l.id)).map(sh => sh.to);
      out.push({ row, line: l, code: l.code, name, m, tos });
    }));
    return out.sort((a, b) => a.name.localeCompare(b.name) || (a.row.req.createdAt < b.row.req.createdAt ? 1 : -1));
  };

  PFT.timeline = (state, requestId, includeInternal) => state.audit.filter(e => e.requestId === requestId && (includeInternal || !e.internal))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id.localeCompare(b.id)));
  PFT.notificationsFor = (state, accountId) => state.notifications.filter(n => n.to === accountId).sort((a, b) => (a.at < b.at ? 1 : -1));
  PFT.unreadCount = (state, accountId) => state.notifications.filter(n => n.to === accountId && !n.read).length;
  PFT.markRead = (state, accountId, ids) => state.notifications.forEach(n => { if (n.to === accountId && (!ids || ids.includes(n.id))) n.read = true; });
})(typeof globalThis !== 'undefined' ? globalThis : this);
