/* PROTOTYPE V3 — supervisor views: Overview, Transfers register, Pharmacies, Transfer Benefit, Bulk Transfer, Data Management + Transfer Policy. */
(function (root) {
  'use strict';
  const PFT = root.PFT, K = PFT.ui, esc = K.esc, I = K.icon, X = PFT.app;
  const { S, ui, me, fresh, act, fe, pageHead, btn, addBtn, trashBtn, empty, A, V, toast, setView } = X;
  const PERIODS = [['7', 'آخر 7 أيام'], ['30', 'آخر 30 يوماً'], ['90', 'آخر 90 يوماً'], ['all', 'كل الفترات']];
  const periodSel = (path, val) => `<label class="fl ar">الفترة<select class="input" data-bind="${path}" data-rr>${PERIODS.map(([v, l]) => `<option value="${v}" ${v === val ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  const shortOf = (r) => PFT.sum(r.totals.shipments, sh => PFT.shipmentShort(sh));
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
    return `${pageHead('Overview', '', `<div class="row gap">${periodSel('sup|period', period)}</div>`)}${kpis}
      <div class="grid2"><div class="card"><div class="cardHead"><h3 class="ar">توزيع الحالات</h3><span class="grow"></span><span class="faint">${PERIODS.find(p => p[0] === period)[1]}</span></div><div class="cardBody">${k.total ? K.donut(dist, k.total, 'طلب', 'ovKpi') : empty('لا توجد طلبات في هذه الفترة', '', 'pulse')}</div></div>
      <div class="card"><div class="cardHead"><h3 class="ar">أحدث التحويلات</h3><span class="grow"></span>${btn('View all', 'ovKpi', { cls: 'sm ghost', data: { key: '' } })}</div><table class="tbl hover compact"><tbody>${recent.map(r => `<tr data-act="drawer" data-id="${r.req.id}"><td>${X.reqCell(r)}</td><td>${K.route(r.to, r.from, 'sm')}</td><td class="num">${r.totals.requested}</td><td>${K.chip(r.label)}</td></tr>`).join('') || `<tr><td>${empty('لا توجد تحويلات', '', 'list')}</td></tr>`}</tbody></table></div></div>
      <div class="card"><div class="cardHead"><h3 class="ar">متابعة الصيدليات</h3><span class="grow"></span><span class="faint ar">الأعمال المعلقة لكل صيدلية</span></div><table class="tbl hover"><thead><tr><th>Pharmacy</th><th class="num">Pending Supplier Actions</th><th class="num">Outstanding Receiving</th><th class="num">Requests Sent</th><th class="num">Requests Received</th><th class="num">Fulfillment Rate</th></tr></thead><tbody>
        ${table.map(p => `<tr data-act="phOpen" data-id="${p.pharmacy.id}"><td>${K.pharm(p.pharmacy)}</td><td class="num">${p.pendingSupplier ? `<span class="pill amber">${p.pendingSupplier}</span>` : '<span class="faint">0</span>'}</td><td class="num">${p.pendingReceiving ? `<span class="pill teal">${p.pendingReceiving}</span>` : '<span class="faint">0</span>'}</td><td class="num">${p.sent}</td><td class="num">${p.received}</td><td class="num">${p.fr.rate == null ? '<span class="faint">N/A</span>' : p.fr.rate + '%'}</td></tr>`).join('')}</tbody></table></div>`;
  };
  A.ovKpi = (el) => { ui.sup.t = Object.assign({}, ui.sup.t, { status: el.dataset.key || '', period: ui.sup.period || '30' }); setView('transfers'); };

  /* ---------- Transfers register ---------- */
  const tf = () => (ui.sup.t = ui.sup.t || { search: '', pharmacy: '', from: '', to: '', status: '', sort: 'newest', period: 'all', only: '' });
  X.supTransferRows = () => { const f = tf(); return supRows({ search: f.search, pharmacy: f.pharmacy, from: f.from, to: f.to, status: f.status, period: f.period, only: f.only, sort: f.sort }); };
  V.transfers = function () {
    const s = S(), f = tf(), rows = X.supTransferRows(), n = X.now();
    const filters = `<div class="filters"><div class="searchSm">${I('search')}<input class="input" data-bind="sup|t|search" data-act-input="debounce" value="${esc(f.search)}" placeholder="ابحث بالصنف، الصيدلية، رقم الطلب، BT أو TO" dir="auto" aria-label="بحث في التحويلات"></div>
      <select class="input" data-bind="sup|t|pharmacy" data-rr aria-label="Pharmacy">${X.pharmOptions(f.pharmacy)}</select>
      <label class="fl ar">من تاريخ<input type="date" class="input" data-bind="sup|t|from" data-rr value="${esc(f.from)}"></label><label class="fl ar">إلى تاريخ<input type="date" class="input" data-bind="sup|t|to" data-rr value="${esc(f.to)}"></label>
      ${periodSel('sup|t|period', f.period)}<select class="input" data-bind="sup|t|status" data-rr aria-label="Status">${X.statusOptions(f.status)}</select>
      <select class="input" data-bind="sup|t|only" data-rr aria-label="Focus"><option value="">كل التحويلات</option><option value="supplierAction" ${f.only === 'supplierAction' ? 'selected' : ''}>بانتظار الصيدلية المحوِّلة</option><option value="receiveAction" ${f.only === 'receiveAction' ? 'selected' : ''}>بانتظار الاستلام</option><option value="admin" ${f.only === 'admin' ? 'selected' : ''}>عليها توجيه من المشرف</option><option value="partial" ${f.only === 'partial' ? 'selected' : ''}>جزئي</option></select>
      ${X.seg('sup|t|sort', [['newest', 'الأحدث'], ['waiting', 'الأطول انتظاراً']], f.sort)}${f.search || f.pharmacy || f.from || f.to || f.status || f.only || f.period !== 'all' ? btn('Clear', 'clearSupT', { cls: 'sm ghost', icon: 'x' }) : ''}</div>
      <div class="row gap exportBar"><span class="faint ar">${rows.length} تحويل</span><span class="grow"></span>${X.exportButtons('transfers')}</div>`;
    const body = rows.length ? rows.map(r => {
      const open = !!ui.expanded['t-' + r.req.id];
      const waiting = r.status === 'Pending Transfer' ? K.waitText(r.req.createdAt, n) : '';
      return `<tr data-act="toggle" data-key="t-${r.req.id}" class="${open ? 'openRow' : ''}"><td><span class="chev ${open ? 'open' : ''}">${I('chev')}</span></td><td class="nowrap">${K.fmtShort(r.req.createdAt)}${waiting ? `<small class="block waitTxt">${I('clock')}${waiting}</small>` : ''}</td><td>${X.reqCell(r, true)}</td><td>${K.route(r.to, r.from)}</td>
        <td class="num">${r.totals.requested}</td><td class="num">${r.totals.shipped}</td><td><div class="chips">${K.chip(r.label)}</div></td><td>${K.chip(r.receiving)}${shortOf(r) ? `<span class="shortMark ar">استلام أقل بـ ${shortOf(r)}</span>` : ''}</td></tr>
        ${open ? `<tr class="detailRow"><td></td><td colspan="7">${X.lineDetail(r)}<div class="row gap mt8"><span class="faint">TO</span>${X.tosCell(r)}<span class="grow"></span>${btn('Open Details', 'drawer', { cls: 'sm ghost', icon: 'eye', data: { id: r.req.id } })}${btn('', 'drawer', { cls: 'sm dirOpenBtn', data: { id: r.req.id, focus: 'directive' }, html: `${I('gavel')}<span class="ar" dir="rtl">توجيه من المشرف</span>` })}</div></td></tr>` : ''}`;
    }).join('') : `<tr><td colspan="9">${empty('لا توجد تحويلات مطابقة', '', 'list')}</td></tr>`;
    return `${pageHead('Transfers', '')}<div class="card">${filters}<table class="tbl hover"><thead><tr><th style="width:28px"></th><th>Date</th><th>Request</th><th>Direction</th><th class="num">Requested Qty</th><th class="num">Transferred Qty</th><th>Status</th><th>Receiving</th></tr></thead><tbody>${body}</tbody></table></div>`;
  };
  A.clearSupT = () => { ui.sup.t = null; };

  /* ---------- Pharmacies ---------- */
  V.pharmacies = function () {
    const s = S();
    if (ui.phDetail) return pharmacyDetail(PFT.pharmacy(s, ui.phDetail));
    const rows = rowsAll(), table = PFT.pharmacyTable(s, ui.account, rows);
    return `${pageHead('Pharmacies', '')}<p class="faint ar fNote">نسبة التلبية = الوحدات المحوَّلة ÷ الوحدات المطلوبة أصلاً، للطلبات التي ردّت عليها الصيدلية المحوِّلة.</p><div class="card"><table class="tbl hover"><thead><tr><th>Pharmacy</th><th class="num">Requests Sent</th><th class="num">Requests Received</th><th class="num">Pending</th><th class="num">Fulfillment Rate</th><th class="num"></th></tr></thead><tbody>
      ${table.map(p => `<tr data-act="phOpen" data-id="${p.pharmacy.id}"><td>${K.pharm(p.pharmacy)}</td><td class="num">${p.sent}</td><td class="num">${p.received}</td><td class="num">${p.pendingSupplier + p.pendingReceiving ? `<span class="pill amber">${p.pendingSupplier + p.pendingReceiving}</span>` : '<span class="faint">0</span>'}</td>
        <td class="num">${p.fr.rate == null ? '<span class="faint" title="لا توجد قرارات بعد">N/A</span>' : `<div class="frCell">${K.progress(p.fr.rate, p.fr.rate >= 80 ? 'green' : p.fr.rate >= 50 ? 'amber' : 'red', p.fr.rate + '%')}</div>`}</td><td class="num">${I('chev')}</td></tr>`).join('')}</tbody></table></div>`;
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
    const dirs = (S().directives || []).filter(d => { const r = S().requests.find(x => x.id === d.requestId); return r && (r.toId === p.id || r.fromId === p.id); }).slice().reverse();
    return `${pageHead(`<span class="ar">صيدلية</span> <bdi dir="ltr">${esc(p.code)}</bdi>`, '', btn('All Pharmacies', 'phBack', { cls: 'ghost', icon: 'left' }))}
      ${K.kpis([{ label: 'Requests Sent', value: sent.length, icon: 'send', tone: 'blue', count: 'pd-s' }, { label: 'Requests Received', value: recv.length, icon: 'inbox', tone: 'navy', count: 'pd-r' },
        { label: 'Pending', value: recv.filter(r => r.supplierAction).length, icon: 'clock', tone: 'amber', count: 'pd-p' }, { label: 'Fulfillment Rate', value: fr.rate == null ? 'N/A' : fr.rate + '%', icon: 'pulse', tone: 'green', count: 'pd-f' }])}
      <div class="grid2"><div class="card"><div class="cardHead"><h3 class="ar">الطلبات الواردة حسب الحالة</h3></div><div class="cardBody">${dist.length ? K.donut(dist, recv.length, 'طلب') : empty('لا توجد طلبات واردة', '', 'inbox')}</div></div>
        <div class="card"><div class="cardHead"><h3 class="ar">الرصيد والمبيعات</h3></div><div class="cardBody"><div class="searchSm">${I('search')}<input class="input" data-bind="phSearch" data-act-input="debounce" value="${esc(q)}" placeholder="ابحث بكود الصنف أو اسمه" dir="auto"></div>
          ${matches.length ? `<table class="tbl compact mt8"><thead><tr><th>Item</th><th class="num">Stock</th><th class="num">Sales (${s.salesData.period.days} d)</th><th class="num">Committed</th><th class="num">Suggested</th></tr></thead><tbody>${matches.map(pr => { const c = PFT.policyCalc(s, p.id, pr.code); return `<tr><td><bdi dir="ltr" class="mono">${pr.code}</bdi> ${esc(pr.name)}</td><td class="num">${c ? c.stock : '—'}</td><td class="num">${c && c.sales != null ? c.sales : '—'}</td><td class="num">${c ? c.committed : '—'}</td><td class="num">${c && c.suggested != null ? c.suggested : '—'}</td></tr>`; }).join('')}</tbody></table>` : `<div class="hint mt8">${K.ar(q ? 'لا توجد أصناف مطابقة.' : 'ابحث عن صنف لعرض Stock والمبيعات في هذه الصيدلية.')}</div>`}</div></div></div>
      <div class="card"><div class="cardHead"><h3 class="ar">الأصناف المرفوضة وأسبابها</h3><span class="grow"></span><span class="faint">${rejected.length}</span></div><table class="tbl hover"><thead><tr><th>Request</th><th>Item</th><th class="num">Requested</th><th class="num">Rejected</th><th>Reason</th><th class="num"></th></tr></thead><tbody>
        ${rejected.map(x => `<tr data-act="drawer" data-id="${x.r.req.id}"><td>${X.reqCell(x.r)}</td><td><bdi dir="ltr" class="mono">${x.l.code}</bdi> ${esc(PFT.itemName(s, x.l.code))}</td><td class="num">${x.l.requested}</td><td class="num neg">${x.m.rejected}</td><td>${x.l.reason ? K.reasonText(x.l.reason, x.l.note) : x.l.close ? K.reasonText(x.l.close.reason, x.l.close.note) : '—'}</td><td class="num">${btn('', 'drawer', { cls: 'sm dirOpenBtn', data: { id: x.r.req.id, focus: 'directive' }, html: `${I('gavel')}<span class="ar" dir="rtl">توجيه من المشرف</span>` })}</td></tr>`).join('') || `<tr><td colspan="6">${empty('No rejected items', '', 'check')}</td></tr>`}</tbody></table></div>
      <div class="grid2"><div class="card"><div class="cardHead"><h3 class="ar">آخر النشاط</h3></div><table class="tbl hover compact"><tbody>${rows.slice(0, 8).map(r => `<tr data-act="drawer" data-id="${r.req.id}"><td>${X.reqCell(r)}</td><td><span class="dir ${r.req.toId === p.id ? 'in' : 'out'}">${r.req.toId === p.id ? 'وارد' : 'صادر'}</span></td><td>${K.route(r.to, r.from, 'sm')}</td><td>${K.chip(r.label)}</td></tr>`).join('') || `<tr><td>${empty('No activity', '', 'list')}</td></tr>`}</tbody></table></div>
        <div class="card"><div class="cardHead"><h3 class="ar">توجيهات المشرف</h3></div><div class="cardBody">${dirs.length ? dirs.slice(0, 8).map(d => { const st = PFT.directiveStatus(S(), d); return `<div class="dirItem t-${K.DIR_TONE[st]} click" data-act="drawer" data-id="${d.requestId}"><div class="row gap"><b class="mono"><bdi dir="ltr">${d.requestId}</bdi></b>${K.ar(PFT.DIRECTIVE_TYPES[d.type].label, 'b')}${K.dirChip(st)}<span class="grow"></span><span class="faint">${K.fmtShort(d.at)}</span></div>${d.note ? K.ar(d.note) : ''}</div>`; }).join('') : empty('لا توجد توجيهات', '', 'gavel')}</div></div></div>`;
  }
  A.phOpen = (el) => { ui.phDetail = el.dataset.id; ui.phSearch = ''; if (X.view() !== 'pharmacies') setView('pharmacies'); };
  A.phBack = () => { ui.phDetail = null; };

  /* ---------- Transfer Benefit (V3, simulated sales after receipt) ---------- */
  const OUT_TONE = { full: 'green', partial: 'amber', idle: 'red', measuring: 'gray' };
  X.outcomeChip = (o) => `<span class="chip c-${OUT_TONE[o.cls]} arChip" dir="rtl" lang="ar" data-en="${o.cls}">${o.label}${o.checkpoint ? ` · ${o.checkpoint} يوم` : ''}</span>`;
  V.benefit = function () {
    const s = S(), n = X.now(), list = PFT.outcomes(s, { regionId: me().regionId }, n), u = PFT.utilization(list);
    const idle = list.filter(o => o.cls === 'idle');
    const byPh = s.pharmacies.map(p => ({ p, u: PFT.utilization(list.filter(o => o.shipment.toId === p.id)) })).filter(x => x.u.measured || x.u.measuring);
    const short = PFT.shortageReport(s, me().regionId);
    const row = (o) => `<tr data-act="drawer" data-id="${o.req.id}"><td>${X.reqCell({ req: o.req }, true)}</td><td>${K.route(PFT.pharmacy(s, o.shipment.fromId), PFT.pharmacy(s, o.shipment.toId), 'sm')}</td><td><bdi dir="ltr" class="mono">${o.code}</bdi> ${esc(PFT.itemName(s, o.code))}</td><td class="num">${o.received}</td><td class="num">${o.sold}</td><td class="num">${Math.floor(o.ageDays)}</td><td>${X.outcomeChip(o)}</td></tr>`;
    const head = '<thead><tr><th>Request</th><th>Direction</th><th>Item</th><th class="num">Received</th><th class="num">Sold Since Receipt</th><th class="num">Days Since Receipt</th><th>Result</th></tr></thead>';
    return `${pageHead('Transfer Benefit', '')}
      <div class="note blue">${I('info')}${K.ar('المبيعات بعد الاستلام في هذا النموذج محاكاة من متوسط مبيعات الصيدلية الطالبة. النسخة الفعلية تحتاج بيانات مبيعات دورية لكل صيدلية وصنف، والنتيجة تقريبية لأن الوحدات المباعة لا يمكن ربطها بالوحدات المحوَّلة نفسها.')}</div>
      ${K.kpis([{ label: 'Measured Transfers', value: u.measured, icon: 'list', tone: 'navy', count: 'b-m' }, { label: 'Fully Sold', value: u.full, icon: 'check', tone: 'green', count: 'b-f' }, { label: 'Partly Sold', value: u.partial, icon: 'pulse', tone: 'amber', count: 'b-p' }, { label: 'Not Moving', value: u.idle, icon: 'alert', tone: 'red', count: 'b-i' }, { label: 'Utilization Rate', value: u.rate == null ? 'N/A' : u.rate + '%', icon: 'pulse', tone: 'teal', count: 'b-u' }])}
      <div class="card" id="idleCard"><div class="cardHead"><h3 class="ar">تحويلات لم تتحرك</h3><span class="grow"></span><span class="faint ar">لم يُبع منها شيء بعد 14 يوماً أو أكثر من الاستلام</span></div><table class="tbl hover">${head}<tbody>${idle.map(row).join('') || `<tr><td colspan="7">${empty('لا توجد تحويلات راكدة', '', 'check')}</td></tr>`}</tbody></table></div>
      <div class="grid2"><div class="card"><div class="cardHead"><h3 class="ar">نسبة الاستفادة لكل صيدلية</h3><span class="grow"></span><span class="faint ar">المُباع ÷ المستلم</span></div><table class="tbl compact"><thead><tr><th>Pharmacy</th><th class="num">Received</th><th class="num">Sold</th><th style="width:150px">Utilization Rate</th><th class="num">Not Moving</th></tr></thead><tbody>
        ${byPh.map(x => `<tr><td>${K.pharm(x.p)}</td><td class="num">${x.u.received}</td><td class="num">${x.u.sold}</td><td>${x.u.rate == null ? `<span class="faint ar">قيد القياس</span>` : K.progress(x.u.rate, x.u.rate >= 80 ? 'green' : x.u.rate >= 40 ? 'amber' : 'red', x.u.rate + '%')}</td><td class="num">${x.u.idle ? `<span class="pill red">${x.u.idle}</span>` : '<span class="faint">0</span>'}</td></tr>`).join('') || `<tr><td colspan="5">${empty('لا توجد بيانات بعد', '', 'pulse')}</td></tr>`}</tbody></table></div>
        <div class="card" id="shortCard"><div class="cardHead"><h3 class="ar">نقص متكرر في الاستلام</h3><span class="grow"></span><span class="faint ar">حسب الصيدلية المحوِّلة</span></div><table class="tbl compact"><thead><tr><th>Pharmacy</th><th class="num">Times</th><th class="num">Short Units</th><th>TO Number</th></tr></thead><tbody>
        ${short.map(g => `<tr class="${g.count > 1 ? 'warnRow' : ''}"><td>${K.pharm(PFT.pharmacy(s, g.pharmacyId))}${g.count > 1 ? ` <span class="pill amber ar">متكرر</span>` : ''}</td><td class="num">${g.count}</td><td class="num">${g.units}</td><td><div class="tos">${g.tos.map(t => `<bdi dir="ltr" class="mono">${t}</bdi>`).join(' ')}</div></td></tr>`).join('') || `<tr><td colspan="4">${empty('لا يوجد نقص مسجل', '', 'check')}</td></tr>`}</tbody></table></div></div>
      <div class="card"><div class="cardHead"><h3 class="ar">كل التحويلات المستلمة</h3><span class="grow"></span><span class="faint ar">التقييم بعد 14 و30 يوماً من الاستلام</span></div><table class="tbl hover">${head}<tbody>${list.slice().reverse().map(row).join('') || `<tr><td colspan="7">${empty('لا توجد تحويلات مستلمة بعد', '', 'box')}</td></tr>`}</tbody></table></div>`;
  };

  /* ---------- Bulk Transfer ---------- */
  let rowSeq = 0;
  const newRow = (o) => Object.assign({ id: 'r' + (++rowSeq) + '-' + Date.now().toString(36), code: '', from: '', to: '', qty: '', overReason: '' }, o || {});
  const newBulk = () => ({ draftId: 'BD-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), title: '', rows: [newRow(), newRow()], step: 'edit', checked: false, fill: '' });
  V.bulk = function () {
    const s = S();
    if (ui.bulkView) return bulkDetail(s.bulks.find(b => b.id === ui.bulkView));
    if (ui.bulk) return bulkEditor();
    const list = s.bulks.slice().reverse();
    return `${pageHead('Bulk Transfer', '', addBtn('New Bulk Transfer', 'bulkNew', { id: 'bulkNew' }))}
      <div class="card"><table class="tbl hover"><thead><tr><th>Batch</th><th>Title</th><th>Created</th><th class="num">Requests</th><th class="num">Units</th><th style="width:220px">Operational Progress</th><th style="width:180px">Fulfillment</th></tr></thead><tbody>
      ${list.map(b => { const x = PFT.bulkSummary(s, b); return `<tr data-act="bulkOpen" data-id="${b.id}"><td><span class="tag t-purple">${I('layers')}${b.id}</span></td><td>${esc(b.title || '—')}</td><td>${K.fmtShort(b.createdAt)}</td><td class="num">${b.requestIds.length}</td><td class="num">${x.totals.requested}</td><td>${K.progress(x.operationalPct, 'blue', x.operationalPct + '%')}</td><td>${K.progress(x.fulfilmentPct, 'green', x.fulfilmentPct + '%')}</td></tr>`; }).join('') || `<tr><td colspan="7">${empty('لا توجد تحويلات جماعية بعد', '', 'layers')}</td></tr>`}</tbody></table></div>`;
  };
  function bulkEditor() {
    const s = S(), b = ui.bulk, v = PFT.validateBulk(s, ui.account, b.rows);
    const pOpts = (val) => `<option value="">—</option>` + s.pharmacies.map(p => `<option value="${p.code}" ${p.code === val ? 'selected' : ''}>صيدلية ${p.code}</option>`).join('');
    const iOpts = (val) => `<option value="">اختر الصنف…</option>` + s.products.map(p => `<option value="${p.code}" ${p.code === val ? 'selected' : ''}>صيدلية ${p.code}</option>`).join('');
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
    return `${pageHead('New Bulk Transfer', '', btn('Cancel', 'bulkCancel', { cls: 'ghost', icon: 'x' }))}
      <div class="card"><div class="filters"><label class="fl grow ar">العنوان<input class="input" data-bind="bulk|title" value="${esc(b.title)}" placeholder="اختياري، مثال: إعادة توزيع نهاية الأسبوع" dir="auto"></label>
        <label class="fl ar">تعبئة الوجهة<select class="input" data-bind="bulk|fill">${pOpts(b.fill)}</select></label>${btn('Apply to all rows', 'bulkFill', { cls: 'sm ghost', icon: 'checks' })}
        <span class="grow"></span>${btn('Download Template', 'bulkTemplate', { cls: 'sm ghost', icon: 'download' })}<label class="btn sm ghost fileBtn">${I('upload')}<span class="btnAr">استيراد Excel</span><input type="file" accept=".xlsx,.xls,.csv" data-act-change="bulkImport" id="bulkFile" hidden></label></div>
        <table class="tbl bulkTbl"><thead><tr><th class="num" style="width:34px">#</th><th>Item</th><th style="width:150px">From</th><th class="num">Source Stock</th><th class="num">Suggested</th><th style="width:150px">To</th><th class="num">Qty</th><th>Over Reason</th><th class="num">Delete</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="wsFoot">${addBtn('Add Row', 'bulkAdd', { cls: 'sm', id: 'bulkAdd' })}<span class="grow"></span><span class="faint ar">${v.count} صف · ${v.units} وحدة${b.checked && v.errorRows ? ` · <b class="negTxt">${v.errorRows} بها أخطاء</b>` : ''}</span>${btn('Review', 'bulkReview', { cls: 'primary', icon: 'arrow', id: 'bulkReviewBtn' })}</div></div>
      ${K.ar('المشرف يمكنه تجاوز الكمية المقترحة مع كتابة السبب، ولا يمكن تجاوز Stock المتاح فعلياً بعد الالتزامات. لا يتم إرسال أي جزء من الدفعة إذا وُجد خطأ.', 'hint block')}`;
  }
  function bulkReview(v) {
    const s = S();
    return `${pageHead('Review Bulk Transfer', '', btn('Back to Edit', 'bulkEdit', { cls: 'ghost', icon: 'left' }))}
      ${K.kpis([{ label: 'Requests', value: v.groups.length, icon: 'list', tone: 'navy', count: 'br-r' }, { label: 'Rows', value: v.count, icon: 'box', tone: 'blue', count: 'br-c' }, { label: 'Total Units', value: v.units, icon: 'layers', tone: 'purple', count: 'br-u' }], 'compact')}
      <div class="groups">${v.groups.map(g => `<div class="group" style="--acc:${K.accent(g.from)}"><div class="groupHead static">${K.route(g.from, g.to, 'gRoute')}<span class="grow"></span><span class="faint ar">${g.lines.length} صنف · ${PFT.sum(g.lines, l => l.qty)} وحدة</span></div>
        <table class="tbl"><thead><tr><th>Item Code</th><th>Item Name</th><th class="num">Qty</th><th>Over Reason</th></tr></thead><tbody>${g.lines.map(l => `<tr><td class="mono"><bdi dir="ltr">${l.code}</bdi></td><td>${esc(PFT.itemName(s, l.code))}</td><td class="num">${l.qty}</td><td>${l.overReason ? K.ar(l.overReason) : '<span class="faint">—</span>'}</td></tr>`).join('')}</tbody></table></div>`).join('')}</div>
      <div class="stickyActions"><div class="row gap">${btn('Back to Edit', 'bulkEdit', { cls: 'ghost', icon: 'left' })}<span class="grow"></span>${btn('Submit Bulk Transfer', 'bulkSubmit', { cls: 'approve', icon: 'send', id: 'bulkSubmit' })}</div></div>`;
  }
  function bulkDetail(b) {
    if (!b) { ui.bulkView = null; return V.bulk(); }
    const s = S(), x = PFT.bulkSummary(s, b);
    const outstanding = x.rows.filter(r => r.supplierAction || r.receiveAction);
    return `${pageHead(`<span class="tag t-purple big">${I('layers')}${b.id}</span> ${esc(b.title || 'Bulk Transfer')}`, `Created ${K.fmtDT(b.createdAt)} · ${b.requestIds.length} requests`, `<div class="row gap">${X.exportButtons('bulk')}${btn('All Batches', 'bulkBack', { cls: 'ghost', icon: 'left' })}</div>`)}
      ${K.kpis([{ label: 'Total Requests', value: x.kpis.total, icon: 'list', tone: 'navy', count: 'bd-t' }, { label: 'Pending Transfer', value: x.kpis.pending, icon: 'clock', tone: 'amber', count: 'bd-p' }, { label: 'Awaiting Delivery', value: x.kpis.delivery, icon: 'truck', tone: 'purple', count: 'bd-d' }, { label: 'Completed', value: x.kpis.completed, icon: 'check', tone: 'green', count: 'bd-c' }, { label: 'Rejected / Partial', value: x.kpis.rejectedOrPartial, icon: 'x', tone: 'red', count: 'bd-r' }])}
      <div class="grid2"><div class="card"><div class="cardBody"><div class="progLabel"><b class="ar">الإنجاز التشغيلي</b><span class="faint ar">طلبات ردّت عليها الصيدلية المحوِّلة (تسجيل TO أو رفض أو إغلاق)</span></div>${K.progress(x.operationalPct, 'blue', x.operationalPct + '%')}
        <div class="progLabel mt12"><b class="ar">التلبية</b><span class="faint ar">تم تحويل ${x.totals.transferred} من ${x.totals.requested} وحدة مطلوبة</span></div>${K.progress(x.fulfilmentPct, 'green', x.fulfilmentPct + '%')}</div></div>
        <div class="card"><div class="cardHead"><h3 class="ar">إجراءات معلقة</h3><span class="grow"></span><span class="faint">${outstanding.length}</span></div><div class="cardBody">${outstanding.length ? outstanding.map(r => `<div class="outItem" data-act="drawer" data-id="${r.req.id}">${I(r.supplierAction ? 'clock' : 'box')}${K.ar(r.supplierAction ? `بانتظار صيدلية ${r.to.code} تسجيل رقم TO للطلب ${r.req.id}` : `بانتظار صيدلية ${r.from.code} تأكيد استلام ${r.tos.join('، ')}`)}</div>`).join('') : `<div class="hint">${K.ar('لا توجد إجراءات معلقة في هذه الدفعة.')}</div>`}</div></div></div>
      <div class="card"><div class="cardHead"><h3 class="ar">طلبات الدفعة</h3></div><table class="tbl hover"><thead><tr><th>Request</th><th>Direction</th><th class="num">Items</th><th class="num">Requested</th><th class="num">Transferred</th><th>TO Number</th><th>Status</th><th>Receiving</th></tr></thead><tbody>
        ${x.rows.map(r => `<tr data-act="drawer" data-id="${r.req.id}"><td>${X.reqCell(r)}</td><td>${K.route(r.to, r.from)}</td><td class="num">${r.itemCount}</td><td class="num">${r.totals.requested}</td><td class="num">${r.totals.shipped}</td><td>${X.tosCell(r)}</td><td><div class="chips">${K.chip(r.label)}</div></td><td>${K.chip(r.receiving)}</td></tr>`).join('')}</tbody></table></div>`;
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
        ${d.history.map(h => `<tr><td class="mono">${h.id}</td><td>${K.fmtShort(h.at)}</td><td>${esc(h.method)}</td><td>${esc(h.by)}</td><td>${K.chip(h.status, h.status === 'Success' ? 'green' : 'red')}</td><td>${h.status === 'Success' ? `${h.stockRecords != null ? h.stockRecords + ' stock records' : ''}${h.stockRecords != null && h.salesRecords != null ? ' · ' : ''}${h.salesRecords != null ? h.salesRecords + ' sales records' : ''}` : K.ar(h.note)}</td></tr>`).join('')}</tbody></table></div>`;
  };

  /* ---------- V3.1 «معادلة المتاح» (levels 1 and 2: parameters + templates; no free-form formulas) ---------- */
  const PERIOD_LABEL = { 60: 'شهران (البيانات المرفوعة)', 90: '3 أشهر (محاكاة)', 180: '6 أشهر (محاكاة)' };
  const ruleDraft = (s) => {
    const p = s.policy;
    const pol = ui.policy = ui.policy || { template: p.template || 'sales', coverDays: String(p.coverDays), periodDays: String(p.periodDays || s.salesData.period.days), minUnits: String(p.minUnits), resH: String(PFT.reservationHours(s)), cat: Object.fromEntries(Object.entries(p.categoryCover || {}).map(([k, v]) => [k, String(v)])) };
    const d = { template: pol.template, coverDays: PFT.toQty(pol.coverDays), periodDays: Number(pol.periodDays), minUnits: PFT.toQty(pol.minUnits), reservationHours: PFT.toQty(pol.resH), categoryCover: {} };
    let ok = Number.isInteger(d.coverDays) && d.coverDays >= 0 && d.coverDays <= 180 && Number.isInteger(d.minUnits) && d.minUnits >= 0 && d.minUnits <= 500 && Number.isInteger(d.reservationHours) && d.reservationHours >= 1 && d.reservationHours <= 168;
    Object.entries(pol.cat || {}).forEach(([k, v]) => { if (v === '' || v == null) return; const n = PFT.toQty(v); if (!Number.isInteger(n) || n < 0 || n > 180) ok = false; else d.categoryCover[k] = n; });
    const cur = { template: p.template || 'sales', coverDays: p.coverDays, periodDays: p.periodDays || s.salesData.period.days, minUnits: p.minUnits, reservationHours: PFT.reservationHours(s), categoryCover: p.categoryCover || {} };
    const changed = ok && JSON.stringify([d.template, d.coverDays, d.periodDays, d.minUnits, d.reservationHours, d.categoryCover]) !== JSON.stringify([cur.template, cur.coverDays, cur.periodDays, cur.minUnits, cur.reservationHours, cur.categoryCover]);
    return { pol, d, ok, changed, cur };
  };
  X.ruleDraft = ruleDraft;
  const formulaOf = (tpl, periodDays) => tpl === 'idle'
    ? ['إذا بيع الصنف خلال الفترة: المتاح = 0', 'إذا لم يُبع: المتاح = الرصيد الفعلي − الحد الأدنى']
    : [`متوسط يومي = ${tpl === 'consumption' ? 'الاستهلاك' : 'المبيعات'} ÷ ${periodDays} يوماً`, 'يُحتفظ به = متوسط يومي × أيام التغطية (مقرّباً لأعلى)، ولا يقل عن الحد الأدنى', 'الرصيد الفعلي = الرصيد − الالتزامات المفتوحة', 'المتاح = الرصيد الفعلي − يُحتفظ به'];
  V.rule = function () {
    const s = S(), { pol, d, ok, changed } = ruleDraft(s), draftPolicy = Object.assign({}, s.policy, d);
    const pid = ui.ruleP || 'P002', p = PFT.pharmacy(s, pid), q = (ui.ruleQ || '').trim().toLowerCase();
    const rows = s.products.filter(pr => !q || pr.code.includes(q) || pr.name.toLowerCase().includes(q) || (pr.category || '').includes(q))
      .map(pr => ({ pr, cur: PFT.policyCalc(s, pid, pr.code), next: PFT.policyCalc(s, pid, pr.code, { policy: draftPolicy }) })).filter(x => x.cur);
    const n = (v) => v == null ? '—' : v;
    const ov = ui.rule || {};
    const tplCards = Object.entries(PFT.TEMPLATES).map(([k, t]) => `<button type="button" class="tplCard ${pol.template === k ? 'on' : ''}" data-act="ruleTpl" data-key="${k}" id="tpl-${k}" aria-pressed="${pol.template === k}"><b class="ar" dir="rtl">${esc(t.label)}</b><small class="ar" dir="rtl">${esc(t.desc)}</small></button>`).join('');
    const cats = PFT.CATEGORIES.map(c => `<label class="fl catFl ar">${esc(c)}<input class="input qty ${X.hasErr('pol', 'cat|' + c) ? 'bad' : ''}" data-bind="policy|cat|${c}" data-rr value="${esc((pol.cat || {})[c] || '')}" placeholder="${esc(pol.coverDays)}" inputmode="numeric"></label>`).join('');
    return `${pageHead('Availability Rule', '')}
      <div class="note blue ruleNote" id="ruleDisclaimer">${I('info')}${K.ar('المعادلة قابلة للتعديل من المشرف، وتُعرض تفاصيل الحساب لكل صنف.')}</div>
      <div class="card policyCard"><div class="cardHead">${I('sliders')}<h3 class="ar">ضبط المعادلة</h3><span class="grow"></span><span class="faint ar" dir="rtl">الحالية: ${esc((PFT.TEMPLATES[s.policy.template] || PFT.TEMPLATES.sales).label)} · ${s.policy.coverDays} يوم تغطية · حد أدنى ${s.policy.minUnits}</span></div><div class="cardBody">
        <h4 class="ar lvl">المستوى 2: اختر قالباً جاهزاً</h4><div class="tplCards">${tplCards}</div>
        <h4 class="ar lvl">المستوى 1: المعاملات</h4>
        <div class="row gap wrap"><label class="fl ar">أيام التغطية<input class="input qty ${X.hasErr('pol', 'coverDays') ? 'bad' : ''}" data-bind="policy|coverDays" data-rr value="${esc(pol.coverDays)}" inputmode="numeric" ${pol.template === 'idle' ? 'disabled' : ''}></label>
          <label class="fl ar">فترة متوسط البيع<select class="input" data-bind="policy|periodDays" data-rr id="rulePeriod">${PFT.PERIODS.map(v => `<option value="${v}" ${String(v) === String(pol.periodDays) ? 'selected' : ''}>${PERIOD_LABEL[v]}</option>`).join('')}</select></label>
          <label class="fl ar">الحد الأدنى في الصيدلية<input class="input qty ${X.hasErr('pol', 'minUnits') ? 'bad' : ''}" data-bind="policy|minUnits" data-rr value="${esc(pol.minUnits)}" inputmode="numeric"></label><label class="fl ar" title="الطلب الذي لم يُرد عليه يحجز الكمية بأولوية الأسبق، ثم ينتهي الحجز تلقائياً">مدة حجز الطلب (ساعة)<input class="input qty ${X.hasErr('pol', 'reservationHours') ? 'bad' : ''}" data-bind="policy|resH" data-rr value="${esc(pol.resH)}" inputmode="numeric" id="ruleResH"></label><span class="grow"></span>
          ${btn('Save Policy', 'modal', { cls: 'primary', data: { key: 'policy' }, disabled: !changed, id: 'savePolicy', html: `${I('check')}<span class="btnAr">حفظ المعادلة</span>` })}</div>${fe('pol', 'coverDays')}${fe('pol', 'minUnits')}${fe('pol', 'periodDays')}${fe('pol', 'reservationHours')}${fe('pol', 'template')}
        ${ok ? '' : `<div class="fieldErr">${K.ar('أيام التغطية بين 0 و180، والحد الأدنى للوحدات بين 0 و500، ومدة الحجز بين 1 و168 ساعة.')}</div>`}
        <details class="catBox" ${Object.keys(d.categoryCover).length ? 'open' : ''}><summary class="ar">اختياري: أيام تغطية مختلفة لكل فئة (اتركها فارغة لاستخدام القيمة العامة)</summary><div class="row gap wrap mt8">${cats}</div></details>
        <div class="formula ar" dir="rtl">${formulaOf(d.template, d.periodDays || 60).map(f => `<code>${esc(f)}</code>`).join('')}</div>
        ${Number(pol.periodDays) !== s.salesData.period.days || pol.template === 'consumption' ? `<div class="hint ar">${K.ar('مبيعات 3 و6 أشهر والاستهلاك قيم محاكاة مشتقة من بيانات الشهرين المرفوعة، لتوضيح الفكرة فقط.')}</div>` : ''}
        <div class="row gap wrap mt12 ruleFilter"><label class="fl ar">الصيدلية<select class="input" data-bind="ruleP" data-rr id="ruleP">${PFT.regionPharmacies(s, me().regionId).map(x => `<option value="${x.id}" ${x.id === pid ? 'selected' : ''}>صيدلية ${x.code}</option>`).join('')}</select></label>
          <label class="fl ar grow">بحث<input class="input" data-bind="ruleQ" data-act-input="debounce" value="${esc(ui.ruleQ || '')}" placeholder="كود الصنف أو اسمه أو الفئة"></label></div>
        <h4 class="ar lvl">تفصيل الحساب لكل صنف في صيدلية ${esc(p.code)} (قبل ← بعد التعديل)</h4>
        <table class="tbl compact mt8 ruleTbl"><thead><tr><th>Item</th><th>Category</th><th class="num">Stock</th><th class="num">Usage</th><th class="num">Daily Avg</th><th class="num">Coverage</th><th class="num">Kept</th><th class="num">Committed</th><th class="num">Available</th><th>Override</th></tr></thead><tbody>
          ${rows.map(({ pr, cur, next }) => { const ch = cur.suggested !== next.suggested, key = pid + '|' + pr.code, o = (s.policy.overrides || {})[key];
            return `<tr class="${o ? 'ovRow' : ''}"><td><bdi dir="ltr" class="mono">${pr.code}</bdi> ${esc(pr.name)}</td><td class="ar" dir="rtl">${esc(pr.category || '—')}</td><td class="num">${cur.stock}</td><td class="num">${next.usage == null ? '<span class="warnTxt">لا توجد</span>' : next.usage}</td><td class="num">${next.avgDaily == null ? '—' : next.avgDaily.toFixed(2)}</td><td class="num">${d.template === 'idle' ? '—' : next.cover + ' يوم'}</td><td class="num">${n(next.retained)}</td><td class="num">${cur.committed}</td>
              <td class="num">${n(cur.suggested)} → <b class="${ch ? (next.suggested > cur.suggested ? 'posTxt' : 'negTxt') : ''}">${n(next.suggested)}</b>${o ? `<small class="block ovTag ar">تعديل يدوي (المحسوب ${n(next.computed)})</small>` : ''}</td>
              <td><div class="ovCell"><input class="input qty sm" data-bind="rule|${pr.code}" value="${esc(ov[pr.code] != null ? ov[pr.code] : (o ? o.qty : ''))}" placeholder="—" inputmode="numeric" aria-label="Override ${esc(pr.name)}" id="ov-${pr.code}">${btn('', 'ruleOv', { cls: 'xs ghost', data: { code: pr.code }, html: '<span class="btnAr">حفظ</span>', id: 'ovSave-' + pr.code })}${o ? btn('', 'ruleOvClear', { cls: 'xs ghost', data: { code: pr.code }, html: '<span class="btnAr">إزالة</span>' }) : ''}</div></td></tr>`; }).join('')}</tbody></table>${fe('ov', 'override')}
        ${K.ar('«تعديل يدوي»: يحدد المشرف الكمية المتاحة لصنف في صيدلية بعينها (مثلاً كمية محجوزة لعميل). يُسجَّل في السجل ويُلغى بزر «إزالة».', 'hint block')}
        ${s.policyHistory.length ? `<div class="sec"><h4>${I('history')}Policy History</h4>${s.policyHistory.slice().reverse().map(h => `<div class="hint ar" dir="rtl">${K.fmtDT(h.at)} · ${esc(h.by)} · ${esc((PFT.TEMPLATES[h.from.template] || PFT.TEMPLATES.sales).label)} ${h.from.coverDays} يوم / حد أدنى ${h.from.minUnits} ← <b>${esc((PFT.TEMPLATES[h.to.template] || PFT.TEMPLATES.sales).label)} ${h.to.coverDays} يوم / حد أدنى ${h.to.minUnits}${h.to.periodDays ? ` / فترة ${h.to.periodDays} يوم` : ''}</b></div>`).join('')}</div>` : ''}</div></div>`;
  };
  A.ruleTpl = (el) => { ruleDraft(S()); ui.policy.template = el.dataset.key; };
  A.ruleOv = (el) => { const c = el.dataset.code, v = (ui.rule || {})[c]; if (act('setOverride', { pharmacyId: ui.ruleP || 'P002', code: c, qty: v == null ? '' : v }, (r) => r ? ['تم حفظ التعديل اليدوي', `${PFT.itemName(S(), c)}: المتاح ${r.qty}`, 'blue'] : ['تمت إزالة التعديل اليدوي', '', 'blue'], 'ov')) delete (ui.rule || {})[c]; };
  A.ruleOvClear = (el) => { const c = el.dataset.code; if (act('setOverride', { pharmacyId: ui.ruleP || 'P002', code: c, qty: '' }, ['تمت إزالة التعديل اليدوي', PFT.itemName(S(), c), 'blue'], 'ov') && ui.rule) delete ui.rule[c]; };
  A.dataUpd = (el) => {
    const res = act('runDataUpdate', { method: el.dataset.m, simulateFailure: !!ui.forms.simFail });
    if (res) { if (res.status === 'Success') toast('تم تحديث البيانات (محاكاة)', `${res.method} — تم إعادة حساب الكميات المقترحة.`); else toast('فشل تحديث البيانات', res.note, 'red'); }
  };
  A.ageStock = () => act('ageStock', { days: 5 }, ['أصبحت لقطة Stock قديمة (عرض تجريبي)', 'ستظهر للصيدليات رسالة تنبيه بالبيانات القديمة.', 'amber']);
  A.savePolicy = () => {
    const pol = ui.policy;
    if (act('setPolicy', { template: pol.template, coverDays: pol.coverDays, periodDays: pol.periodDays, minUnits: pol.minUnits, reservationHours: pol.resH, categoryCover: pol.cat || {} }, ['تم حفظ سياسة التحويل', 'تمت إعادة حساب الكميات المقترحة ومراجعة السلال الحالية.'], 'pol')) { ui.policy = null; ui.modal = null; }
    else ui.modal = null;
  };
})(window);
