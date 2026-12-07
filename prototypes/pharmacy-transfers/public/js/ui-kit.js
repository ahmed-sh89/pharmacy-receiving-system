/* PROTOTYPE — presentation helpers (formatting, icons, chips). No business rules here. */
(function (root) {
  'use strict';
  const PFT = root.PFT;
  const K = PFT.ui = {};

  K.esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const esc = K.esc;
  K.attr = esc;
  K.fmtDT = (iso) => iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  K.fmtD = (iso) => iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
  K.fmtShort = (iso) => iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
  K.ago = (iso, now) => {
    const m = Math.max(0, Math.round((Date.parse(now) - Date.parse(iso)) / 60000));
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60);
    if (h < 24) return h + ' h ago';
    return Math.round(h / 24) + ' d ago';
  };

  const P = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    cart: '<path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2"/><circle cx="9.5" cy="20" r="1.2"/><circle cx="17.5" cy="20" r="1.2"/>',
    inbox: '<path d="M4 13l2.5-7.5A1.5 1.5 0 0 1 7.9 4.5h8.2a1.5 1.5 0 0 1 1.4 1L20 13v5.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z"/><path d="M4 13h4.5l1.5 2.5h4l1.5-2.5H20"/>',
    send: '<path d="M21 3L10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    building: '<path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16"/><path d="M15 9h4a1 1 0 0 1 1 1v11"/><path d="M8 8h3M8 12h3M8 16h3M3 21h18"/>',
    db: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    chev: '<path d="M9 6l6 6-6 6"/>', down: '<path d="M6 9l6 6 6-6"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>', copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
    msg: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z"/>', truck: '<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
    box: '<path d="M21 8l-9-5-9 5 9 5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>', alert: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17h.01"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.8-4.2L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.8 4.2L21 15"/><path d="M21 20v-5h-5"/>',
    swap: '<path d="M7 4L3 8l4 4"/><path d="M3 8h13"/><path d="M17 20l4-4-4-4"/><path d="M21 16H8"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
  };
  K.icon = (n, cls) => `<svg class="i ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

  K.PHARM_COLORS = { '084': '#0B5ED7', '100': '#0E8C98', '112': '#7C4DE8', '200': '#C27400', '305': '#6B7280' };
  K.pColor = (p) => K.PHARM_COLORS[p.code] || '#475569';
  K.pharm = (p, withName) => `<span class="pharm"><span class="pcode" style="background:${K.pColor(p)}">${esc(p.code)}</span>${withName ? `<span>${esc(p.name)}</span>` : ''}</span>`;

  const TCLS = { 'Pending': 's-pending', 'Approved': 's-approved', 'Partially Approved': 's-partial', 'Partially Transferred': 's-transfer', 'Completed': 's-completed', 'Rejected': 's-rejected', 'Cancelled': 's-cancelled' };
  const RCLS = { 'Not Yet Shipped': 's-notshipped', 'Awaiting Receipt': 's-awaiting', 'Partially Received': 's-partrec', 'Received': 's-received', 'Received · Discrepancy': 's-partrec', 'Not Applicable': 's-na' };
  K.tChip = (s) => `<span class="chip ${TCLS[s] || ''}">${esc(s)}</span>`;
  K.rChip = (s) => `<span class="chip ${RCLS[s] || ''}">${esc(s === 'Not Applicable' ? 'No receipt needed' : s)}</span>`;
  const DEC = { pending: ['Pending decision', 's-pending'], approved: ['Approved', 's-approved'], partial: ['Partially approved', 's-partial'], rejected: ['Rejected', 's-rejected'] };
  K.dChip = (d) => `<span class="chip ${DEC[d][1]}">${DEC[d][0]}</span>`;
  K.STATUS_COLORS = { 'Pending': '#2F6FDB', 'Approved': '#0E9AA7', 'Partially Approved': '#E0A21B', 'Partially Transferred': '#8B5CF6', 'Completed': '#1F9D68', 'Cancelled': '#98A2B3', 'Rejected': '#D64545' };
  K.DIST_ORDER = ['Pending', 'Approved', 'Partially Approved', 'Partially Transferred', 'Completed', 'Cancelled', 'Rejected'];

  K.reasonText = (l) => {
    if (!l.reason) return '';
    return esc(PFT.reasonLabel(PFT.REASONS, l.reason)) + (l.note ? ` — <span class="muted">${esc(l.note)}</span>` : '');
  };
  K.options = (list, sel, placeholder) => `<option value="">${esc(placeholder || 'Select reason…')}</option>` + list.map(r => `<option value="${r.id}" ${r.id === sel ? 'selected' : ''}>${esc(r.label)}</option>`).join('');
  K.copyBtn = (text) => `<button type="button" title="Copy" aria-label="Copy ${esc(text)}" data-act="copy" data-text="${esc(text)}">${K.icon('copy')}</button>`;
  K.iim = (ref) => `<span class="iim">${esc(ref)}${K.copyBtn(ref)}</span>`;
})(typeof globalThis !== 'undefined' ? globalThis : this);
