/* PROTOTYPE V2 — UI shell state shared by the view modules: store, UI state, atomic actions,
 * toasts, field errors and small rendering helpers. Never loads PharmFlow auth, sync or Supabase code. */
(function (root) {
  'use strict';
  const PFT = root.PFT, K = PFT.ui, esc = K.esc, I = K.icon;
  const store = PFT.createStore();
  store.load();
  const S = () => store.state;
  const now = () => store.now();

  const saved = store.getUi();
  const ui = {
    account: saved.account && PFT.account(S(), saved.account) ? saved.account : 'A001',
    lastPharmacy: saved.lastPharmacy && PFT.account(S(), saved.lastPharmacy) ? saved.lastPharmacy : 'A001',
    welcomed: !!saved.welcomed, navOpen: false, mcMobile: false,
    views: saved.views || {}, sound: !!saved.sound, miniCart: saved.miniCart !== false,
    q: '', product: null, qty: {}, err: {}, expanded: {}, drawer: null, menu: null, modal: null, notifTab: 'all',
    forms: {}, dec: {}, more: {}, rec: {}, admin: {}, dir: {}, rule: null, ruleQ: '', ruleP: 'P002', inc: {}, out: {}, hist: {}, sup: { period: '30' }, phDetail: null, phSearch: '',
    bulk: null, bulkView: null, policy: null, policyItem: '1078456', busy: false
  };
  /* Direct links: #supervisor opens the Supervisor screen, #pharmacy (or #pharmacy-003) a Pharmacy screen. */
  const fromHash = () => {
    const h = String(root.location.hash || '').toLowerCase();
    if (h === '#supervisor') return 'SUP';
    const m = h.match(/^#pharmacy(?:-(\d+))?$/);
    if (m) { const id = m[1] ? 'A' + m[1] : (ui.account !== 'SUP' ? ui.account : ui.lastPharmacy); return PFT.account(S(), id) ? id : 'A001'; }
    return null;
  };
  const hashAcc = fromHash();
  if (hashAcc) { ui.account = hashAcc; ui.welcomed = ui.welcomed || false; }
  if (ui.account !== 'SUP') ui.lastPharmacy = ui.account;
  const persistUi = () => {
    if (ui.account !== 'SUP') ui.lastPharmacy = ui.account;
    store.setUi({ account: ui.account, lastPharmacy: ui.lastPharmacy, welcomed: ui.welcomed, views: ui.views, sound: ui.sound, miniCart: ui.miniCart });
    const want = ui.account === 'SUP' ? '#supervisor' : '#pharmacy-' + ui.account.slice(1);
    if (root.location.hash !== want && root.history && root.history.replaceState) root.history.replaceState(null, '', want);
  };
  const isMobile = () => root.matchMedia('(max-width: 760px)').matches;
  const me = () => PFT.account(S(), ui.account);
  const myPid = () => me().pharmacyId;
  const isSup = () => me().role === 'supervisor';
  const view = () => ui.views[ui.account] || (isSup() ? 'overview' : 'find');
  const setView = (v) => { ui.views[ui.account] = v; ui.drawer = null; persistUi(); };

  /* Entry animations only for elements that were not on screen in the previous render. */
  const seen = { prev: new Set(), now: new Set() };
  const fresh = (key) => { seen.now.add(key); return seen.prev.has(key) ? '' : ' anim'; };

  /* ---------- toasts (side accent by tone, Arabic content) ---------- */
  const toastBox = document.createElement('div');
  toastBox.className = 'toasts'; toastBox.setAttribute('role', 'status'); toastBox.setAttribute('aria-live', 'polite');
  let audioCtx = null;
  function beep() {
    if (!ui.sound) return;
    try {
      audioCtx = audioCtx || new (root.AudioContext || root.webkitAudioContext)();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.0001;
      o.connect(g); g.connect(audioCtx.destination);
      const t = audioCtx.currentTime;
      g.gain.exponentialRampToValueAtTime(0.08, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.start(t); o.stop(t + 0.26);
    } catch (e) { /* sound is optional */ }
  }
  function toast(title, body, tone) {
    const t = document.createElement('div');
    tone = tone || 'green';
    t.className = 'toast t-' + tone;
    const icon = { green: 'check', red: 'alert', amber: 'alert', blue: 'info', purple: 'truck', teal: 'box', bell: 'bell' }[tone] || 'check';
    t.innerHTML = `<span class="tIcon">${I(icon)}</span><div class="grow">${K.ar(title, 'tTitle')}${body ? `<div class="tBody">${K.ar(body)}</div>` : ''}</div>`;
    toastBox.appendChild(t);
    while (toastBox.children.length > 2) toastBox.firstChild.remove();
    if (tone === 'bell') beep();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 220); }, tone === 'red' ? 5600 : 3600);
  }

  /** Runs one domain operation atomically. Errors go next to the field (scope:field) and into a toast. */
  function act(op, input, ok, scope) {
    if (scope) Object.keys(ui.err).forEach(k => { if (k.startsWith(scope + ':')) delete ui.err[k]; });
    try {
      const res = store.run(op, ui.account, input);
      if (ok) { const m = typeof ok === 'function' ? ok(res) : ok; if (m) toast(m[0], m[1], m[2]); }
      return res || true;
    } catch (e) {
      if (e instanceof PFT.DomainError) {
        if (scope) ui.err[scope + ':' + (e.field || '_')] = e.message;
        toast('لم يتم تنفيذ الإجراء', e.message, 'red');
        return null;
      }
      throw e;
    }
  }
  const fe = (scope, field) => { const m = ui.err[scope + ':' + (field || '_')]; return m ? `<div class="fieldErr">${K.ar(m)}</div>` : ''; };
  const hasErr = (scope, field) => !!ui.err[scope + ':' + (field || '_')];

  const get = (obj, path) => path.split('|').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  const set = (obj, path, v) => { const ks = path.split('|'); let o = obj; ks.slice(0, -1).forEach(k => { o = o[k] = o[k] || {}; }); o[ks[ks.length - 1]] = v; };

  const pageHead = (title, sub, right) => `<div class="pageHead"><div class="grow"><h1>${K.arOf(title) ? `<span class="arTitle" dir="rtl" lang="ar">${K.arOf(title)}</span><small class="enTitle">${title}</small>` : title}</h1>${K.HINT[title] ? `<p class="arHint" dir="rtl" lang="ar">${I('info')}${K.ar(K.HINT[title])}</p>` : sub ? `<p>${sub}</p>` : ''}</div>${right || ''}</div>`;
  const btn = (label, act, opts) => {
    opts = opts || {};
    const attrs = Object.keys(opts.data || {}).map(k => ` data-${k}="${esc(opts.data[k])}"`).join('');
    return `<button type="button" class="btn ${opts.cls || ''}" data-act="${act}"${attrs}${opts.disabled ? ' disabled' : ''}${opts.title || K.BTN[label] ? ` title="${esc(opts.title || label)}"` : ''}${opts.id ? ` id="${opts.id}"` : ''}>${opts.icon ? I(opts.icon) : ''}${opts.html || (K.BTN[label] ? `<span dir="rtl" lang="ar" class="btnAr">${K.BTN[label]}</span>` : esc(label))}</button>`;
  };
  const addBtn = (label, act, opts) => btn(label, act, Object.assign({ icon: 'plus' }, opts, { cls: 'add ' + ((opts && opts.cls) || '') }));
  const trashBtn = (act, data, label) => `<button type="button" class="trash" data-act="${act}" ${Object.keys(data).map(k => `data-${k}="${esc(data[k])}"`).join(' ')} title="${esc(label || 'Remove')}" aria-label="${esc(label || 'Remove')}">${I('trash')}</button>`;
  const seg = (bind, options, val) => `<div class="seg" role="group">${options.map(([v, l]) => `<button type="button" class="${String(val) === String(v) ? 'on' : ''}" data-act="setVal" data-path="${bind}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
  const pharmOptions = (val, ph, exclude) => `<option value="">${esc(ph || 'كل الصيدليات')}</option>` + PFT.regionPharmacies(S(), me().regionId).filter(p => p.id !== exclude)
    .map(p => `<option value="${p.id}" ${p.id === val ? 'selected' : ''}>صيدلية ${esc(p.code)}</option>`).join('');
  const statusOptions = (val, list) => `<option value="">كل الحالات</option>` + (list || PFT.STATUSES).map(s => `<option value="${esc(s)}" ${s === val ? 'selected' : ''}>${esc(K.arOf(s) || s)}</option>`).join('');
  const empty = (title, body, icon) => `<div class="empty">${I(icon || 'info')}<strong>${esc(title)}</strong>${body ? `<span>${body}</span>` : ''}</div>`;
  const rowsOf = () => PFT.visibleRequests(S(), ui.account).map(r => PFT.requestRow(S(), r));

  /** Action registry populated by each view module. */
  const A = {};
  PFT.app = { store, S, now, ui, persistUi, fromHash, isMobile, me, myPid, isSup, view, setView, fresh, seen, toast, beep, act, fe, hasErr, get, set,
    pageHead, btn, addBtn, trashBtn, seg, pharmOptions, statusOptions, empty, rowsOf, A, V: {}, toastBox };
})(window);
