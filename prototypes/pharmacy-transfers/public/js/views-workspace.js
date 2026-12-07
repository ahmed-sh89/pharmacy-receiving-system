/* PROTOTYPE V2 — request workspace drawer: combined approval + transfer, extra TOs, closure,
 * driver pickup, per-TO receiving and discrepancies, supervisor "إجراء إداري" and supplier replies. */
(function (root) {
  'use strict';
  const PFT = root.PFT, K = PFT.ui, esc = K.esc, I = K.icon, X = PFT.app;
  const { S, ui, me, myPid, fresh, act, fe, btn, trashBtn, A } = X;
  const reasonOpts = (sel, withDefer) => `<option value="">اختر السبب…</option>${withDefer ? `<option value="DEFER" ${sel === 'DEFER' ? 'selected' : ''}>${esc(PFT.DEFER.label)}</option>` : ''}${PFT.REASONS.map(r => `<option value="${r.id}" ${r.id === sel ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}`;
  const toField = (bind, val, hintId, scope) => `<label class="fld toFld"><span>TO Number</span><input class="input mono ${X.hasErr(scope, 'to') ? 'bad' : ''}" data-bind="${bind}" data-act-input="toLive" data-hint="${hintId}" value="${esc(val || '')}" placeholder="TO-000562491" autocomplete="off" spellcheck="false" dir="ltr">
    <small class="hint" id="${hintId}">${K.ar('أدخل رقم TO كما هو في نظام ERP، مثل TO-000562491')}</small>${fe(scope, 'to')}</label>`;

  X.drawer = function () {
    const s = S();
    const req = s.requests.find(x => x.id === ui.drawer);
    if (!req) return '';
    const row = PFT.requestRow(s, req), t = row.totals, a = me();
    const isSupplier = a.pharmacyId === req.toId, isReq = a.pharmacyId === req.fromId, sup = a.role === 'supervisor';
    const metric = (l, v, tone) => `<div class="m t-${tone}" title="${l}"><span${K.arOf(l) ? ' class="ar"' : ''}>${K.arOf(l) || l}</span><b>${v}</b></div>`;
    const decided = !!req.respondedAt;
    const parts = [];
    if (req.cancelled) parts.push(`<div class="note gray">${I('x')}${K.ar(`ألغت الصيدلية الطالبة هذا الطلب في ${K.fmtDT(req.cancelled.at)}: ${PFT.reasonLabel(PFT.CANCEL_REASONS, req.cancelled.reason)}${req.cancelled.note ? ' — ' + req.cancelled.note : ''}`)}</div>`);
    if (req.origin === 'bulk') parts.push(`<div class="note purple">${I('layers')}${K.ar(`تحويل بتوجيه من المشرف ضمن الدفعة ${req.bulkId}. لا يمكن للصيدلية الطالبة إلغاؤه.`)}</div>`);
    if (isSupplier && !decided && !req.cancelled) parts.push(decisionWorkspace(req));
    else parts.push(`<div class="sec"><h4>${I('box')}Items</h4>${X.lineDetail(row)}</div>`);
    if (isSupplier && decided && !req.cancelled) parts.push(supplierFollowUp(req, row));
    if ((req.admin || []).some(x => sup || x.type !== 'AUDIT') || sup) parts.push(adminSection(req, row, { isSupplier, sup }));
    if (t.shipments.length) parts.push(shipmentsSection(req, { isSupplier, isReq }));
    if (isReq && !decided && !req.cancelled && req.origin !== 'bulk') parts.push(cancelBox(req));
    parts.push(timeline(req, sup));
    const pending = !decided && !req.cancelled;
    return `<div class="scrim${fresh('scrim')}" data-act="closeDrawer"></div><aside class="drawer${fresh('drawer-' + req.id)}" role="dialog" aria-label="Request ${req.id}">
      <div class="drawerHead"><div class="row gap"><h2 class="mono"><bdi dir="ltr">${req.id}</bdi></h2>${K.copyBtn(req.id)}${K.chip(row.status)}${row.partial ? K.chip('Partial', 'amber') : ''}${K.bulkTag(req)}${K.adminChip(row.admin)}<span class="grow"></span><button type="button" class="iconBtn" data-act="closeDrawer" aria-label="Close">${I('x')}</button></div>
        <div class="route"><span class="faint">From</span>${K.pharm(row.to, true)}${I('arrow', 'routeArrow')}<span class="faint">To</span>${K.pharm(row.from, true)}<span class="grow"></span><span class="faint">Requested ${K.fmtDT(req.createdAt)}</span></div>${K.journey(row, true)}</div>
      <div class="drawerBody">
        <div class="metrics">${metric('Requested', t.requested, 'navy')}${metric('Approved', decided ? t.approved : '—', 'green')}${metric('Transferred', t.shipped, 'purple')}${metric('Received', t.received, 'teal')}${metric('Rejected', decided ? t.rejected : '—', 'red')}${metric('Remaining', pending ? '—' : t.remaining, 'amber')}</div>
        ${row.supplier === 'Completed' && row.receiving !== 'Received' ? `<div class="note blue">${I('info')}${K.ar('أكملت الصيدلية المحوِّلة مهمتها بتسجيل رقم TO. الاستلام الفعلي يُتابع بشكل منفصل.')}</div>` : ''}
        ${parts.join('')}</div></aside>`;
  };

  /* ---------- combined approval + transfer workspace (first decision) ---------- */
  function decisionWorkspace(req) {
    const s = S(), scope = 'dec:' + req.id;
    const d = ui.dec[req.id] = ui.dec[req.id] || { lines: {}, to: '' };
    let total = 0, approvedAny = false;
    const rows = req.lines.map(l => {
      const x = d.lines[l.id] = d.lines[l.id] || { t: String(l.requested), diff: '', note: '' };
      const tq = PFT.toQty(x.t);
      const diff = Number.isInteger(tq) ? tq - l.requested : null;
      if (Number.isInteger(tq) && tq > 0) total += tq;
      if ((Number.isInteger(tq) && tq > 0) || x.diff === 'DEFER') approvedAny = true;
      const c = PFT.policyCalc(s, req.toId, l.code, { exceptRequestId: req.id });
      const err = X.hasErr(scope, l.id) || X.hasErr(scope, l.code);
      return `<tr class="${err ? 'badRow' : ''}"><td class="mono"><bdi dir="ltr">${l.code}</bdi></td><td>${esc(PFT.itemName(s, l.code))}${l.overReason ? `<small class="block reasonTxt">${K.ar('سبب تجاوز المقترح: ' + l.overReason)}</small>` : ''}</td>
        <td class="num" title="Available after other commitments: ${c ? c.effective : 0}">${c ? c.stock : '—'}</td><td class="num">${l.requested}</td>
        <td class="num"><input class="input qty ${err ? 'bad' : ''}" data-bind="dec|${req.id}|lines|${l.id}|t" data-act-input="decQty" data-req="${l.requested}" data-cell="df-${l.id}" data-rr value="${esc(x.t)}" inputmode="numeric" aria-label="Transfer quantity ${esc(PFT.itemName(s, l.code))}"></td>
        <td class="num"><span id="df-${l.id}" class="diff ${diff === 0 ? 'zero' : diff < 0 ? 'neg' : ''}">${diff == null ? '—' : diff > 0 ? '+' + diff : diff}</span></td>
        <td>${diff != null && diff < 0 ? `<div class="reasonPick"><select class="input sm ar" dir="rtl" data-bind="dec|${req.id}|lines|${l.id}|diff" data-rr aria-label="Reason">${reasonOpts(x.diff, true)}</select>
          <input class="input sm ar" dir="rtl" data-bind="dec|${req.id}|lines|${l.id}|note" value="${esc(x.note)}" placeholder="${x.diff === 'OTHER' ? 'اكتب السبب (مطلوب)' : 'ملاحظة إضافية (اختياري)'}"></div>` : '<span class="faint">—</span>'}</td></tr>
        ${err ? `<tr class="errRow"><td colspan="7">${fe(scope, l.id)}${fe(scope, l.code)}</td></tr>` : ''}`;
    }).join('');
    const rej = ui.forms['rejectAll-' + req.id];
    return `<div class="workspace" data-anchor="decide"><div class="wsHead"><h3>${I('checks')}Approve &amp; Transfer</h3><span class="grow"></span>${btn('Approve All', 'approveAll', { cls: 'sm approveGhost', icon: 'check', data: { id: req.id } })}${btn('Reject All', 'formOpen', { cls: 'sm danger', icon: 'x', data: { key: 'rejectAll-' + req.id } })}</div>
      ${rej ? `<div class="inlineForm danger">${K.ar('رفض الطلب بالكامل. لا يحتاج الرفض الكامل إلى رقم TO.', 'b')}<div class="row gap"><select class="input sm ar" dir="rtl" data-bind="forms|rejectAll-${req.id}|reason" data-rr>${reasonOpts(rej.reason)}</select><input class="input sm ar grow" dir="rtl" data-bind="forms|rejectAll-${req.id}|note" value="${esc(rej.note || '')}" placeholder="${rej.reason === 'OTHER' ? 'اكتب السبب (مطلوب)' : 'ملاحظة (اختياري)'}">${btn('Reject Request', 'rejectAll', { cls: 'sm dangerFill', data: { id: req.id } })}${btn('Cancel', 'formClose', { cls: 'sm ghost', data: { key: 'rejectAll-' + req.id } })}</div>${fe('rej:' + req.id, 'rejectAll')}</div>` : ''}
      <table class="tbl ws"><thead><tr><th>Item Code</th><th>Item Name</th><th class="num">Stock</th><th class="num">Requested</th><th class="num">Transfer Qty</th><th class="num">Difference</th><th>Reason</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="wsFoot"><div class="grow"><b>${total}</b> <span class="faint">of ${PFT.sum(req.lines, l => l.requested)} units in this transfer</span>${total === 0 ? `<div class="hint">${K.ar(approvedAny ? 'لا توجد كمية في هذا التحويل الآن. سيتم حفظ القرار وتسجيل رقم TO لاحقاً للكمية المؤجلة.' : 'كمية التحويل صفر. لا يلزم رقم TO عند الرفض الكامل.')}</div>` : ''}</div>
        ${total > 0 ? toField(`dec|${req.id}|to`, d.to, 'toh-' + req.id, scope) : ''}
        ${btn(total > 0 ? 'Confirm Transfer' : 'Confirm Decision', 'confirmTransfer', { cls: 'transfer', icon: total > 0 ? 'truck' : 'check', data: { id: req.id }, id: 'confirm-' + req.id })}</div>${fe(scope)}</div>`;
  }
  A.approveAll = (el) => { const r = PFT.findRequest(S(), el.dataset.id); const d = ui.dec[r.id] = ui.dec[r.id] || { lines: {}, to: '' }; r.lines.forEach(l => { d.lines[l.id] = { t: String(l.requested), diff: '', note: '' }; }); };
  A.confirmTransfer = (el) => {
    if (ui.busy) return false;
    const r = PFT.findRequest(S(), el.dataset.id), d = ui.dec[r.id] || { lines: {}, to: '' };
    const lines = r.lines.map(l => { const x = d.lines[l.id] || {}; return { lineId: l.id, transferQty: x.t == null ? l.requested : x.t, diff: x.diff, note: x.note }; });
    ui.busy = true;
    try {
      const res = act('confirmTransfer', { requestId: r.id, lines, to: d.to }, (x) => [{ REJECTED: 'تم رفض الطلب', TRANSFERRED: 'تم تأكيد التحويل', PARTIAL: 'تم تحويل جزء من الطلب', APPROVED_LATER: 'تم حفظ القرار' }[x.kind], `${r.id}${x.shipment ? ' — ' + x.shipment.to : ''} — تم إشعار صيدلية ${PFT.pharmacy(S(), r.fromId).code}.`, x.kind === 'REJECTED' ? 'red' : 'purple'], 'dec:' + r.id);
      if (res) delete ui.dec[r.id];
    } finally { ui.busy = false; }
  };
  A.rejectAll = (el) => {
    const id = el.dataset.id, f = ui.forms['rejectAll-' + id] || {};
    if (act('rejectAll', { requestId: id, reason: f.reason, note: f.note }, ['تم رفض الطلب بالكامل', `${id} — تم إشعار الصيدلية الطالبة.`, 'red'], 'rej:' + id)) { delete ui.forms['rejectAll-' + id]; delete ui.dec[id]; }
  };

  /* ---------- supplier follow-up: extra TOs for deferred / instructed quantities, closure ---------- */
  function supplierFollowUp(req, row) {
    const s = S(), t = row.totals, scope = 'more:' + req.id;
    if (!t.remaining) return '';
    const m = ui.more[req.id] = ui.more[req.id] || { q: {}, to: '' };
    const lines = req.lines.map(l => ({ l, mm: PFT.lineMetrics(s, req, l) })).filter(x => x.mm.remaining > 0);
    const cl = ui.forms['close-' + req.id];
    return `<div class="workspace amberWs" data-anchor="more"><div class="wsHead"><h3>${I('truck')}Transfer Remaining Quantity</h3><span class="chip c-amber">${t.remaining} units remaining</span><span class="grow"></span>${btn('Close Remaining…', 'formOpen', { cls: 'sm danger', icon: 'x', data: { key: 'close-' + req.id } })}</div>
      ${K.ar('يمكن تسجيل أكثر من رقم TO لنفس الطلب (تحويل على دفعات). لا يمكن تجاوز الكمية المعتمدة المتبقية.', 'hint block')}
      <table class="tbl ws"><thead><tr><th>Item Code</th><th>Item Name</th><th class="num">Approved</th><th class="num">Transferred</th><th class="num">Remaining</th><th class="num">Transfer Now</th></tr></thead><tbody>
      ${lines.map(({ l, mm }) => { const v = m.q[l.id] != null ? m.q[l.id] : String(mm.remaining); m.q[l.id] = v; return `<tr><td class="mono"><bdi dir="ltr">${l.code}</bdi></td><td>${esc(PFT.itemName(s, l.code))}${mm.instructed ? ' <span class="chip c-purple soft">Supervisor instruction</span>' : ''}</td><td class="num">${mm.approved}</td><td class="num">${mm.shipped}</td><td class="num"><b>${mm.remaining}</b></td>
        <td class="num"><input class="input qty ${X.hasErr(scope, l.id) ? 'bad' : ''}" data-bind="more|${req.id}|q|${l.id}" value="${esc(v)}" inputmode="numeric" aria-label="Transfer now ${esc(PFT.itemName(s, l.code))}"></td></tr>${X.hasErr(scope, l.id) ? `<tr class="errRow"><td colspan="6">${fe(scope, l.id)}</td></tr>` : ''}`; }).join('')}</tbody></table>
      <div class="wsFoot"><span class="grow"></span>${toField(`more|${req.id}|to`, m.to, 'tom-' + req.id, scope)}${btn('Register TO', 'transferRemaining', { cls: 'transfer', icon: 'truck', data: { id: req.id } })}</div>${fe(scope)}
      ${cl ? `<div class="inlineForm danger">${K.ar('إغلاق الكمية المتبقية يعني أنها لن تُحوَّل. يُسجَّل السبب في السجل.', 'b')}<div class="row gap"><select class="input sm ar" dir="rtl" data-bind="forms|close-${req.id}|reason" data-rr>${reasonOpts(cl.reason)}</select><input class="input sm ar grow" dir="rtl" data-bind="forms|close-${req.id}|note" value="${esc(cl.note || '')}" placeholder="${cl.reason === 'OTHER' ? 'اكتب السبب (مطلوب)' : 'ملاحظة (اختياري)'}">${btn('Close Remaining', 'closeRemaining', { cls: 'sm dangerFill', data: { id: req.id } })}${btn('Cancel', 'formClose', { cls: 'sm ghost', data: { key: 'close-' + req.id } })}</div>${fe('close:' + req.id, 'close')}</div>` : ''}</div>`;
  }
  A.transferRemaining = (el) => {
    if (ui.busy) return false;
    const id = el.dataset.id, m = ui.more[id] || { q: {}, to: '' };
    ui.busy = true;
    try {
      const res = act('transferRemaining', { requestId: id, to: m.to, lines: Object.keys(m.q).map(k => ({ lineId: k, qty: m.q[k] })) }, (sh) => ['تم تسجيل التحويل', `${sh.to} — ${PFT.sum(sh.lines, l => l.qty)} وحدة.`, 'purple'], 'more:' + id);
      if (res) delete ui.more[id];
    } finally { ui.busy = false; }
  };
  A.closeRemaining = (el) => { const id = el.dataset.id, f = ui.forms['close-' + id] || {}; if (act('closeRemaining', { requestId: id, reason: f.reason, note: f.note }, ['تم إغلاق الكمية المتبقية', id, 'amber'], 'close:' + id)) delete ui.forms['close-' + id]; };

  /* ---------- TO shipments: driver tracking + receiving workspace ---------- */
  function shipmentsSection(req, who) {
    const s = S();
    const list = s.shipments.filter(x => x.requestId === req.id);
    return `<div class="sec" data-anchor="receive"><h4>${I('truck')}Transfers (TO) · ${list.length}</h4>${list.map(sh => {
      const st = PFT.shipmentStatus(sh), out = PFT.shipmentOutstanding(sh), canReceive = who.isReq && out > 0 && !sh.resolution;
      const scope = 'rec:' + sh.id, r = ui.rec[sh.id] = ui.rec[sh.id] || {};
      const lines = sh.lines.map(l => {
        const o = PFT.shipmentLine(sh, l.lineId);
        const v = r[l.lineId] != null ? r[l.lineId] : String(o.outstanding);
        const q = PFT.toQty(v);
        const diff = canReceive ? (Number.isInteger(q) ? o.received + q - o.shipped : null) : o.received - o.shipped;
        return `<tr><td class="mono"><bdi dir="ltr">${l.code}</bdi></td><td>${esc(PFT.itemName(s, l.code))}</td><td class="num">${o.shipped}</td>
          <td class="num">${canReceive ? `${o.received ? `<small class="faint">${o.received} + </small>` : ''}<input class="input qty ${X.hasErr(scope, l.lineId) ? 'bad' : ''}" data-bind="rec|${sh.id}|${l.lineId}" data-rr value="${esc(v)}" inputmode="numeric" aria-label="Received ${esc(PFT.itemName(s, l.code))}">` : o.received}</td>
          <td class="num"><span class="diff ${diff === 0 ? 'zero' : diff < 0 ? 'neg' : ''}">${diff == null ? '—' : diff}</span>${o.resolved ? `<small class="block faint">${o.resolved} documented</small>` : ''}</td></tr>${X.hasErr(scope, l.lineId) ? `<tr class="errRow"><td colspan="5">${fe(scope, l.lineId)}</td></tr>` : ''}`;
      }).join('');
      const disc = who.isReq && sh.receipts.length && out > 0 && !sh.resolution;
      const df = ui.forms['disc-' + sh.id] || {};
      return `<div class="shipCard${fresh('sh-' + sh.id)}"><div class="shipHead">${K.toRef(sh.to)}${K.chip(st)}${K.chip(PFT.driverStatus(sh))}<span class="grow"></span><span class="faint">${K.fmtShort(sh.at)} · ${esc(sh.operator)}</span>
        ${who.isSupplier && !sh.pickup && !sh.receipts.length ? btn('Mark as Picked Up', 'pickup', { cls: 'sm transferGhost', icon: 'truck', data: { id: sh.id } }) : ''}</div>
        ${sh.pickup ? `<div class="hint">${I('truck')} Picked up ${K.fmtShort(sh.pickup.at)} · ${esc(sh.pickup.operator)}</div>` : ''}
        <table class="tbl ws"><thead><tr><th>Item Code</th><th>Item Name</th><th class="num">Transferred</th><th class="num">Received</th><th class="num">Difference</th></tr></thead><tbody>${lines}</tbody></table>
        ${canReceive ? `<div class="wsFoot"><span class="grow">${K.ar('أدخل الكمية المستلمة فعلياً. يمكن تأكيد استلام جزئي وتوثيق الفرق لاحقاً.', 'hint')}</span>${btn('Confirm Received', 'receive', { cls: 'ghost', icon: 'check', data: { id: sh.id } })}${btn('Receive All Items', 'receiveAll', { cls: 'receive', icon: 'checks', data: { id: sh.id }, id: 'recvAll-' + sh.id })}</div>${fe(scope)}` : ''}
        ${disc ? `<div class="inlineForm warn">${K.ar(`يوجد فرق ${out} وحدة لم تُستلم. وثّق سبب الفرق لإغلاق التحويل، أو انتظر استلام الباقي.`, 'b')}<div class="row gap"><select class="input sm ar" dir="rtl" data-bind="forms|disc-${sh.id}|reason" data-rr><option value="">اختر السبب…</option>${PFT.DISCREPANCY_REASONS.map(x => `<option value="${x.id}" ${df.reason === x.id ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select><input class="input sm ar grow" dir="rtl" data-bind="forms|disc-${sh.id}|note" value="${esc(df.note || '')}" placeholder="${df.reason === 'OTHER' ? 'اكتب السبب (مطلوب)' : 'ملاحظة (اختياري)'}">${btn('Document Difference', 'resolveDisc', { cls: 'sm warnFill', data: { id: sh.id } })}</div>${fe('disc:' + sh.id, 'disc')}</div>` : ''}
        ${sh.resolution ? `<div class="note gray">${I('flag')}${K.ar(`تم توثيق الفرق: ${PFT.reasonLabel(PFT.DISCREPANCY_REASONS, sh.resolution.reason)}${sh.resolution.note ? ' — ' + sh.resolution.note : ''}`)}</div>` : ''}</div>`;
    }).join('')}</div>`;
  }
  A.pickup = (el) => act('markPickedUp', { shipmentId: el.dataset.id }, ['تم تسجيل استلام السائق', 'تم إشعار الصيدلية الطالبة.', 'purple']);
  const doReceive = (id, all) => {
    if (ui.busy) return false;
    const sh = PFT.findShipment(S(), id), r = ui.rec[id] || {};
    const lines = sh.lines.map(l => ({ lineId: l.lineId, qty: all || r[l.lineId] == null ? PFT.shipmentLine(sh, l.lineId).outstanding : r[l.lineId] }));
    ui.busy = true;
    try {
      if (act('receiveTransfer', { shipmentId: id, lines }, () => [PFT.shipmentOutstanding(PFT.findShipment(S(), id)) ? 'تم تأكيد استلام جزئي' : 'تم تأكيد الاستلام', sh.to, 'teal'], 'rec:' + id)) delete ui.rec[id];
    } finally { ui.busy = false; }
  };
  A.receive = (el) => doReceive(el.dataset.id, false);
  A.receiveAll = (el) => doReceive(el.dataset.id, true);
  A.resolveDisc = (el) => { const f = ui.forms['disc-' + el.dataset.id] || {}; if (act('resolveDiscrepancy', { shipmentId: el.dataset.id, reason: f.reason, note: f.note }, ['تم توثيق الفرق', '', 'amber'], 'disc:' + el.dataset.id)) delete ui.forms['disc-' + el.dataset.id]; };

  function cancelBox(req) {
    const f = ui.forms['cancel-' + req.id];
    if (!f) return `<div class="row">${btn('Cancel Request…', 'formOpen', { cls: 'sm danger', icon: 'x', data: { key: 'cancel-' + req.id } })}</div>`;
    return `<div class="inlineForm danger">${K.ar('إلغاء الطلب قبل رد الصيدلية المحوِّلة.', 'b')}<div class="row gap"><select class="input sm ar" dir="rtl" data-bind="forms|cancel-${req.id}|reason" data-rr><option value="">اختر السبب…</option>${PFT.CANCEL_REASONS.map(x => `<option value="${x.id}" ${f.reason === x.id ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select><input class="input sm ar grow" dir="rtl" data-bind="forms|cancel-${req.id}|note" value="${esc(f.note || '')}" placeholder="ملاحظة">${btn('Cancel Request', 'cancelReq', { cls: 'sm dangerFill', data: { id: req.id } })}${btn('Keep', 'formClose', { cls: 'sm ghost', data: { key: 'cancel-' + req.id } })}</div>${fe('cancel:' + req.id, 'cancel')}</div>`;
  }
  A.cancelReq = (el) => { const f = ui.forms['cancel-' + el.dataset.id] || {}; if (act('cancelRequest', { requestId: el.dataset.id, reason: f.reason, note: f.note }, ['تم إلغاء الطلب', el.dataset.id, 'red'], 'cancel:' + el.dataset.id)) delete ui.forms['cancel-' + el.dataset.id]; };

  /* ---------- administrative actions ---------- */
  function eligible(req, type) {
    const s = S();
    if (type === 'NOTE' || type === 'AUDIT') return null;
    if (!req.respondedAt || req.cancelled) return 'متاح بعد رد الصيدلية المحوِّلة.';
    if (req.admin.some(a => a.type === type && PFT.adminState(s, req, a) !== 'done')) return 'يوجد إجراء مماثل مفتوح.';
    if ((type === 'REVIEW' || type === 'INSTRUCT') && !req.lines.some(l => PFT.instructGap(s, req, l) > 0)) return 'لا توجد أصناف مرفوضة أو مخفضة.';
    return null;
  }
  function adminSection(req, row, who) {
    const s = S();
    const list = (req.admin || []).filter(a => who.sup || a.type !== 'AUDIT');
    const f = ui.admin[req.id];
    let tools = '';
    if (who.sup) {
      tools = `<div class="relative inline"><button type="button" class="btn adminBtn" data-act="menu" data-key="admin-${req.id}" id="adminBtn">${I('gavel')}<span class="ar" dir="rtl">إجراء إداري</span>${I('down')}</button>
        ${ui.menu === 'admin-' + req.id ? `<div class="menu adminMenu${fresh('am-' + req.id)}" role="menu" dir="rtl">${Object.keys(PFT.ADMIN_TYPES).map(k => { const why = eligible(req, k); const d = PFT.ADMIN_TYPES[k]; return `<button type="button" class="menuItem ${why ? 'disabled' : ''}" ${why ? 'disabled' : ''} data-act="adminPick" data-id="${req.id}" data-type="${k}" role="menuitem"><b>${esc(d.label)}</b><small>${esc(why || d.desc)}</small></button>`; }).join('')}</div>` : ''}</div>`;
      if (f) tools += adminForm(req, f);
    }
    const items = list.map(a => {
      const st = PFT.adminState(s, req, a), d = PFT.ADMIN_TYPES[a.type];
      const lines = a.lines.length ? `<div class="hint">${a.lines.map(x => { const l = req.lines.find(y => y.id === x.lineId); return `<bdi dir="ltr">${esc(PFT.itemName(s, l.code))}</bdi>: ${x.qty}`; }).join(' · ')}</div>` : '';
      const answerForm = who.isSupplier && st !== 'done' ? supplierAnswer(req, a) : '';
      return `<div class="adminItem t-${a.type === 'AUDIT' ? 'gray' : st === 'done' ? 'green' : 'amber'}"><div class="row gap">${K.ar(d.label, 'b')}${K.adminChip(st)}${a.type === 'AUDIT' ? '<span class="chip c-gray soft">Internal</span>' : ''}<span class="grow"></span><span class="faint">${K.fmtShort(a.at)}</span></div>
        <div>${K.ar(a.text)}</div>${lines}${a.overReason ? `<div class="hint">${K.ar('سبب تجاوز الكمية المقترحة: ' + a.overReason)}</div>` : ''}${a.answer ? `<div class="answer">${I('msg')}${K.ar(a.answer.text)}<span class="faint"> · ${K.fmtShort(a.answer.at)}</span></div>` : ''}${answerForm}</div>`;
    }).join('');
    if (!who.sup && !items) return '';
    return `<div class="sec" data-anchor="admin"><h4>${I('gavel')}Administrative Actions${list.length ? ' · ' + list.length : ''}<span class="grow"></span>${tools ? '' : ''}</h4>${who.sup ? `<div class="adminTools">${tools}${K.ar('لا يمكن للمشرف تسجيل رقم TO أو تأكيد التحويل أو حذف السجل.', 'hint')}</div>` : ''}${items || (who.sup ? '' : '')}</div>`;
  }

  function adminForm(req, f) {
    const s = S(), scope = 'adm:' + req.id, d = PFT.ADMIN_TYPES[f.type];
    let extra = '';
    if (f.type === 'INSTRUCT') {
      const lines = req.lines.filter(l => PFT.instructGap(s, req, l) > 0);
      extra = `<table class="tbl ws"><thead><tr><th>Item</th><th class="num">Stock</th><th class="num">Sales</th><th class="num">Requested</th><th>Rejection Reason</th><th class="num">Suggested</th><th class="num">Instruct Qty</th></tr></thead><tbody>
        ${lines.map(l => { const c = PFT.policyCalc(s, req.toId, l.code, { exceptRequestId: req.id }) || {}; const gap = PFT.instructGap(s, req, l); f.q = f.q || {};
          return `<tr><td><bdi dir="ltr" class="mono">${l.code}</bdi> ${esc(PFT.itemName(s, l.code))}</td><td class="num">${c.stock == null ? '—' : c.stock}</td><td class="num">${c.sales == null ? '—' : c.sales}</td><td class="num">${l.requested}</td><td>${l.reason ? K.reasonText(l.reason, l.note) : (l.close ? K.reasonText(l.close.reason, l.close.note) : '—')}</td><td class="num">${c.suggested == null ? '—' : c.suggested}</td>
            <td class="num"><input class="input qty ${X.hasErr(scope, l.id) ? 'bad' : ''}" data-bind="admin|${req.id}|q|${l.id}" value="${esc(f.q[l.id] || '')}" placeholder="max ${gap}" inputmode="numeric"></td></tr>${X.hasErr(scope, l.id) ? `<tr class="errRow"><td colspan="7">${fe(scope, l.id)}</td></tr>` : ''}`; }).join('')}</tbody></table>
        <label class="fld">${K.ar('سبب تجاوز الكمية المقترحة (مطلوب عند التجاوز)')}<input class="input ar ${X.hasErr(scope, 'overReason') ? 'bad' : ''}" dir="rtl" data-bind="admin|${req.id}|over" value="${esc(f.over || '')}">${fe(scope, 'overReason')}</label>${fe(scope, 'lines')}`;
    }
    return `<div class="inlineForm adminForm${fresh('af-' + req.id + f.type)}"><div class="row gap">${K.ar(d.label, 'b')}<span class="grow"></span>${btn('', 'adminClose', { cls: 'iconOnly ghost sm', icon: 'x', data: { id: req.id }, title: 'Close' })}</div>${K.ar(d.desc, 'hint block')}
      ${extra}<textarea class="input ar ${X.hasErr(scope, 'text') ? 'bad' : ''}" dir="rtl" rows="2" data-bind="admin|${req.id}|text" placeholder="نص الإجراء (مطلوب)">${esc(f.text || '')}</textarea>${fe(scope, 'text')}${fe(scope)}
      <div class="row end gap">${btn('', 'adminClose', { cls: 'sm ghost', data: { id: req.id }, html: '<span class="ar" dir="rtl">إلغاء</span>' })}${btn('', 'adminSubmit', { cls: 'sm primary', data: { id: req.id }, html: `${I('send')}<span class="ar" dir="rtl">تنفيذ الإجراء</span>`, id: 'adminSubmit' })}</div></div>`;
  }
  A.adminPick = (el) => { ui.admin[el.dataset.id] = { type: el.dataset.type, text: '', q: {}, over: '' }; ui.menu = null; };
  A.adminClose = (el) => { delete ui.admin[el.dataset.id]; };
  A.adminSubmit = (el) => {
    const id = el.dataset.id, f = ui.admin[id];
    const lines = Object.keys(f.q || {}).map(k => ({ lineId: k, qty: f.q[k] }));
    if (act('adminAction', { requestId: id, type: f.type, text: f.text, lines, overReason: f.over }, (a) => ['تم تسجيل الإجراء الإداري', `${PFT.ADMIN_TYPES[a.type].label} — ${id}`, 'blue'], 'adm:' + id)) delete ui.admin[id];
  };

  function supplierAnswer(req, a) {
    const s = S(), key = req.id + '|' + a.id, scope = 'ans:' + a.id;
    const f = ui.forms['ans-' + a.id] = ui.forms['ans-' + a.id] || { text: '', q: {}, reason: '', note: '' };
    if (a.type === 'CLARIFY') return `<div class="inlineForm"><textarea class="input ar" dir="rtl" rows="2" data-bind="forms|ans-${a.id}|text" placeholder="اكتب التوضيح">${esc(f.text)}</textarea>${fe(scope, 'answer')}<div class="row end">${btn('', 'answerAdmin', { cls: 'sm primary', data: { id: req.id, admin: a.id, mode: 'text' }, html: `<span class="ar" dir="rtl">إرسال التوضيح</span>` })}</div></div>`;
    if (a.type === 'REVIEW') {
      const lines = req.lines.filter(l => PFT.instructGap(s, req, l) > 0);
      return `<div class="inlineForm"><table class="tbl ws"><thead><tr><th>Item</th><th class="num">Requested</th><th class="num">Approved</th><th class="num">Add Qty</th></tr></thead><tbody>${lines.map(l => { const m = PFT.lineMetrics(s, req, l); return `<tr><td><bdi dir="ltr" class="mono">${l.code}</bdi> ${esc(PFT.itemName(s, l.code))}</td><td class="num">${l.requested}</td><td class="num">${m.approved - m.closed}</td><td class="num"><input class="input qty" data-bind="forms|ans-${a.id}|q|${l.id}" value="${esc(f.q[l.id] || '')}" placeholder="max ${PFT.instructGap(s, req, l)}" inputmode="numeric"></td></tr>${X.hasErr(scope, l.id) ? `<tr class="errRow"><td colspan="4">${fe(scope, l.id)}</td></tr>` : ''}`; }).join('')}</tbody></table>
        <textarea class="input ar" dir="rtl" rows="2" data-bind="forms|ans-${a.id}|text" placeholder="الرد على المشرف">${esc(f.text)}</textarea>${fe(scope, 'answer')}${fe(scope)}
        <div class="row end gap">${btn('', 'answerAdmin', { cls: 'sm ghost', data: { id: req.id, admin: a.id, mode: 'keep' }, html: `<span class="ar" dir="rtl">الإبقاء على القرار</span>` })}${btn('', 'answerAdmin', { cls: 'sm approve', data: { id: req.id, admin: a.id, mode: 'revise' }, html: `${I('plus')}<span class="ar" dir="rtl">زيادة الكمية</span>` })}</div></div>`;
    }
    if (a.type === 'INSTRUCT') {
      return `<div class="inlineForm">${K.ar('لتنفيذ التوجيه سجّل رقم TO للكمية الموجهة في قسم "Transfer Remaining Quantity" أعلاه. أو سجّل سبب عدم التنفيذ:', 'hint block')}
        <div class="row gap"><select class="input sm ar" dir="rtl" data-bind="forms|ans-${a.id}|reason" data-rr>${reasonOpts(f.reason)}</select><input class="input sm ar grow" dir="rtl" data-bind="forms|ans-${a.id}|note" value="${esc(f.note)}" placeholder="${f.reason === 'OTHER' ? 'اكتب السبب (مطلوب)' : 'ملاحظة (اختياري)'}">${btn('', 'answerAdmin', { cls: 'sm danger', data: { id: req.id, admin: a.id, mode: 'decline' }, html: `<span class="ar" dir="rtl">تعذر التنفيذ</span>` })}</div>${fe(scope, 'close')}${fe(scope)}</div>`;
    }
    return '';
  }
  A.answerAdmin = (el) => {
    const id = el.dataset.id, aid = el.dataset.admin, mode = el.dataset.mode, f = ui.forms['ans-' + aid] || {};
    const input = { requestId: id, adminId: aid, text: f.text };
    if (mode === 'revise') input.revisions = Object.keys(f.q || {}).map(k => ({ lineId: k, qty: f.q[k] }));
    if (mode === 'decline') input.decline = { reason: f.reason, note: f.note };
    if (act('answerAdmin', input, ['تم إرسال الرد إلى المشرف', id, 'blue'], 'ans:' + aid)) delete ui.forms['ans-' + aid];
  };

  function timeline(req, sup) {
    const tl = PFT.timeline(S(), req.id, sup);
    const tone = { SUBMITTED: 'blue', BULK_CREATED: 'purple', DECIDED: 'green', TRANSFERRED: 'purple', PICKED_UP: 'purple', RECEIVED: 'teal', CANCELLED: 'gray', CLOSED_REMAINING: 'gray', DISCREPANCY: 'red' };
    return `<div class="sec"><h4>${I('history')}Timeline</h4><ul class="timeline">${tl.map(e => `<li class="t-${tone[e.type] || (e.type.startsWith('ADMIN') ? 'amber' : 'blue')}"><span class="dot"></span><div>${K.ar(e.detail)}</div><div class="when">${K.fmtDT(e.at)} · ${esc(e.actor)}${e.internal ? ' · <b>Internal</b>' : ''}</div></li>`).join('')}</ul></div>`;
  }
})(window);
