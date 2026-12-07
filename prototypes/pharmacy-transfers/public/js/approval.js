/* PROTOTYPE — supplier response (approve / partial / reject per line), cancellation, reconsideration. */
(function (root) {
  'use strict';
  const PFT = root.PFT;

  function decisionOf(approved, requested) {
    if (approved === requested) return 'approved';
    if (approved === 0) return 'rejected';
    return 'partial';
  }

  /** Validates per-line decisions against requested quantity and the physical ceiling. */
  function validateDecisions(state, req, decisions, mode) {
    const byCode = {};
    return req.lines.map(line => {
      const d = decisions.find(x => x.lineId === line.id);
      if (!d) {
        if (mode === 'respond') PFT.fail('LINE_UNDECIDED', 'Every item needs a decision before the response is submitted.');
        return null;
      }
      const approved = PFT.toQty(d.approved);
      if (!Number.isInteger(approved) || approved < 0) PFT.fail('INVALID_QTY', 'Approved quantity must be a whole number of 0 or more.');
      if (approved > line.requested) PFT.fail('OVER_APPROVAL', `Approved quantity cannot exceed the requested ${line.requested} for ${PFT.product(state, line.code).name}.`);
      if (mode === 'revise') {
        const m = PFT.lineMetrics(state, req, line);
        if (approved < line.approved) PFT.fail('NO_DECREASE', 'A revision can only increase an earlier approval.');
        if (line.closedQty && approved > line.approved) PFT.fail('LINE_CLOSED', 'This line was already closed.');
        if (approved < m.shipped) PFT.fail('BELOW_SHIPPED', 'Approved quantity cannot be lower than already transferred.');
      }
      let reason = null, note = String(d.note || '').trim();
      if (approved < line.requested) ({ reason, note } = PFT.checkReason(PFT.REASONS, d.reason, d.note, `${PFT.product(state, line.code).name}`));
      byCode[line.code] = (byCode[line.code] || 0) + approved - (mode === 'revise' ? line.approved : 0);
      const av = PFT.availability(state, req.toId, line.code, { exceptRequestId: req.id });
      const own = mode === 'revise' ? PFT.sum(req.lines.filter(l => l.code === line.code), l => PFT.lineMetrics(state, req, l).remaining) : 0;
      if (byCode[line.code] + own > av.physicalCeiling) PFT.fail('OVER_STOCK', `Only ${av.physicalCeiling} unit(s) of ${PFT.product(state, line.code).name} can be confirmed after other approved reservations.`);
      return { line, approved, reason, note, decision: decisionOf(approved, line.requested) };
    }).filter(Boolean);
  }

  function summary(lines) {
    const c = { approved: 0, partial: 0, rejected: 0 };
    lines.forEach(l => { c[l.decision] += 1; });
    return c;
  }

  PFT.respondToRequest = (state, ctx, { requestId, decisions }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requirePharmacy(state, ctx, req.toId);
    if (req.cancelled) PFT.fail('CANCELLED', 'This request was cancelled by the requesting pharmacy.');
    if (req.respondedAt) PFT.fail('ALREADY_RESPONDED', 'A response was already submitted for this request.');
    const checked = validateDecisions(state, req, decisions || [], 'respond');
    checked.forEach(c => Object.assign(c.line, { approved: c.approved, decision: c.decision, reason: c.reason, note: c.note }));
    req.respondedAt = ctx.now;
    req.respondedBy = ctx.accountId;
    const s = summary(req.lines);
    const units = PFT.sum(req.lines, l => l.approved);
    const kind = s.rejected === req.lines.length ? 'REJECTED' : (s.approved === req.lines.length ? 'APPROVED' : 'PARTIAL');
    const sup = PFT.pharmacy(state, req.toId);
    PFT.audit(state, ctx, { requestId, type: 'RESPONDED', detail: `Response: ${s.approved} approved, ${s.partial} partially approved, ${s.rejected} rejected · ${units} unit(s) approved.`,
      lines: req.lines.map(l => ({ code: l.code, requested: l.requested, approved: l.approved, decision: l.decision, reason: l.reason, note: l.note })) });
    const titles = { APPROVED: `${requestId} fully approved`, PARTIAL: `${requestId} partially approved`, REJECTED: `${requestId} rejected` };
    const to = [PFT.accountForPharmacy(state, req.fromId)];
    if (kind === 'REJECTED') to.push(...PFT.supervisorsFor(state, req.regionId));
    PFT.notify(state, ctx, to, { type: kind, requestId, pharmacyId: req.toId, title: titles[kind],
      body: `Pharmacy ${sup.code}: ${s.approved} approved, ${s.partial} partial, ${s.rejected} rejected · ${units} unit(s) approved.` });
    return { kind };
  };

  PFT.rejectEntireRequest = (state, ctx, { requestId, reason, note }) => {
    const req = PFT.findRequest(state, requestId);
    const r = PFT.checkReason(PFT.REASONS, reason, note, 'the rejection');
    return PFT.respondToRequest(state, ctx, { requestId, decisions: req.lines.map(l => ({ lineId: l.id, approved: 0, reason: r.reason, note: r.note })) });
  };

  PFT.cancelRequest = (state, ctx, { requestId, reason, note }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requirePharmacy(state, ctx, req.fromId);
    if (req.cancelled) PFT.fail('ALREADY_CANCELLED', 'This request is already cancelled.');
    if (req.respondedAt) PFT.fail('ALREADY_RESPONDED', 'The supplying pharmacy already responded. Ask it to close the remaining quantity instead.');
    const r = PFT.checkReason(PFT.CANCEL_REASONS, reason, note, 'the cancellation');
    req.cancelled = { at: ctx.now, by: ctx.accountId, reason: r.reason, note: r.note };
    PFT.audit(state, ctx, { requestId, type: 'CANCELLED', detail: `Cancelled by requester: ${PFT.reasonLabel(PFT.CANCEL_REASONS, r.reason)}${r.note ? ' — ' + r.note : ''}.` });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, req.toId)], { type: 'CANCELLED', requestId, pharmacyId: req.fromId,
      title: `${requestId} cancelled`, body: `Pharmacy ${PFT.pharmacy(state, req.fromId).code} cancelled the request: ${PFT.reasonLabel(PFT.CANCEL_REASONS, r.reason)}.` });
  };

  /** Supplier answers an open supervisor reconsideration: revise upward or keep with a note. */
  PFT.answerReconsideration = (state, ctx, { requestId, revisions, note }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requirePharmacy(state, ctx, req.toId);
    if (!req.reconsideration || req.reconsideration.status !== 'open') PFT.fail('NO_RECONSIDERATION', 'There is no open reconsideration on this request.');
    const changes = validateDecisions(state, req, (revisions || []).filter(r => {
      const l = req.lines.find(x => x.id === r.lineId);
      return l && PFT.toQty(r.approved) !== l.approved;
    }), 'revise');
    const text = String(note || '').trim();
    if (!changes.length && !text) PFT.fail('NOTE_REQUIRED', 'Enter a note explaining why the decision is kept.');
    changes.forEach(c => {
      c.line.history.push({ at: ctx.now, approved: c.line.approved, decision: c.line.decision, reason: c.line.reason, note: c.line.note });
      Object.assign(c.line, { approved: c.approved, decision: c.decision, reason: c.reason, note: c.note });
    });
    req.reconsideration = Object.assign({}, req.reconsideration, { status: changes.length ? 'revised' : 'kept', answeredAt: ctx.now, answer: text });
    const detail = changes.length
      ? `Decision revised after reconsideration: ${changes.map(c => `${PFT.product(state, c.line.code).name} → ${c.approved}/${c.line.requested}`).join(', ')}.${text ? ' Note: ' + text : ''}`
      : `Decision kept after reconsideration. Note: ${text}`;
    PFT.audit(state, ctx, { requestId, type: 'RECONSIDERATION_ANSWERED', detail });
    PFT.notify(state, ctx, [PFT.accountForPharmacy(state, req.fromId), ...PFT.supervisorsFor(state, req.regionId)], {
      type: 'REVIEW', requestId, pharmacyId: req.toId, title: `${requestId} reconsideration answered`, body: detail });
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
