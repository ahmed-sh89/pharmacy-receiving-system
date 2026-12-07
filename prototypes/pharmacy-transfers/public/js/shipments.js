/* PROTOTYPE — IIM shipment registration (many per request), closure of remaining
 * quantities, per-shipment receipt and documented discrepancy resolution.
 * An IIM reference typed here is employee confirmation, never ERP verification. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  /** Configurable prototype rule: known prefix + digits. Final length intentionally not assumed. */
  PFT.validateIim = (state, value) => {
    const ref = String(value == null ? '' : value).trim();
    const rule = state.meta.iim;
    if (!ref) return { ok: false, message: 'Enter the IIM transfer number.' };
    if (!ref.startsWith(rule.prefix)) return { ok: false, message: `IIM transfer numbers start with ${rule.prefix}.` };
    const rest = ref.slice(rule.prefix.length);
    if (!/^\d+$/.test(rest)) return { ok: false, message: `Only digits may follow ${rule.prefix}.` };
    if (rest.length < rule.minDigitsAfterPrefix) return { ok: false, message: `At least ${rule.minDigitsAfterPrefix} digit(s) must follow ${rule.prefix}.` };
    return { ok: true, value: ref };
  };

  PFT.createShipment = (state, ctx, { requestId, iim, lines }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requirePharmacy(state, ctx, req.toId);
    if (req.cancelled) PFT.fail('CANCELLED', 'The request is cancelled.');
    if (!req.respondedAt) PFT.fail('NOT_RESPONDED', 'Respond to the request before registering a shipment.');
    const v = PFT.validateIim(state, iim);
    if (!v.ok) PFT.fail('INVALID_IIM', v.message);
    const dup = state.shipments.find(s => s.iim === v.value);
    if (dup) PFT.fail('DUPLICATE_IIM', `IIM ${v.value} is already registered as ${dup.id} on ${dup.requestId}.`);
    const out = [];
    (lines || []).forEach(x => {
      const line = req.lines.find(l => l.id === x.lineId) || PFT.fail('NO_LINE', 'Unknown request line.');
      if (out.some(o => o.lineId === line.id)) PFT.fail('DUPLICATE_LINE', 'An item appears twice in the shipment.');
      const qty = PFT.toQty(x.qty);
      if (!Number.isInteger(qty) || qty < 0) PFT.fail('INVALID_QTY', 'Shipment quantities must be whole numbers of 0 or more.');
      const m = PFT.lineMetrics(state, req, line);
      if (qty > m.remaining) PFT.fail('OVER_TRANSFER', `${PFT.product(state, line.code).name}: only ${m.remaining} unit(s) remain to transfer.`);
      if (qty > 0) out.push({ lineId: line.id, code: line.code, qty });
    });
    if (!out.length) PFT.fail('EMPTY_SHIPMENT', 'Enter a quantity for at least one item in this shipment.');
    const actor = PFT.actorOf(state, ctx.accountId);
    const sh = { id: PFT.nextId(state, 'shipment', 'SH-', 5), requestId, iim: v.value, fromId: req.toId, toId: req.fromId,
      at: ctx.now, accountId: ctx.accountId, operator: actor.operator, lines: out, receipts: [], resolution: null };
    state.shipments.push(sh);
    const status = PFT.transferStatus(state, req);
    const units = PFT.sum(out, l => l.qty);
    PFT.audit(state, ctx, { requestId, shipmentId: sh.id, type: 'SHIPPED', detail: `Shipment ${sh.id} confirmed with IIM ${sh.iim}: ${out.length} item(s), ${units} unit(s). Transfer status: ${status}.` });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, req.fromId)], {
      type: status === 'Completed' ? 'SHIPPED' : 'PARTIAL_TRANSFER', requestId, pharmacyId: req.toId,
      title: status === 'Completed' ? `${requestId} shipped · IIM ${sh.iim}` : `${requestId} partially shipped · IIM ${sh.iim}`,
      body: `${units} unit(s) in ${out.length} item(s) are on the way from Pharmacy ${PFT.pharmacy(state, req.toId).code}.${status === 'Completed' ? '' : ' More shipments to follow.'}` });
    return sh;
  };

  /** Documented closure of approved quantities that will not be transferred. */
  PFT.closeRemaining = (state, ctx, { requestId, lineIds, reason, note }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requirePharmacy(state, ctx, req.toId);
    const r = PFT.checkReason(PFT.CLOSE_REASONS, reason, note, 'closing the remaining quantity');
    const targets = req.lines.filter(l => (!lineIds || lineIds.includes(l.id)) && PFT.lineMetrics(state, req, l).remaining > 0);
    if (!targets.length) PFT.fail('NOTHING_TO_CLOSE', 'There is no remaining approved quantity to close.');
    const parts = targets.map(l => {
      const qty = PFT.lineMetrics(state, req, l).remaining;
      l.closedQty = (l.closedQty || 0) + qty;
      l.close = { at: ctx.now, by: ctx.accountId, qty, reason: r.reason, note: r.note };
      return `${PFT.product(state, l.code).name} ${qty}`;
    });
    const detail = `Remaining approved quantity closed (${parts.join(', ')}): ${PFT.reasonLabel(PFT.CLOSE_REASONS, r.reason)}${r.note ? ' — ' + r.note : ''}.`;
    PFT.audit(state, ctx, { requestId, type: 'CLOSED_REMAINING', detail });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, req.fromId), ...PFT.supervisorsFor(state, req.regionId)], {
      type: 'CLOSURE', requestId, pharmacyId: req.toId, title: `${requestId} remaining quantity closed`, body: detail });
  };

  PFT.shipmentLineOutstanding = (sh, lineId) => {
    const line = sh.lines.find(l => l.lineId === lineId);
    const rec = PFT.sum(sh.receipts, r => PFT.sum(r.lines.filter(x => x.lineId === lineId), x => x.qty));
    const res = sh.resolution ? (sh.resolution.lines.find(x => x.lineId === lineId) || { qty: 0 }).qty : 0;
    return { shipped: line ? line.qty : 0, received: rec, resolved: res, outstanding: line ? line.qty - rec - res : 0 };
  };

  PFT.confirmReceipt = (state, ctx, { shipmentId, lines }) => {
    const sh = state.shipments.find(s => s.id === shipmentId) || PFT.fail('NOT_FOUND', 'Shipment not found.');
    PFT.requirePharmacy(state, ctx, sh.toId);
    const got = [];
    (lines || []).forEach(x => {
      const o = PFT.shipmentLineOutstanding(sh, x.lineId);
      if (!sh.lines.some(l => l.lineId === x.lineId)) PFT.fail('NO_LINE', 'That item is not in this shipment.');
      const qty = PFT.toQty(x.qty);
      if (!Number.isInteger(qty) || qty < 0) PFT.fail('INVALID_QTY', 'Received quantities must be whole numbers of 0 or more.');
      if (qty > o.outstanding) PFT.fail('OVER_RECEIPT', `Received quantity cannot exceed the ${o.outstanding} unit(s) still outstanding.`);
      if (qty > 0) got.push({ lineId: x.lineId, code: sh.lines.find(l => l.lineId === x.lineId).code, qty });
    });
    if (!got.length) PFT.fail('EMPTY_RECEIPT', 'Enter a received quantity for at least one item.');
    const actor = PFT.actorOf(state, ctx.accountId);
    sh.receipts.push({ id: PFT.nextId(state, 'receipt', 'RC-', 5), at: ctx.now, accountId: ctx.accountId, operator: actor.operator, lines: got });
    const left = PFT.sum(sh.lines, l => PFT.shipmentLineOutstanding(sh, l.lineId).outstanding);
    const units = PFT.sum(got, l => l.qty);
    const detail = left ? `Partial receipt of ${units} unit(s) for ${sh.id} (IIM ${sh.iim}); ${left} unit(s) still outstanding.` : `Receipt confirmed for ${sh.id} (IIM ${sh.iim}): ${units} unit(s); shipment fully received.`;
    PFT.audit(state, ctx, { requestId: sh.requestId, shipmentId, type: 'RECEIVED', detail });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, sh.fromId)], { type: 'RECEIPT', requestId: sh.requestId, pharmacyId: sh.toId,
      title: left ? `${sh.requestId} partially received` : `${sh.requestId} receipt confirmed`, body: detail });
  };

  PFT.resolveDiscrepancy = (state, ctx, { shipmentId, reason, note }) => {
    const sh = state.shipments.find(s => s.id === shipmentId) || PFT.fail('NOT_FOUND', 'Shipment not found.');
    PFT.requirePharmacy(state, ctx, sh.toId);
    if (sh.resolution) PFT.fail('ALREADY_RESOLVED', 'This discrepancy was already resolved.');
    if (!sh.receipts.length) PFT.fail('NO_RECEIPT', 'Confirm what was received before resolving a discrepancy.');
    const lines = sh.lines.map(l => ({ lineId: l.lineId, qty: PFT.shipmentLineOutstanding(sh, l.lineId).outstanding })).filter(l => l.qty > 0);
    if (!lines.length) PFT.fail('NO_DISCREPANCY', 'There is no outstanding difference on this shipment.');
    const r = PFT.checkReason(PFT.DISCREPANCY_REASONS, reason, note, 'the discrepancy');
    sh.resolution = { at: ctx.now, by: ctx.accountId, reason: r.reason, note: r.note, lines };
    const units = PFT.sum(lines, l => l.qty);
    const detail = `Discrepancy of ${units} unit(s) on ${sh.id} (IIM ${sh.iim}) documented: ${PFT.reasonLabel(PFT.DISCREPANCY_REASONS, r.reason)}${r.note ? ' — ' + r.note : ''}.`;
    PFT.audit(state, ctx, { requestId: sh.requestId, shipmentId, type: 'DISCREPANCY', detail });
    const req = PFT.findRequest(state, sh.requestId);
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, sh.fromId), ...PFT.supervisorsFor(state, req.regionId)], {
      type: 'DISCREPANCY', requestId: sh.requestId, pharmacyId: sh.toId, title: `${sh.requestId} receipt discrepancy documented`, body: detail });
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
