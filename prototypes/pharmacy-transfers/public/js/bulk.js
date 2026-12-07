/* PROTOTYPE V2 — Supervisor Bulk Transfer: validation, smart grouping per supplier/destination pair,
 * parent BT reference and idempotent submission. Child requests behave like ordinary requests. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  /** rows: [{ id, code, from, to, qty, overReason }] with pharmacy codes (as typed or imported). */
  PFT.validateBulk = (state, accountId, rows) => {
    const sup = PFT.account(state, accountId);
    const out = (rows || []).map((r, i) => ({ row: r, index: i + 1, errors: [], needsReason: false, calc: null }));
    const seen = new Map();
    out.forEach(x => {
      const r = x.row;
      const code = String(r.code || '').trim();
      const fromP = PFT.pharmacyByCode(state, r.from), toP = PFT.pharmacyByCode(state, r.to);
      const qty = PFT.toQty(r.qty);
      if (!code && !r.from && !r.to && (r.qty === '' || r.qty == null)) { x.empty = true; return; }
      if (!PFT.product(state, code)) x.errors.push(code ? `كود الصنف ${code} غير معروف.` : 'كود الصنف مطلوب.');
      if (!fromP) x.errors.push(r.from ? `صيدلية المصدر ${r.from} غير معروفة.` : 'صيدلية المصدر مطلوبة.');
      else if (fromP.regionId !== sup.regionId) x.errors.push(`صيدلية ${fromP.code} خارج منطقتك.`);
      if (!toP) x.errors.push(r.to ? `صيدلية الوجهة ${r.to} غير معروفة.` : 'صيدلية الوجهة مطلوبة.');
      else if (toP.regionId !== sup.regionId) x.errors.push(`صيدلية ${toP.code} خارج منطقتك.`);
      if (fromP && toP && fromP.id === toP.id) x.errors.push('لا يمكن أن تكون صيدلية المصدر والوجهة نفس الصيدلية.');
      if (!Number.isInteger(qty) || qty < 1) x.errors.push('الكمية يجب أن تكون رقماً صحيحاً موجباً.');
      const key = `${code}|${fromP && fromP.id}|${toP && toP.id}`;
      if (seen.has(key)) x.errors.push(`سطر مكرر (نفس الصنف ونفس الصيدليتين في السطر ${seen.get(key)}).`);
      else seen.set(key, x.index);
      x.code = code; x.fromP = fromP; x.toP = toP; x.qty = qty;
      if (fromP && PFT.product(state, code)) {
        x.calc = PFT.policyCalc(state, fromP.id, code);
        if (!x.calc) x.errors.push(`لا يوجد Stock لهذا الصنف في صيدلية ${fromP.code}.`);
      }
    });
    // Cumulative allocation of the same source units across destinations.
    const bySource = new Map();
    out.filter(x => !x.empty && x.calc && Number.isInteger(x.qty) && x.qty > 0).forEach(x => {
      const k = `${x.fromP.id}|${x.code}`;
      if (!bySource.has(k)) bySource.set(k, { calc: x.calc, rows: [], total: 0 });
      const g = bySource.get(k); g.rows.push(x); g.total += x.qty;
    });
    bySource.forEach(g => {
      if (g.total > g.calc.effective) g.rows.forEach(x => x.errors.push(`إجمالي الكمية من صيدلية ${x.fromP.code} لهذا الصنف (${g.total}) يتجاوز المتاح فعلياً (${g.calc.effective}) بعد الالتزامات الحالية.`));
      else if (g.calc.suggested == null || g.total > g.calc.suggested) g.rows.forEach(x => {
        x.needsReason = true;
        if (!String(x.row.overReason || '').trim()) x.errors.push(`الكمية أعلى من المقترحة (${g.calc.suggested == null ? 'غير متاحة' : g.calc.suggested}). اكتب سبب التجاوز.`);
      });
    });
    const valid = out.filter(x => !x.empty);
    const groups = new Map();
    valid.filter(x => !x.errors.length).forEach(x => {
      const k = `${x.fromP.id}>${x.toP.id}`;
      if (!groups.has(k)) groups.set(k, { from: x.fromP, to: x.toP, lines: [] });
      groups.get(k).lines.push({ code: x.code, qty: x.qty, overReason: x.needsReason ? String(x.row.overReason).trim() : null });
    });
    const errors = valid.filter(x => x.errors.length).length;
    return { rows: out, groups: [...groups.values()], ok: valid.length > 0 && errors === 0, errorRows: errors, count: valid.length, units: PFT.sum(valid.filter(x => Number.isInteger(x.qty)), x => x.qty) };
  };

  PFT.createBulk = (state, ctx, { draftId, rows, title }) => {
    const sup = PFT.requireSupervisor(state, ctx);
    const prior = state.bulks.find(b => b.draftId === draftId);
    if (prior) return { duplicate: true, bulk: prior };
    const v = PFT.validateBulk(state, ctx.accountId, rows);
    if (!v.count) PFT.fail('EMPTY_BULK', 'أضف سطراً واحداً على الأقل.');
    if (!v.ok) PFT.fail('INVALID_BULK', `يوجد ${v.errorRows} سطر غير صالح. صححها قبل الإرسال، لن يتم إرسال أي جزء من الدفعة.`);
    const bulk = { id: PFT.nextId(state, 'bulk', 'BT-', 5), draftId, title: String(title || '').trim().slice(0, 120), createdAt: ctx.now, by: ctx.accountId, requestIds: [], rows: v.count, units: v.units };
    v.groups.forEach(g => {
      const req = PFT.newRequest(state, ctx, { fromId: g.to.id, toId: g.from.id, lines: g.lines, origin: 'bulk', bulkId: bulk.id });
      bulk.requestIds.push(req.id);
      PFT.audit(state, ctx, { requestId: req.id, type: 'BULK_CREATED', detail: `تحويل بتوجيه من المشرف ضمن الدفعة ${bulk.id}: ${req.lines.length} صنف، ${PFT.sum(req.lines, l => l.requested)} وحدة من صيدلية ${g.from.code} إلى صيدلية ${g.to.code}.` });
      PFT.notify(state, ctx, [PFT.accountForPharmacy(state, g.from.id)], { type: 'NEW_REQUEST', requestId: req.id, title: 'طلب تحويل جديد بتوجيه من المشرف', body: `${req.id} (${bulk.id}): حوّل ${PFT.sum(req.lines, l => l.requested)} وحدة إلى صيدلية ${g.to.code}.` });
      PFT.notify(state, ctx, [PFT.accountForPharmacy(state, g.to.id)], { type: 'BULK_INFO', requestId: req.id, title: 'تحويل قادم بتوجيه من المشرف', body: `${req.id} (${bulk.id}): ${PFT.sum(req.lines, l => l.requested)} وحدة من صيدلية ${g.from.code}.` });
    });
    state.bulks.push(bulk);
    PFT.audit(state, ctx, { requestId: null, bulkId: bulk.id, type: 'BULK', detail: `تم إنشاء الدفعة ${bulk.id} (${bulk.requestIds.length} طلب) بواسطة ${sup.label}.` });
    return { duplicate: false, bulk };
  };

  PFT.bulkSummary = (state, bulk) => {
    const rows = bulk.requestIds.map(id => PFT.requestRow(state, PFT.findRequest(state, id)));
    const t = { requested: PFT.sum(rows, r => r.totals.requested), transferred: PFT.sum(rows, r => r.totals.shipped), received: PFT.sum(rows, r => r.totals.received) };
    const done = rows.filter(r => ['Completed', 'Rejected', 'Cancelled'].includes(r.supplier) ).length;
    return {
      bulk, rows, totals: t,
      kpis: { total: rows.length, completed: rows.filter(r => r.status === 'Completed').length, pending: rows.filter(r => r.status === 'Pending Transfer').length,
        delivery: rows.filter(r => r.status === 'Awaiting Delivery').length, rejectedOrPartial: rows.filter(r => r.status === 'Rejected' || r.partial).length },
      operationalPct: rows.length ? Math.round(done / rows.length * 100) : 0,
      fulfilmentPct: t.requested ? Math.round(t.transferred / t.requested * 100) : 0
    };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
