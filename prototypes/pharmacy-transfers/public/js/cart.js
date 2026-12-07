/* PROTOTYPE — per-account Transfer Cart and request submission (one request per supplier). */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  PFT.ensureCart = (state, pharmacyId) => {
    if (!state.carts[pharmacyId]) state.carts[pharmacyId] = { draftId: PFT.nextId(state, 'draft', 'D-', 5), lines: [] };
    return state.carts[pharmacyId];
  };

  function checkSupplier(state, requesterId, supplierId) {
    const me = PFT.pharmacy(state, requesterId);
    const sup = PFT.pharmacy(state, supplierId);
    if (!sup || sup.regionId !== me.regionId) PFT.fail('OUT_OF_REGION', 'That pharmacy is outside your demo region.');
    if (sup.id === me.id) PFT.fail('SELF_SUPPLY', 'A pharmacy cannot request stock from itself.');
    return sup;
  }

  /** Adds or updates (never duplicates) the line for product + supplying pharmacy. */
  PFT.setCartLine = (state, ctx, { requesterId, supplierId, code, qty }) => {
    PFT.requirePharmacy(state, ctx, requesterId);
    checkSupplier(state, requesterId, supplierId);
    if (!PFT.product(state, code)) PFT.fail('NO_PRODUCT', 'Unknown item code.');
    const n = PFT.toQty(qty);
    if (!Number.isInteger(n) || n < 1) PFT.fail('INVALID_QTY', 'Enter a whole quantity of at least 1.');
    const av = PFT.availability(state, supplierId, code);
    if (!av) PFT.fail('NO_STOCK', 'This pharmacy has no reported stock for the item.');
    if (n > av.estimated) PFT.fail('OVER_AVAILABLE', `Only ${av.estimated} unit(s) are estimated available at Pharmacy ${PFT.pharmacy(state, supplierId).code}.`);
    const cart = PFT.ensureCart(state, requesterId);
    const existing = cart.lines.find(l => l.supplierId === supplierId && l.code === code);
    if (existing) { existing.qty = n; return { updated: true, line: existing }; }
    const line = { id: PFT.nextId(state, 'cartLine', 'CL-', 6), supplierId, code, qty: n, addedAt: ctx.now };
    cart.lines.push(line);
    return { updated: false, line };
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

  PFT.cartGroups = (state, pharmacyId) => {
    const cart = state.carts[pharmacyId] || { lines: [] };
    const groups = new Map();
    cart.lines.forEach(l => {
      if (!groups.has(l.supplierId)) groups.set(l.supplierId, { supplier: PFT.pharmacy(state, l.supplierId), lines: [] });
      groups.get(l.supplierId).lines.push(Object.assign({ product: PFT.product(state, l.code) }, l));
    });
    const list = [...groups.values()].sort((a, b) => a.supplier.code.localeCompare(b.supplier.code));
    return { groups: list, items: cart.lines.length, units: PFT.sum(cart.lines, l => l.qty), pharmacies: list.length, draftId: cart.draftId };
  };

  /** Idempotent: a repeated submit of the same draft returns the original requests. */
  PFT.submitCart = (state, ctx, { requesterId, draftId }) => {
    PFT.requirePharmacy(state, ctx, requesterId);
    const prior = state.requests.filter(r => r.sourceDraftId === draftId);
    if (prior.length) return { duplicate: true, requests: prior.map(r => r.id) };
    const cart = PFT.ensureCart(state, requesterId);
    if (cart.draftId !== draftId) PFT.fail('STALE_DRAFT', 'This cart was already changed. Review it and submit again.');
    if (!cart.lines.length) PFT.fail('EMPTY_CART', 'The cart is empty.');
    cart.lines.forEach(l => {
      const av = PFT.availability(state, l.supplierId, l.code);
      if (!av || l.qty > av.estimated) PFT.fail('OVER_AVAILABLE', `${PFT.product(state, l.code).name} at ${PFT.pharmacy(state, l.supplierId).code}: only ${av ? av.estimated : 0} estimated available now. Adjust the cart.`);
    });
    const me = PFT.pharmacy(state, requesterId);
    const actor = PFT.actorOf(state, ctx.accountId);
    const created = [];
    PFT.cartGroups(state, requesterId).groups.forEach(g => {
      const id = PFT.nextId(state, 'request', 'TR-', 6);
      const req = {
        id, fromId: requesterId, toId: g.supplier.id, regionId: me.regionId,
        createdAt: ctx.now, createdBy: ctx.accountId, operator: actor.operator, sourceDraftId: draftId,
        lines: g.lines.map(l => ({ id: PFT.nextId(state, 'line', 'L-', 6), code: l.code, requested: l.qty, decision: 'pending', approved: 0, reason: null, note: '', closedQty: 0, close: null, history: [] })),
        respondedAt: null, cancelled: null, flagged: null, reconsideration: null, comments: []
      };
      state.requests.push(req);
      PFT.audit(state, ctx, { requestId: id, type: 'SUBMITTED', detail: `Submitted ${req.lines.length} item(s), ${PFT.sum(req.lines, l => l.requested)} unit(s) to Pharmacy ${g.supplier.code}.` });
      PFT.notify(state, ctx, [PFT.accountForPharmacy(state, g.supplier.id)], {
        type: 'NEW_REQUEST', requestId: id, pharmacyId: requesterId,
        title: `New transfer request ${id}`,
        body: `Pharmacy ${me.code} requested ${req.lines.length} item(s) · ${PFT.sum(req.lines, l => l.requested)} units.`
      });
      created.push(id);
    });
    state.carts[requesterId] = { draftId: PFT.nextId(state, 'draft', 'D-', 5), lines: [] };
    return { duplicate: false, requests: created };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
