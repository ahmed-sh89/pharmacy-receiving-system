/* PROTOTYPE V3.3 — «طلب من المشرف» (Supervisor request; code name "directive").
 * A directive is its own high-priority record that acts on the transfer itself (no parallel workflow):
 * the supervisor picks one of four actions, the target pharmacy acknowledges it, and its status
 * (جديد ← تم الاطلاع ← تم التنفيذ) is derived from the transfer records. Every directive is logged. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  PFT.DIRECTIVE_TYPES = Object.freeze({
    EXECUTE: { label: 'تنفيذ التحويل', hint: 'تحويل كامل الكمية المطلوبة.' },
    QTY: { label: 'تحويل كمية محددة', hint: 'تحدد عدد الوحدات لكل صنف.' },
    REOPEN: { label: 'إعادة فتح الطلب', hint: 'يعود الطلب للخطوة المناسبة ليُعاد اتخاذ القرار.' },
    CANCEL: { label: 'إلغاء الطلب', hint: 'متاح قبل تسجيل أي رقم TO.' }
  });
  PFT.DIRECTIVE_STATUS = Object.freeze({ new: 'جديد', seen: 'تم الاطلاع', done: 'تم التنفيذ', superseded: 'استُبدل بطلب أحدث' });

  /** V3.3 wording: a supervisor request is just the action plus its timing, e.g. «تنفيذ التحويل اليوم». */
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  PFT.arDate = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return `${d} ${MONTHS[m - 1]}`; };
  PFT.dueWords = (due, issuedDay, today) => (!due ? '' : due === today ? 'اليوم' : due === issuedDay ? 'يوم ' + PFT.arDate(due) : 'قبل نهاية ' + PFT.arDate(due));
  PFT.unitsWord = (n) => (n >= 3 && n <= 10 ? 'وحدات' : 'وحدة');
  PFT.directiveText = (d, today) => {
    const n = PFT.sum(d.lines || [], x => x.qty);
    const base = d.type === 'QTY' ? `تحويل ${n} ${PFT.unitsWord(n)}` : PFT.DIRECTIVE_TYPES[d.type].label;
    const when = d.type === 'CANCEL' ? '' : PFT.dueWords(d.due, String(d.at).slice(0, 10), today || String(d.at).slice(0, 10));
    return when ? base + ' ' + when : base;
  };
  PFT.SUP_PREFIX = 'من المشرف: ';

  const gapOf = (state, req, l) => PFT.lineGap(state, req, l);
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z'));

  /** Stock check shared with INSTRUCT: the added quantity per code must fit the effective stock. */
  function checkStock(state, req, adds) {
    const byCode = {};
    adds.forEach(a => { byCode[a.line.code] = (byCode[a.line.code] || 0) + a.qty; });
    Object.keys(byCode).forEach(code => {
      const own = PFT.sum(req.lines.filter(l => l.code === code), l => PFT.lineMetrics(state, req, l).remaining);
      const c = PFT.policyCalc(state, req.toId, code, { exceptRequestId: req.id });
      if (byCode[code] + own > c.effective) PFT.fail('OVER_STOCK', `${PFT.itemName(state, code)}: المتاح فعلياً في الصيدلية ${Math.max(0, c.effective - own)} فقط. استخدم «تحويل كمية محددة» بكمية أقل.`, 'lines');
    });
  }

  PFT.directiveStatus = (state, d) => {
    if (d.supersededBy) return 'superseded';
    const req = state.requests.find(r => r.id === d.requestId);
    if (!req) return d.seenAt ? 'seen' : 'new';
    let done = false;
    if (d.type === 'CANCEL') done = !!(req.cancelled && d.seenAt);
    else if (!req.cancelled && req.respondedAt) {
      const t = PFT.requestTotals(state, req);
      const shippedAfter = t.shipments.some(s => s.at > d.at);
      done = t.remaining === 0 && (shippedAfter || (d.type === 'REOPEN' && req.respondedAt > d.at));
    }
    return done ? 'done' : d.seenAt ? 'seen' : 'new';
  };

  PFT.directivesOf = (state, requestId) => (state.directives || []).filter(d => d.requestId === requestId);
  /** The directive currently in force on a transfer (latest, not superseded, not done). */
  PFT.activeDirective = (state, requestId) => {
    const list = PFT.directivesOf(state, requestId).filter(d => !d.supersededBy);
    const d = list[list.length - 1];
    return d && PFT.directiveStatus(state, d) !== 'done' ? d : null;
  };
  /** Directives addressed to a pharmacy, or every directive in a supervisor's region; newest first. */
  PFT.directivesFor = (state, { pharmacyId, regionId }) => (state.directives || [])
    .filter(d => (pharmacyId ? d.targetId === pharmacyId : (state.requests.find(r => r.id === d.requestId) || {}).regionId === regionId))
    .slice().sort((a, b) => (a.at < b.at ? 1 : -1));
  PFT.unseenDirectives = (state, pharmacyId) => PFT.directivesFor(state, { pharmacyId }).filter(d => !d.supersededBy && PFT.directiveStatus(state, d) === 'new');

  PFT.issueDirective = (state, ctx, { requestId, type, due, lines }) => {
    const req = PFT.findRequest(state, requestId);
    const sup = PFT.requireSupervisor(state, ctx, req.regionId);
    const def = PFT.DIRECTIVE_TYPES[type] || PFT.fail('BAD_TYPE', 'اختر الطلب المطلوب من الصيدلية.', 'type');
    const dueDate = String(due || '').trim();
    if (dueDate && (!isDate(dueDate) || dueDate < ctx.now.slice(0, 10))) PFT.fail('BAD_DUE', 'اختر تاريخاً اليوم أو بعده.', 'due');
    const t = PFT.requestTotals(state, req);
    const pending = req.lines.some(l => l.decision === 'pending');
    if (req.cancelled && type !== 'REOPEN') PFT.fail('CANCELLED', 'الطلب ملغي. يمكنك فقط «إعادة فتح الطلب».', 'type');
    const d = { id: PFT.nextId(state, 'directive', 'DR-', 5), requestId, type, lines: [], due: type === 'CANCEL' ? null : (dueDate || null), at: ctx.now, by: ctx.accountId, byLabel: sup.operator || sup.label, targetId: req.toId, seenAt: null, seenBy: null, effect: '' };

    if (type === 'EXECUTE') {
      if (pending) d.effect = 'على الصيدلية المحوِّلة تحويل كامل الكمية المطلوبة.';
      else {
        const adds = req.lines.map(l => ({ line: l, qty: gapOf(state, req, l) })).filter(a => a.qty > 0);
        if (!adds.length && !t.remaining) PFT.fail('NOTHING_TO_DO', 'لا توجد كمية متبقية لتنفيذها في هذا الطلب.', 'type');
        checkStock(state, req, adds);
        adds.forEach(a => a.line.revisions.push({ directiveId: d.id, qty: a.qty, at: ctx.now, source: 'directive' }));
        d.lines = adds.map(a => ({ lineId: a.line.id, qty: a.qty }));
        d.effect = 'أصبحت كامل الكمية المطلوبة معتمدة وبانتظار رقم TO.';
      }
    } else if (type === 'QTY') {
      const chosen = (lines || []).map(x => ({ lineId: x.lineId, qty: PFT.toQty(x.qty === '' || x.qty == null ? 0 : x.qty) })).filter(x => x.qty !== 0);
      if (!chosen.length) PFT.fail('EMPTY_DIRECTIVE', 'حدد كمية لصنف واحد على الأقل.', 'lines');
      const adds = [];
      chosen.forEach(x => {
        const line = req.lines.find(l => l.id === x.lineId) || PFT.fail('NO_LINE', 'سطر غير معروف.');
        if (!Number.isInteger(x.qty) || x.qty < 0) PFT.fail('INVALID_QTY', 'أدخل كمية صحيحة.', x.lineId);
        const m = PFT.lineMetrics(state, req, line);
        const max = pending ? line.requested : m.remaining + gapOf(state, req, line);
        if (x.qty > max) PFT.fail('OVER_GAP', `${PFT.itemName(state, line.code)}: أقصى كمية ممكنة ${max}.`, x.lineId);
        if (!pending && x.qty > m.remaining) adds.push({ line, qty: x.qty - m.remaining });
      });
      if (pending) {
        const byCode = {};
        chosen.forEach(x => { const l = req.lines.find(y => y.id === x.lineId); byCode[l.code] = (byCode[l.code] || 0) + x.qty; });
        Object.keys(byCode).forEach(code => { const c = PFT.policyCalc(state, req.toId, code, { exceptRequestId: req.id }); if (byCode[code] > c.effective) PFT.fail('OVER_STOCK', `${PFT.itemName(state, code)}: المتاح فعلياً ${c.effective} فقط.`, 'lines'); });
      } else checkStock(state, req, adds);
      adds.forEach(a => a.line.revisions.push({ directiveId: d.id, qty: a.qty, at: ctx.now, source: 'directive' }));
      d.lines = chosen;
      d.effect = pending ? 'الكميات المطلوبة من المشرف معبأة مسبقاً في شاشة قرار الصيدلية.' : 'الكميات المطلوبة من المشرف معتمدة وبانتظار رقم TO.';
    } else if (type === 'REOPEN') {
      if (req.cancelled) {
        req.cancelHistory = (req.cancelHistory || []).concat([req.cancelled]);
        req.cancelled = null;
        d.effect = 'أُلغي الإلغاء وعاد الطلب إلى خطوة «طلب» بانتظار قرار الصيدلية المحوِّلة.';
      } else if (pending) PFT.fail('ALREADY_OPEN', 'الطلب ما زال مفتوحاً بانتظار قرار الصيدلية.', 'type');
      else if (!t.shipments.length) {
        req.lines.forEach(l => {
          l.history.push({ at: ctx.now, approved: l.approved, decision: l.decision, reason: l.reason, note: l.note, directiveId: d.id });
          Object.assign(l, { decision: 'pending', approved: 0, reason: null, note: '', deferred: 0, closedQty: 0, close: null, revisions: [] });
        });
        req.respondedAt = null; req.respondedBy = null;
        d.effect = 'عاد الطلب إلى خطوة «طلب» ليُعاد اتخاذ القرار.';
      } else {
        const adds = [];
        req.lines.forEach(l => {
          if (l.closedQty) { l.history.push({ at: ctx.now, approved: l.approved, decision: l.decision, reason: l.reason, note: l.note, closedQty: l.closedQty, directiveId: d.id }); l.closedQty = 0; l.close = null; }
          const g = gapOf(state, req, l);
          if (g > 0) adds.push({ line: l, qty: g });
        });
        if (!adds.length && !PFT.requestTotals(state, req).remaining) PFT.fail('NOTHING_TO_DO', 'تم تحويل كامل الكمية المطلوبة؛ لا يوجد ما يُعاد فتحه.', 'type');
        adds.forEach(a => a.line.revisions.push({ directiveId: d.id, qty: a.qty, at: ctx.now, source: 'directive' }));
        d.lines = adds.map(a => ({ lineId: a.line.id, qty: a.qty }));
        d.effect = 'عاد الطلب إلى خطوة «تحويل»: الكمية غير المحوَّلة مفتوحة من جديد بانتظار رقم TO.';
      }
    } else if (type === 'CANCEL') {
      if (t.shipments.length) PFT.fail('HAS_TO', 'تم تسجيل رقم TO على هذا الطلب؛ لا يمكن إلغاؤه. استخدم «تحويل كمية محددة» أو أغلق المتبقي.', 'type');
      req.cancelled = { at: ctx.now, by: ctx.accountId, reason: 'SUPERVISOR', note: '' };
      d.effect = 'تم إلغاء الطلب بقرار من المشرف.';
    }

    // A directive on an unanswered request renews its reservation (the supervisor can change priority this way).
    if (!req.cancelled && req.lines.some(l => l.decision === 'pending')) { req.reservedAt = ctx.now; req.reservationExpiredAt = null; }
    (state.directives || (state.directives = [])).forEach(x => { if (x.requestId === requestId && !x.supersededBy && PFT.directiveStatus(state, x) !== 'done') x.supersededBy = d.id; });
    state.directives.push(d);
    const qtyText = d.lines.length ? ` (${d.lines.map(x => `${PFT.itemName(state, req.lines.find(l => l.id === x.lineId).code)}: ${x.qty}`).join('، ')})` : '';
    const words = PFT.directiveText(d, ctx.now.slice(0, 10));
    PFT.audit(state, ctx, { requestId, directiveId: d.id, type: 'DIRECTIVE', detail: `من المشرف ${d.byLabel}: ${words}${qtyText}. ${d.effect}` });
    const to = [PFT.accountForPharmacy(state, req.toId)];
    if (type === 'CANCEL' || type === 'REOPEN') to.push(PFT.accountForPharmacy(state, req.fromId));
    PFT.notify(state, ctx, to, { type: 'DIRECTIVE', priority: 'high', requestId, directiveId: d.id, title: PFT.SUP_PREFIX + words, body: `${requestId}${qtyText}` });
    return d;
  };

  /** The target pharmacy confirms it has read the directive ("تم الاطلاع"). */
  PFT.ackDirective = (state, ctx, { directiveId }) => {
    const d = (state.directives || []).find(x => x.id === directiveId) || PFT.fail('NOT_FOUND', 'طلب المشرف غير موجود.');
    PFT.requirePharmacy(state, ctx, d.targetId);
    if (d.seenAt) return d;
    d.seenAt = ctx.now; d.seenBy = ctx.accountId;
    PFT.audit(state, ctx, { requestId: d.requestId, directiveId: d.id, type: 'DIRECTIVE_SEEN', detail: `اطلعت الصيدلية ${PFT.pLabel(state, d.targetId)} على طلب المشرف «${PFT.directiveText(d)}».` });
    return d;
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
