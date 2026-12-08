/* PROTOTYPE V3.2 — supervisor availability rule and overrides. The single supervisor intervention is the directive (directives.js).
 * The supervisor never registers a TO, never confirms a transfer and never rewrites history:
 * every action is a linked, auditable record. */
(function (root) {
  'use strict';
  const PFT = root.PFT;
  /** Quantity not yet authorized on a line: requested minus what is approved and not closed (the room a directive may open). */
  PFT.lineGap = (state, req, line) => { const m = PFT.lineMetrics(state, req, line); return Math.max(0, line.requested - (m.approved - m.closed)); };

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
    const rh = input.reservationHours == null || input.reservationHours === '' ? PFT.reservationHours(state) : PFT.toQty(input.reservationHours);
    if (!Number.isInteger(rh) || rh < 1 || rh > 168) PFT.fail('INVALID_POLICY', 'مدة الحجز بين 1 و168 ساعة.', 'reservationHours');
    const categoryCover = {};
    Object.entries(input.categoryCover == null ? cur.categoryCover : input.categoryCover).forEach(([cat, v]) => {
      if (v === '' || v == null) return;
      const n = PFT.toQty(v);
      if (!PFT.CATEGORIES.includes(cat)) PFT.fail('INVALID_POLICY', 'فئة غير معروفة.', 'cat|' + cat);
      if (!Number.isInteger(n) || n < 0 || n > 180) PFT.fail('INVALID_POLICY', `أيام التغطية لفئة ${cat} بين 0 و180.`, 'cat|' + cat);
      categoryCover[cat] = n;
    });
    const pick = p => ({ template: p.template, coverDays: p.coverDays, periodDays: p.periodDays, minUnits: p.minUnits, categoryCover: Object.assign({}, p.categoryCover), reservationHours: p.reservationHours == null ? 24 : p.reservationHours });
    const before = pick(cur);
    state.policy = Object.assign({}, state.policy, { template, coverDays: d, periodDays, minUnits: m, categoryCover, reservationHours: rh, updatedAt: ctx.now, updatedBy: a.label });
    const after = pick(state.policy);
    state.policyHistory.push({ at: ctx.now, by: a.label, from: before, to: after });
    const cats = Object.entries(categoryCover).map(([c, v]) => `${c} ${v} يوم`).join('، ');
    PFT.audit(state, ctx, { requestId: null, type: 'POLICY', detail: `تم تحديث معادلة المتاح: ${PFT.TEMPLATES[template].label}، فترة ${periodDays} يوم، تغطية ${d} يوم، حد أدنى ${m} وحدة، مدة الحجز ${rh} ساعة${cats ? ` (تغطية خاصة: ${cats})` : ''}.` });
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
