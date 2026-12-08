/* PROTOTYPE V2 — request workspace drawer: combined approval + transfer, extra TOs, closure,
 * driver pickup, per-TO receiving and discrepancies, supervisor "إجراء إداري" and supplier replies. */
(function (root) {
  'use strict';
  const PFT = root.PFT, K = PFT.ui, esc = K.esc, I = K.icon, X = PFT.app;
  const { S, ui, me, myPid, fresh, act, fe, btn, trashBtn, A } = X;
  const reasonOpts = (sel, withDefer) => `<option value="">اختر السبب…</option>${withDefer ? `<option value="DEFER" ${sel === 'DEFER' ? 'selected' : ''}>${esc(PFT.DEFER.label)}</option>` : ''}${PFT.REASONS.map(r => `<option value="${r.id}" ${r.id === sel ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}`;
  const toField = (bind, val, hintId, scope) => `<label class="fld toFld"><span class="ar">رقم TO</span><input class="input mono ${X.hasErr(scope, 'to') ? 'bad' : ''}" data-bind="${bind}" data-act-input="toLive" data-hint="${hintId}" value="${esc(val || '')}" placeholder="TO-000562491" autocomplete="off" spellcheck="false" dir="ltr">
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
    if (req.cancelled) parts.push(`<div class="note gray">${I('x')}${K.ar(`${req.cancelled.reason === 'SUPERVISOR' ? 'ألغى المشرف' : req.cancelled.side === 'supplier' ? 'ألغت الصيدلية المحوِّلة' : 'ألغت الصيدلية الطالبة'} هذا الطلب في ${K.fmtDT(req.cancelled.at)}: ${PFT.cancelLabel(req.cancelled)}${req.cancelled.note ? ' — ' + req.cancelled.note : ''}${isReq && req.cancelled.side === 'supplier' ? '. يمكنك إنشاء طلب جديد.' : ''}`)}</div>`);
    if (req.origin === 'bulk') parts.push(`<div class="note purple">${I('layers')}${K.ar(`تحويل بتوجيه من المشرف ضمن الدفعة ${req.bulkId}. لا يمكن للصيدلية الطالبة إلغاؤه.`)}</div>`);
    parts.push(directiveSection(req, { sup }));
    if (isSupplier && !decided && !req.cancelled) parts.push(decisionWorkspace(req));
    else parts.push(`<div class="sec"><h4>${I('box')}<span class="ar">الأصناف</span></h4>${X.lineDetail(row)}</div>`);
    if (isSupplier && decided && !req.cancelled) parts.push(supplierFollowUp(req, row));
    if (t.shipments.length) parts.push(shipmentsSection(req, { isSupplier, isReq }));
    if (isReq && !decided && !req.cancelled && req.origin !== 'bulk') parts.push(cancelBox(req));
    parts.push(timeline(req, sup));
    const pending = !decided && !req.cancelled;
    return `<div class="scrim${fresh('scrim')}" data-act="closeDrawer"></div><aside class="drawer${fresh('drawer-' + req.id)}" role="dialog" aria-label="Request ${req.id}">
      <div class="drawerHead"><div class="row gap"><h2 class="mono"><bdi dir="ltr">${req.id}</bdi></h2>${K.copyBtn(req.id)}${K.chip(row.label)}${K.bulkTag(req)}<span class="grow"></span><button type="button" class="iconBtn" data-act="closeDrawer" aria-label="Close">${I('x')}</button></div>
        <div class="route">${K.route(row.to, row.from, 'big')}<span class="grow"></span><span class="faint ar">تاريخ الطلب ${K.fmtDT(req.createdAt)}</span></div>${K.journey(row, true)}${decided || t.shipments.length ? K.totalsLine(row) : ''}</div>
      <div class="drawerBody">
        <div class="metrics">${metric('Requested', t.requested, 'navy')}${metric('Approved', decided ? t.approved : '—', 'green')}${metric('Transferred', t.shipped, 'purple')}${metric('Received', t.received, 'teal')}${metric('Rejected', decided ? t.rejected : '—', 'red')}${metric('Remaining', pending ? '—' : Math.max(0, t.requested - t.received - t.inTransit), 'amber')}</div>
        ${row.supplier === 'Completed' && row.receiving !== 'Received' ? `<div class="note blue">${I('info')}${K.ar('أكملت الصيدلية المحوِّلة مهمتها بتسجيل رقم TO. الاستلام الفعلي يُتابع بشكل منفصل.')}</div>` : ''}
        ${parts.join('')}</div></aside>`;
  };

  /* ---------- combined approval + transfer workspace (first decision) ---------- */
  function decisionWorkspace(req) {
    const s = S(), scope = 'dec:' + req.id;
    const d = ui.dec[req.id] = ui.dec[req.id] || { lines: {}, to: '' };
    // V3.1: a «حوّل كمية معينة» directive pre-fills the supervisor's quantities (the pharmacy still confirms with its TO).
    const dq = PFT.activeDirective(s, req.id), dqLine = (id) => dq && dq.type === 'QTY' ? (dq.lines.find(x => x.lineId === id) || null) : null;
    let total = 0, approvedAny = false;
    const rows = req.lines.map(l => {
      const x = d.lines[l.id] = d.lines[l.id] || { t: String(dqLine(l.id) ? dqLine(l.id).qty : (dq && dq.type === 'QTY' ? 0 : l.requested)), diff: dq && dq.type === 'QTY' && (dqLine(l.id) ? dqLine(l.id).qty : 0) < l.requested ? 'DEFER' : '', note: '' };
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
    return `<div class="workspace" data-anchor="decide"><div class="wsHead"><h3>${I('checks')}<span class="ar">مراجعة الطلب والتحويل</span></h3><span class="grow"></span>${btn('Approve All', 'approveAll', { cls: 'sm approveGhost', icon: 'check', data: { id: req.id } })}${btn('Reject All', 'formOpen', { cls: 'sm danger', icon: 'x', data: { key: 'rejectAll-' + req.id } })}</div>
      ${rej ? `<div class="inlineForm danger">${K.ar('رفض الطلب بالكامل. لا يحتاج الرفض الكامل إلى رقم TO.', 'b')}<div class="row gap"><select class="input sm ar" dir="rtl" data-bind="forms|rejectAll-${req.id}|reason" data-rr>${reasonOpts(rej.reason)}</select><input class="input sm ar grow" dir="rtl" data-bind="forms|rejectAll-${req.id}|note" value="${esc(rej.note || '')}" placeholder="${rej.reason === 'OTHER' ? 'اكتب السبب (مطلوب)' : 'ملاحظة (اختياري)'}">${btn('Reject Request', 'rejectAll', { cls: 'sm dangerFill', data: { id: req.id } })}${btn('Cancel', 'formClose', { cls: 'sm ghost', data: { key: 'rejectAll-' + req.id } })}</div>${fe('rej:' + req.id, 'rejectAll')}</div>` : ''}
      <table class="tbl ws"><thead><tr><th>Item Code</th><th>Item Name</th><th class="num">Stock</th><th class="num">Requested</th><th class="num">Transfer Qty</th><th class="num">Difference</th><th>Reason</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="wsFoot"><div class="grow"><b>${total}</b> <span class="faint ar">من ${PFT.sum(req.lines, l => l.requested)} وحدة في هذا التحويل</span>${total === 0 ? `<div class="hint">${K.ar(approvedAny ? 'لا توجد كمية في هذا التحويل الآن. سيتم حفظ القرار وتسجيل رقم TO لاحقاً للكمية المؤجلة.' : 'كمية التحويل صفر. لا يلزم رقم TO عند الرفض الكامل.')}</div>` : ''}</div>
        ${total > 0 ? toField(`dec|${req.id}|to`, d.to, 'toh-' + req.id, scope) : ''}
        ${btn(total > 0 ? 'Confirm Transfer' : 'Confirm Decision', 'confirmTransfer', { cls: 'transfer', icon: total > 0 ? 'truck' : 'check', html: `<span class="btnAr">${total > 0 ? 'تأكيد التحويل وإرسال رقم TO' : (approvedAny ? 'حفظ القرار' : 'تأكيد الرفض')}</span>`, title: total > 0 ? 'Confirm Transfer' : 'Confirm Decision', data: { id: req.id }, id: 'confirm-' + req.id })}</div>${fe(scope)}</div>`;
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
    const undoBox = t.shipments.length ? '' : undoCancelBox(req);
    const m = ui.more[req.id] = ui.more[req.id] || { q: {}, to: '' };
    const lines = req.lines.map(l => ({ l, mm: PFT.lineMetrics(s, req, l) })).filter(x => x.mm.remaining > 0);
    const cl = ui.forms['close-' + req.id];
    return `<div class="workspace amberWs" data-anchor="more"><div class="wsHead"><h3>${I('truck')}<span class="ar">تحويل الكمية المتبقية</span></h3><span class="chip c-amber ar">متبقٍ ${t.remaining} وحدة</span><span class="grow"></span>${btn('Close Remaining…', 'formOpen', { cls: 'sm danger', icon: 'x', data: { key: 'close-' + req.id } })}</div>
      ${undoBox}${K.ar('يمكن تسجيل أكثر من رقم TO لنفس الطلب (تحويل على دفعات). لا يمكن تجاوز الكمية المعتمدة المتبقية.', 'hint block')}
      <table class="tbl ws"><thead><tr><th>Item Code</th><th>Item Name</th><th class="num">Approved</th><th class="num">Transferred</th><th class="num">Remaining</th><th class="num">Transfer Now</th></tr></thead><tbody>
      ${lines.map(({ l, mm }) => { const v = m.q[l.id] != null ? m.q[l.id] : String(mm.remaining); m.q[l.id] = v; return `<tr><td class="mono"><bdi dir="ltr">${l.code}</bdi></td><td>${esc(PFT.itemName(s, l.code))}${mm.instructed ? ' <span class="chip c-purple soft ar">توجيه المشرف</span>' : ''}</td><td class="num">${mm.approved}</td><td class="num">${mm.shipped}</td><td class="num"><b>${mm.remaining}</b></td>
        <td class="num"><input class="input qty ${X.hasErr(scope, l.id) ? 'bad' : ''}" data-bind="more|${req.id}|q|${l.id}" value="${esc(v)}" inputmode="numeric" aria-label="Transfer now ${esc(PFT.itemName(s, l.code))}"></td></tr>${X.hasErr(scope, l.id) ? `<tr class="errRow"><td colspan="6">${fe(scope, l.id)}</td></tr>` : ''}`; }).join('')}</tbody></table>
      <div class="wsFoot"><span class="grow"></span>${toField(`more|${req.id}|to`, m.to, 'tom-' + req.id, scope)}${btn('Register TO', 'transferRemaining', { cls: 'transfer', icon: 'truck', data: { id: req.id } })}</div>${fe(scope)}
      ${cl ? `<div class="inlineForm danger">${K.ar('إغلاق الكمية المتبقية يعني أنها لن تُحوَّل. يُسجَّل السبب في السجل.', 'b')}<div class="row gap"><select class="input sm ar" dir="rtl" data-bind="forms|close-${req.id}|reason" data-rr>${reasonOpts(cl.reason)}</select><input class="input sm ar grow" dir="rtl" data-bind="forms|close-${req.id}|note" value="${esc(cl.note || '')}" placeholder="${cl.reason === 'OTHER' ? 'اكتب السبب (مطلوب)' : 'ملاحظة (اختياري)'}">${btn('Close Remaining', 'closeRemaining', { cls: 'sm dangerFill', data: { id: req.id } })}${btn('Cancel', 'formClose', { cls: 'sm ghost', data: { key: 'close-' + req.id } })}</div>${fe('close:' + req.id, 'close')}</div>` : ''}</div>`;
  }
  /** Before any TO: «تراجع عن القبول» or «إلغاء الطلب» with a mandatory reason. */
  function undoCancelBox(req) {
    const f = ui.forms['scancel-' + req.id];
    return `<div class="undoBox" id="undoBox-${req.id}">${K.ar('قبل تسجيل رقم TO يمكنك التراجع عن القبول أو إلغاء الطلب. بعد تسجيل TO لا يوجد تراجع من النظام.', 'hint')}
      <div class="row gap wrap">${btn('', 'undoAccept', { cls: 'sm ghost', data: { id: req.id }, id: 'undoAccept-' + req.id, html: `${I('reset')}<span class="btnAr">تراجع عن القبول</span>` })}${f ? '' : btn('', 'formOpen', { cls: 'sm danger', data: { key: 'scancel-' + req.id }, id: 'scancelOpen-' + req.id, html: `${I('x')}<span class="btnAr">إلغاء الطلب</span>` })}</div>
      ${f ? `<div class="inlineForm danger"><div class="row gap wrap"><select class="input sm ar" dir="rtl" data-bind="forms|scancel-${req.id}|reason" data-rr id="scancelReason-${req.id}">${K.options(PFT.SUPPLIER_CANCEL_REASONS, f.reason)}</select><input class="input sm ar grow" dir="rtl" data-bind="forms|scancel-${req.id}|note" value="${esc(f.note || '')}" placeholder="${f.reason === 'OTHER' ? 'اكتب السبب (مطلوب)' : 'ملاحظة (اختياري)'}">${btn('', 'supplierCancel', { cls: 'sm dangerFill', data: { id: req.id }, id: 'scancelGo-' + req.id, html: '<span class="btnAr">تأكيد الإلغاء</span>' })}${btn('Keep', 'formClose', { cls: 'sm ghost', data: { key: 'scancel-' + req.id } })}</div>${fe('scancel:' + req.id, 'scancel')}</div>` : ''}</div>`;
  }
  A.undoAccept = (el) => { const id = el.dataset.id; if (act('undoAcceptance', { requestId: id }, ['تم التراجع عن القبول', `${id} بانتظار ردك من جديد، ويمكنك تعديل الكميات.`, 'blue'], 'undo:' + id)) { delete ui.dec[id]; delete ui.more[id]; } };
  A.supplierCancel = (el) => { const id = el.dataset.id, f = ui.forms['scancel-' + id] || {}; if (act('supplierCancel', { requestId: id, reason: f.reason, note: f.note }, ['تم إلغاء الطلب', `${id} — تم إبلاغ الصيدلية الطالبة.`, 'red'], 'scancel:' + id)) delete ui.forms['scancel-' + id]; };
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
  /** V3 receiving: one big "استلمت كل الكمية" button; "استلمت كمية مختلفة" opens only the actual quantity per item
   * plus an optional note. Either way the TO closes as "تم الاستلام" and any shortage shows as a small mark. */
  function shipmentsSection(req, who) {
    const s = S();
    const list = s.shipments.filter(x => x.requestId === req.id);
    return `<div class="sec" data-anchor="receive"><h4>${I('truck')}<span class="ar">التحويلات برقم TO</span> · ${list.length}</h4>${list.map(sh => {
      const out = PFT.shipmentOutstanding(sh), canReceive = who.isReq && out > 0, short = PFT.shipmentShort(sh);
      const scope = 'rec:' + sh.id, r = ui.rec[sh.id] = ui.rec[sh.id] || {}, diffMode = !!r.__diff;
      const lines = sh.lines.map(l => {
        const o = PFT.shipmentLine(sh, l.lineId);
        const v = r[l.lineId] != null ? r[l.lineId] : String(o.outstanding);
        const oc = PFT.lineOutcome(s, sh, l, X.now());
        return `<tr><td class="mono"><bdi dir="ltr">${l.code}</bdi></td><td>${esc(PFT.itemName(s, l.code))}</td><td class="num">${o.shipped}</td>
          <td class="num">${canReceive && diffMode ? `<input class="input qty ${X.hasErr(scope, l.lineId) ? 'bad' : ''}" data-bind="rec|${sh.id}|${l.lineId}" value="${esc(v)}" inputmode="numeric" aria-label="الكمية المستلمة فعلياً ${esc(PFT.itemName(s, l.code))}">` : canReceive ? '<span class="faint">—</span>' : `${o.received}${o.resolved ? `<small class="block shortMark ar">أقل بـ ${o.resolved}</small>` : ''}`}</td>
          <td>${oc ? X.outcomeChip(oc) + `<small class="block faint ar">بيع ${oc.sold} من ${oc.received}</small>` : '<span class="faint">—</span>'}</td></tr>${X.hasErr(scope, l.lineId) ? `<tr class="errRow"><td colspan="5">${fe(scope, l.lineId)}</td></tr>` : ''}`;
      }).join('');
      return `<div class="shipCard${fresh('sh-' + sh.id)}"><div class="shipHead">${K.toRef(sh.to)}${out > 0 ? K.chip('Awaiting Delivery') : K.chip('Received')}${short ? `<span class="shortMark ar">استلام أقل بـ ${short}</span>` : ''}${K.chip(PFT.driverStatus(sh))}<span class="grow"></span><span class="faint">${K.fmtShort(sh.at)}</span>
        ${who.isSupplier && !sh.pickup && out > 0 ? btn('Mark as Picked Up', 'pickup', { cls: 'sm transferGhost', icon: 'truck', data: { id: sh.id } }) : ''}</div>
        <table class="tbl ws"><thead><tr><th>Item Code</th><th>Item Name</th><th class="num">Transferred</th><th class="num">Received</th><th>Benefit</th></tr></thead><tbody>${lines}</tbody></table>
        ${canReceive && !diffMode ? `<div class="recvBox"><button type="button" class="btn receive big" data-act="receiveAll" data-id="${sh.id}" id="recvAll-${sh.id}">${I('checks')}<span class="btnTx"><span>استلمت كل الكمية</span><small>${out} وحدة · Received all</small></span></button>
          <button type="button" class="btn ghost" data-act="recvDiff" data-id="${sh.id}" id="recvDiff-${sh.id}">${I('sliders')}<span class="btnAr">استلمت كمية مختلفة</span></button></div>` : ''}
        ${canReceive && diffMode ? `<div class="inlineForm">${K.ar('اكتب الكمية التي وصلت فعلاً لكل صنف. سيُغلق التحويل كـ «تم الاستلام» ويظهر الفرق للمشرف.', 'b')}
          <input class="input ar" dir="rtl" data-bind="rec|${sh.id}|__note" value="${esc(r.__note || '')}" placeholder="ملاحظة (اختياري)">
          <div class="row gap">${btn('Cancel', 'recvDiffCancel', { cls: 'ghost', data: { id: sh.id } })}<span class="grow"></span><button type="button" class="btn receive" data-act="receive" data-id="${sh.id}" id="recvSave-${sh.id}">${I('check')}<span class="btnAr">تأكيد الاستلام بهذه الكميات</span></button></div></div>${fe(scope)}` : ''}
        ${sh.resolution && sh.resolution.note ? `<div class="note gray">${I('flag')}${K.ar('ملاحظة الاستلام: ' + sh.resolution.note)}</div>` : ''}</div>`;
    }).join('')}</div>`;
  }
  A.pickup = (el) => act('markPickedUp', { shipmentId: el.dataset.id }, ['تم تسجيل استلام المندوب', 'تم إشعار الصيدلية الطالبة.', 'purple']);
  A.recvDiff = (el) => { (ui.rec[el.dataset.id] = ui.rec[el.dataset.id] || {}).__diff = true; };
  A.recvDiffCancel = (el) => { delete ui.rec[el.dataset.id]; };
  const doReceive = (id, all) => {
    if (ui.busy) return false;
    const sh = PFT.findShipment(S(), id), r = ui.rec[id] || {};
    const lines = sh.lines.map(l => ({ lineId: l.lineId, qty: r[l.lineId] == null ? PFT.shipmentLine(sh, l.lineId).outstanding : r[l.lineId] }));
    ui.busy = true;
    try {
      if (act('receiveShipment', all ? { shipmentId: id, mode: 'all' } : { shipmentId: id, mode: 'different', lines, note: r.__note }, (res) => [res.short ? `تم الاستلام · أقل بـ ${res.short}` : 'تم الاستلام', sh.to, 'teal'], 'rec:' + id)) delete ui.rec[id];
    } finally { ui.busy = false; }
  };
  A.receive = (el) => doReceive(el.dataset.id, false);
  A.receiveAll = (el) => doReceive(el.dataset.id, true);

  function cancelBox(req) {
    const f = ui.forms['cancel-' + req.id];
    if (!f) return `<div class="row">${btn('', 'formOpen', { cls: 'sm danger', data: { key: 'cancel-' + req.id }, id: 'myCancel-' + req.id, html: `${I('x')}<span class="btnAr">إلغاء طلبي</span>` })}</div>`;
    return `<div class="inlineForm danger">${K.ar('إلغاء طلبك متاح طالما لم ترد الصيدلية المحوِّلة بعد.', 'b')}<div class="row gap"><select class="input sm ar" dir="rtl" data-bind="forms|cancel-${req.id}|reason" data-rr><option value="">اختر السبب…</option>${PFT.CANCEL_REASONS.filter(x => !x.supervisorOnly).map(x => `<option value="${x.id}" ${f.reason === x.id ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select><input class="input sm ar grow" dir="rtl" data-bind="forms|cancel-${req.id}|note" value="${esc(f.note || '')}" placeholder="ملاحظة">${btn('Cancel Request', 'cancelReq', { cls: 'sm dangerFill', data: { id: req.id } })}${btn('Keep', 'formClose', { cls: 'sm ghost', data: { key: 'cancel-' + req.id } })}</div>${fe('cancel:' + req.id, 'cancel')}</div>`;
  }
  A.cancelReq = (el) => { const f = ui.forms['cancel-' + el.dataset.id] || {}; if (act('cancelRequest', { requestId: el.dataset.id, reason: f.reason, note: f.note }, ['تم إلغاء الطلب', el.dataset.id, 'red'], 'cancel:' + el.dataset.id)) delete ui.forms['cancel-' + el.dataset.id]; };

  /* ---------- V3.1 «توجيه من المشرف» (Supervisor Directive) ---------- */
  function dirWhy(req, type) {
    const s = S(), t = PFT.requestTotals(s, req), pending = req.lines.some(l => l.decision === 'pending');
    const gap = req.lines.some(l => PFT.lineGap(s, req, l) > 0);
    if (req.cancelled) return type === 'REOPEN' ? null : 'الطلب ملغي.';
    if (type === 'CANCEL') return t.shipments.length ? 'تم تسجيل رقم TO؛ لا يمكن الإلغاء.' : null;
    if (type === 'REOPEN') return pending ? 'الطلب مفتوح بالفعل.' : (t.shipments.length && !t.remaining && !gap && !req.lines.some(l => l.closedQty)) ? 'تم تحويل كامل الكمية.' : null;
    return !pending && !t.remaining && !gap ? 'لا توجد كمية متبقية.' : null;
  }
  function dirItem(req, d, target) {
    const s = S(), st = PFT.directiveStatus(s, d), def = PFT.DIRECTIVE_TYPES[d.type];
    const lines = d.lines.length ? `<div class="hint">${d.lines.map(x => { const l = req.lines.find(y => y.id === x.lineId); return `<bdi dir="ltr">${esc(PFT.itemName(s, l.code))}</bdi>: ${x.qty}`; }).join(' · ')}</div>` : '';
    return `<div class="dirItem t-${K.DIR_TONE[st]}" id="dir-${d.id}"><div class="row gap wrap">${K.ar('توجيه من المشرف: ' + def.label, 'b')}${K.dirChip(st)}<span class="grow"></span><span class="faint ar" dir="rtl">${esc(d.byLabel)} · ${K.fmtShort(d.at)}</span></div>
      ${d.note ? `<div>${K.ar(d.note)}</div>` : ''}${lines}${d.due ? `<div class="hint">${I('clock')}${K.ar(K.dueText(d.due))}</div>` : ''}<div class="hint">${K.ar(d.effect)}</div>
      ${d.seenAt ? `<div class="hint okTxt">${I('eye')}${K.ar('اطلعت الصيدلية ' + K.fmtShort(d.seenAt))}</div>` : ''}
      ${target && st === 'new' ? `<div class="row end">${btn('', 'ackDir', { cls: 'sm dangerFill', data: { id: d.id }, id: 'ack-' + d.id, html: `${I('check')}<span class="btnAr">تم الاطلاع</span>` })}</div>` : ''}</div>`;
  }
  function directiveSection(req, who) {
    const s = S(), list = PFT.directivesOf(s, req.id).slice().reverse();
    if (!who.sup && !list.length) return '';
    const f = ui.dir[req.id];
    const tools = who.sup ? `${K.ar('اختر إجراءً واحداً. يصل للصيدلية كشريط أحمر لا يختفي إلا بعد «تم الاطلاع»، ويُسجَّل في السجل باسمك ووقته.', 'hint block')}<div class="dirBtns">${Object.keys(PFT.DIRECTIVE_TYPES).map(k => { const why = dirWhy(req, k), def = PFT.DIRECTIVE_TYPES[k];
      return `<button type="button" class="dirBtn ${f && f.type === k ? 'on' : ''} ${k === 'CANCEL' ? 'neg' : ''}" data-act="dirPick" data-id="${req.id}" data-type="${k}" id="dirPick-${k}" ${why ? 'disabled' : ''}><b class="ar" dir="rtl">${esc(def.label)}</b><small class="ar" dir="rtl">${esc(why || def.hint)}</small></button>`; }).join('')}</div>${f ? dirForm(req, f) : ''}` : '';
    const mine = me().pharmacyId;
    return `<div class="sec dirSec" data-anchor="directive"><h4>${I('gavel')}<span class="ar">توجيه من المشرف</span>${list.length ? ' · ' + list.length : ''}</h4>${tools}${list.map(d => dirItem(req, d, !who.sup && mine === d.targetId)).join('')}</div>`;
  }
  function dirForm(req, f) {
    const s = S(), scope = 'dir:' + req.id, pending = req.lines.some(l => l.decision === 'pending'), def = PFT.DIRECTIVE_TYPES[f.type];
    let extra = '';
    if (f.type === 'QTY') {
      extra = `<table class="tbl ws"><thead><tr><th>Item</th><th class="num">Requested</th><th class="num">Transferred</th><th class="num">Available</th><th class="num">Directive Qty</th></tr></thead><tbody>${req.lines.map(l => {
        const m = PFT.lineMetrics(s, req, l), c = PFT.policyCalc(s, req.toId, l.code, { exceptRequestId: req.id }) || {}, max = pending ? l.requested : m.remaining + PFT.lineGap(s, req, l);
        return `<tr><td><bdi dir="ltr" class="mono">${l.code}</bdi> ${esc(PFT.itemName(s, l.code))}</td><td class="num">${l.requested}</td><td class="num">${m.shipped}</td><td class="num">${c.effective == null ? '—' : c.effective}</td><td class="num"><input class="input qty ${X.hasErr(scope, l.id) ? 'bad' : ''}" data-bind="dir|${req.id}|q|${l.id}" value="${esc((f.q || {})[l.id] || '')}" placeholder="max ${max}" inputmode="numeric" ${max ? '' : 'disabled'} aria-label="Directive quantity"></td></tr>${X.hasErr(scope, l.id) ? `<tr class="errRow"><td colspan="5">${fe(scope, l.id)}</td></tr>` : ''}`; }).join('')}</tbody></table>${fe(scope, 'lines')}`;
    }
    return `<div class="inlineForm dirForm${fresh('df-' + req.id + f.type)}"><div class="row gap">${K.ar(def.label, 'b')}<span class="grow"></span>${btn('', 'dirClose', { cls: 'iconOnly ghost sm', icon: 'x', data: { id: req.id }, title: 'Close' })}</div>${extra}
      <div class="dirFields"><label class="fld ar grow">ملاحظة للصيدلية<textarea class="input ar" dir="rtl" rows="2" data-bind="dir|${req.id}|note" id="dirNote" placeholder="${f.type === 'CANCEL' ? 'سبب الإلغاء (اختياري)' : 'مثال: الصيدلية تحتاج الصنف اليوم'}">${esc(f.note || '')}</textarea></label>
      <label class="fld ar">المطلوب (اختياري): نهاية اليوم أو تاريخ<button type="button" class="btn xs ghost dueToday" data-act="dirToday" data-id="${req.id}" id="dirToday"><span class="btnAr">نهاية اليوم</span></button><input class="input ${X.hasErr(scope, 'due') ? 'bad' : ''}" type="date" data-bind="dir|${req.id}|due" id="dirDue" value="${esc(f.due || '')}" min="${X.now().slice(0, 10)}" dir="ltr"></label></div>${fe(scope, 'due')}${fe(scope, 'type')}${fe(scope)}
      <div class="row end gap">${btn('', 'dirClose', { cls: 'sm ghost', data: { id: req.id }, html: '<span class="btnAr">إلغاء</span>' })}${btn('', 'dirSubmit', { cls: 'sm ' + (f.type === 'CANCEL' ? 'dangerFill' : 'primary'), data: { id: req.id }, id: 'dirSubmit', html: `${I('send')}<span class="btnAr">إرسال التوجيه</span>` })}</div></div>`;
  }
  A.dirPick = (el) => { ui.dir[el.dataset.id] = { type: el.dataset.type, note: '', due: '', q: {} }; };
  A.dirToday = (el) => { ui.dir[el.dataset.id].due = X.now().slice(0, 10); };
  A.dirClose = (el) => { delete ui.dir[el.dataset.id]; };
  A.dirSubmit = (el) => {
    const id = el.dataset.id, f = ui.dir[id];
    const lines = Object.keys(f.q || {}).map(k => ({ lineId: k, qty: f.q[k] }));
    const d = act('issueDirective', { requestId: id, type: f.type, note: f.note, due: f.due, lines }, (r) => ['تم إرسال التوجيه', `${PFT.DIRECTIVE_TYPES[r.type].label} — ${id}. يظهر للصيدلية كشريط أحمر حتى «تم الاطلاع».`, 'blue'], 'dir:' + id);
    if (d) { delete ui.dir[id]; delete ui.dec[id]; if (S().meta.guide === id) X.store.mutate(st => { st.meta.guideDirective = d.id; }); }
  };
  A.ackDir = (el) => { act('ackDirective', { directiveId: el.dataset.id }, ['تم الاطلاع على توجيه المشرف', 'يرى المشرف الآن أنك اطلعت عليه.', 'blue'], 'ack'); };
  A.dirOpen = (el) => { const r = S().requests.find(x => x.id === el.dataset.req); if (!r) return; if (!X.isSup()) X.setView(r.toId === myPid() ? 'incoming' : 'outgoing'); ui.drawer = r.id; ui.drawerFocus = 'directive'; };

  /* ---------- V3.1 «توجيهات المشرف» follow-up list (pharmacy and supervisor) ---------- */
  X.V.directives = function () {
    const s = S(), sup = X.isSup(), a = me();
    const all = PFT.directivesFor(s, sup ? { regionId: a.regionId } : { pharmacyId: a.pharmacyId });
    const f = ui.views['dirF-' + ui.account] || 'all';
    const stOf = d => PFT.directiveStatus(s, d);
    const rows = all.filter(d => f === 'all' || stOf(d) === f);
    const n = k => all.filter(d => stOf(d) === k).length;
    const kpis = K.kpis([
      { label: 'New', value: n('new'), icon: 'bell', tone: 'red', act: 'dirFilter', key: 'new', on: f === 'new' },
      { label: 'Seen', value: n('seen'), icon: 'eye', tone: 'amber', act: 'dirFilter', key: 'seen', on: f === 'seen' },
      { label: 'Done', value: n('done'), icon: 'check', tone: 'green', act: 'dirFilter', key: 'done', on: f === 'done' },
      { label: 'All', value: all.length, icon: 'gavel', tone: 'navy', act: 'dirFilter', key: 'all', on: f === 'all' }
    ]);
    return `${X.pageHead('Supervisor Directives', '')}${kpis}
      <div class="card"><table class="tbl hover sepRows dirTbl"><thead><tr><th>Directive</th><th>Request</th><th>Direction</th><th>Action</th><th>Due</th><th>Issued</th><th>Status</th><th class="num">Open</th></tr></thead><tbody>
      ${rows.length ? rows.map(d => { const r = s.requests.find(x => x.id === d.requestId), st = stOf(d), row = PFT.requestRow(s, r);
        return `<tr class="${st === 'new' ? 'dirNew' : ''}" data-act="dirOpen" data-req="${r.id}"><td class="mono"><bdi dir="ltr">${d.id}</bdi></td><td class="mono"><bdi dir="ltr">${r.id}</bdi></td><td>${K.route(row.to, row.from)}</td>
          <td>${K.ar(PFT.DIRECTIVE_TYPES[d.type].label, 'b')}${d.note ? `<small class="block ar" dir="rtl">${esc(d.note)}</small>` : ''}</td><td>${d.due ? K.ar(K.dueText(d.due)) : '<span class="faint">—</span>'}</td><td><span class="ar" dir="rtl">${esc(d.byLabel)}</span><small class="block">${K.fmtShort(d.at)}</small></td>
          <td>${K.dirChip(st)}${d.seenAt ? `<small class="block faint">${K.fmtShort(d.seenAt)}</small>` : ''}</td>
          <td class="num">${!sup && st === 'new' ? btn('', 'ackDir', { cls: 'sm dangerFill', data: { id: d.id }, html: '<span class="btnAr">تم الاطلاع</span>' }) : btn('Open', 'dirOpen', { cls: 'sm ghost', data: { req: r.id } })}</td></tr>`; }).join('')
        : `<tr><td colspan="8">${X.empty('لا توجد توجيهات في هذا العرض', '', 'gavel')}</td></tr>`}</tbody></table></div>`;
  };
  A.dirFilter = (el) => { ui.views['dirF-' + ui.account] = el.dataset.key; };

  function timeline(req, sup) {
    const tl = PFT.timeline(S(), req.id, sup);
    const tone = { SUBMITTED: 'blue', BULK_CREATED: 'purple', DECIDED: 'green', TRANSFERRED: 'purple', PICKED_UP: 'purple', RECEIVED: 'teal', CANCELLED: 'gray', CLOSED_REMAINING: 'gray', DISCREPANCY: 'red' };
    return `<div class="sec"><h4>${I('history')}Timeline</h4><ul class="timeline">${tl.map(e => `<li class="t-${tone[e.type] || (e.type.startsWith('DIRECTIVE') ? 'red' : 'blue')}"><span class="dot"></span><div>${K.ar(e.detail)}</div><div class="when">${K.fmtDT(e.at)} · ${esc(e.actor)}${e.internal ? ' · <b>Internal</b>' : ''}</div></li>`).join('')}</ul></div>`;
  }
})(window);
