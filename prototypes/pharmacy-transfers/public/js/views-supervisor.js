/* PROTOTYPE V2 — supervisor views: Overview, Transfers register, Pharmacies, Bulk Transfer, Data Management + Transfer Policy. */
(function (root) {
  'use strict';
  const PFT = root.PFT, K = PFT.ui, esc = K.esc, I = K.icon, X = PFT.app;
  const { S, ui, me, fresh, act, fe, pageHead, btn, addBtn, trashBtn, empty, A, V, toast, setView } = X;
  const PERIODS = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['all', 'All time']];
  const periodSel = (path, val) => `<label class="fl">Period<select class="input" data-bind="${path}" data-rr>${PERIODS.map(([v, l]) => `<option value="${v}" ${v === val ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  const supRows = (f) => PFT.historyRows(S(), ui.account, f || {}, X.now());

  /* ---------- Overview ---------- */
  V.overview = function () {
    const s = S(), period = ui.sup.period || '30';
    const rows = supRows({ period });
    const k = PFT.supervisorKpis(rows);
    const kp = (label, key, value, icon, tone) => ({ label, value, icon, tone, act: 'ovKpi', key, count: 'ov-' + key });
    const kpis = K.kpis([kp('Total Requests', '', k.total, 'list', 'navy'), kp('Pending Transfer', 'Pending Transfer', k.pending, 'clock', 'amber'), kp('Awaiting Delivery', 'Awaiting Delivery', k.delivery, 'truck', 'purple'),
      kp('Completed', 'Completed', k.completed, 'check', 'green'), kp('Rejected', 'Rejected', k.rejected, 'x', 'red'), { label: 'Active Pharmacies', value: k.active, icon: 'building', tone: 'blue', act: 'nav', key: 'pharmacies', count: 'ov-act' }]);
    const dist = PFT.statusDistribution(rows).filter(d => d.count || d.status !== 'Cancelled').map(d => ({ label: d.status, key: d.status, count: d.count, color: K.STATUS_COLORS[d.status] }));
    const table = PFT.pharmacyTable(s, ui.account, rows);
    const recent = rows.slice(0, 7);
    return `${pageHead('Overview', `Central Demo Region · ${s.pharmacies.length} pharmacies`, `<div class="row gap">${periodSel('sup|period', period)}</div>`)}${kpis}
      <div class="grid2"><div class="card"><div class="cardHead"><h3>Status Distribution</h3><span class="grow"></span><span class="faint">${PERIODS.find(p => p[0] === period)[1]}</span></div><div class="cardBody">${k.total ? K.donut(dist, k.total, 'Requests', 'ovKpi') : empty('No requests in this period', '', 'pulse')}</div></div>
      <div class="card"><div class="cardHead"><h3>Recent Transfers</h3><span class="grow"></span>${btn('View all', 'ovKpi', { cls: 'sm ghost', data: { key: '' } })}</div><table class="tbl hover compact"><tbody>${recent.map(r => `<tr data-act="drawer" data-id="${r.req.id}"><td>${X.reqCell(r)}</td><td><span class="route sm">${K.pharm(r.to)}${I('arrow', 'routeArrow')}${K.pharm(r.from)}</span></td><td class="num">${r.totals.requested}</td><td>${K.chip(r.status)}</td></tr>`).join('') || `<tr><td>${empty('No transfers', '', 'list')}</td></tr>`}</tbody></table></div></div>
      <div class="card"><div class="cardHead"><h3>Pharmacy Overview</h3><span class="grow"></span><span class="faint">Outstanding work per pharmacy</span></div><table class="tbl hover"><thead><tr><th>Pharmacy</th><th class="num">Pending Supplier Actions</th><th class="num">Outstanding Receiving</th><th class="num">Requests Sent</th><th class="num">Requests Received</th><th class="num">Fulfillment Rate</th></tr></thead><tbody>
        ${table.map(p => `<tr data-act="phOpen" data-id="${p.pharmacy.id}"><td>${K.pharm(p.pharmacy, true)}</td><td class="num">${p.pendingSupplier ? `<span class="pill amber">${p.pendingSupplier}</span>` : '<span class="faint">0</span>'}</td><td class="num">${p.pendingReceiving ? `<span class="pill teal">${p.pendingReceiving}</span>` : '<span class="faint">0</span>'}</td><td class="num">${p.sent}</td><td class="num">${p.received}</td><td class="num">${p.fr.rate == null ? '<span class="faint">N/A</span>' : p.fr.rate + '%'}</td></tr>`).join('')}</tbody></table></div>`;
  };
  A.ovKpi = (el) => { ui.sup.t = Object.assign({}, ui.sup.t, { status: el.dataset.key || '', period: ui.sup.period || '30' }); setView('transfers'); };

  /* ---------- Transfers register ---------- */
  const tf = () => (ui.sup.t = ui.sup.t || { search: '', pharmacy: '', from: '', to: '', status: '', sort: 'newest', period: 'all', only: '' });
  X.supTransferRows = () => { const f = tf(); return supRows({ search: f.search, pharmacy: f.pharmacy, from: f.from, to: f.to, status: f.status, period: f.period, only: f.only, sort: f.sort }); };
  V.transfers = function () {
    const s = S(), f = tf(), rows = X.supTransferRows(), n = X.now();
    const filters = `<div class="filters"><div class="searchSm">${I('search')}<input class="input" data-bind="sup|t|search" data-act-input="debounce" value="${esc(f.search)}" placeholder="Search item, pharmacy, request, BT or TO" aria-label="Search transfers"></div>
      <select class="input" data-bind="sup|t|pharmacy" data-rr aria-label="Pharmacy">${X.pharmOptions(f.pharmacy)}</select>
      <label class="fl">From<input type="date" class="input" data-bind="sup|t|from" data-rr value="${esc(f.from)}"></label><label class="fl">To<input type="date" class="input" data-bind="sup|t|to" data-rr value="${esc(f.to)}"></label>
      ${periodSel('sup|t|period', f.period)}<select class="input" data-bind="sup|t|status" data-rr aria-label="Status">${X.statusOptions(f.status)}</select>
      <select class="input" data-bind="sup|t|only" data-rr aria-label="Focus"><option value="">All transfers</option><option value="supplierAction" ${f.only === 'supplierAction' ? 'selected' : ''}>Waiting for supplier</option><option value="receiveAction" ${f.only === 'receiveAction' ? 'selected' : ''}>Waiting for receiving</option><option value="admin" ${f.only === 'admin' ? 'selected' : ''}>With admin actions</option><option value="partial" ${f.only === 'partial' ? 'selected' : ''}>Partial</option></select>
      ${X.seg('sup|t|sort', [['newest', 'Newest'], ['waiting', 'Waiting time']], f.sort)}${f.search || f.pharmacy || f.from || f.to || f.status || f.only || f.period !== 'all' ? btn('Clear', 'clearSupT', { cls: 'sm ghost', icon: 'x' }) : ''}</div>
      <div class="row gap exportBar"><span class="faint">${rows.length} transfer${rows.length === 1 ? '' : 's'}</span><span class="grow"></span>${X.exportButtons('transfers')}</div>`;
    const body = rows.length ? rows.map(r => {
      const open = !!ui.expanded['t-' + r.req.id];
      const waiting = r.status === 'Pending Transfer' ? K.waitText(r.req.createdAt, n) : '';
      return `<tr data-act="toggle" data-key="t-${r.req.id}" class="${open ? 'openRow' : ''}"><td><span class="chev ${open ? 'open' : ''}">${I('chev')}</span></td><td class="nowrap">${K.fmtShort(r.req.createdAt)}${waiting ? `<small class="block waitTxt">${I('clock')}${waiting}</small>` : ''}</td><td>${X.reqCell(r, true)}</td><td>${K.pharm(r.to, true)}</td><td>${K.pharm(r.from, true)}</td>
        <td class="num">${r.totals.requested}</td><td class="num">${r.totals.shipped}</td><td><div class="chips">${K.chip(r.status)}${r.partial ? '<span class="chip c-amber soft">Partial</span>' : ''}${K.adminChip(r.admin)}</div></td><td>${K.chip(r.receiving)}</td></tr>
        ${open ? `<tr class="detailRow"><td></td><td colspan="8">${X.lineDetail(r)}<div class="row gap mt8"><span class="faint">TO:</span>${X.tosCell(r)}<span class="grow"></span>${btn('Open Details', 'drawer', { cls: 'sm ghost', icon: 'eye', data: { id: r.req.id } })}${btn('', 'drawer', { cls: 'sm adminBtn', data: { id: r.req.id, focus: 'admin' }, html: `${I('gavel')}<span class="ar" dir="rtl">إجراء إداري</span>` })}</div></td></tr>` : ''}`;
    }).join('') : `<tr><td colspan="9">${empty('No transfers match these filters', '', 'list')}</td></tr>`;
    return `${pageHead('Transfers', 'All transfer requests in your region.')}<div class="card">${filters}<table class="tbl hover"><thead><tr><th style="width:28px"></th><th>Date</th><th>Request</th><th>From</th><th>To</th><th class="num">Requested Qty</th><th class="num">Transferred Qty</th><th>Status</th><th>Receiving</th></tr></thead><tbody>${body}</tbody></table></div>`;
  };
  A.clearSupT = () => { ui.sup.t = null; };

  /* ---------- Pharmacies ---------- */
  V.pharmacies = function () {
    const s = S();
    if (ui.phDetail) return pharmacyDetail(PFT.pharmacy(s, ui.phDetail));
    const rows = rowsAll(), table = PFT.pharmacyTable(s, ui.account, rows);
    return `${pageHead('Pharmacies', 'Fulfillment Rate = transferred units ÷ originally requested units, over finalized supplier decisions.')}<div class="card"><table class="tbl hover"><thead><tr><th>Pharmacy</th><th class="num">Requests Sent</th><th class="num">Requests Received</th><th class="num">Pending</th><th class="num">Fulfillment Rate</th><th class="num"></th></tr></thead><tbody>
      ${table.map(p => `<tr data-act="phOpen" data-id="${p.pharmacy.id}"><td>${K.pharm(p.pharmacy, true)}</td><td class="num">${p.sent}</td><td class="num">${p.received}</td><td class="num">${p.pendingSupplier + p.pendingReceiving ? `<span class="pill amber">${p.pendingSupplier + p.pendingReceiving}</span>` : '<span class="faint">0</span>'}</td>
        <td class="num">${p.fr.rate == null ? '<span class="faint" title="No finalized decisions yet">N/A</span>' : `<div class="frCell">${K.progress(p.fr.rate, p.fr.rate >= 80 ? 'green' : p.fr.rate >= 50 ? 'amber' : 'red', p.fr.rate + '%')}</div>`}</td><td class="num">${I('chev')}</td></tr>`).join('')}</tbody></table></div>`;
  };
  const rowsAll = () => PFT.visibleRequests(S(), ui.account).map(r => PFT.requestRow(S(), r));
  function pharmacyDetail(p) {
    const s = S(), rows = rowsAll().filter(r => r.req.fromId === p.id || r.req.toId === p.id);
    const recv = rows.filter(r => r.req.toId === p.id), sent = rows.filter(r => r.req.fromId === p.id);
    const fr = PFT.fulfilmentRate(s, p.id, rows);
    const rejected = [];
    recv.forEach(r => r.req.lines.forEach(l => { const m = PFT.lineMetrics(s, r.req, l); if (m.rejected > 0) rejected.push({ r, l, m }); }));
    const dist = PFT.statusDistribution(recv).filter(d => d.count).map(d => ({ label: d.status, key: d.status, count: d.count, color: K.STATUS_COLORS[d.status] }));
    const q = ui.phSearch, matches = q ? PFT.searchProducts(s, q).slice(0, 6) : [];
    const admins = rows.flatMap(r => (r.req.admin || []).map(a => ({ r, a }))).sort((x, y) => (x.a.at < y.a.at ? 1 : -1));
    return `${pageHead(`${esc(p.code)} · ${esc(p.name)}`, 'Pharmacy activity', btn('All Pharmacies', 'phBack', { cls: 'ghost', icon: 'left' }))}
      ${K.kpis([{ label: 'Requests Sent', value: sent.length, icon: 'send', tone: 'blue', count: 'pd-s' }, { label: 'Requests Received', value: recv.length, icon: 'inbox', tone: 'navy', count: 'pd-r' },
        { label: 'Pending', value: recv.filter(r => r.supplierAction).length, icon: 'clock', tone: 'amber', count: 'pd-p' }, { label: 'Fulfillment Rate', value: fr.rate == null ? 'N/A' : fr.rate + '%', icon: 'pulse', tone: 'green', count: 'pd-f' }])}
      <div class="grid2"><div class="card"><div class="cardHead"><h3>Received Requests by Status</h3></div><div class="cardBody">${dist.length ? K.donut(dist, recv.length, 'Requests') : empty('No received requests', '', 'inbox')}</div></div>
        <div class="card"><div class="cardHead"><h3>Stock &amp; Sales</h3></div><div class="cardBody"><div class="searchSm">${I('search')}<input class="input" data-bind="phSearch" data-act-input="debounce" value="${esc(q)}" placeholder="Search item code or name"></div>
          ${matches.length ? `<table class="tbl compact mt8"><thead><tr><th>Item</th><th class="num">Stock</th><th class="num">Sales (${s.salesData.period.days} d)</th><th class="num">Committed</th><th class="num">Suggested</th></tr></thead><tbody>${matches.map(pr => { const c = PFT.policyCalc(s, p.id, pr.code); return `<tr><td><bdi dir="ltr" class="mono">${pr.code}</bdi> ${esc(pr.name)}</td><td class="num">${c ? c.stock : '—'}</td><td class="num">${c && c.sales != null ? c.sales : '—'}</td><td class="num">${c ? c.committed : '—'}</td><td class="num">${c && c.suggested != null ? c.suggested : '—'}</td></tr>`; }).join('')}</tbody></table>` : `<div class="hint mt8">${K.ar(q ? 'لا توجد أصناف مطابقة.' : 'ابحث عن صنف لعرض Stock والمبيعات في هذه الصيدلية.')}</div>`}</div></div></div>
      <div class="card"><div class="cardHead"><h3>Rejected Items &amp; Reasons</h3><span class="grow"></span><span class="faint">${rejected.length}</span></div><table class="tbl hover"><thead><tr><th>Request</th><th>Item</th><th class="num">Requested</th><th class="num">Rejected</th><th>Reason</th><th class="num"></th></tr></thead><tbody>
        ${rejected.map(x => `<tr data-act="drawer" data-id="${x.r.req.id}"><td>${X.reqCell(x.r)}</td><td><bdi dir="ltr" class="mono">${x.l.code}</bdi> ${esc(PFT.itemName(s, x.l.code))}</td><td class="num">${x.l.requested}</td><td class="num neg">${x.m.rejected}</td><td>${x.l.reason ? K.reasonText(x.l.reason, x.l.note) : x.l.close ? K.reasonText(x.l.close.reason, x.l.close.note) : '—'}</td><td class="num">${btn('', 'drawer', { cls: 'sm adminBtn', data: { id: x.r.req.id, focus: 'admin' }, html: `${I('gavel')}<span class="ar" dir="rtl">إجراء إداري</span>` })}</td></tr>`).join('') || `<tr><td colspan="6">${empty('No rejected items', '', 'check')}</td></tr>`}</tbody></table></div>
      <div class="grid2"><div class="card"><div class="cardHead"><h3>Recent Activity</h3></div><table class="tbl hover compact"><tbody>${rows.slice(0, 8).map(r => `<tr data-act="drawer" data-id="${r.req.id}"><td>${X.reqCell(r)}</td><td><span class="dir ${r.req.toId === p.id ? 'in' : 'out'}">${r.req.toId === p.id ? 'Received' : 'Sent'}</span></td><td><span class="route sm">${K.pharm(r.to)}${I('arrow', 'routeArrow')}${K.pharm(r.from)}</span></td><td>${K.chip(r.status)}</td></tr>`).join('') || `<tr><td>${empty('No activity', '', 'list')}</td></tr>`}</tbody></table></div>
        <div class="card"><div class="cardHead"><h3>Administrative Actions</h3></div><div class="cardBody">${admins.length ? admins.slice(0, 8).map(({ r, a }) => `<div class="adminItem t-${PFT.adminState(s, r.req, a) === 'done' ? 'green' : 'amber'} click" data-act="drawer" data-id="${r.req.id}"><div class="row gap"><b class="mono"><bdi dir="ltr">${r.req.id}</bdi></b>${K.ar(PFT.ADMIN_TYPES[a.type].label, 'b')}${K.adminChip(PFT.adminState(s, r.req, a))}<span class="grow"></span><span class="faint">${K.fmtShort(a.at)}</span></div>${K.ar(a.text)}</div>`).join('') : empty('No administrative actions', '', 'gavel')}</div></div></div>`;
  }
  A.phOpen = (el) => { ui.phDetail = el.dataset.id; ui.phSearch = ''; if (X.view() !== 'pharmacies') setView('pharmacies'); };
  A.phBack = () => { ui.phDetail = null; };

  /* ---------- Bulk Transfer ---------- */
  let rowSeq = 0;
  const newRow = (o) => Object.assign({ id: 'r' + (++rowSeq) + '-' + Date.now().toString(36), code: '', from: '', to: '', qty: '', overReason: '' }, o || {});
  const newBulk = () => ({ draftId: 'BD-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), title: '', rows: [newRow(), newRow()], step: 'edit', checked: false, fill: '' });
  V.bulk = function () {
    const s = S();
    if (ui.bulkView) return bulkDetail(s.bulks.find(b => b.id === ui.bulkView));
    if (ui.bulk) return bulkEditor();
    const list = s.bulks.slice().reverse();
    return `${pageHead('Bulk Transfer', 'Distribute items between pharmacies. Each source and destination pair becomes one transfer request.', addBtn('New Bulk Transfer', 'bulkNew', { id: 'bulkNew' }))}
      <div class="card"><table class="tbl hover"><thead><tr><th>Batch</th><th>Title</th><th>Created</th><th class="num">Requests</th><th class="num">Units</th><th style="width:220px">Operational Progress</th><th style="width:180px">Fulfillment</th></tr></thead><tbody>
      ${list.map(b => { const x = PFT.bulkSummary(s, b); return `<tr data-act="bulkOpen" data-id="${b.id}"><td><span class="tag t-purple">${I('layers')}${b.id}</span></td><td>${esc(b.title || '—')}</td><td>${K.fmtShort(b.createdAt)}</td><td class="num">${b.requestIds.length}</td><td class="num">${x.totals.requested}</td><td>${K.progress(x.operationalPct, 'blue', x.operationalPct + '%')}</td><td>${K.progress(x.fulfilmentPct, 'green', x.fulfilmentPct + '%')}</td></tr>`; }).join('') || `<tr><td colspan="7">${empty('No bulk transfers yet', '', 'layers')}</td></tr>`}</tbody></table></div>`;
  };
  function bulkEditor() {
    const s = S(), b = ui.bulk, v = PFT.validateBulk(s, ui.account, b.rows);
    const pOpts = (val) => `<option value="">—</option>` + s.pharmacies.map(p => `<option value="${p.code}" ${p.code === val ? 'selected' : ''}>${p.code} · ${esc(p.name)}</option>`).join('');
    const iOpts = (val) => `<option value="">Select item…</option>` + s.products.map(p => `<option value="${p.code}" ${p.code === val ? 'selected' : ''}>${p.code} · ${esc(p.name)}</option>`).join('');
    if (b.step === 'review') return bulkReview(v);
    const rows = b.rows.map((r, i) => {
      const x = v.rows[i];
      const fromP = PFT.pharmacyByCode(s, r.from);
      const c = fromP && PFT.product(s, r.code) ? PFT.policyCalc(s, fromP.id, r.code) : null;
      const errs = b.checked && x && !x.empty ? x.errors : [];
      return `<tr class="${errs.length ? 'badRow' : ''}${fresh('br-' + r.id)}"><td class="num faint">${i + 1}</td><td><select class="input sm" data-bind="bulk|rows|${i}|code" data-rr aria-label="Item row ${i + 1}">${iOpts(r.code)}</select></td>
        <td><select class="input sm" data-bind="bulk|rows|${i}|from" data-rr aria-label="Source row ${i + 1}">${pOpts(r.from)}</select></td><td class="num">${c ? c.stock : '—'}</td><td class="num">${c ? (c.suggested == null ? '<span class="warnTxt" title="Sales data missing">—</span>' : c.suggested) : '—'}</td>
        <td><select class="input sm" data-bind="bulk|rows|${i}|to" data-rr aria-label="Destination row ${i + 1}">${pOpts(r.to)}</select></td>
        <td class="num"><input class="input qty" data-bind="bulk|rows|${i}|qty" data-rr value="${esc(r.qty)}" inputmode="numeric" aria-label="Quantity row ${i + 1}"></td>
        <td>${x && x.needsReason ? `<input class="input sm ar" dir="rtl" data-bind="bulk|rows|${i}|overReason" data-rr value="${esc(r.overReason)}" placeholder="سبب تجاوز المقترح (مطلوب)">` : '<span class="faint">—</span>'}</td>
        <td class="num">${trashBtn('bulkDel', { i }, 'Delete row ' + (i + 1))}</td></tr>${errs.length ? `<tr class="errRow"><td></td><td colspan="8"><div class="fieldErr">${errs.map(e => K.ar(e)).join('<br>')}</div></td></tr>` : ''}`;
    }).join('');
    return `${pageHead('New Bulk Transfer', 'One-to-one, many-to-one, one-to-many or many-to-many. Multiple items per pair.', btn('Cancel', 'bulkCancel', { cls: 'ghost', icon: 'x' }))}
      <div class="card"><div class="filters"><label class="fl grow">Title<input class="input" data-bind="bulk|title" value="${esc(b.title)}" placeholder="Optional, e.g. Weekend rebalancing"></label>
        <label class="fl">Fill destination<select class="input" data-bind="bulk|fill">${pOpts(b.fill)}</select></label>${btn('Apply to all rows', 'bulkFill', { cls: 'sm ghost', icon: 'checks' })}
        <span class="grow"></span>${btn('Download Template', 'bulkTemplate', { cls: 'sm ghost', icon: 'download' })}<label class="btn sm ghost fileBtn">${I('upload')}Import Excel<input type="file" accept=".xlsx,.xls,.csv" data-act-change="bulkImport" id="bulkFile" hidden></label></div>
        <table class="tbl bulkTbl"><thead><tr><th class="num" style="width:34px">#</th><th>Item</th><th style="width:150px">From</th><th class="num">Source Stock</th><th class="num">Suggested</th><th style="width:150px">To</th><th class="num">Qty</th><th>Over Reason</th><th class="num">Delete</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="wsFoot">${addBtn('Add Row', 'bulkAdd', { cls: 'sm', id: 'bulkAdd' })}<span class="grow"></span><span class="faint">${v.count} row${v.count === 1 ? '' : 's'} · ${v.units} units${b.checked && v.errorRows ? ` · <b class="negTxt">${v.errorRows} with errors</b>` : ''}</span>${btn('Review', 'bulkReview', { cls: 'primary', icon: 'arrow', id: 'bulkReviewBtn' })}</div></div>
      ${K.ar('المشرف يمكنه تجاوز الكمية المقترحة مع كتابة السبب، ولا يمكن تجاوز Stock المتاح فعلياً بعد الالتزامات. لا يتم إرسال أي جزء من الدفعة إذا وُجد خطأ.', 'hint block')}`;
  }
  function bulkReview(v) {
    const s = S();
    return `${pageHead('Review Bulk Transfer', `${v.groups.length} transfer request${v.groups.length === 1 ? '' : 's'} will be created under one BT reference.`, btn('Back to Edit', 'bulkEdit', { cls: 'ghost', icon: 'left' }))}
      ${K.kpis([{ label: 'Requests', value: v.groups.length, icon: 'list', tone: 'navy', count: 'br-r' }, { label: 'Rows', value: v.count, icon: 'box', tone: 'blue', count: 'br-c' }, { label: 'Total Units', value: v.units, icon: 'layers', tone: 'purple', count: 'br-u' }], 'compact')}
      <div class="groups">${v.groups.map(g => `<div class="group" style="--acc:${K.accent(g.from)}"><div class="groupHead static"><span class="faint">From</span>${K.pharm(g.from, true)}${I('arrow', 'routeArrow')}<span class="faint">To</span>${K.pharm(g.to, true)}<span class="grow"></span><span class="faint">${g.lines.length} item${g.lines.length === 1 ? '' : 's'} · ${PFT.sum(g.lines, l => l.qty)} units</span></div>
        <table class="tbl"><thead><tr><th>Item Code</th><th>Item Name</th><th class="num">Qty</th><th>Over Reason</th></tr></thead><tbody>${g.lines.map(l => `<tr><td class="mono"><bdi dir="ltr">${l.code}</bdi></td><td>${esc(PFT.itemName(s, l.code))}</td><td class="num">${l.qty}</td><td>${l.overReason ? K.ar(l.overReason) : '<span class="faint">—</span>'}</td></tr>`).join('')}</tbody></table></div>`).join('')}</div>
      <div class="stickyActions"><div class="row gap">${btn('Back to Edit', 'bulkEdit', { cls: 'ghost', icon: 'left' })}<span class="grow"></span>${btn('Submit Bulk Transfer', 'bulkSubmit', { cls: 'approve', icon: 'send', id: 'bulkSubmit' })}</div></div>`;
  }
  function bulkDetail(b) {
    if (!b) { ui.bulkView = null; return V.bulk(); }
    const s = S(), x = PFT.bulkSummary(s, b);
    const outstanding = x.rows.filter(r => r.supplierAction || r.receiveAction);
    return `${pageHead(`<span class="tag t-purple big">${I('layers')}${b.id}</span> ${esc(b.title || 'Bulk Transfer')}`, `Created ${K.fmtDT(b.createdAt)} · ${b.requestIds.length} requests`, `<div class="row gap">${X.exportButtons('bulk')}${btn('All Batches', 'bulkBack', { cls: 'ghost', icon: 'left' })}</div>`)}
      ${K.kpis([{ label: 'Total Requests', value: x.kpis.total, icon: 'list', tone: 'navy', count: 'bd-t' }, { label: 'Pending Transfer', value: x.kpis.pending, icon: 'clock', tone: 'amber', count: 'bd-p' }, { label: 'Awaiting Delivery', value: x.kpis.delivery, icon: 'truck', tone: 'purple', count: 'bd-d' }, { label: 'Completed', value: x.kpis.completed, icon: 'check', tone: 'green', count: 'bd-c' }, { label: 'Rejected / Partial', value: x.kpis.rejectedOrPartial, icon: 'x', tone: 'red', count: 'bd-r' }])}
      <div class="grid2"><div class="card"><div class="cardBody"><div class="progLabel"><b>Operational completion</b><span class="faint">Supplier decisions finalized (TO registered, rejected or closed)</span></div>${K.progress(x.operationalPct, 'blue', x.operationalPct + '%')}
        <div class="progLabel mt12"><b>Fulfillment</b><span class="faint">${x.totals.transferred} of ${x.totals.requested} requested units transferred</span></div>${K.progress(x.fulfilmentPct, 'green', x.fulfilmentPct + '%')}</div></div>
        <div class="card"><div class="cardHead"><h3>Outstanding Actions</h3><span class="grow"></span><span class="faint">${outstanding.length}</span></div><div class="cardBody">${outstanding.length ? outstanding.map(r => `<div class="outItem" data-act="drawer" data-id="${r.req.id}">${I(r.supplierAction ? 'clock' : 'box')}${K.ar(r.supplierAction ? `بانتظار صيدلية ${r.to.code} تسجيل رقم TO للطلب ${r.req.id}` : `بانتظار صيدلية ${r.from.code} تأكيد استلام ${r.tos.join('، ')}`)}</div>`).join('') : `<div class="hint">${K.ar('لا توجد إجراءات معلقة في هذه الدفعة.')}</div>`}</div></div></div>
      <div class="card"><div class="cardHead"><h3>Transfer Pairs</h3></div><table class="tbl hover"><thead><tr><th>Request</th><th>From</th><th>To</th><th class="num">Items</th><th class="num">Requested</th><th class="num">Transferred</th><th>TO Number</th><th>Status</th><th>Receiving</th></tr></thead><tbody>
        ${x.rows.map(r => `<tr data-act="drawer" data-id="${r.req.id}"><td>${X.reqCell(r)}</td><td>${K.pharm(r.to, true)}</td><td>${K.pharm(r.from, true)}</td><td class="num">${r.itemCount}</td><td class="num">${r.totals.requested}</td><td class="num">${r.totals.shipped}</td><td>${X.tosCell(r)}</td><td><div class="chips">${K.chip(r.status)}${r.partial ? '<span class="chip c-amber soft">Partial</span>' : ''}</div></td><td>${K.chip(r.receiving)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  A.bulkNew = () => { ui.bulk = newBulk(); ui.bulkView = null; };
  A.bulkCancel = () => { ui.bulk = null; };
  A.bulkAdd = () => { ui.bulk.rows.push(newRow()); };
  A.bulkDel = (el) => { ui.bulk.rows.splice(Number(el.dataset.i), 1); if (!ui.bulk.rows.length) ui.bulk.rows.push(newRow()); };
  A.bulkFill = () => { const b = ui.bulk; if (!b.fill) { toast('اختر صيدلية الوجهة أولاً', '', 'amber'); return; } b.rows.forEach(r => { r.to = b.fill; }); };
  A.bulkReview = () => {
    const b = ui.bulk, v = PFT.validateBulk(S(), ui.account, b.rows);
    b.checked = true;
    if (!v.count) { toast('أضف سطراً واحداً على الأقل', '', 'red'); return; }
    if (!v.ok) { toast('يوجد أخطاء في الدفعة', `${v.errorRows} سطر يحتاج تصحيح. لن يتم إرسال أي جزء من الدفعة.`, 'red'); return; }
    b.step = 'review';
  };
  A.bulkEdit = () => { ui.bulk.step = 'edit'; };
  A.bulkSubmit = () => {
    if (ui.busy) return false;
    const b = ui.bulk;
    ui.busy = true;
    try {
      const res = act('createBulk', { draftId: b.draftId, rows: b.rows, title: b.title }, (r) => r.duplicate ? ['تم إرسال الدفعة مسبقاً', r.bulk.id, 'blue'] : [`تم إنشاء الدفعة ${r.bulk.id}`, `${r.bulk.requestIds.length} طلب تحويل — تم إشعار الصيدليات.`, 'purple']);
      if (res) { ui.bulk = null; ui.bulkView = res.bulk.id; }
    } finally { ui.busy = false; }
  };
  A.bulkOpen = (el) => { ui.bulkView = el.dataset.id; ui.bulk = null; };
  A.bulkBack = () => { ui.bulkView = null; };

  /* ---------- Data Management + Transfer Policy ---------- */
  V.data = function () {
    const s = S(), d = PFT.dataSummary(s, X.now());
    const fTone = (f) => f === 'Fresh' ? 'green' : f === 'Ageing' ? 'amber' : 'red';
    const pol = ui.policy = ui.policy || { coverDays: String(s.policy.coverDays), minUnits: String(s.policy.minUnits) };
    const draft = { coverDays: PFT.toQty(pol.coverDays), minUnits: PFT.toQty(pol.minUnits) };
    const validDraft = Number.isInteger(draft.coverDays) && draft.coverDays >= 0 && draft.coverDays <= 180 && Number.isInteger(draft.minUnits) && draft.minUnits >= 0 && draft.minUnits <= 500;
    const changed = validDraft && (draft.coverDays !== s.policy.coverDays || draft.minUnits !== s.policy.minUnits);
    const preview = validDraft ? PFT.policyPreview(s, ui.account, ui.policyItem, Object.assign({}, s.policy, draft)) : [];
    const card = (title, icon, tone, rowsHtml, actions) => `<div class="card dataCard t-${tone}"><div class="cardHead">${I(icon)}<h3>${title}</h3></div><div class="cardBody"><dl class="dl">${rowsHtml}</dl><div class="row gap wrap mt8">${actions}</div></div></div>`;
    const sim = ui.forms.simFail ? 'checked' : '';
    return `${pageHead('Data Management', 'Stock and Sales data used for Suggested Qty. Updates never change transfer records.')}
      <div class="note blue">${I('info')}${K.ar('محاكاة فقط: لا يوجد اتصال بنظام ERP أو Google Sheets أو OneDrive. عند فشل التحديث يتم الاحتفاظ بآخر بيانات ناجحة.')}</div>
      <div class="grid2">${card('Stock Data', 'box', 'navy', `<dt>Last update</dt><dd>${K.fmtDT(d.stock.lastUpdate || d.stock.snapshotAt)}</dd><dt>Snapshot</dt><dd>${K.fmtDT(d.stock.snapshotAt)}</dd><dt>Records</dt><dd>${d.stock.records} · ${d.stock.pharmacies} pharmacies</dd><dt>Freshness</dt><dd>${K.chip(d.stock.freshness, fTone(d.stock.freshness))}</dd>`,
        `${btn('Upload Stock', 'dataUpd', { cls: 'sm primary', icon: 'upload', data: { m: 'UPLOAD_STOCK' } })}${btn('Age snapshot (demo)', 'ageStock', { cls: 'sm ghost', icon: 'clock' })}`)}
        ${card('Sales Data', 'pulse', 'blue', `<dt>Last update</dt><dd>${K.fmtDT(d.sales.lastUpdate || s.stockData.snapshotAt)}</dd><dt>Period</dt><dd>${K.fmtD(d.sales.period.from)} – ${K.fmtD(d.sales.period.to)} (${d.sales.period.days} days)</dd><dt>Records</dt><dd>${d.sales.records}${d.sales.missing ? ` · <span class="warnTxt">${d.sales.missing} missing</span>` : ''}</dd><dt>Freshness</dt><dd>${K.chip(d.sales.freshness, fTone(d.sales.freshness))}</dd>`,
        `${btn('Upload Sales', 'dataUpd', { cls: 'sm primary', icon: 'upload', data: { m: 'UPLOAD_SALES' } })}`)}</div>
      <div class="card"><div class="cardBody row gap wrap">${btn('Upload Combined File', 'dataUpd', { cls: 'primary', icon: 'upload', data: { m: 'UPLOAD_COMBINED' } })}${btn('Sync Now', 'dataUpd', { cls: 'ghost', icon: 'refresh', data: { m: 'SYNC' } })}
        <label class="check"><input type="checkbox" data-act-change="simFail" ${sim}> Simulate a failed update</label><span class="grow"></span><span class="faint">Future sources: ${PFT.FUTURE_SOURCES.map(esc).join(' · ')}</span></div></div>
      <div class="card"><div class="cardHead"><h3>Update History</h3></div><table class="tbl compact"><thead><tr><th>Update</th><th>Time</th><th>Method</th><th>By</th><th>Result</th><th>Details</th></tr></thead><tbody>
        ${d.history.map(h => `<tr><td class="mono">${h.id}</td><td>${K.fmtShort(h.at)}</td><td>${esc(h.method)}</td><td>${esc(h.by)}</td><td>${K.chip(h.status, h.status === 'Success' ? 'green' : 'red')}</td><td>${h.status === 'Success' ? `${h.stockRecords != null ? h.stockRecords + ' stock records' : ''}${h.stockRecords != null && h.salesRecords != null ? ' · ' : ''}${h.salesRecords != null ? h.salesRecords + ' sales records' : ''}` : K.ar(h.note)}</td></tr>`).join('')}</tbody></table></div>
      <div class="card policyCard"><div class="cardHead">${I('sliders')}<h3>Transfer Policy</h3><span class="grow"></span><span class="faint">Current: ${s.policy.coverDays} coverage days · min ${s.policy.minUnits} units</span></div><div class="cardBody">
        <div class="formula"><code>Avg Daily = Sales ÷ ${s.salesData.period.days} days</code><code>Retained = max(Min Units, ⌈Avg Daily × Coverage Days⌉)</code><code>Effective = Stock − open commitments</code><code>Suggested = max(0, Effective − Retained)</code></div>
        <div class="row gap wrap mt12"><label class="fl">Coverage days<input class="input qty ${X.hasErr('pol', 'coverDays') ? 'bad' : ''}" data-bind="policy|coverDays" data-rr value="${esc(pol.coverDays)}" inputmode="numeric"></label><label class="fl">Min Units<input class="input qty ${X.hasErr('pol', 'minUnits') ? 'bad' : ''}" data-bind="policy|minUnits" data-rr value="${esc(pol.minUnits)}" inputmode="numeric"></label>
          <label class="fl">Preview item<select class="input" data-bind="policyItem" data-rr>${s.products.map(p => `<option value="${p.code}" ${p.code === ui.policyItem ? 'selected' : ''}>${p.code} · ${esc(p.name)}</option>`).join('')}</select></label><span class="grow"></span>
          ${btn('Save Policy', 'modal', { cls: 'primary', icon: 'check', data: { key: 'policy' }, disabled: !changed, id: 'savePolicy' })}</div>${fe('pol', 'coverDays')}${fe('pol', 'minUnits')}
        ${validDraft ? '' : `<div class="fieldErr">${K.ar('أيام التغطية بين 0 و180، والحد الأدنى للوحدات بين 0 و500.')}</div>`}
        <table class="tbl compact mt8"><thead><tr><th>Pharmacy</th><th class="num">Stock</th><th class="num">Sales</th><th class="num">Committed</th><th class="num">Retained (now → new)</th><th class="num">Suggested (now → new)</th></tr></thead><tbody>
          ${preview.map(x => { const ch = x.cur.suggested !== x.next.suggested; return `<tr><td>${K.pharm(x.pharmacy, true)}</td><td class="num">${x.cur.stock}</td><td class="num">${x.cur.sales == null ? '<span class="warnTxt">missing</span>' : x.cur.sales}</td><td class="num">${x.cur.committed}</td><td class="num">${x.cur.retained == null ? '—' : x.cur.retained} → ${x.next.retained == null ? '—' : x.next.retained}</td><td class="num">${x.cur.suggested == null ? '—' : x.cur.suggested} → <b class="${ch ? (x.next.suggested > x.cur.suggested ? 'posTxt' : 'negTxt') : ''}">${x.next.suggested == null ? '—' : x.next.suggested}</b></td></tr>`; }).join('')}</tbody></table>
        ${s.policyHistory.length ? `<div class="sec"><h4>${I('history')}Policy History</h4>${s.policyHistory.slice().reverse().map(h => `<div class="hint">${K.fmtDT(h.at)} · ${esc(h.by)} · ${h.from.coverDays}d / ${h.from.minUnits}u → <b>${h.to.coverDays}d / ${h.to.minUnits}u</b></div>`).join('')}</div>` : ''}</div></div>`;
  };
  A.dataUpd = (el) => {
    const res = act('runDataUpdate', { method: el.dataset.m, simulateFailure: !!ui.forms.simFail });
    if (res) { if (res.status === 'Success') toast('تم تحديث البيانات (محاكاة)', `${res.method} — تم إعادة حساب الكميات المقترحة.`); else toast('فشل تحديث البيانات', res.note, 'red'); }
  };
  A.ageStock = () => act('ageStock', { days: 5 }, ['أصبحت لقطة Stock قديمة (عرض تجريبي)', 'ستظهر للصيدليات رسالة تنبيه بالبيانات القديمة.', 'amber']);
  A.savePolicy = () => {
    const pol = ui.policy;
    if (act('setPolicy', { coverDays: pol.coverDays, minUnits: pol.minUnits }, ['تم حفظ سياسة التحويل', 'تمت إعادة حساب الكميات المقترحة ومراجعة السلال الحالية.'], 'pol')) { ui.policy = null; ui.modal = null; }
    else ui.modal = null;
  };
})(window);
