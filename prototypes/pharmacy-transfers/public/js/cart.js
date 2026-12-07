/* PROTOTYPE V2 — per-account Transfer Cart. Suggested Qty is a strict maximum for pharmacy requests,
 * enforced here (never only in the UI): on add, on edit and again immediately before submission. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  PFT.ensureCart = (state, pid) => {
    if (!state.carts[pid]) state.carts[pid] = { draftId: PFT.nextId(state, 'draft', 'D-', 5), lines: [] };
    return state.carts[pid];
  };

  function checkPair(state, requesterId, supplierId, code) {
    const me = PFT.pharmacy(state, requesterId);
    const sup = PFT.pharmacy(state, supplierId);
    if (!sup || sup.regionId !== me.regionId) PFT.fail('OUT_OF_REGION', 'هذه الصيدلية خارج منطقتك.');
    if (sup.id === me.id) PFT.fail('SELF_SUPPLY', 'لا يمكن طلب تحويل من نفس الصيدلية.');
    if (!PFT.product(state, code)) PFT.fail('NO_PRODUCT', 'كود الصنف غير معروف.');
    const c = PFT.policyCalc(state, supplierId, code);
    if (!c) PFT.fail('NO_STOCK', `لا يوجد Stock مسجل لهذا الصنف في صيدلية ${sup.code}.`);
    if (c.missingSales) PFT.fail('MISSING_SALES', `بيانات المبيعات غير متوفرة لهذا الصنف في صيدلية ${sup.code}، لذلك لا يمكن حساب الكمية المقترحة.`);
    return { sup, calc: c };
  }

  /** Cart line limit check. Returns the maximum allowed absolute quantity. */
  PFT.cartLineMax = (state, requesterId, supplierId, code) => {
    const c = PFT.policyCalc(state, supplierId, code);
    return c && c.suggested != null ? c.suggested : 0;
  };

  /** Adds units to the line for product + supplier (never a duplicate line). */
  PFT.addToCart = (state, ctx, { requesterId, supplierId, code, qty }) => {
    PFT.requirePharmacy(state, ctx, requesterId);
    const { sup, calc } = checkPair(state, requesterId, supplierId, code);
    const n = PFT.toQty(qty);
    if (!Number.isInteger(n) || n < 1) PFT.fail('INVALID_QTY', 'أدخل كمية صحيحة لا تقل عن 1.', 'qty');
    const cart = PFT.ensureCart(state, requesterId);
    const existing = cart.lines.find(l => l.supplierId === supplierId && l.code === code);
    const have = existing ? existing.qty : 0;
    if (calc.suggested <= 0) PFT.fail('NO_SUGGESTED', `لا توجد كمية مقترحة متاحة للتحويل من صيدلية ${sup.code}.`, 'qty');
    if (have + n > calc.suggested) {
      const left = Math.max(0, calc.suggested - have);
      PFT.fail('OVER_SUGGESTED', left ? `الحد الأقصى المتاح من صيدلية ${sup.code} هو ${calc.suggested}. يمكنك إضافة ${left} فقط${have ? ` (موجود في السلة ${have})` : ''}.` : `تمت إضافة الحد الأقصى (${calc.suggested}) من صيدلية ${sup.code} لهذا الصنف.`, 'qty');
    }
    if (existing) { existing.qty += n; return { updated: true, line: existing }; }
    const line = { id: PFT.nextId(state, 'cartLine', 'CL-', 6), supplierId, code, qty: n, addedAt: ctx.now };
    cart.lines.push(line);
    return { updated: false, line };
  };

  /** Direct edit of an existing cart line (absolute quantity). */
  PFT.setCartQty = (state, ctx, { requesterId, lineId, qty }) => {
    PFT.requirePharmacy(state, ctx, requesterId);
    const cart = PFT.ensureCart(state, requesterId);
    const line = cart.lines.find(l => l.id === lineId) || PFT.fail('NOT_FOUND', 'السطر غير موجود في قائمة الطلب.');
    const { sup, calc } = checkPair(state, requesterId, line.supplierId, line.code);
    const n = PFT.toQty(qty);
    if (!Number.isInteger(n) || n < 1) PFT.fail('INVALID_QTY', 'أدخل كمية صحيحة لا تقل عن 1.', lineId);
    if (n > calc.suggested) PFT.fail('OVER_SUGGESTED', `الحد الأقصى المتاح من صيدلية ${sup.code} لهذا الصنف هو ${calc.suggested}.`, lineId);
    line.qty = n;
    return { line };
  };

  PFT.removeCartLine = (state, ctx, { requesterId, lineId }) => {
    PFT.requirePharmacy(state, ctx, requesterId);
    const cart = PFT.ensureCart(state, requesterId);
    cart.lines = cart.lines.filter(l => l.id !== lineId);
  };
  PFT.removeCartGroup = (state, ctx, { requesterId, supplierId }) => {
    PFT.requirePharmacy(state, ctx, requesterId);
    const cart = PFT.ensureCart(state, requesterId);
    cart.lines = cart.lines.filter(l => l.supplierId !== supplierId);
  };
  PFT.clearCart = (state, ctx, { requesterId }) => {
    PFT.requirePharmacy(state, ctx, requesterId);
    state.carts[requesterId] = { draftId: PFT.nextId(state, 'draft', 'D-', 5), lines: [] };
  };

  /** Lines that no longer fit the current Suggested Qty (after a policy or stock change). */
  PFT.cartIssues = (state, pid) => {
    const cart = state.carts[pid] || { lines: [] };
    const out = {};
    cart.lines.forEach(l => {
      const c = PFT.policyCalc(state, l.supplierId, l.code);
      const max = c && c.suggested != null ? c.suggested : 0;
      if (l.qty > max) out[l.id] = { max, message: max ? `الكمية تجاوزت الحد الأقصى الحالي (${max}). عدّل الكمية قبل الإرسال.` : 'لم تعد هناك كمية مقترحة متاحة لهذا الصنف. احذف السطر قبل الإرسال.' };
    });
    return out;
  };

  PFT.cartGroups = (state, pid) => {
    const cart = state.carts[pid] || { lines: [] };
    const groups = new Map();
    cart.lines.forEach(l => {
      if (!groups.has(l.supplierId)) groups.set(l.supplierId, { supplier: PFT.pharmacy(state, l.supplierId), lines: [] });
      groups.get(l.supplierId).lines.push(Object.assign({ product: PFT.product(state, l.code), max: PFT.cartLineMax(state, pid, l.supplierId, l.code) }, l));
    });
    const list = [...groups.values()].sort((a, b) => a.supplier.code.localeCompare(b.supplier.code));
    return { groups: list, items: new Set(cart.lines.map(l => l.code)).size, lines: cart.lines.length, units: PFT.sum(cart.lines, l => l.qty), pharmacies: list.length, draftId: cart.draftId };
  };

  function newRequest(state, ctx, { fromId, toId, lines, origin, bulkId, sourceDraftId, supplierScope }) {
    const actor = PFT.actorOf(state, ctx.accountId);
    const id = PFT.nextId(state, 'request', 'TR-', 6);
    const req = {
      id, fromId, toId, regionId: PFT.pharmacy(state, fromId).regionId, origin: origin || 'pharmacy', bulkId: bulkId || null,
      createdAt: ctx.now, createdBy: ctx.accountId, operator: actor.operator, sourceDraftId: sourceDraftId || null, supplierScope: supplierScope || null,
      lines: lines.map(l => ({ id: PFT.nextId(state, 'line', 'L-', 6), code: l.code, requested: l.qty, decision: 'pending', approved: 0, reason: null, note: '', deferred: 0,
        closedQty: 0, close: null, history: [], revisions: [], overReason: l.overReason || null })),
      respondedAt: null, cancelled: null, comments: [], admin: []
    };
    state.requests.push(req);
    return req;
  }
  PFT.newRequest = newRequest;

  /** Idempotent submit. Optional supplierId submits only that pharmacy's group. */
  PFT.submitCart = (state, ctx, { requesterId, draftId, supplierId }) => {
    PFT.requirePharmacy(state, ctx, requesterId);
    const scope = supplierId || '*';
    const prior = state.requests.filter(r => r.sourceDraftId === draftId && (r.supplierScope === scope));
    if (prior.length) return { duplicate: true, requests: prior.map(r => r.id) };
    const cart = PFT.ensureCart(state, requesterId);
    if (cart.draftId !== draftId) PFT.fail('STALE_DRAFT', 'تم تعديل قائمة الطلب. راجعها ثم أرسل مرة أخرى.');
    const lines = cart.lines.filter(l => !supplierId || l.supplierId === supplierId);
    if (!lines.length) PFT.fail('EMPTY_CART', 'قائمة الطلب فارغة.');
    lines.forEach(l => {
      const max = PFT.cartLineMax(state, requesterId, l.supplierId, l.code);
      if (l.qty > max) PFT.fail('OVER_SUGGESTED', `${PFT.itemName(state, l.code)} من صيدلية ${PFT.pLabel(state, l.supplierId)}: الحد الأقصى الحالي ${max}. عدّل الكمية قبل الإرسال.`, l.id);
    });
    const me = PFT.pharmacy(state, requesterId);
    const created = [];
    PFT.cartGroups(state, requesterId).groups.filter(g => !supplierId || g.supplier.id === supplierId).forEach(g => {
      const req = newRequest(state, ctx, { fromId: requesterId, toId: g.supplier.id, lines: g.lines, sourceDraftId: draftId, supplierScope: scope });
      PFT.audit(state, ctx, { requestId: req.id, type: 'SUBMITTED', detail: `تم إرسال طلب التحويل: ${req.lines.length} صنف، ${PFT.sum(req.lines, l => l.requested)} وحدة إلى صيدلية ${g.supplier.code}.` });
      PFT.notify(state, ctx, [PFT.accountForPharmacy(state, g.supplier.id)], { type: 'NEW_REQUEST', requestId: req.id, title: 'طلب تحويل جديد',
        body: `طلب ${req.id} من صيدلية ${me.code}: ${req.lines.length} صنف، ${PFT.sum(req.lines, l => l.requested)} وحدة.` });
      created.push(req.id);
    });
    if (supplierId) {
      cart.lines = cart.lines.filter(l => l.supplierId !== supplierId);
      cart.draftId = PFT.nextId(state, 'draft', 'D-', 5);
    } else state.carts[requesterId] = { draftId: PFT.nextId(state, 'draft', 'D-', 5), lines: [] };
    return { duplicate: false, requests: created };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
