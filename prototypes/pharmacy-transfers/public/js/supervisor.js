/* PROTOTYPE V2 — supervisor administrative actions ("إجراء إداري") and Transfer Policy.
 * The supervisor never registers a TO, never confirms a transfer and never rewrites history:
 * every action is a linked, auditable record. */
(function (root) {
  'use strict';
  const PFT = root.PFT;
  const parties = (state, req) => [PFT.accountForPharmacy(state, req.fromId), PFT.accountForPharmacy(state, req.toId)];

  /** Quantity still open for an instruction on a line: requested minus what is approved and not closed. */
  PFT.instructGap = (state, req, line) => { const m = PFT.lineMetrics(state, req, line); return Math.max(0, line.requested - (m.approved - m.closed)); };

  PFT.adminState = (state, req, a) => {
    if (a.type === 'NOTE' || a.type === 'AUDIT') return 'done';
    if (a.answer) return 'done';
    if (a.type === 'INSTRUCT') {
      const left = PFT.sum(a.lines, x => { const l = req.lines.find(y => y.id === x.lineId); return PFT.lineMetrics(state, req, l).remaining; });
      if (!left) return 'done';
      return 'waiting';
    }
    return a.type === 'REVIEW' ? 'review' : 'waiting';
  };

  PFT.adminAction = (state, ctx, { requestId, type, text, lines, overReason }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requireSupervisor(state, ctx, req.regionId);
    const def = PFT.ADMIN_TYPES[type] || PFT.fail('BAD_TYPE', 'نوع الإجراء غير معروف.');
    const body = String(text || '').trim();
    if (!body) PFT.fail('TEXT_REQUIRED', 'اكتب نص الإجراء.', 'text');
    if (['CLARIFY', 'REVIEW', 'INSTRUCT'].includes(type)) {
      if (!req.respondedAt || req.cancelled) PFT.fail('NOT_ELIGIBLE', 'هذا الإجراء متاح بعد رد الصيدلية المحوِّلة فقط.');
      if (req.admin.some(a => a.type === type && PFT.adminState(state, req, a) !== 'done')) PFT.fail('ALREADY_OPEN', 'يوجد إجراء مماثل مفتوح على هذا الطلب.');
    }
    const a = { id: PFT.nextId(state, 'admin', 'AD-', 5), type, at: ctx.now, by: ctx.accountId, text: body.slice(0, 1000), lines: [], overReason: null, answer: null };
    if (type === 'REVIEW' && !req.lines.some(l => PFT.instructGap(state, req, l) > 0)) PFT.fail('NOT_ELIGIBLE', 'لا توجد أصناف مرفوضة أو مخفضة لمراجعتها.');
    if (type === 'INSTRUCT') {
      const chosen = (lines || []).map(x => ({ lineId: x.lineId, qty: PFT.toQty(x.qty === '' ? 0 : x.qty) })).filter(x => x.qty !== 0);
      if (!chosen.length) PFT.fail('EMPTY_INSTRUCTION', 'حدد كمية لصنف واحد على الأقل.', 'lines');
      const byCode = {};
      let overSuggested = false;
      chosen.forEach(x => {
        const line = req.lines.find(l => l.id === x.lineId) || PFT.fail('NO_LINE', 'سطر غير معروف.');
        if (!Number.isInteger(x.qty) || x.qty < 0) PFT.fail('INVALID_QTY', 'أدخل كمية صحيحة.', x.lineId);
        const gap = PFT.instructGap(state, req, line);
        if (x.qty > gap) PFT.fail('OVER_GAP', `${PFT.itemName(state, line.code)}: الكمية الموجهة لا يمكن أن تتجاوز ${gap} (الفرق بين المطلوب والمعتمد).`, x.lineId);
        byCode[line.code] = (byCode[line.code] || 0) + x.qty;
      });
      Object.keys(byCode).forEach(code => {
        const own = PFT.sum(req.lines.filter(l => l.code === code), l => PFT.lineMetrics(state, req, l).remaining);
        const c = PFT.policyCalc(state, req.toId, code, { exceptRequestId: req.id });
        const effective = c.effective;
        if (byCode[code] + own > effective) PFT.fail('OVER_STOCK', `${PFT.itemName(state, code)}: الكمية المتاحة فعلياً بعد الالتزامات هي ${Math.max(0, effective - own)} فقط.`, 'lines');
        if (c.suggested == null || byCode[code] + own > c.suggested) overSuggested = true;
      });
      const why = String(overReason || '').trim();
      if (overSuggested && !why) PFT.fail('OVER_REASON_REQUIRED', 'الكمية الموجهة أعلى من الكمية المقترحة. اكتب سبب التجاوز.', 'overReason');
      a.lines = chosen; a.overReason = overSuggested ? why.slice(0, 500) : null;
      chosen.forEach(x => req.lines.find(l => l.id === x.lineId).revisions.push({ adminId: a.id, qty: x.qty, at: ctx.now }));
    }
    req.admin.push(a);
    const summary = type === 'INSTRUCT' ? ` (${a.lines.map(x => `${PFT.itemName(state, req.lines.find(l => l.id === x.lineId).code)}: ${x.qty}`).join('، ')})` : '';
    PFT.audit(state, ctx, { requestId, adminId: a.id, type: 'ADMIN_' + type, detail: `${def.label}${summary}: ${a.text}${a.overReason ? ` — سبب تجاوز الكمية المقترحة: ${a.overReason}` : ''}`, internal: type === 'AUDIT' });
    if (type === 'AUDIT') return a;
    const titles = { NOTE: 'ملاحظة جديدة من المشرف', CLARIFY: 'مطلوب توضيح سبب الرفض', REVIEW: 'مطلوب إعادة مراجعة الطلب', INSTRUCT: 'يوجد توجيه جديد من المشرف' };
    const to = type === 'NOTE' ? parties(state, req) : [PFT.accountForPharmacy(state, req.toId)];
    PFT.notify(state, ctx, to, { type: 'ADMIN', requestId, adminId: a.id, title: titles[type], body: `${requestId}: ${a.text}` });
    return a;
  };

  /** Supplier answers a clarification, review or instruction. */
  PFT.answerAdmin = (state, ctx, { requestId, adminId, text, revisions, decline }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requirePharmacy(state, ctx, req.toId);
    const a = req.admin.find(x => x.id === adminId) || PFT.fail('NOT_FOUND', 'الإجراء غير موجود.');
    if (PFT.adminState(state, req, a) === 'done') PFT.fail('ALREADY_DONE', 'تم الرد على هذا الإجراء مسبقاً.');
    const body = String(text || '').trim();
    let detail;
    if (a.type === 'INSTRUCT') {
      if (!decline) PFT.fail('USE_TO', 'لتنفيذ التوجيه أدخل رقم TO للكمية الموجهة، أو سجل سبب عدم التنفيذ.');
      PFT.closeRemaining(state, ctx, { requestId, reason: decline.reason, note: decline.note, lineIds: a.lines.map(x => x.lineId), adminId });
      a.answer = { at: ctx.now, by: ctx.accountId, text: PFT.reasonLabel(PFT.REASONS, decline.reason) + (decline.note ? ' — ' + decline.note : ''), declined: true };
      detail = `تعذر تنفيذ التوجيه: ${a.answer.text}`;
    } else if (a.type === 'REVIEW' && (revisions || []).some(r => r.qty !== '' && r.qty != null && PFT.toQty(r.qty) > 0)) {
      const changes = [];
      (revisions || []).forEach(r => {
        const add = PFT.toQty(r.qty);
        if (!add) return;
        const line = req.lines.find(l => l.id === r.lineId) || PFT.fail('NO_LINE', 'سطر غير معروف.');
        if (!Number.isInteger(add) || add < 0) PFT.fail('INVALID_QTY', 'أدخل كمية صحيحة.', r.lineId);
        const gap = PFT.instructGap(state, req, line);
        if (add > gap) PFT.fail('OVER_GAP', `${PFT.itemName(state, line.code)}: يمكن إضافة ${gap} فقط.`, r.lineId);
        changes.push({ line, add });
      });
      const byCode = {};
      changes.forEach(c => { byCode[c.line.code] = (byCode[c.line.code] || 0) + c.add; });
      Object.keys(byCode).forEach(code => {
        const own = PFT.sum(req.lines.filter(l => l.code === code), l => PFT.lineMetrics(state, req, l).remaining);
        const c = PFT.policyCalc(state, req.toId, code, { exceptRequestId: req.id });
        if (byCode[code] + own > c.effective) PFT.fail('OVER_STOCK', `${PFT.itemName(state, code)}: المتاح فعلياً ${Math.max(0, c.effective - own)} فقط.`);
      });
      changes.forEach(c => {
        c.line.history.push({ at: ctx.now, approved: c.line.approved, decision: c.line.decision, reason: c.line.reason, note: c.line.note, adminId });
        c.line.revisions.push({ adminId, qty: c.add, at: ctx.now, source: 'review' });
      });
      a.answer = { at: ctx.now, by: ctx.accountId, text: body || 'تمت زيادة الكمية بعد المراجعة.', revised: true };
      detail = `تمت المراجعة وزيادة الكمية: ${changes.map(c => `${PFT.itemName(state, c.line.code)} +${c.add}`).join('، ')}. الكمية الإضافية بانتظار رقم TO.`;
    } else {
      if (!body) PFT.fail('TEXT_REQUIRED', 'اكتب الرد أو التوضيح.', 'answer');
      a.answer = { at: ctx.now, by: ctx.accountId, text: body.slice(0, 1000) };
      detail = `${a.type === 'REVIEW' ? 'تمت المراجعة مع الإبقاء على القرار' : 'تم تقديم التوضيح'}: ${a.answer.text}`;
    }
    PFT.audit(state, ctx, { requestId, adminId, type: 'ADMIN_ANSWER', detail });
    PFT.notify(state, ctx, PFT.supervisorsFor(state, req.regionId), { type: 'ADMIN_ANSWER', requestId, adminId, title: 'رد على إجراء المشرف', body: `${requestId} — صيدلية ${PFT.pLabel(state, req.toId)}: ${detail}` });
  };

  /** Marks instructions done once their instructed remaining is fully transferred. */
  PFT.settleInstructions = (state, ctx, req) => {
    (req.admin || []).forEach(a => {
      if (a.type !== 'INSTRUCT' || a.answer) return;
      if (PFT.adminState(state, req, a) === 'done') {
        a.answer = { at: ctx.now, by: ctx.accountId, text: 'تم تنفيذ التوجيه وتسجيل رقم TO.', executed: true };
        PFT.notify(state, ctx, PFT.supervisorsFor(state, req.regionId), { type: 'ADMIN_ANSWER', requestId: req.id, adminId: a.id, title: 'تم تنفيذ توجيه المشرف', body: `${req.id} — صيدلية ${PFT.pLabel(state, req.toId)}.` });
      }
    });
  };

  /** Availability rule (levels 1 and 2 only: parameters and templates; no free-form formulas). */
  PFT.setPolicy = (state, ctx, input) => {
    const a = PFT.requireSupervisor(state, ctx);
    const cur = Object.assign({ template: 'sales', periodDays: state.salesData.period.days, categoryCover: {} }, state.policy);
    const d = PFT.toQty(input.coverDays), m = PFT.toQty(input.minUnits);
    if (!Number.isInteger(d) || d < 0 || d > 180) PFT.fail('INVALID_POLICY', 'أيام التغطية يجب أن تكون بين 0 و180.', 'coverDays');
    if (!Number.isInteger(m) || m < 0 || m > 500) PFT.fail('INVALID_POLICY', 'الحد الأدنى للوحدات يجب أن يكون بين 0 و500.', 'minUnits');
    const template = input.template == null ? cur.template : input.template;
    if (!PFT.TEMPLATES[template]) PFT.fail('INVALID_POLICY', 'اختر قالب المعادلة.', 'template');
    const periodDays = input.periodDays == null || input.periodDays === '' ? cur.periodDays : PFT.toQty(input.periodDays);
    if (!PFT.PERIODS.includes(periodDays)) PFT.fail('INVALID_POLICY', 'فترة متوسط المبيعات: شهران أو 3 أو 6 أشهر.', 'periodDays');
    const categoryCover = {};
    Object.entries(input.categoryCover == null ? cur.categoryCover : input.categoryCover).forEach(([cat, v]) => {
      if (v === '' || v == null) return;
      const n = PFT.toQty(v);
      if (!PFT.CATEGORIES.includes(cat)) PFT.fail('INVALID_POLICY', 'فئة غير معروفة.', 'cat|' + cat);
      if (!Number.isInteger(n) || n < 0 || n > 180) PFT.fail('INVALID_POLICY', `أيام التغطية لفئة ${cat} بين 0 و180.`, 'cat|' + cat);
      categoryCover[cat] = n;
    });
    const pick = p => ({ template: p.template, coverDays: p.coverDays, periodDays: p.periodDays, minUnits: p.minUnits, categoryCover: Object.assign({}, p.categoryCover) });
    const before = pick(cur);
    state.policy = Object.assign({}, state.policy, { template, coverDays: d, periodDays, minUnits: m, categoryCover, updatedAt: ctx.now, updatedBy: a.label });
    const after = pick(state.policy);
    state.policyHistory.push({ at: ctx.now, by: a.label, from: before, to: after });
    const cats = Object.entries(categoryCover).map(([c, v]) => `${c} ${v} يوم`).join('، ');
    PFT.audit(state, ctx, { requestId: null, type: 'POLICY', detail: `تم تحديث معادلة المتاح: ${PFT.TEMPLATES[template].label}، فترة ${periodDays} يوم، تغطية ${d} يوم، حد أدنى ${m} وحدة${cats ? ` (تغطية خاصة: ${cats})` : ''}.` });
  };

  /** Manual per-item override of the available quantity at one pharmacy (empty qty removes it). */
  PFT.setOverride = (state, ctx, { pharmacyId, code, qty, note }) => {
    const a = PFT.requireSupervisor(state, ctx, (PFT.pharmacy(state, pharmacyId) || {}).regionId);
    if (PFT.stockOf(state, pharmacyId, code) == null) PFT.fail('NO_STOCK', 'لا يوجد رصيد لهذا الصنف في الصيدلية.', 'override');
    const key = pharmacyId + '|' + code;
    const ov = state.policy.overrides = Object.assign({}, state.policy.overrides);
    const name = PFT.itemName(state, code);
    if (qty === '' || qty == null) {
      if (!ov[key]) PFT.fail('NO_OVERRIDE', 'لا يوجد تعديل يدوي لإزالته.', 'override');
      delete ov[key];
      PFT.audit(state, ctx, { requestId: null, type: 'POLICY_OVERRIDE', detail: `أزال المشرف التعديل اليدوي للمتاح: ${name} في صيدلية ${PFT.pLabel(state, pharmacyId)}.` });
      return null;
    }
    const n = PFT.toQty(qty);
    if (!Number.isInteger(n) || n < 0 || n > 9999) PFT.fail('INVALID_QTY', 'أدخل كمية صحيحة (0 أو أكثر).', 'override');
    ov[key] = { qty: n, note: String(note || '').trim().slice(0, 200), at: ctx.now, by: a.label };
    PFT.audit(state, ctx, { requestId: null, type: 'POLICY_OVERRIDE', detail: `حدد المشرف المتاح يدوياً: ${name} في صيدلية ${PFT.pLabel(state, pharmacyId)} = ${n}${ov[key].note ? ' — ' + ov[key].note : ''}.` });
    return ov[key];
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
