/* PROTOTYPE — supervisor administrative actions. Never approves, ships or rewrites quantities. */
(function (root) {
  'use strict';
  const PFT = root.PFT;
  const parties = (state, req) => [PFT.accountForPharmacy(state, req.fromId), PFT.accountForPharmacy(state, req.toId)];

  PFT.addComment = (state, ctx, { requestId, text }) => {
    const req = PFT.findRequest(state, requestId);
    const a = PFT.account(state, ctx.accountId);
    const involved = a && a.role === 'pharmacy' && [req.fromId, req.toId].includes(a.pharmacyId);
    if (!involved) PFT.requireSupervisor(state, ctx, req.regionId);
    const body = String(text || '').trim();
    if (!body) PFT.fail('TEXT_REQUIRED', 'Write a comment first.');
    const c = { id: PFT.nextId(state, 'comment', 'C-', 5), at: ctx.now, accountId: ctx.accountId, author: PFT.actorOf(state, ctx.accountId).label, text: body.slice(0, 1000), admin: !involved };
    req.comments.push(c);
    PFT.audit(state, ctx, { requestId, type: c.admin ? 'ADMIN_COMMENT' : 'COMMENT', detail: `${c.admin ? 'Administrative comment' : 'Comment'}: ${c.text}` });
    const to = c.admin ? parties(state, req) : [...parties(state, req), ...PFT.supervisorsFor(state, req.regionId)];
    PFT.notify(state, ctx, to, { type: 'REVIEW', requestId, pharmacyId: null, title: `${c.admin ? 'Supervisor comment' : 'New comment'} on ${requestId}`, body: c.text });
    return c;
  };

  PFT.requestReconsideration = (state, ctx, { requestId, note }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requireSupervisor(state, ctx, req.regionId);
    if (req.cancelled || !req.respondedAt) PFT.fail('NOT_ELIGIBLE', 'Reconsideration applies to answered requests only.');
    if (!req.lines.some(l => l.approved < l.requested && !l.closedQty)) PFT.fail('NOT_ELIGIBLE', 'There are no rejected or partially approved items to reconsider.');
    if (req.reconsideration && req.reconsideration.status === 'open') PFT.fail('ALREADY_OPEN', 'A reconsideration is already open.');
    const text = String(note || '').trim();
    if (!text) PFT.fail('TEXT_REQUIRED', 'Explain what should be reconsidered.');
    req.reconsideration = { status: 'open', at: ctx.now, by: ctx.accountId, note: text };
    PFT.audit(state, ctx, { requestId, type: 'RECONSIDERATION_REQUESTED', detail: `Supervisor requested reconsideration: ${text}` });
    PFT.notify(state, ctx, parties(state, req), { type: 'REVIEW', requestId, pharmacyId: null, title: `Reconsideration requested · ${requestId}`, body: text });
  };

  PFT.setFlag = (state, ctx, { requestId, flagged, note }) => {
    const req = PFT.findRequest(state, requestId);
    PFT.requireSupervisor(state, ctx, req.regionId);
    const text = String(note || '').trim();
    if (flagged && !text) PFT.fail('TEXT_REQUIRED', 'Add a short note explaining the review flag.');
    if (!!req.flagged === !!flagged) PFT.fail('NO_CHANGE', flagged ? 'Already flagged.' : 'Not flagged.');
    req.flagged = flagged ? { at: ctx.now, by: ctx.accountId, note: text } : null;
    const detail = flagged ? `Flagged for supervisor review: ${text}` : `Review flag cleared${text ? ': ' + text : ''}.`;
    PFT.audit(state, ctx, { requestId, type: flagged ? 'FLAGGED' : 'UNFLAGGED', detail });
    PFT.notify(state, ctx, parties(state, req), { type: 'REVIEW', requestId, pharmacyId: null, title: `${requestId} ${flagged ? 'flagged for review' : 'review flag cleared'}`, body: detail });
  };

  /** Configurable prototype IIM rule (prefix + minimum digits). Existing references are never rewritten. */
  PFT.setIimRule = (state, ctx, { prefix, minDigitsAfterPrefix }) => {
    const a = PFT.account(state, ctx.accountId);
    PFT.requireSupervisor(state, ctx, a && a.regionId);
    const p = String(prefix || '').trim();
    const d = PFT.toQty(minDigitsAfterPrefix);
    if (!/^[0-9A-Za-z-]{1,8}$/.test(p)) PFT.fail('INVALID_RULE', 'The prefix may contain letters, digits and hyphens (1–8 characters).');
    if (!Number.isInteger(d) || d < 1 || d > 20) PFT.fail('INVALID_RULE', 'Minimum digits must be between 1 and 20.');
    state.meta.iim = { prefix: p, minDigitsAfterPrefix: d };
    PFT.audit(state, ctx, { requestId: null, type: 'IIM_RULE', detail: `IIM validation rule set to prefix ${p} with at least ${d} digit(s).` });
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
