/* PharmFlow Pharmacy Transfers PROTOTYPE V2 — core primitives.
 * Fictional demo only. No network, no Supabase, no ERP. Domain helpers shared through globalThis.PFT.
 * User-facing messages are Arabic (owner language policy); codes stay English/LTR. */
(function (root) {
  'use strict';
  const PFT = root.PFT = root.PFT || {};

  class DomainError extends Error {
    constructor(code, message, field) { super(message); this.code = code; this.field = field || null; }
  }
  PFT.DomainError = DomainError;
  PFT.fail = (code, message, field) => { throw new DomainError(code, message, field); };

  /** Reasons for rejected or reduced quantities (owner-approved Arabic list). */
  PFT.REASONS = Object.freeze([
    { id: 'INSUFFICIENT', label: 'الكمية غير كافية' },
    { id: 'NOT_AVAILABLE', label: 'الصنف غير متوفر' },
    { id: 'NEEDED_LOCALLY', label: 'الصنف مطلوب للصيدلية' },
    { id: 'NEAR_EXPIRY', label: 'قرب انتهاء الصلاحية' },
    { id: 'DAMAGED', label: 'الصنف تالف' },
    { id: 'OTHER', label: 'سبب آخر' }
  ]);
  /** Choice for a quantity difference that is approved but sent later (not a rejection). */
  PFT.DEFER = Object.freeze({ id: 'DEFER', label: 'سيتم التحويل لاحقاً' });
  PFT.DISCREPANCY_REASONS = Object.freeze([
    { id: 'SHORT_CONFIRMED', label: 'نقص مؤكد في الكمية المستلمة' },
    { id: 'DAMAGED_TRANSIT', label: 'تلف أثناء النقل' },
    { id: 'COUNT_ERROR', label: 'خطأ في العد عند التحويل' },
    { id: 'OTHER', label: 'سبب آخر' }
  ]);
  PFT.CANCEL_REASONS = Object.freeze([
    { id: 'NO_LONGER_NEEDED', label: 'لم يعد الصنف مطلوباً' },
    { id: 'SOURCED_ELSEWHERE', label: 'تم توفيره من صيدلية أخرى' },
    { id: 'ENTERED_IN_ERROR', label: 'تم إدخال الطلب بالخطأ' },
    { id: 'OTHER', label: 'سبب آخر' },
    { id: 'SUPERVISOR', label: 'بقرار من المشرف', supervisorOnly: true }
  ]);
  /** Supervisor administrative actions (single contextual "إجراء إداري" button). */
  PFT.ADMIN_TYPES = Object.freeze({
    NOTE: { label: 'إضافة ملاحظة', desc: 'ملاحظة تظهر للصيدليتين ولا تتطلب رداً.', needsReply: false },
    CLARIFY: { label: 'طلب توضيح', desc: 'تطلب من الصيدلية المحوِّلة توضيح سبب الرفض أو التخفيض.', needsReply: true },
    REVIEW: { label: 'إعادة مراجعة الطلب', desc: 'تطلب من الصيدلية المحوِّلة مراجعة قرارها، ويمكنها رفع الكمية أو الإبقاء على القرار.', needsReply: true },
    INSTRUCT: { label: 'توجيه بالتحويل', desc: 'توجيه موثق بكمية محددة لصنف مرفوض أو مخفض. لا يعني أن التحويل تم فعلياً.', needsReply: true },
    AUDIT: { label: 'تسجيل ملاحظة رقابية', desc: 'ملاحظة داخلية للمشرف فقط ولا تظهر للصيدليات.', needsReply: false }
  });
  PFT.ADMIN_STATE = Object.freeze({ review: 'قيد المراجعة', waiting: 'بانتظار الرد', done: 'تم الإجراء' });

  PFT.reasonLabel = (list, id) => (id === 'DEFER' ? PFT.DEFER.label : (list.find(r => r.id === id) || { label: id || '' }).label);

  /** Validates a predefined reason plus optional note; Other Reason requires text. */
  PFT.checkReason = (list, reasonId, note, what, field) => {
    if (!reasonId || !list.some(r => r.id === reasonId)) PFT.fail('REASON_REQUIRED', `اختر السبب ${what}.`, field);
    const text = String(note || '').trim();
    if (reasonId === 'OTHER' && !text) PFT.fail('REASON_TEXT_REQUIRED', `اكتب توضيحاً للسبب ${what} (سبب آخر).`, field);
    return { reason: reasonId, note: text.slice(0, 500) };
  };

  PFT.toQty = (v) => {
    if (typeof v === 'string') v = v.trim();
    if (v === '' || v === null || v === undefined) return NaN;
    const n = Number(v);
    return Number.isInteger(n) ? n : NaN;
  };
  PFT.pad = (n, w) => String(n).padStart(w, '0');
  PFT.nextId = (state, kind, prefix, width) => {
    state.meta.seq[kind] = (state.meta.seq[kind] || 0) + 1;
    return `${prefix}${PFT.pad(state.meta.seq[kind], width)}`;
  };
  /** Stable pseudo-random factor in [min, max] for a key (simulated data that never changes between renders). */
  PFT.hashFactor = (key, min, max) => {
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
    return min + ((h >>> 0) % 1000) / 1000 * (max - min);
  };
  PFT.sum = (arr, f) => arr.reduce((t, x) => t + (f ? f(x) : x), 0);

  PFT.account = (state, id) => state.accounts.find(a => a.id === id) || null;
  PFT.pharmacy = (state, id) => state.pharmacies.find(p => p.id === id) || null;
  PFT.pharmacyByCode = (state, code) => state.pharmacies.find(p => p.code === String(code || '').trim()) || null;
  PFT.product = (state, code) => state.products.find(p => p.code === code) || null;
  PFT.pLabel = (state, id) => { const p = PFT.pharmacy(state, id); return p ? `${p.code}` : id; };
  PFT.accountForPharmacy = (state, pharmacyId) => (state.accounts.find(a => a.pharmacyId === pharmacyId) || {}).id || null;
  PFT.supervisorsFor = (state, regionId) => state.accounts.filter(a => a.role === 'supervisor' && a.regionId === regionId).map(a => a.id);
  PFT.actorOf = (state, accountId) => {
    const a = PFT.account(state, accountId);
    return a ? { label: a.label, operator: a.operator } : { label: 'System', operator: 'System' };
  };

  PFT.audit = (state, ctx, entry) => {
    const actor = PFT.actorOf(state, ctx.accountId);
    const id = PFT.nextId(state, 'audit', 'AU-', 6);
    state.audit.push(Object.assign({ id, at: ctx.now, accountId: ctx.accountId, actor: actor.label, operator: actor.operator }, entry));
    return id;
  };

  /** One consolidated notification per event per recipient account (never to the actor). */
  PFT.notify = (state, ctx, accountIds, n) => {
    [...new Set(accountIds)].filter(Boolean).forEach(to => {
      if (to === ctx.accountId) return;
      state.notifications.push(Object.assign({ id: PFT.nextId(state, 'notif', 'N-', 6), to, at: ctx.now, read: false }, n));
    });
  };

  PFT.requirePharmacy = (state, ctx, pharmacyId) => {
    const a = PFT.account(state, ctx.accountId);
    if (!a || a.role !== 'pharmacy' || a.pharmacyId !== pharmacyId) PFT.fail('FORBIDDEN', 'هذا الحساب التجريبي لا يملك صلاحية هذا الإجراء.');
    return a;
  };
  PFT.requireSupervisor = (state, ctx, regionId) => {
    const a = PFT.account(state, ctx.accountId);
    if (!a || a.role !== 'supervisor' || (regionId && a.regionId !== regionId)) PFT.fail('FORBIDDEN', 'هذا الإجراء متاح للمشرف المسؤول عن المنطقة فقط.');
    return a;
  };
  PFT.findRequest = (state, id) => state.requests.find(r => r.id === id) || PFT.fail('NOT_FOUND', `الطلب ${id} غير موجود.`);
  PFT.findShipment = (state, id) => state.shipments.find(s => s.id === id) || PFT.fail('NOT_FOUND', `التحويل ${id} غير موجود.`);
  PFT.itemName = (state, code) => (PFT.product(state, code) || { name: code }).name;
})(typeof globalThis !== 'undefined' ? globalThis : this);
