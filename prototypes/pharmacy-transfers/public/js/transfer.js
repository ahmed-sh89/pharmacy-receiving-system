/* PROTOTYPE V2 — combined approval + transfer workspace, TO registration (many per request),
 * deferred quantities, closure, optional driver pickup, per-TO receiving and discrepancies.
 * A TO number typed here is the employee's confirmation of the ERP transaction, never ERP verification. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  /** Provisional rule: "TO-" followed by digits. Exact length intentionally not enforced. */
  PFT.validateTo = (state, value) => {
    const ref = String(value == null ? '' : value).trim().toUpperCase();
    const rule = state.meta.to;
    if (!ref) return { ok: false, message: 'أدخل رقم TO.' };
    if (!ref.startsWith(rule.prefix)) return { ok: false, message: `رقم TO يجب أن يبدأ بـ ${rule.prefix}` };
    const rest = ref.slice(rule.prefix.length);
    if (!/^\d+$/.test(rest)) return { ok: false, message: `يجب أن تكون بعد ${rule.prefix} أرقام فقط.` };
    if (rest.length < rule.minDigits) return { ok: false, message: `أدخل ${rule.minDigits} أرقام على الأقل بعد ${rule.prefix}` };
    return { ok: true, value: ref };
  };
  function checkTo(state, to) {
    const v = PFT.validateTo(state, to);
    if (!v.ok) PFT.fail('INVALID_TO', v.message, 'to');
    const dup = state.shipments.find(s => s.to === v.value);
    if (dup) PFT.fail('DUPLICATE_TO', `رقم ${v.value} مسجل مسبقاً على الطلب ${dup.requestId}.`, 'to');
    return v.value;
  }

  function addShipment(state, ctx, req, to, lines) {
    const actor = PFT.actorOf(state, ctx.accountId);
    const sh = { id: PFT.nextId(state, 'shipment', 'SH-', 5), requestId: req.id, to, fromId: req.toId, toId: req.fromId,
      at: ctx.now, accountId: ctx.accountId, operator: actor.operator, lines, receipts: [], resolution: null, pickup: null };
    state.shipments.push(sh);
    return sh;
  }

  /** Physical ceiling for a supplier confirmation: Stock minus every other commitment. */
  function checkCeiling(state, req, byCode) {
    Object.keys(byCode).forEach(code => {
      const c = PFT.policyCalc(state, req.toId, code, { exceptRequestId: req.id });
      if (c && byCode[code] > c.effective) PFT.fail('OVER_STOCK', `${PFT.itemName(state, code)}: الكمية المتاحة فعلياً بعد الالتزامات الأخرى هي ${c.effective} فقط.`, code);
    });
  }

  /** First decision on a request, with an optional first TO in the same step.
   * lines: [{ lineId, transferQty, diff: 'DEFER' | reasonId, note }] */
  PFT.confirmTransfer = (state, ctx, { requestId, lines, to }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requirePharmacy(state, ctx, req.toId);
    if (req.cancelled) PFT.fail('CANCELLED', 'تم إلغاء هذا الطلب من الصيدلية الطالبة.');
    if (req.respondedAt) PFT.fail('ALREADY_RESPONDED', 'تم تسجيل الرد على هذا الطلب مسبقاً.');
    const byCode = {};
    const plan = req.lines.map(line => {
      const d = (lines || []).find(x => x.lineId === line.id) || {};
      const t = PFT.toQty(d.transferQty);
      const name = PFT.itemName(state, line.code);
      if (!Number.isInteger(t) || t < 0) PFT.fail('INVALID_QTY', `${name}: أدخل كمية تحويل صحيحة (0 أو أكثر).`, line.id);
      if (t > line.requested) PFT.fail('OVER_REQUESTED', `${name}: كمية التحويل لا يمكن أن تتجاوز الكمية المطلوبة (${line.requested}).`, line.id);
      const diff = line.requested - t;
      let approved = t, deferred = 0, reason = null, note = String(d.note || '').trim().slice(0, 500);
      if (diff > 0) {
        if (d.diff === 'DEFER') { deferred = diff; approved = line.requested; }
        else ({ reason, note } = PFT.checkReason(PFT.REASONS, d.diff, d.note, `لصنف ${name}`, line.id));
      }
      byCode[line.code] = (byCode[line.code] || 0) + approved;
      return { line, t, approved, deferred, reason, note };
    });
    checkCeiling(state, req, byCode);
    const total = PFT.sum(plan, p => p.t);
    let toRef = null;
    if (total > 0) toRef = checkTo(state, to);
    else if (String(to || '').trim() && plan.some(p => p.approved > 0)) PFT.fail('TO_WITHOUT_QTY', 'لا توجد كمية في هذا التحويل. اترك رقم TO فارغاً أو أدخل كمية.', 'to');
    plan.forEach(p => Object.assign(p.line, {
      approved: p.approved, deferred: p.deferred, reason: p.reason, note: p.note,
      decision: p.approved === p.line.requested ? 'approved' : p.approved === 0 ? 'rejected' : 'partial'
    }));
    req.respondedAt = ctx.now;
    req.respondedBy = ctx.accountId;
    let sh = null;
    if (toRef) sh = addShipment(state, ctx, req, toRef, plan.filter(p => p.t > 0).map(p => ({ lineId: p.line.id, code: p.line.code, qty: p.t })));
    const requested = PFT.sum(plan, p => p.line.requested), approved = PFT.sum(plan, p => p.approved), deferred = PFT.sum(plan, p => p.deferred);
    const rejectedLines = plan.filter(p => p.reason).length;
    const kind = approved === 0 ? 'REJECTED' : (total === requested ? 'TRANSFERRED' : (total > 0 ? 'PARTIAL' : 'APPROVED_LATER'));
    const sup = PFT.pharmacy(state, req.toId);
    const detail = `قرار الصيدلية ${sup.code}: تحويل ${total} من ${requested} وحدة` + (deferred ? `، ${deferred} مؤجلة للتحويل لاحقاً` : '') + (rejectedLines ? `، ${rejectedLines} صنف مرفوض أو مخفض` : '') + (toRef ? ` — رقم ${toRef}.` : '.');
    PFT.audit(state, ctx, { requestId, shipmentId: sh && sh.id, type: 'DECIDED', detail,
      lines: plan.map(p => ({ code: p.line.code, requested: p.line.requested, transfer: p.t, deferred: p.deferred, approved: p.approved, reason: p.reason, note: p.note })) });
    const titles = { REJECTED: 'تم رفض طلب التحويل', TRANSFERRED: 'تم تنفيذ التحويل', PARTIAL: 'تم تحويل جزء من الطلب', APPROVED_LATER: 'تمت الموافقة وسيتم التحويل لاحقاً' };
    const to2 = [PFT.accountForPharmacy(state, req.fromId)];
    if (req.origin === 'bulk' || kind === 'REJECTED') to2.push(...PFT.supervisorsFor(state, req.regionId));
    PFT.notify(state, ctx, to2, { type: kind, requestId, shipmentId: sh && sh.id, title: titles[kind], body: `${requestId}: ${detail}` });
    return { kind, shipment: sh };
  };

  /** Reject every line with one reason. No TO is needed. */
  PFT.rejectAll = (state, ctx, { requestId, reason, note }) => {
    const req = PFT.findRequest(state, requestId);
    const r = PFT.checkReason(PFT.REASONS, reason, note, 'للرفض', 'rejectAll');
    return PFT.confirmTransfer(state, ctx, { requestId, to: '', lines: req.lines.map(l => ({ lineId: l.id, transferQty: 0, diff: r.reason, note: r.note })) });
  };

  /** Additional TO for deferred or instructed quantities (split shipments supported). */
  PFT.transferRemaining = (state, ctx, { requestId, to, lines }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requirePharmacy(state, ctx, req.toId);
    if (req.cancelled) PFT.fail('CANCELLED', 'تم إلغاء هذا الطلب.');
    if (!req.respondedAt) PFT.fail('NOT_DECIDED', 'سجل القرار على الطلب أولاً.');
    const out = [];
    (lines || []).forEach(x => {
      const line = req.lines.find(l => l.id === x.lineId) || PFT.fail('NO_LINE', 'سطر غير معروف.');
      const q = PFT.toQty(x.qty === '' ? 0 : x.qty);
      if (!Number.isInteger(q) || q < 0) PFT.fail('INVALID_QTY', 'أدخل كميات صحيحة (0 أو أكثر).', line.id);
      const m = PFT.lineMetrics(state, req, line);
      if (q > m.remaining) PFT.fail('OVER_TRANSFER', `${PFT.itemName(state, line.code)}: المتبقي للتحويل ${m.remaining} فقط.`, line.id);
      if (q > 0) out.push({ lineId: line.id, code: line.code, qty: q });
    });
    if (!out.length) PFT.fail('EMPTY_TRANSFER', 'أدخل كمية لصنف واحد على الأقل في هذا التحويل.');
    const ref = checkTo(state, to);
    const sh = addShipment(state, ctx, req, ref, out);
    const units = PFT.sum(out, l => l.qty);
    const left = PFT.requestTotals(state, req).remaining;
    PFT.audit(state, ctx, { requestId, shipmentId: sh.id, type: 'TRANSFERRED', detail: `تم تسجيل التحويل ${ref}: ${out.length} صنف، ${units} وحدة.${left ? ` المتبقي للتحويل ${left}.` : ''}` });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, req.fromId)].concat(req.origin === 'bulk' ? PFT.supervisorsFor(state, req.regionId) : []), {
      type: left ? 'PARTIAL' : 'TRANSFERRED', requestId, shipmentId: sh.id, title: PFT.progressTitle(state, req, 0, true),
      body: `${requestId}: ${units} وحدة برقم ${ref} من صيدلية ${PFT.pLabel(state, req.toId)}.` });
    return sh;
  };

  /** Documented closure of approved quantities that will not be transferred. */
  PFT.closeRemaining = (state, ctx, { requestId, reason, note, lineIds }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requirePharmacy(state, ctx, req.toId);
    const r = PFT.checkReason(PFT.REASONS, reason, note, 'لإغلاق الكمية المتبقية', 'close');
    const targets = req.lines.filter(l => (!lineIds || lineIds.includes(l.id)) && PFT.lineMetrics(state, req, l).remaining > 0);
    if (!targets.length) PFT.fail('NOTHING_TO_CLOSE', 'لا توجد كمية متبقية لإغلاقها.');
    const parts = targets.map(l => {
      const qty = PFT.lineMetrics(state, req, l).remaining;
      l.closedQty = (l.closedQty || 0) + qty;
      l.close = { at: ctx.now, by: ctx.accountId, qty, reason: r.reason, note: r.note, };
      return `${PFT.itemName(state, l.code)} (${qty})`;
    });
    const detail = `تم إغلاق الكمية المتبقية ${parts.join('، ')}: ${PFT.reasonLabel(PFT.REASONS, r.reason)}${r.note ? ' — ' + r.note : ''}.`;
    PFT.audit(state, ctx, { requestId, type: 'CLOSED_REMAINING', detail });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, req.fromId), ...PFT.supervisorsFor(state, req.regionId)], { type: 'CLOSURE', requestId, title: 'تم إغلاق الكمية المتبقية', body: `${requestId}: ${detail}` });
  };

  /** Optional driver tracking. Never blocks completion or receiving and never counts as required work. */
  PFT.markPickedUp = (state, ctx, { shipmentId }) => {
    const sh = PFT.findShipment(state, shipmentId);
    PFT.requirePharmacy(state, ctx, sh.fromId);
    if (sh.pickup) PFT.fail('ALREADY_PICKED', 'تم تسجيل استلام السائق مسبقاً.');
    const actor = PFT.actorOf(state, ctx.accountId);
    sh.pickup = { at: ctx.now, accountId: ctx.accountId, operator: actor.operator };
    PFT.audit(state, ctx, { requestId: sh.requestId, shipmentId, type: 'PICKED_UP', detail: `السائق استلم التحويل ${sh.to}.` });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, sh.toId)], { type: 'PICKED_UP', requestId: sh.requestId, shipmentId, title: 'السائق استلم التحويل', body: `${sh.to} في الطريق إليكم من صيدلية ${PFT.pLabel(state, sh.fromId)}.` });
  };

  /** V3.2 notification title from the current cumulative state, e.g. «اكتمل الطلب (10 من 10)» or «تم 8 من 10، المتبقي 2». */
  PFT.progressTitle = (state, req, less, sent) => {
    const t = PFT.requestTotals(state, req), done = sent ? t.shipped : t.received, verb = sent ? 'تم تحويل' : 'تم استلام';
    if (done >= t.requested) return sent ? `تم تحويل كامل الطلب (${done} من ${t.requested})` : `اكتمل الطلب (${done} من ${t.requested})`;
    const left = t.requested - done;
    return `${verb} ${done} من ${t.requested}، المتبقي ${left}${less ? ' (وصلت كمية أقل)' : ''}`;
  };

  /** V3.2: after acceptance and before any TO, the sending pharmacy can undo its acceptance (back to awaiting
   * response, quantities editable) or cancel with a reason. After a TO there is no undo in the system. */
  const beforeTo = (state, ctx, requestId) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requirePharmacy(state, ctx, req.toId);
    if (req.cancelled) PFT.fail('CANCELLED', 'تم إلغاء هذا الطلب.');
    if (!req.respondedAt) PFT.fail('NOT_DECIDED', 'لم يتم قبول الطلب بعد.');
    if (state.shipments.some(s => s.requestId === req.id)) PFT.fail('HAS_TO', 'تم تسجيل رقم TO؛ لا يمكن التراجع أو الإلغاء من النظام.');
    return req;
  };
  PFT.undoAcceptance = (state, ctx, { requestId }) => {
    const req = beforeTo(state, ctx, requestId);
    req.lines.forEach(l => {
      l.history.push({ at: ctx.now, approved: l.approved, decision: l.decision, reason: l.reason, note: l.note, undo: true });
      Object.assign(l, { decision: 'pending', approved: 0, reason: null, note: '', deferred: 0, closedQty: 0, close: null, revisions: [] });
    });
    req.respondedAt = null; req.respondedBy = null; req.reservedAt = ctx.now; req.reservationExpiredAt = null;
    PFT.audit(state, ctx, { requestId, type: 'UNDO_ACCEPT', detail: `تراجعت الصيدلية ${PFT.pLabel(state, req.toId)} عن القبول قبل تسجيل رقم TO. الطلب بانتظار الرد من جديد.` });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, req.fromId)], { type: 'UNDO_ACCEPT', requestId, title: 'تراجع عن قبول الطلب', body: `${requestId}: الصيدلية ${PFT.pLabel(state, req.toId)} تراجعت عن القبول وستراجع الطلب من جديد.` });
  };
  PFT.supplierCancel = (state, ctx, { requestId, reason, note }) => {
    const req = beforeTo(state, ctx, requestId);
    const r = PFT.checkReason(PFT.SUPPLIER_CANCEL_REASONS, reason, note, 'للإلغاء', 'scancel');
    req.cancelled = { at: ctx.now, by: ctx.accountId, side: 'supplier', reason: r.reason === 'OTHER' ? 'S_OTHER' : r.reason, note: r.note };
    const label = r.reason === 'OTHER' ? 'سبب آخر' : PFT.reasonLabel(PFT.SUPPLIER_CANCEL_REASONS, r.reason);
    PFT.audit(state, ctx, { requestId, type: 'CANCELLED', detail: `ألغت الصيدلية المحوِّلة ${PFT.pLabel(state, req.toId)} الطلب قبل تسجيل رقم TO: ${label}${r.note ? ' — ' + r.note : ''}.` });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, req.fromId)], { type: 'CANCELLED', requestId, title: 'ألغت الصيدلية المحوِّلة الطلب', body: `${requestId}: ${label}${r.note ? ' — ' + r.note : ''}. يمكنك إنشاء طلب جديد.` });
  };

  PFT.cancelRequest = (state, ctx, { requestId, reason, note }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requirePharmacy(state, ctx, req.fromId);
    if (req.origin === 'bulk') PFT.fail('BULK_REQUEST', 'هذا التحويل بتوجيه من المشرف ولا يمكن إلغاؤه من الصيدلية.');
    if (req.cancelled) PFT.fail('ALREADY_CANCELLED', 'تم إلغاء الطلب مسبقاً.');
    if (req.respondedAt) PFT.fail('ALREADY_RESPONDED', 'ردت الصيدلية المحوِّلة على الطلب، ولا يمكن إلغاؤه الآن.');
    const r = PFT.checkReason(PFT.CANCEL_REASONS.filter(x => !x.supervisorOnly), reason, note, 'للإلغاء', 'cancel');
    req.cancelled = { at: ctx.now, by: ctx.accountId, reason: r.reason, note: r.note };
    PFT.audit(state, ctx, { requestId, type: 'CANCELLED', detail: `ألغت الصيدلية الطالبة الطلب: ${PFT.reasonLabel(PFT.CANCEL_REASONS, r.reason)}${r.note ? ' — ' + r.note : ''}.` });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, req.toId)], { type: 'CANCELLED', requestId, title: 'تم إلغاء طلب التحويل', body: `${requestId} من صيدلية ${PFT.pLabel(state, req.fromId)}.` });
  };

  PFT.shipmentLine = (sh, lineId) => {
    const line = sh.lines.find(l => l.lineId === lineId);
    const rec = PFT.sum(sh.receipts, r => PFT.sum(r.lines.filter(x => x.lineId === lineId), x => x.qty));
    const res = sh.resolution ? (sh.resolution.lines.find(x => x.lineId === lineId) || { qty: 0 }).qty : 0;
    return { shipped: line ? line.qty : 0, received: rec, resolved: res, outstanding: line ? line.qty - rec - res : 0 };
  };
  PFT.shipmentOutstanding = (sh) => PFT.sum(sh.lines, l => PFT.shipmentLine(sh, l.lineId).outstanding);

  PFT.receiveTransfer = (state, ctx, { shipmentId, lines }) => {
    const sh = PFT.findShipment(state, shipmentId);
    PFT.requirePharmacy(state, ctx, sh.toId);
    const got = [];
    (lines || []).forEach(x => {
      const sl = sh.lines.find(l => l.lineId === x.lineId) || PFT.fail('NO_LINE', 'الصنف غير موجود في هذا التحويل.');
      const o = PFT.shipmentLine(sh, x.lineId);
      const q = PFT.toQty(x.qty === '' ? 0 : x.qty);
      if (!Number.isInteger(q) || q < 0) PFT.fail('INVALID_QTY', 'أدخل كميات مستلمة صحيحة (0 أو أكثر).', x.lineId);
      if (q > o.outstanding) PFT.fail('OVER_RECEIPT', `${PFT.itemName(state, sl.code)}: لا يمكن استلام أكثر من ${o.outstanding} وحدة متبقية.`, x.lineId);
      if (q > 0) got.push({ lineId: x.lineId, code: sl.code, qty: q });
    });
    if (!got.length) PFT.fail('EMPTY_RECEIPT', 'أدخل الكمية المستلمة لصنف واحد على الأقل.');
    const actor = PFT.actorOf(state, ctx.accountId);
    sh.receipts.push({ id: PFT.nextId(state, 'receipt', 'RC-', 5), at: ctx.now, accountId: ctx.accountId, operator: actor.operator, lines: got });
    const left = PFT.shipmentOutstanding(sh), units = PFT.sum(got, l => l.qty);
    const detail = left ? `تم استلام ${units} وحدة من ${sh.to}، والمتبقي ${left} وحدة.` : `تم استلام التحويل ${sh.to} بالكامل (${units} وحدة).`;
    PFT.audit(state, ctx, { requestId: sh.requestId, shipmentId, type: 'RECEIVED', detail });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, sh.fromId)], { type: 'RECEIVED', requestId: sh.requestId, shipmentId, title: left ? 'تم استلام جزء من التحويل' : 'تم استلام التحويل', body: `${sh.requestId}: ${detail}` });
  };

  /** V3 simplified receiving: "استلمت كل الكمية" (mode 'all') or "استلمت كمية مختلفة" (mode 'different':
   * the actual quantity per item plus an optional note). Either way the TO closes as received; the actual
   * received quantity is what counts, and any shortage is recorded (no dispute workflow). */
  PFT.receiveShipment = (state, ctx, { shipmentId, mode, lines, note }) => {
    const sh = PFT.findShipment(state, shipmentId);
    PFT.requirePharmacy(state, ctx, sh.toId);
    if (PFT.shipmentOutstanding(sh) <= 0) PFT.fail('ALREADY_RECEIVED', 'تم تأكيد استلام هذا التحويل مسبقاً.');
    const got = [], short = [];
    sh.lines.forEach(sl => {
      const o = PFT.shipmentLine(sh, sl.lineId);
      if (o.outstanding <= 0) return;
      let q = o.outstanding;
      if (mode === 'different') {
        const x = (lines || []).find(l => l.lineId === sl.lineId);
        q = PFT.toQty(x == null || x.qty === '' || x.qty == null ? o.outstanding : x.qty);
        if (!Number.isInteger(q) || q < 0) PFT.fail('INVALID_QTY', `${PFT.itemName(state, sl.code)}: أدخل الكمية المستلمة فعلياً (0 أو أكثر).`, sl.lineId);
        if (q > o.outstanding) PFT.fail('OVER_RECEIPT', `${PFT.itemName(state, sl.code)}: الكمية المستلمة لا يمكن أن تتجاوز المحوَّلة (${o.outstanding}).`, sl.lineId);
      }
      if (q > 0) got.push({ lineId: sl.lineId, code: sl.code, qty: q });
      if (o.outstanding - q > 0) short.push({ lineId: sl.lineId, qty: o.outstanding - q });
    });
    const actor = PFT.actorOf(state, ctx.accountId);
    const text = String(note || '').trim().slice(0, 500);
    if (got.length) sh.receipts.push({ id: PFT.nextId(state, 'receipt', 'RC-', 5), at: ctx.now, accountId: ctx.accountId, operator: actor.operator, lines: got });
    if (short.length) sh.resolution = { at: ctx.now, by: ctx.accountId, reason: 'RECEIVED_LESS', note: text, lines: short };
    sh.receivedAt = ctx.now;
    const units = PFT.sum(got, l => l.qty), less = PFT.sum(short, l => l.qty);
    const detail = less ? `تم الاستلام: ${units} وحدة من ${sh.to}، أقل من المحوَّل بـ ${less} وحدة${text ? ' — ' + text : ''}.` : `تم استلام التحويل ${sh.to} بالكامل (${units} وحدة).`;
    PFT.audit(state, ctx, { requestId: sh.requestId, shipmentId, type: 'RECEIVED', detail });
    const req = PFT.findRequest(state, sh.requestId);
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, sh.fromId)].concat(less ? PFT.supervisorsFor(state, req.regionId) : []), { type: 'RECEIVED', requestId: sh.requestId, shipmentId, title: PFT.progressTitle(state, req, less), body: `${sh.requestId}: ${detail}` });
    return { received: units, short: less };
  };
  /** Units received less than transferred on a TO (V3 shortage mark). */
  PFT.shipmentShort = (sh) => (sh.resolution ? PFT.sum(sh.resolution.lines, l => l.qty) : 0);
  /** When the TO was fully closed (last receipt or shortage record). */
  PFT.shipmentReceivedAt = (sh) => sh.receivedAt || (PFT.shipmentOutstanding(sh) <= 0 ? [sh.resolution && sh.resolution.at].concat(sh.receipts.map(r => r.at)).filter(Boolean).sort().pop() : null);

  PFT.resolveDiscrepancy = (state, ctx, { shipmentId, reason, note }) => {
    const sh = PFT.findShipment(state, shipmentId);
    PFT.requirePharmacy(state, ctx, sh.toId);
    if (sh.resolution) PFT.fail('ALREADY_RESOLVED', 'تم توثيق الفرق مسبقاً.');
    if (!sh.receipts.length) PFT.fail('NO_RECEIPT', 'سجل الكمية المستلمة أولاً.');
    const lines = sh.lines.map(l => ({ lineId: l.lineId, qty: PFT.shipmentLine(sh, l.lineId).outstanding })).filter(l => l.qty > 0);
    if (!lines.length) PFT.fail('NO_DISCREPANCY', 'لا يوجد فرق متبقٍ في هذا التحويل.');
    const r = PFT.checkReason(PFT.DISCREPANCY_REASONS, reason, note, 'للفرق', 'disc');
    sh.resolution = { at: ctx.now, by: ctx.accountId, reason: r.reason, note: r.note, lines };
    const detail = `تم توثيق فرق ${PFT.sum(lines, l => l.qty)} وحدة في ${sh.to}: ${PFT.reasonLabel(PFT.DISCREPANCY_REASONS, r.reason)}${r.note ? ' — ' + r.note : ''}.`;
    PFT.audit(state, ctx, { requestId: sh.requestId, shipmentId, type: 'DISCREPANCY', detail });
    const req = PFT.findRequest(state, sh.requestId);
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, sh.fromId), ...PFT.supervisorsFor(state, req.regionId)], { type: 'DISCREPANCY', requestId: sh.requestId, shipmentId, title: 'تم توثيق فرق في الاستلام', body: `${sh.requestId}: ${detail}` });
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
