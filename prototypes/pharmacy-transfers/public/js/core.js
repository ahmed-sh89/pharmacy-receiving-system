/* PharmFlow Pharmacy Transfers PROTOTYPE — core primitives.
 * Fictional demo only. No network, no Supabase, no ERP. Pure in-memory domain
 * helpers shared by every other prototype module through globalThis.PFT. */
(function (root) {
  'use strict';
  const PFT = root.PFT = root.PFT || {};

  class DomainError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  PFT.DomainError = DomainError;
  PFT.fail = (code, message) => { throw new DomainError(code, message); };

  PFT.REASONS = Object.freeze([
    { id: 'INSUFFICIENT_STOCK', label: 'Insufficient Stock' },
    { id: 'NOT_AVAILABLE', label: 'Item Not Available' },
    { id: 'LOCAL_SALES', label: 'Required for Local Sales' },
    { id: 'RESERVED', label: 'Reserved Quantity' },
    { id: 'NEAR_EXPIRY', label: 'Near Expiry' },
    { id: 'DAMAGED', label: 'Damaged Items' },
    { id: 'OTHER', label: 'Other Reason' }
  ]);
  PFT.CLOSE_REASONS = Object.freeze([
    { id: 'STOCK_CHANGED', label: 'Stock No Longer Available' },
    { id: 'NEAR_EXPIRY', label: 'Near Expiry' },
    { id: 'DAMAGED', label: 'Damaged Items' },
    { id: 'REQUESTER_CANCELLED', label: 'Requester No Longer Needs Item' },
    { id: 'OTHER', label: 'Other Reason' }
  ]);
  PFT.DISCREPANCY_REASONS = Object.freeze([
    { id: 'SHORT_CONFIRMED', label: 'Short Shipment Confirmed' },
    { id: 'DAMAGED_TRANSIT', label: 'Damaged in Transit' },
    { id: 'COUNT_ERROR', label: 'Counting Error at Source' },
    { id: 'OTHER', label: 'Other Reason' }
  ]);
  PFT.CANCEL_REASONS = Object.freeze([
    { id: 'NO_LONGER_NEEDED', label: 'No Longer Needed' },
    { id: 'SOURCED_ELSEWHERE', label: 'Sourced Elsewhere' },
    { id: 'ENTERED_IN_ERROR', label: 'Entered in Error' },
    { id: 'OTHER', label: 'Other Reason' }
  ]);
  PFT.reasonLabel = (list, id) => (list.find(r => r.id === id) || { label: id || '' }).label;

  /** Validates a predefined reason plus optional/required note. */
  PFT.checkReason = (list, reasonId, note, what) => {
    if (!reasonId || !list.some(r => r.id === reasonId)) PFT.fail('REASON_REQUIRED', `Select a reason for ${what}.`);
    const text = String(note || '').trim();
    if (reasonId === 'OTHER' && !text) PFT.fail('REASON_TEXT_REQUIRED', `Enter the reason text for ${what} (Other Reason).`);
    return { reason: reasonId, note: text.slice(0, 500) };
  };

  PFT.isQty = (v) => Number.isInteger(v) && v >= 0;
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

  PFT.audit = (state, ctx, entry) => {
    const id = PFT.nextId(state, 'audit', 'AU-', 6);
    const actor = PFT.actorOf(state, ctx.accountId);
    state.audit.push(Object.assign({ id, at: ctx.now, accountId: ctx.accountId, actor: actor.label, operator: actor.operator }, entry));
    return id;
  };

  /** One consolidated notification per event per recipient account. */
  PFT.notify = (state, ctx, accountIds, n) => {
    const ids = [];
    [...new Set(accountIds)].filter(Boolean).forEach(to => {
      if (to === ctx.accountId) return;
      const id = PFT.nextId(state, 'notif', 'N-', 6);
      state.notifications.push(Object.assign({ id, to, at: ctx.now, read: false }, n));
      ids.push(id);
    });
    return ids;
  };

  PFT.account = (state, accountId) => state.accounts.find(a => a.id === accountId) || null;
  PFT.pharmacy = (state, pharmacyId) => state.pharmacies.find(p => p.id === pharmacyId) || null;
  PFT.product = (state, code) => state.products.find(p => p.code === code) || null;
  PFT.accountForPharmacy = (state, pharmacyId) => (state.accounts.find(a => a.pharmacyId === pharmacyId) || {}).id || null;
  PFT.supervisorsFor = (state, regionId) => state.accounts.filter(a => a.role === 'supervisor' && a.regionId === regionId).map(a => a.id);
  PFT.actorOf = (state, accountId) => {
    const a = PFT.account(state, accountId);
    if (!a) return { label: 'System', operator: 'System' };
    return { label: a.label, operator: a.operator };
  };

  /** Context guard: a pharmacy account may only act as its own pharmacy. */
  PFT.requirePharmacy = (state, ctx, pharmacyId) => {
    const a = PFT.account(state, ctx.accountId);
    if (!a || a.role !== 'pharmacy' || a.pharmacyId !== pharmacyId) PFT.fail('FORBIDDEN', 'This demo account cannot act for that pharmacy.');
    return a;
  };
  PFT.requireSupervisor = (state, ctx, regionId) => {
    const a = PFT.account(state, ctx.accountId);
    if (!a || a.role !== 'supervisor' || a.regionId !== regionId) PFT.fail('FORBIDDEN', 'Only the regional supervisor can do this.');
    return a;
  };
  PFT.findRequest = (state, requestId) => state.requests.find(r => r.id === requestId) || PFT.fail('NOT_FOUND', `Request ${requestId} was not found.`);
  PFT.sum = (arr, f) => arr.reduce((t, x) => t + (f ? f(x) : x), 0);
})(typeof globalThis !== 'undefined' ? globalThis : this);
