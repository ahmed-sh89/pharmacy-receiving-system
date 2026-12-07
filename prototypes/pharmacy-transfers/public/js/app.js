/* PROTOTYPE — Pharmacy Transfers UI controller and views.
 * Uses only the in-browser store. It never loads PharmFlow auth, sync or Supabase code. */
(function (root) {
  'use strict';
  const PFT = root.PFT, K = PFT.ui, esc = K.esc, I = K.icon;
  const store = PFT.createStore();
  store.load();
  const S = () => store.state;
  const now = () => store.now();

  const saved = store.getUi();
  const ui = {
    account: saved.account && PFT.account(S(), saved.account) ? saved.account : 'A084',
    views: saved.views || {}, group: saved.group || 'pharmacy',
    q: '', product: null, reqQty: {}, expanded: {}, drawer: null, menu: null, modal: null,
    tab: {}, resp: {}, ship: {}, rec: {}, recon: {}, forms: {}, hist: {}, sup: { filter: null }, showReceipt: false, busy: false
  };
  const persistUi = () => store.setUi({ account: ui.account, views: ui.views, group: ui.group });
  const me = () => PFT.account(S(), ui.account);
  const myPh = () => PFT.pharmacy(S(), me().pharmacyId);
  const isSup = () => me().role === 'supervisor';
  const view = () => ui.views[ui.account] || (isSup() ? 'overview' : 'find');
  const setView = (v) => { ui.views[ui.account] = v; persistUi(); };

  /* Entry animations only for elements that were not on screen in the previous render. */
  let seenPrev = new Set(), seenNow = new Set();
  const fresh = (key) => { seenNow.add(key); return seenPrev.has(key) ? '' : ' anim'; };

  /* ---------- toasts ---------- */
  const toastBox = document.createElement('div');
  toastBox.className = 'toasts'; toastBox.setAttribute('role', 'status'); toastBox.setAttribute('aria-live', 'polite');
  function toast(title, body, kind) {
    const t = document.createElement('div');
    t.className = 'toast' + (kind === 'err' ? ' err' : '');
    t.innerHTML = `${I(kind === 'err' ? 'alert' : kind === 'bell' ? 'bell' : 'check')}<div><b>${esc(title)}</b>${body ? `<div>${esc(body)}</div>` : ''}</div>`;
    toastBox.appendChild(t);
    while (toastBox.children.length > 4) toastBox.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 220); }, kind === 'err' ? 5200 : 3400);
  }

  /** Runs one domain operation atomically; renders on success, explains on failure. */
  function act(op, input, ok) {
    try {
      const res = store.run(op, ui.account, input);
      if (ok) { const m = typeof ok === 'function' ? ok(res) : ok; if (m) toast(m[0], m[1]); }
      return res || true;
    } catch (e) {
      if (e instanceof PFT.DomainError) { toast('Action not completed', e.message, 'err'); render(); return null; }
      throw e;
    }
  }

  /* ---------- generic pieces ---------- */
  const tabs = (name, keys, counts) => `<div class="tabs" role="tablist">${keys.map(k => `<button class="tab ${(ui.tab[name] || keys[0]) === k ? 'on' : ''}" data-act="tab" data-name="${name}" data-key="${k}" role="tab">${esc(PFT.FILTER_LABELS[k])}${counts ? `<span class="c">${counts[k]}</span>` : ''}</button>`).join('')}</div>`;
  const tabOf = (name, def) => ui.tab[name] || def;
  const statusSelect = (bind, list, val, ph) => `<select class="select sm" data-bind="${bind}" data-rr><option value="">${ph}</option>${list.map(s => `<option ${s === val ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>`;
  const pharmSelect = (bind, val, ph) => `<select class="select sm" data-bind="${bind}" data-rr><option value="">${ph}</option>${PFT.regionPharmacies(S(), me().regionId).map(p => `<option value="${p.id}" ${p.id === val ? 'selected' : ''}>Pharmacy ${esc(p.code)} · ${esc(p.name)}</option>`).join('')}</select>`;
  const get = (obj, path) => path.split('|').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  const set = (obj, path, v) => { const ks = path.split('|'); let o = obj; ks.slice(0, -1).forEach(k => { o = o[k] = o[k] || {}; }); o[ks[ks.length - 1]] = v; };

  /* ---------- top bar ---------- */
  function topbar() {
    const a = me();
    const unread = PFT.unreadCount(S(), a.id);
    const avatar = (acc) => acc.role === 'supervisor' ? `<span class="avatar" style="background:var(--navy)">SV</span>` : `<span class="avatar" style="background:${K.pColor(PFT.pharmacy(S(), acc.pharmacyId))}">${esc(acc.pharmacyId.slice(1))}</span>`;
    const sub = (acc) => acc.role === 'supervisor' ? 'Central Demo Region · 4 pharmacies' : `${esc(PFT.pharmacy(S(), acc.pharmacyId).name)} · Demo pharmacy`;
    return `<header class="topbar">
      <div class="brand"><img src="assets/pharmflow-mark.svg" alt=""><div><strong>PharmFlow</strong><span>Pharmacy Transfers</span></div></div>
      <div class="protoPill" title="Interactive prototype. All pharmacies, items and quantities are fictional. No live system is connected."><b>PROTOTYPE</b><span>Fictional demo data · no live connection</span></div>
      <div class="topSpacer"></div>
      <div class="relative">
        <button class="acctBtn" data-act="menu" data-key="acct" aria-haspopup="true" aria-label="Switch demo account">${avatar(a)}<div class="grow"><small>Demo account</small><strong>${esc(a.label)}</strong></div>${I('swap')}</button>
        ${ui.menu === 'acct' ? `<div class="menu${fresh('menu-acct')}" role="menu"><h6>Switch demo account</h6>${S().accounts.map(acc => {
          const n = PFT.unreadCount(S(), acc.id);
          return `<button class="menuItem ${acc.id === a.id ? 'on' : ''}" data-act="switch" data-id="${acc.id}" role="menuitem">${avatar(acc)}<div class="grow"><strong>${esc(acc.label)}</strong><small>${sub(acc)}</small></div>${n ? `<span class="dotCount" title="Unread notifications">${n}</span>` : ''}</button>`;
        }).join('')}<div class="hint" style="padding:8px 10px">Demo identities only. Real PharmFlow sign-in is not used.</div></div>` : ''}
      </div>
      <div class="relative">
        <button class="iconBtn" data-act="menu" data-key="notif" aria-label="Notifications (${unread} unread)">${I('bell')}${unread ? `<span class="badge${fresh('badge-' + a.id + '-' + unread)}">${unread}</span>` : ''}</button>
        ${ui.menu === 'notif' ? notifPanel() : ''}
      </div>
      <button class="iconBtn" data-act="modal" data-key="reset" title="Reset demo data" aria-label="Reset demo data">${I('reset')}</button>
    </header>`;
  }

  const N_ICON = { NEW_REQUEST: ['inbox', 'var(--primary-soft)', 'var(--primary)'], APPROVED: ['check', 'var(--success-soft)', 'var(--success)'], PARTIAL: ['check', 'var(--warning-soft)', '#8A5A00'],
    REJECTED: ['x', 'var(--danger-soft)', 'var(--danger)'], SHIPPED: ['truck', 'var(--violet-soft)', 'var(--violet)'], PARTIAL_TRANSFER: ['truck', 'var(--warning-soft)', '#8A5A00'],
    RECEIPT: ['box', 'var(--success-soft)', 'var(--success)'], REVIEW: ['msg', 'var(--violet-soft)', 'var(--violet)'], CLOSURE: ['flag', 'var(--gray-soft)', '#4A5670'],
    CANCELLED: ['x', 'var(--gray-soft)', '#4A5670'], DISCREPANCY: ['alert', 'var(--danger-soft)', 'var(--danger)'] };
  function notifPanel() {
    const list = PFT.notificationsFor(S(), ui.account);
    return `<div class="menu notifPanel${fresh('menu-notif')}" role="dialog" aria-label="Notifications"><div class="notifHead"><h3>Notifications</h3>${list.some(n => !n.read) ? `<button class="btn xs ghost" data-act="readAll">Mark all read</button>` : ''}</div>
      <div class="notifList">${list.length ? list.map(n => {
        const ic = N_ICON[n.type] || N_ICON.REVIEW;
        return `<button class="nItem ${n.read ? '' : 'unread'}" data-act="openNotif" data-id="${n.id}"><span class="nIcon" style="background:${ic[1]};color:${ic[2]}">${I(ic[0])}</span><div class="grow"><div class="t">${esc(n.title)}</div><div class="b">${esc(n.body)}</div><div class="w">${K.ago(n.at, now())} · ${K.fmtShort(n.at)}</div></div>${n.read ? '' : '<span class="unreadDot" aria-label="Unread"></span>'}</button>`;
      }).join('') : `<div class="empty"><strong>No notifications</strong>Events for this demo account appear here.</div>`}</div></div>`;
  }

  /* ---------- side navigation ---------- */
  function sidenav() {
    const s = S(), v = view();
    const item = (key, icon, label, count, hot) => `<button class="navItem ${v === key ? 'on' : ''}" data-act="nav" data-key="${key}">${I(icon)}<span class="grow">${label}</span>${count ? `<span class="navCount ${hot ? 'hot' : ''}">${count}</span>` : ''}</button>`;
    const ds = s.dataSource;
    let html;
    if (isSup()) {
      const rows = PFT.visibleRequests(s, ui.account).map(r => PFT.requestRow(s, r));
      html = `<h5>Supervisor</h5>${item('overview', 'grid', 'Overview')}${item('transfers', 'list', 'Transfers', rows.filter(PFT.FILTERS.review).length, true)}${item('pharmacies', 'building', 'Pharmacies')}${item('data', 'db', 'Data Management', PFT.isStale(s, now()) ? '!' : '', true)}`;
    } else {
      const pid = me().pharmacyId;
      const cart = PFT.cartGroups(s, pid);
      html = `<h5>Pharmacy Transfers</h5>${item('find', 'search', 'Find Stock')}${item('cart', 'cart', 'Transfer Cart', cart.items)}${item('incoming', 'inbox', 'Incoming Requests', PFT.incoming(s, pid, 'awaiting-response').length, true)}${item('outgoing', 'send', 'Outgoing Requests', PFT.outgoing(s, pid, 'awaiting-receipt').length, true)}${item('history', 'history', 'Transfer History')}`;
    }
    return `<nav class="side" aria-label="Transfers navigation">${html}
      <div class="sideFoot"><strong>Central Demo Region</strong>Stock snapshot ${K.fmtShort(ds.snapshotAt)}<br>Sales period ${K.fmtD(ds.salesPeriod.from)} – ${K.fmtD(ds.salesPeriod.to)} (${ds.salesPeriod.days} days)${PFT.isStale(s, now()) ? '<br><b style="color:var(--danger)">Snapshot is stale</b>' : ''}</div></nav>`;
  }

  const SHORT = { 'awaiting-response': 'Awaiting your response', 'awaiting-shipment': 'Approved · to ship', 'awaiting-iim': 'Awaiting IIM confirmation', 'awaiting-receipt': 'Awaiting your receipt', 'review': 'Requires review' };
  function actionStrip() {
    const list = PFT.actionRequired(S(), ui.account);
    return `<div class="actions"><span class="actionsLabel">${I('alert')}Action required</span>${list.map(a => `<button class="action t-${a.tone} ${a.count ? '' : 'zero'}" title="${esc(a.label)}" data-act="goAction" data-view="${a.view}" data-key="${a.key}"><span class="n">${a.count}</span>${esc(SHORT[a.key] || a.label)}</button>`).join('')}</div>`;
  }

  const pageHead = (title, sub, right) => `<div class="pageHead"><div class="grow"><h1>${title}</h1><p>${sub}</p></div>${right || ''}</div>`;

  /* ---------- Find Stock ---------- */
  function findView() {
    const s = S(), pid = me().pharmacyId;
    const matches = PFT.searchProducts(s, ui.q);
    const product = ui.product ? PFT.product(s, ui.product) : null;
    const showSuggest = ui.q && matches.length && !(product && (product.code === ui.q.trim() || product.gtins.includes(ui.q.trim()) || product.name === ui.q));
    const ds = s.dataSource;
    let results = '';
    if (product) {
      const rows = PFT.stockRows(s, pid, product.code);
      const mine = PFT.availability(s, pid, product.code);
      const demand = PFT.openDemand(s, pid, product.code);
      const cartLines = (s.carts[pid] || { lines: [] }).lines.filter(l => l.code === product.code);
      const sel = PFT.sum(cartLines, l => l.qty);
      const maxEst = Math.max(1, ...rows.map(r => r.estimated));
      results = `<div class="card mt12">
        <div class="product"><div><h2>${esc(product.name)}</h2><div class="metaLine"><span>Item code <b class="mono">${esc(product.code)}</b></span><span>GTIN <b class="mono">${esc(product.gtins[0])}</b></span>
          <span>Your stock <b>${mine ? mine.reported : 0}</b> · sales <b>${mine ? mine.sales : 0}</b></span></div></div>
          <div class="muted" style="text-align:right;font-size:12px">Snapshot <b style="color:var(--text)">${K.fmtShort(ds.snapshotAt)}</b><br>Sales ${K.fmtD(ds.salesPeriod.from)} – ${K.fmtD(ds.salesPeriod.to)} · ${ds.salesPeriod.days} days</div></div>
        <div class="cardBody" style="padding:10px 16px 0">${PFT.isStale(s, now()) ? `<div class="note warn" style="margin-bottom:8px">${I('alert')}<div><b>Stock data is stale.</b> The snapshot is ${Math.floor(PFT.snapshotAgeDays(s, now()))} days old. Confirm quantities with the supplying pharmacy.</div></div>` : ''}
          ${demand.length ? `<div class="note warn" style="margin-bottom:8px">${I('alert')}<div><b>You already have open demand for this item:</b> ${demand.map(d => `<button class="link" data-act="drawer" data-id="${d.requestId}">${d.requestId}</button> (Pharmacy ${PFT.pharmacy(s, d.supplierId).code}, ${d.qty} unit${d.qty === 1 ? '' : 's'}${d.pending ? ', awaiting response' : ''})`).join(', ')}. Check before requesting more.</div></div>` : ''}
          <details class="hint" style="margin-bottom:8px"><summary style="cursor:pointer">How availability and ranking work</summary><div style="padding:6px 0 2px">Estimated available = Reported stock − local cover (the larger of ${s.meta.rule.minShelf} units or ${s.meta.rule.coverDays} days of sales at the reported rate) − quantities already approved or shipped for other transfers since the snapshot. Zero sales never makes every unit transferable. Rows are ranked by: has availability, then zero → low → moderate → fast sales, then estimated quantity. Items in an unsent cart are not reserved. The supplying pharmacy physically confirms the quantity when it approves.</div></details>
        </div>
        <div class="tblWrap"><table class="tbl"><thead><tr><th>Supplying pharmacy</th><th class="num">Reported</th><th class="num">Sales ${ds.salesPeriod.days}d</th><th>Movement</th><th class="num">Reserved</th><th class="num">Est. avail.</th><th class="num">Request</th><th></th></tr></thead><tbody>
        ${rows.length ? rows.map(r => {
          const key = product.code + '|' + r.pharmacy.id;
          const val = ui.reqQty[key] != null ? ui.reqQty[key] : (r.inCart || '');
          return `<tr><td>${K.pharm(r.pharmacy, true)}<div>${r.recommended ? '<span class="reco" style="margin-left:0">Suggested</span> ' : ''}${r.inCart ? `<span class="inCart">${I('cart')} ${r.inCart} in cart</span>` : ''}</div></td>
            <td class="num">${r.reported}</td><td class="num">${r.sales}</td><td><span class="mv mv-${r.movement.id}">${r.movement.label}</span></td>
            <td class="num ${r.reserved ? '' : 'faint'}">${r.reserved}</td>
            <td class="num"><b>${r.estimated}</b><div class="availBar"><i style="width:${Math.round(r.estimated / maxEst * 100)}%"></i></div></td>
            <td class="num"><input class="input sm qty" inputmode="numeric" aria-label="Request quantity from ${r.pharmacy.code}" id="rq-${esc(key)}" data-bind="reqQty|${esc(key)}" value="${esc(val)}" ${r.estimated ? '' : 'disabled'} data-enter="addCart" data-code="${product.code}" data-sup="${r.pharmacy.id}"></td>
            <td><button class="btn sm ${r.inCart ? '' : 'primary'}" data-act="addCart" data-code="${product.code}" data-sup="${r.pharmacy.id}" ${r.estimated ? '' : 'disabled'}>${I(r.inCart ? 'check' : 'plus')}${r.inCart ? 'Update' : 'Add'}</button></td></tr>`;
        }).join('') : `<tr><td colspan="8"><div class="empty"><strong>No other pharmacy in your region reports this item.</strong></div></td></tr>`}
        </tbody></table></div>
        <div class="selTotal">${I('cart')}<span>Selected for this item</span><strong>${sel}</strong><span>unit${sel === 1 ? '' : 's'} from ${cartLines.length} pharmac${cartLines.length === 1 ? 'y' : 'ies'}</span><span class="grow"></span><span class="hint">Only pharmacies in your demo region are shown.</span></div>
      </div>`;
    } else if (!ui.q) {
      results = `<div class="card mt12"><div class="empty" style="padding:44px 16px"><strong>Search one item at a time</strong>Enter an internal item code, item name or GTIN to see which pharmacies in your region can supply it.</div></div>`;
    } else if (!matches.length) {
      results = `<div class="card mt12"><div class="empty"><strong>No item matches “${esc(ui.q)}”.</strong>Internal codes are matched exactly, including leading zeros.</div></div>`;
    }
    return pageHead('Find Stock', 'Search one item, compare supplying pharmacies and split the quantity across them.') + actionStrip() + `<div class="split"><div>
      <div class="card"><div class="cardBody"><div class="searchBox">${I('search')}<input id="q" type="search" autocomplete="off" spellcheck="false" placeholder="Search by internal item code, item name or GTIN" value="${esc(ui.q)}" data-act-input="search" aria-label="Search item"></div>
        ${showSuggest ? `<div class="suggest" role="listbox">${matches.slice(0, 8).map(p => `<button data-act="pick" data-code="${p.code}" role="option"><span class="mono" style="min-width:70px">${esc(p.code)}</span><span class="grow"><b>${esc(p.name)}</b></span><span class="mono faint">${esc(p.gtins[0])}</span></button>`).join('')}</div>` : ''}
        <div class="tryChips">Try <button data-act="try" data-q="0010234">0010234</button><button data-act="try" data-q="Brufen">Brufen</button><button data-act="try" data-q="${esc(s.products[4].gtins[0])}">${esc(s.products[4].gtins[0])}</button></div></div></div>
      ${results}</div>${cartPanel(false)}</div>`;
  }

  /* ---------- Cart ---------- */
  function cartPanel(wide) {
    const pid = me().pharmacyId;
    const c = PFT.cartGroups(S(), pid);
    return `<aside class="card cart ${wide ? 'cartWide' : ''}" id="cart" aria-label="Transfer cart">
      <div class="cartHead">${I('cart')}<h3>Transfer Cart</h3><span class="grow"></span>${c.items ? `<span class="hint">Draft · not reserved</span>` : ''}</div>
      <div class="cartStats"><div><b data-count="cart-items">${c.items}</b><span>Items</span></div><div><b data-count="cart-units">${c.units}</b><span>Units</span></div><div><b data-count="cart-ph">${c.pharmacies}</b><span>Pharmacies</span></div></div>
      <div class="cartBody">${c.groups.length ? c.groups.map(g => {
        const open = ui.expanded['cg-' + g.supplier.id] !== false;
        return `<div class="cGroup${fresh('cg-' + g.supplier.id)}" style="border-left-color:${K.pColor(g.supplier)}"><div class="cGroupHead"><button class="btn xs ghost" data-act="toggle" data-key="cg-${g.supplier.id}" data-default="true" aria-label="Expand group">${I(open ? 'down' : 'chev')}</button>${K.pharm(g.supplier, wide)}<span class="grow">${g.lines.length} item${g.lines.length === 1 ? '' : 's'} · ${PFT.sum(g.lines, l => l.qty)} units</span><button class="btn xs ghost" data-act="rmGroup" data-sup="${g.supplier.id}" title="Remove pharmacy group" aria-label="Remove group ${g.supplier.code}">${I('trash')}</button></div>
          ${open ? g.lines.map(l => `<div class="cLine"><div><div class="nm">${esc(l.product.name)}</div><div class="cd">${esc(l.code)}</div></div>
            <div class="stepper"><button data-act="cartStep" data-id="${l.id}" data-d="-1" aria-label="Decrease">−</button><input id="cq-${l.id}" value="${l.qty}" inputmode="numeric" data-act-change="cartQty" data-id="${l.id}" aria-label="Quantity"><button data-act="cartStep" data-id="${l.id}" data-d="1" aria-label="Increase">+</button></div>
            <button class="btn xs ghost" data-act="rmLine" data-id="${l.id}" aria-label="Remove line">${I('x')}</button></div>`).join('') : ''}</div>`;
      }).join('') : `<div class="empty"><strong>Your cart is empty</strong>Add quantities from Find Stock. Each supplying pharmacy gets its own request.</div>`}</div>
      ${c.groups.length ? `<div class="cartFoot"><button class="btn primary" style="width:100%" data-act="submitCart" data-draft="${c.draftId}" ${ui.busy ? 'disabled' : ''}>${I('send')}Submit ${c.pharmacies} request${c.pharmacies === 1 ? '' : 's'}</button><div class="hint mt8">One independent request per supplying pharmacy. Quantities are reserved only after the supplier approves.</div></div>` : ''}
    </aside>`;
  }
  const cartView = () => pageHead('Transfer Cart', 'Draft requests grouped by supplying pharmacy. Continue searching without losing selections.', `<button class="btn" data-act="nav" data-key="find">${I('search')}Continue searching</button>`) + `<div style="max-width:760px">${cartPanel(true)}</div>`;

  /* ---------- request tables ---------- */
  function linesTable(r) {
    const s = S();
    return `<table class="tbl mini"><thead><tr><th>Item</th><th class="num">Requested</th><th>Decision</th><th class="num">Approved</th><th class="num">Transferred</th><th class="num">Received</th><th class="num">Remaining</th><th>Reason / note</th></tr></thead><tbody>${r.lines.map(l => {
      const m = PFT.lineMetrics(s, r, l);
      const p = PFT.product(s, l.code);
      return `<tr><td><div class="itemName">${esc(p.name)}</div><div class="itemCode">${esc(l.code)}</div></td><td class="num">${l.requested}</td><td>${K.dChip(l.decision)}</td><td class="num">${l.decision === 'pending' ? '—' : l.approved}</td><td class="num">${m.shipped}</td><td class="num">${m.received}</td><td class="num">${m.remaining}</td>
        <td><div class="reason ${l.decision === 'partial' ? 'p' : ''}">${K.reasonText(l)}</div>${l.closedQty ? `<div class="reason p">Closed ${l.closedQty}: ${esc(PFT.reasonLabel(PFT.CLOSE_REASONS, l.close.reason))}${l.close.note ? ' — ' + esc(l.close.note) : ''}</div>` : ''}${l.history.length ? `<div class="hint">Revised from ${l.history[l.history.length - 1].approved} after reconsideration</div>` : ''}</td></tr>`;
    }).join('')}</tbody></table>`;
  }

  function requestTable(rows, mode) {
    if (!rows.length) return `<div class="empty"><strong>Nothing here</strong>No requests match this view.</div>`;
    const pid = isSup() ? null : me().pharmacyId;
    const cp = mode === 'incoming' ? 'Requesting' : mode === 'outgoing' ? 'Supplying' : null;
    return `<div class="tblWrap"><table class="tbl"><thead><tr><th style="width:30px"></th><th>Request</th>${cp ? `<th>${cp}</th>` : '<th>Supplying</th><th>Requesting</th>'}<th>Submitted</th><th class="num">Items</th><th class="num">Req / Appr</th><th>Transfer</th><th>Receipt</th><th>IIM</th><th>Next action</th></tr></thead><tbody>${rows.map(row => {
      const r = row.req, key = 'rq-' + r.id + '-' + mode, open = !!ui.expanded[key];
      const nx = row.next;
      const mine = nx && pid && nx.pharmacyId === pid;
      const iims = row.totals.shipments;
      const cols = mode === 'incoming' ? `<td>${K.pharm(row.from, true)}</td>` : mode === 'outgoing' ? `<td>${K.pharm(row.to, true)}</td>` : `<td>${K.pharm(row.to)}</td><td>${K.pharm(row.from)}</td>`;
      return `<tr class="click" data-act="toggle" data-key="${key}"><td><span class="chev ${open ? 'open' : ''}" style="display:inline-flex">${I('chev')}</span></td>
        <td><button class="link mono" data-act="drawer" data-id="${r.id}">${r.id}</button>${r.flagged ? ` <span class="flag" title="Flagged for review">${I('flag')}</span>` : ''}${r.reconsideration && r.reconsideration.status === 'open' ? ' <span class="chip s-partial plain">Reconsider</span>' : ''}</td>
        ${cols}<td class="muted">${K.fmtShort(r.createdAt)}</td><td class="num">${row.itemCount}</td><td class="num">${row.totals.requested} / ${r.respondedAt ? row.totals.approved : '—'}</td>
        <td>${K.tChip(row.transfer)}</td><td>${K.rChip(row.receipt)}</td>
        <td>${iims.length === 0 ? '<span class="faint">—</span>' : iims.length === 1 ? `<span class="mono">${esc(iims[0].iim)}</span>` : `<span class="chip s-transfer plain">${iims.length} shipments</span>`}</td>
        <td>${nx ? `<span class="${mine ? '' : 'muted'}" style="${mine ? 'font-weight:700;color:var(--primary-dark)' : ''}">${mine ? 'Your action: ' : `Pharmacy ${PFT.pharmacy(S(), nx.pharmacyId).code}: `}${esc(nx.label)}</span>` : '<span class="faint">No action</span>'}</td></tr>
        ${open ? `<tr class="sub"><td colspan="${cp ? 10 : 11}"><div class="subPanel${fresh(key)}">${linesTable(r)}${iims.length ? `<div class="row wrap mt8 mini">${iims.map(sh => `<span class="row" style="gap:6px">${K.iim(sh.iim)}<span class="muted">${sh.id} · ${K.fmtShort(sh.at)} · ${PFT.sum(sh.lines, l => l.qty)} units</span>${K.rChip(PFT.shipmentReceiptStatus(sh))}</span>`).join('')}</div>` : ''}<div class="mt8"><button class="btn sm primary" data-act="drawer" data-id="${r.id}">${I('eye')}Open request</button></div></div></td></tr>` : ''}`;
    }).join('')}</tbody></table></div>`;
  }

  function incomingView() {
    const pid = me().pharmacyId, s = S();
    const keys = ['awaiting-response', 'awaiting-shipment', 'awaiting-iim', 'review', 'completed', 'rejected', 'all'];
    const counts = {}; keys.forEach(k => { counts[k] = PFT.incoming(s, pid, k).length; });
    const f = tabOf('incoming', 'awaiting-response');
    return pageHead('Incoming Requests', 'Requests other pharmacies sent to you. Approve, ship in IIM and record the IIM transfer number.') + actionStrip() +
      `<div class="toolbar">${tabs('incoming', keys, counts)}</div><div class="card">${requestTable(PFT.incoming(s, pid, f), 'incoming')}</div>`;
  }

  function outgoingView() {
    const pid = me().pharmacyId, s = S();
    const keys = ['all', 'awaiting-response', 'approved-open', 'awaiting-receipt', 'completed', 'rejected'];
    const counts = {}; keys.forEach(k => { counts[k] = PFT.outgoing(s, pid, k).length; });
    const f = tabOf('outgoing', 'all');
    const rows = PFT.outgoing(s, pid, f);
    let body;
    if (!rows.length) body = `<div class="card"><div class="empty"><strong>Nothing here</strong>No outgoing requests match this view.</div></div>`;
    else if (ui.group === 'item') {
      body = PFT.groupByItem(s, rows, 'to').map(g => `<div class="card group"><div class="groupHead"><div><div class="itemName" style="font-weight:700">${esc(g.product.name)}</div><div class="itemCode mono faint">${esc(g.product.code)}</div></div><span class="grow"></span>
        <div class="qtyStrip"><span>Requested <b>${g.totals.requested}</b></span><span>Approved <b>${g.totals.approved}</b></span><span>Transferred <b>${g.totals.shipped}</b></span><span>Received <b>${g.totals.received}</b></span></div></div>
        <table class="tbl"><thead><tr><th>Supplying pharmacy</th><th>Request</th><th class="num">Requested</th><th>Decision</th><th class="num">Approved</th><th class="num">Transferred</th><th class="num">Received</th><th>Transfer</th></tr></thead><tbody>
        ${g.parts.map(pt => `<tr><td>${K.pharm(pt.pharmacy, true)}</td><td><button class="link mono" data-act="drawer" data-id="${pt.row.req.id}">${pt.row.req.id}</button></td><td class="num">${pt.metrics.requested}</td><td>${K.dChip(pt.line.decision)}<div class="reason">${K.reasonText(pt.line)}</div></td><td class="num">${pt.line.decision === 'pending' ? '—' : pt.metrics.approved}</td><td class="num">${pt.metrics.shipped}</td><td class="num">${pt.metrics.received}</td><td>${K.tChip(pt.row.transfer)}</td></tr>`).join('')}
        </tbody></table></div>`).join('');
    } else {
      body = PFT.groupByPharmacy(rows, 'to').map(g => {
        const active = g.rows.filter(r => !['Completed', 'Rejected', 'Cancelled'].includes(r.transfer)).length;
        return `<div class="card group"><div class="groupHead">${K.pharm(g.pharmacy, true)}<span class="grow">${g.rows.length} request${g.rows.length === 1 ? '' : 's'} · ${active} active · each request stays independent</span></div>${requestTable(g.rows, 'outgoing')}</div>`;
      }).join('');
    }
    return pageHead('Outgoing Requests', 'Requests you sent. Confirm receipt for each IIM shipment as it arrives.') + actionStrip() +
      `<div class="toolbar">${tabs('outgoing', keys, counts)}<span class="grow"></span><div class="tabs"><button class="tab ${ui.group === 'pharmacy' ? 'on' : ''}" data-act="group" data-key="pharmacy">${I('building')}Group by pharmacy</button><button class="tab ${ui.group === 'item' ? 'on' : ''}" data-act="group" data-key="item">${I('box')}Group by item</button></div></div>${body}`;
  }

  /* ---------- History ---------- */
  function historyView() {
    const s = S(), h = ui.hist[ui.account] = ui.hist[ui.account] || {};
    const rows = PFT.historyRows(s, ui.account, h);
    const sup = isSup();
    const b = (k) => `hist|${ui.account}|${k}`;
    const byPh = new Map(), byItem = new Map();
    rows.forEach(row => {
      const cp = sup ? row.to : (row.direction === 'incoming' ? row.from : row.to);
      const e = byPh.get(cp.id) || { p: cp, n: 0, req: 0, appr: 0, rec: 0 };
      e.n += 1; e.req += row.totals.requested; e.appr += row.totals.approved; e.rec += row.totals.received; byPh.set(cp.id, e);
      row.req.lines.forEach(l => {
        const m = PFT.lineMetrics(s, row.req, l);
        const x = byItem.get(l.code) || { p: PFT.product(s, l.code), req: 0, appr: 0, rej: 0, shp: 0, rec: 0 };
        x.req += m.requested; x.appr += m.approved; x.rej += m.rejected; x.shp += m.shipped; x.rec += m.received; byItem.set(l.code, x);
      });
    });
    return pageHead('Transfer History', 'Every request, decision, IIM shipment and receipt is preserved and searchable.') + `<div class="card">
      <div class="filters">
        <label class="fld">From<input class="input sm" type="date" data-bind="${b('from')}" data-rr value="${esc(h.from || '')}"></label>
        <label class="fld">To<input class="input sm" type="date" data-bind="${b('to')}" data-rr value="${esc(h.to || '')}"></label>
        <label class="fld">Pharmacy${pharmSelect(b('pharmacy'), h.pharmacy, 'All pharmacies')}</label>
        ${sup ? '' : `<label class="fld">Direction<select class="select sm" data-bind="${b('direction')}" data-rr><option value="">Both</option><option value="incoming" ${h.direction === 'incoming' ? 'selected' : ''}>Incoming</option><option value="outgoing" ${h.direction === 'outgoing' ? 'selected' : ''}>Outgoing</option></select></label>`}
        <label class="fld">Item code<input class="input sm mono" data-bind="${b('code')}" data-rr value="${esc(h.code || '')}" placeholder="e.g. 0010234"></label>
        <label class="fld">Item name<input class="input sm" data-bind="${b('name')}" data-rr value="${esc(h.name || '')}"></label>
        <label class="fld">Request ref<input class="input sm mono" data-bind="${b('ref')}" data-rr value="${esc(h.ref || '')}" placeholder="TR-"></label>
        <label class="fld">IIM reference<input class="input sm mono" data-bind="${b('iim')}" data-rr value="${esc(h.iim || '')}" placeholder="2-00"></label>
        <label class="fld">Transfer status${statusSelect(b('transfer'), PFT.TRANSFER_STATUSES, h.transfer, 'Any')}</label>
        <label class="fld">Receipt status${statusSelect(b('receipt'), PFT.RECEIPT_STATUSES, h.receipt, 'Any')}</label>
        <div class="fld" style="justify-content:flex-end"><button class="btn sm" data-act="clearHist">Clear filters</button></div>
      </div>
      <div class="tblWrap"><table class="tbl"><thead><tr><th>Date</th><th>Request</th>${sup ? '<th>Supplying</th><th>Requesting</th>' : '<th>Direction</th><th>Counterparty</th>'}<th class="num">Req</th><th class="num">Appr</th><th class="num">Rej</th><th class="num">Transf</th><th class="num">Recv</th><th>Transfer</th><th>Receipt</th><th>IIM</th></tr></thead><tbody>
      ${rows.length ? rows.map(row => `<tr class="click" data-act="drawer" data-id="${row.req.id}"><td class="muted">${K.fmtShort(row.req.createdAt)}</td><td class="mono"><b>${row.req.id}</b></td>
        ${sup ? `<td>${K.pharm(row.to)}</td><td>${K.pharm(row.from)}</td>` : `<td>${row.direction === 'incoming' ? `<span class="chip plain s-pending">${I('inbox')}Incoming</span>` : `<span class="chip plain s-approved">${I('send')}Outgoing</span>`}</td><td>${K.pharm(row.direction === 'incoming' ? row.from : row.to, true)}</td>`}
        <td class="num">${row.totals.requested}</td><td class="num">${row.totals.approved}</td><td class="num">${row.totals.rejected}</td><td class="num">${row.totals.shipped}</td><td class="num">${row.totals.received}</td><td>${K.tChip(row.transfer)}</td><td>${K.rChip(row.receipt)}</td><td class="mono mini">${row.iims.map(esc).join('<br>') || '<span class="faint">—</span>'}</td></tr>`).join('') : `<tr><td colspan="12"><div class="empty"><strong>No records match these filters.</strong></div></td></tr>`}
      </tbody></table></div></div>
      <div class="row gap12 mt12" style="align-items:flex-start">
        <div class="card grow"><div class="cardHead"><h3>Summary by pharmacy</h3></div><table class="tbl"><thead><tr><th>Pharmacy</th><th class="num">Requests</th><th class="num">Requested</th><th class="num">Approved</th><th class="num">Received</th></tr></thead><tbody>${[...byPh.values()].map(e => `<tr><td>${K.pharm(e.p, true)}</td><td class="num">${e.n}</td><td class="num">${e.req}</td><td class="num">${e.appr}</td><td class="num">${e.rec}</td></tr>`).join('') || '<tr><td colspan="5" class="faint">—</td></tr>'}</tbody></table></div>
        <div class="card grow"><div class="cardHead"><h3>Summary by item</h3></div><table class="tbl"><thead><tr><th>Item</th><th class="num">Requested</th><th class="num">Approved</th><th class="num">Rejected</th><th class="num">Transferred</th><th class="num">Received</th></tr></thead><tbody>${[...byItem.values()].sort((a, c) => c.req - a.req).map(x => `<tr><td><div class="itemName">${esc(x.p.name)}</div><div class="itemCode">${esc(x.p.code)}</div></td><td class="num">${x.req}</td><td class="num">${x.appr}</td><td class="num">${x.rej}</td><td class="num">${x.shp}</td><td class="num">${x.rec}</td></tr>`).join('') || '<tr><td colspan="6" class="faint">—</td></tr>'}</tbody></table></div>
      </div>`;
  }

  /* ---------- Supervisor ---------- */
  function supRows() { return PFT.visibleRequests(S(), ui.account).map(r => PFT.requestRow(S(), r)); }
  function overviewView() {
    const s = S(), rows = supRows();
    const kpis = PFT.supervisorKpis(s, ui.account, rows);
    const dist = PFT.statusDistribution(rows);
    const total = rows.length || 1;
    const ordered = K.DIST_ORDER.map(st => dist.find(d => d.status === st));
    const acts = PFT.pharmacyActivity(s, me().regionId).filter(a => a.mustAct).sort((a, b) => b.mustAct - a.mustAct);
    const needs = rows.filter(r => r.next);
    const rdist = PFT.receiptDistribution(rows);
    return pageHead('Overview', 'Central Demo Region · transfer coordination at a glance. Click any figure to open the matching records.') + `
      <div class="kpis">${kpis.map(k => `<button class="kpi" style="--kc:${{ navy: 'var(--navy)', primary: '#2F6FDB', warning: '#E0A21B', success: '#1F9D68', danger: '#D64545' }[k.tone]}" data-act="kpi" data-key="${k.key}"><span>${esc(k.label)}</span><b data-count="kpi-${k.key}">${k.value}</b><small>${esc(k.hint || 'Open records')}</small></button>`).join('')}</div>
      <div class="ovGrid">
        <div class="card"><div class="cardHead"><h3>Transfer status</h3><span class="grow"></span><span class="hint">${rows.length} requests</span></div><div class="cardBody">
          <div class="dist" role="img" aria-label="Transfer status distribution">${ordered.filter(d => d.count).map(d => `<i style="flex-grow:${d.count};background:${K.STATUS_COLORS[d.status]}" title="${esc(d.status)}: ${d.count} (${Math.round(d.count / total * 100)}%)" data-act="statusFilter" data-key="${esc(d.status)}"></i>`).join('')}</div>
          <div class="legend">${ordered.map(d => `<button data-act="statusFilter" data-key="${esc(d.status)}"><span class="sw" style="background:${K.STATUS_COLORS[d.status]}"></span><span class="grow">${esc(d.status)}</span><b>${d.count}</b><span class="faint" style="width:36px;text-align:right">${Math.round(d.count / total * 100)}%</span></button>`).join('')}</div>
          <button class="btn xs ghost mt8" data-act="toggleReceipt">${I(ui.showReceipt ? 'down' : 'chev')}${ui.showReceipt ? 'Hide' : 'Show'} receipt breakdown</button>
          ${ui.showReceipt ? `<table class="tbl mini mt8"><tbody>${rdist.map(d => `<tr><td>${K.rChip(d.status)}</td><td class="num"><b>${d.count}</b></td></tr>`).join('')}</tbody></table>` : ''}
        </div></div>
        <div class="card"><div class="cardHead"><h3>Who needs to act</h3><span class="grow"></span><span class="hint">${needs.length} open step${needs.length === 1 ? '' : 's'}</span></div><div class="cardBody" style="padding-top:4px">
          <ul class="actList">${acts.length ? acts.map(a => `<li>${K.pharm(a.pharmacy, true)}<span class="grow muted">${needs.filter(r => r.next.pharmacyId === a.pharmacy.id).map(r => esc(r.next.label)).filter((v, i, arr) => arr.indexOf(v) === i).join(' · ')}</span><button class="btn xs" data-act="inspect" data-id="${a.pharmacy.id}">${a.mustAct} open</button></li>`).join('') : '<li class="muted">No pharmacy has an open step.</li>'}</ul>
          <div class="mt8">${PFT.actionRequired(s, ui.account).map(a => `<button class="action t-${a.tone} ${a.count ? '' : 'zero'}" style="margin:4px 6px 0 0;display:inline-flex" data-act="goAction" data-view="transfers" data-key="${a.key}"><span class="n">${a.count}</span>${esc(a.label)}</button>`).join('')}</div>
        </div></div>
      </div>
      <div class="card"><div class="cardHead"><h3>Transfer requests</h3><span class="grow"></span><button class="btn sm" data-act="nav" data-key="transfers">View all & filter ${I('arrow')}</button></div>${requestTable(rows.sort((a, b) => (a.req.createdAt < b.req.createdAt ? 1 : -1)).slice(0, 8), 'sup')}</div>`;
  }

  function transfersView() {
    const sf = ui.sup;
    const b = (k) => `sup|${k}`;
    const rows = PFT.historyRows(S(), ui.account, { from: sf.from, to: sf.to, pharmacy: sf.pharmacy, transfer: sf.status, search: sf.search, filter: sf.filter });
    return pageHead('Transfers', 'All requests in your region. Expand a row for items and shipments, or open the full record.') + `<div class="card">
      <div class="filters" style="grid-template-columns:repeat(5,minmax(0,1fr))">
        <label class="fld">From<input class="input sm" type="date" data-bind="${b('from')}" data-rr value="${esc(sf.from || '')}"></label>
        <label class="fld">To<input class="input sm" type="date" data-bind="${b('to')}" data-rr value="${esc(sf.to || '')}"></label>
        <label class="fld">Pharmacy${pharmSelect(b('pharmacy'), sf.pharmacy, 'All pharmacies')}</label>
        <label class="fld">Status${statusSelect(b('status'), PFT.TRANSFER_STATUSES, sf.status, 'Any status')}</label>
        <label class="fld">Search<input class="input sm" id="supSearch" data-bind="${b('search')}" data-act-input="supSearch" value="${esc(sf.search || '')}" placeholder="Ref, item, code, IIM"></label>
      </div>
      ${sf.filter ? `<div class="row" style="padding:8px 14px;border-bottom:1px solid var(--border-cool)"><span class="hint">Showing</span><span class="chip s-pending plain">${esc(PFT.FILTER_LABELS[sf.filter])}</span><button class="btn xs ghost" data-act="clearSupFilter">${I('x')}Clear</button><span class="grow"></span><span class="hint">${rows.length} request${rows.length === 1 ? '' : 's'}</span></div>` : ''}
      ${requestTable(rows, 'sup')}</div>`;
  }

  function pharmaciesView() {
    const s = S();
    const list = PFT.pharmacyActivity(s, me().regionId);
    return pageHead('Pharmacies', 'Pharmacies assigned to your demo region. Pharmacies outside the region are excluded.') + `<div class="pharmGrid">${list.map(a => `<div class="card pCard">
      <div class="row">${K.pharm(a.pharmacy)}<div class="grow"><b>${esc(a.pharmacy.name)}</b><div class="hint">${a.hasAccount ? 'Demo account available' : 'No demo account'}</div></div>${a.mustAct ? `<span class="chip s-partial">${a.mustAct} to act</span>` : '<span class="chip s-completed">Up to date</span>'}</div>
      <div class="stats"><div><span>Sent req.</span><b>${a.outgoing}</b></div><div><span>Received req.</span><b>${a.incoming}</b></div><div><span>Approval</span><b>${a.approvalRate == null ? '—' : a.approvalRate + '%'}</b></div><div><span>Units shipped</span><b>${a.unitsSent}</b></div><div><span>Units received</span><b>${a.unitsReceived}</b></div><div><span>Open steps</span><b>${a.mustAct}</b></div></div>
      <button class="btn sm" style="width:100%" data-act="inspect" data-id="${a.pharmacy.id}">${I('eye')}Inspect activity</button></div>`).join('')}</div>
      <div class="note info mt12">${I('info')}<div>Approval rate = approved units ÷ requested units on answered incoming requests. Region boundaries and roles are simulated for this demo and do not change PharmFlow permissions.</div></div>`;
  }

  function dataView() {
    const s = S(), d = PFT.dataSourceSummary(s, now());
    const fcls = { Fresh: 's-completed', Ageing: 's-partial', Stale: 's-rejected' }[d.freshness];
    return pageHead('Data Management', 'Stock and sales snapshot used for availability estimates. Simulated: no workbook, ERP or cloud account is connected.') + `
      <div class="dmGrid">
        <div class="card dm"><span>Current data source</span><b>${esc(d.source.label)}</b></div>
        <div class="card dm"><span>Last successful update</span><b>${K.fmtDT(d.lastUpdate)}</b></div>
        <div class="card dm"><span>Inventory snapshot date</span><b>${K.fmtDT(d.snapshotAt)}</b></div>
        <div class="card dm"><span>Sales reporting period</span><b>${K.fmtD(d.salesPeriod.from)} – ${K.fmtD(d.salesPeriod.to)} · ${d.salesPeriod.days} d</b></div>
        <div class="card dm"><span>Pharmacies included</span><b>${d.pharmacies}</b></div>
        <div class="card dm"><span>Products included</span><b>${d.products}</b></div>
        <div class="card dm"><span>Data freshness</span><b><span class="chip ${fcls}">${d.freshness}</span> <span class="hint">${d.ageDays.toFixed(1)} days old</span></b></div>
        <div class="card dm"><span>Stale after</span><b>${s.meta.rule.staleAfterDays} days</b></div>
      </div>
      <div class="row gap12" style="align-items:flex-start">
        <div class="card grow"><div class="cardHead"><h3>Refresh snapshot</h3></div><div class="cardBody">
          <p class="muted" style="margin:0 0 10px">A simulated refresh loads a fictional new snapshot. Shipments registered since the previous snapshot are reflected in the new Reported Stock, so they stop counting as reservations (no double deduction).</p>
          <div class="row wrap"><button class="btn primary" data-act="refresh">${I('refresh')}Run simulated refresh</button><button class="btn" data-act="ageSnap">${I('alert')}Demo: make snapshot 5 days old</button></div>
          <h4 class="mt16" style="margin-bottom:6px;font-size:12px;color:var(--text-soft);text-transform:uppercase;letter-spacing:.07em">Future data sources</h4>
          <ul class="actList">${PFT.DATA_SOURCES.map(x => `<li><span class="grow">${esc(x.label)}</span>${x.status === 'active' ? '<span class="chip s-completed">Active (demo)</span>' : '<span class="chip s-na">Planned · needs separate approval</span>'}</li>`).join('')}</ul>
        </div></div>
        <div class="card grow"><div class="cardHead"><h3>Prototype rules</h3></div><div class="cardBody">
          <div class="mini muted">Availability: reported − max(${s.meta.rule.minShelf} units, ${s.meta.rule.coverDays} days of sales) − active reservations.</div>
          <div class="formGrid mt12" style="grid-template-columns:1fr 1fr">
            <label class="fld">IIM reference prefix<input class="input sm mono" data-bind="forms|iimPrefix" value="${esc(get(ui, 'forms|iimPrefix') ?? s.meta.iim.prefix)}"></label>
            <label class="fld">Minimum digits after prefix<input class="input sm" inputmode="numeric" data-bind="forms|iimDigits" value="${esc(get(ui, 'forms|iimDigits') ?? s.meta.iim.minDigitsAfterPrefix)}"></label>
          </div>
          <div class="row mt8"><button class="btn sm" data-act="saveIim">Save IIM rule</button><span class="hint">Final reference length is not assumed until real examples are provided.</span></div>
        </div></div>
      </div>
      <div class="card mt12"><div class="cardHead"><h3>Import history</h3><span class="grow"></span><span class="hint">Demonstration records</span></div><table class="tbl"><thead><tr><th>Import</th><th>Completed</th><th>Source</th><th>Snapshot</th><th>Sales period</th><th class="num">Pharmacies</th><th class="num">Products</th><th>Status</th><th>By</th></tr></thead><tbody>
        ${d.imports.map(x => `<tr><td class="mono">${x.id}</td><td>${K.fmtShort(x.at)}</td><td>${esc(x.source)}</td><td>${K.fmtShort(x.snapshotAt)}</td><td>${K.fmtD(x.period.from)} – ${K.fmtD(x.period.to)}</td><td class="num">${x.pharmacies}</td><td class="num">${x.products}</td><td><span class="chip s-completed">${x.status}</span></td><td class="muted">${esc(x.by)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }

  /* ---------- Request drawer ---------- */
  function inlineReason(prefix, list, val, title, btn, act, extra) {
    return `<div class="inlineForm${fresh(prefix)}"><b>${title}</b><div class="formGrid"><select class="select sm" data-bind="${prefix}|reason" data-rr>${K.options(list, val.reason)}</select><input class="input sm" data-bind="${prefix}|note" value="${esc(val.note || '')}" placeholder="${val.reason === 'OTHER' ? 'Reason text (required)' : 'Optional note'}"></div>${extra || ''}<div class="row"><button class="btn sm ${act.cls || 'primary'}" data-act="${act.name}" data-id="${act.id}">${btn}</button><button class="btn sm ghost" data-act="formClose" data-key="${prefix.split('|')[1]}">Cancel</button></div></div>`;
  }

  function responseEditor(r) {
    const s = S(), d = ui.resp[r.id] = ui.resp[r.id] || {};
    const undecided = r.lines.filter(l => d[l.id] == null || d[l.id].approved === '' || d[l.id].approved == null).length;
    const rejForm = ui.forms['rejectAll-' + r.id];
    return `<div class="card sec"><div class="cardHead">${I('check')}<h3>Respond to request</h3><span class="grow"></span><button class="btn sm" data-act="approveAll" data-id="${r.id}">${I('check')}Approve all</button><button class="btn sm danger" data-act="formOpen" data-key="rejectAll-${r.id}">${I('x')}Reject entire request</button></div>
      ${rejForm ? `<div class="cardBody">${inlineReason(`forms|rejectAll-${r.id}`, PFT.REASONS, rejForm, 'Reject every item in this request', 'Confirm rejection', { name: 'rejectAll', id: r.id, cls: 'dangerFill' })}</div>` : ''}
      <div class="tblWrap"><table class="tbl editor"><thead><tr><th>Item</th><th class="num">Requested</th><th class="num">Reported</th><th class="num">Est. avail.</th><th>Approve qty</th><th>Decision</th><th style="width:34%">Reason (required if less than requested)</th></tr></thead><tbody>
      ${r.lines.map(l => {
        const av = PFT.availability(s, r.toId, l.code, { exceptRequestId: r.id }) || { reported: 0, estimated: 0 };
        const e = d[l.id] || {};
        const has = e.approved !== '' && e.approved != null;
        const n = PFT.toQty(e.approved);
        const bad = has && (!Number.isInteger(n) || n < 0 || n > l.requested);
        const dec = !has || bad ? null : n === l.requested ? 'approved' : n === 0 ? 'rejected' : 'partial';
        const p = PFT.product(s, l.code);
        return `<tr><td><div class="itemName">${esc(p.name)}</div><div class="itemCode">${esc(l.code)}</div></td><td class="num"><b>${l.requested}</b></td><td class="num">${av.reported}</td><td class="num">${av.estimated}</td>
          <td><input class="input sm qty ${bad ? 'bad' : ''}" id="ap-${l.id}" inputmode="numeric" data-bind="resp|${r.id}|${l.id}|approved" data-rr value="${esc(has ? e.approved : '')}" placeholder="—" aria-label="Approved quantity"><div class="decQuick"><button class="btn xs" data-act="quickDec" data-id="${r.id}" data-line="${l.id}" data-v="${l.requested}">Full</button><button class="btn xs danger" data-act="quickDec" data-id="${r.id}" data-line="${l.id}" data-v="0">Reject</button></div>${bad ? `<div class="hint err">0 – ${l.requested} only</div>` : ''}</td>
          <td>${dec ? K.dChip(dec) : `<span class="chip s-notshipped">Untouched · pending</span>`}</td>
          <td>${dec && dec !== 'approved' ? `<div class="formGrid" style="grid-template-columns:1fr"><select class="select sm" data-bind="resp|${r.id}|${l.id}|reason" data-rr>${K.options(PFT.REASONS, e.reason)}</select><input class="input sm" data-bind="resp|${r.id}|${l.id}|note" value="${esc(e.note || '')}" placeholder="${e.reason === 'OTHER' ? 'Reason text (required)' : 'Optional note'}"></div>` : '<span class="faint">—</span>'}</td></tr>`;
      }).join('')}</tbody></table></div>
      <div class="cardBody row" style="border-top:1px solid var(--border-cool)"><span class="hint ${undecided ? '' : 'ok'}">${undecided ? `${undecided} item${undecided === 1 ? '' : 's'} still need a decision` : 'All items decided'}</span><span class="grow"></span><span class="hint">Approving reserves the quantity for this transfer (coordination only — no ERP change).</span><button class="btn primary" data-act="submitResponse" data-id="${r.id}" ${undecided || ui.busy ? 'disabled' : ''}>${I('send')}Submit response</button></div></div>`;
  }

  function reconsiderEditor(r) {
    const s = S(), d = ui.recon[r.id] = ui.recon[r.id] || {};
    const lines = r.lines.filter(l => l.approved < l.requested && !l.closedQty);
    return `<div class="card sec"><div class="cardHead">${I('msg')}<h3>Answer reconsideration</h3></div><div class="cardBody"><div class="note warn">${I('alert')}<div><b>Supervisor:</b> ${esc(r.reconsideration.note)}</div></div>
      <table class="tbl editor mt8"><thead><tr><th>Item</th><th class="num">Requested</th><th class="num">Current</th><th class="num">Est. avail.</th><th>New approved qty</th><th style="width:36%">Reason if still below requested</th></tr></thead><tbody>${lines.map(l => {
        const av = PFT.availability(s, r.toId, l.code, { exceptRequestId: r.id }) || { estimated: 0 };
        const e = d[l.id] || {};
        return `<tr><td><div class="itemName">${esc(PFT.product(s, l.code).name)}</div><div class="itemCode">${esc(l.code)}</div></td><td class="num">${l.requested}</td><td class="num">${l.approved}</td><td class="num">${av.estimated}</td>
          <td><input class="input sm qty" inputmode="numeric" data-bind="recon|${r.id}|${l.id}|approved" data-rr value="${esc(e.approved != null ? e.approved : l.approved)}"></td>
          <td><div class="formGrid" style="grid-template-columns:1fr"><select class="select sm" data-bind="recon|${r.id}|${l.id}|reason" data-rr>${K.options(PFT.REASONS, e.reason != null ? e.reason : l.reason)}</select><input class="input sm" data-bind="recon|${r.id}|${l.id}|note" value="${esc(e.note != null ? e.note : l.note)}" placeholder="Note"></div></td></tr>`;
      }).join('')}</tbody></table>
      <label class="fld mt8">Reply to supervisor<input class="input sm" data-bind="recon|${r.id}|_note" value="${esc(d._note || '')}" placeholder="Required when the decision is kept"></label>
      <div class="row mt8"><button class="btn primary sm" data-act="answerRecon" data-id="${r.id}" data-mode="revise">Save revised decision</button><button class="btn sm" data-act="answerRecon" data-id="${r.id}" data-mode="keep">Keep decision</button></div></div></div>`;
  }

  function shipmentForm(r) {
    const s = S(), d = ui.ship[r.id] = ui.ship[r.id] || { iim: '', q: {} };
    const v = d.iim ? PFT.validateIim(s, d.iim) : null;
    const dup = v && v.ok && s.shipments.find(x => x.iim === v.value);
    const lines = r.lines.map(l => ({ l, m: PFT.lineMetrics(s, r, l) })).filter(x => x.m.approved > 0);
    const closeF = ui.forms['close-' + r.id];
    return `<div class="card sec"><div class="cardHead">${I('truck')}<h3>Register IIM shipment</h3><span class="grow"></span><button class="btn sm" data-act="fillRemaining" data-id="${r.id}">Select all remaining</button></div><div class="cardBody">
      <div class="note info">${I('info')}<div>Complete <b>Ship/Submit in IIM</b> first, then enter the IIM transfer number here. The number you type is your confirmation; PharmFlow does not verify it with IIM in this prototype.</div></div>
      <div class="row mt12" style="align-items:flex-start"><label class="fld" style="width:240px">IIM transfer number<input class="input mono ${v && (!v.ok || dup) ? 'bad' : ''}" id="iim-${r.id}" data-bind="ship|${r.id}|iim" data-act-input="iimLive" data-id="${r.id}" value="${esc(d.iim)}" placeholder="${esc(s.meta.iim.prefix)}12584" autocomplete="off" spellcheck="false"></label>
        <div class="hint ${v ? (v.ok && !dup ? 'ok' : 'err') : ''}" id="iimHint-${r.id}" style="margin-top:24px">${v ? (v.ok ? (dup ? `Already registered as ${dup.id} on ${dup.requestId}.` : 'Format accepted. Stored exactly as typed.') : esc(v.message)) : `Rule: starts with ${esc(s.meta.iim.prefix)}, digits after the prefix.`}</div></div>
      <table class="tbl mt8"><thead><tr><th>Item</th><th class="num">Approved</th><th class="num">Already transferred</th><th class="num">Closed</th><th class="num">Remaining</th><th class="num">This shipment</th></tr></thead><tbody>${lines.map(({ l, m }) => `<tr><td><div class="itemName">${esc(PFT.product(s, l.code).name)}</div><div class="itemCode">${esc(l.code)}</div></td><td class="num">${m.approved}</td><td class="num">${m.shipped}</td><td class="num">${m.closed || '—'}</td><td class="num"><b>${m.remaining}</b></td>
        <td class="num">${m.remaining ? `<input class="input sm qty" inputmode="numeric" data-bind="ship|${r.id}|q|${l.id}" data-rr value="${esc(d.q[l.id] != null ? d.q[l.id] : '')}" placeholder="0">` : '<span class="chip s-completed">Done</span>'}</td></tr>`).join('')}</tbody></table>
      <div class="row mt12"><button class="btn sm ghost" data-act="formOpen" data-key="close-${r.id}">Close remaining quantity…</button><span class="grow"></span><button class="btn success" data-act="ship" data-id="${r.id}" ${ui.busy ? 'disabled' : ''}>${I('truck')}Confirm shipment</button></div>
      ${closeF ? `<div class="mt8">${inlineReason(`forms|close-${r.id}`, PFT.CLOSE_REASONS, closeF, 'Close every remaining approved quantity (documented, cannot be shipped afterwards)', 'Close remaining', { name: 'closeRemaining', id: r.id, cls: 'dangerFill' })}</div>` : ''}
    </div></div>`;
  }

  function shipmentsSection(r, isReq) {
    const s = S();
    const list = s.shipments.filter(x => x.requestId === r.id);
    if (!list.length) return '';
    return `<div class="sec"><h4>${I('truck')}IIM shipments · ${list.length}</h4>${list.map(sh => {
      const st = PFT.shipmentReceiptStatus(sh);
      const out = sh.lines.map(l => Object.assign({ l }, PFT.shipmentLineOutstanding(sh, l.lineId)));
      const outstanding = PFT.sum(out, o => o.outstanding);
      const rd = ui.rec[sh.id] = ui.rec[sh.id] || {};
      const canReceive = isReq && outstanding > 0;
      const discF = ui.forms['disc-' + sh.id];
      return `<div class="shipCard"><div class="shipHead">${K.iim(sh.iim)}<span class="mono faint">${sh.id}</span><span class="muted mini">${K.fmtShort(sh.at)} · ${esc(sh.operator)}</span><span class="grow"></span>${K.rChip(st)}</div>
        <table class="tbl mini"><thead><tr><th>Item</th><th class="num">Shipped</th><th class="num">Received</th><th class="num">Outstanding</th>${canReceive ? '<th class="num">Receive now</th>' : ''}</tr></thead><tbody>${out.map(o => `<tr><td>${esc(PFT.product(s, o.l.code).name)} <span class="itemCode">${esc(o.l.code)}</span></td><td class="num">${o.shipped}</td><td class="num">${o.received}</td><td class="num">${o.outstanding}${o.resolved ? ` <span class="hint">(${o.resolved} documented short)</span>` : ''}</td>
          ${canReceive ? `<td class="num">${o.outstanding ? `<input class="input sm qty" inputmode="numeric" data-bind="rec|${sh.id}|${o.l.lineId}" data-rr value="${esc(rd[o.l.lineId] != null ? rd[o.l.lineId] : o.outstanding)}">` : '—'}</td>` : ''}</tr>`).join('')}</tbody></table>
        ${sh.receipts.length ? `<div class="cardBody mini muted" style="padding:6px 12px">${sh.receipts.map(rc => `${I('box')} ${rc.id} · ${K.fmtShort(rc.at)} · ${esc(rc.operator)} · ${PFT.sum(rc.lines, x => x.qty)} unit(s) received`).join('<br>')}${sh.resolution ? `<br><span class="reason">${I('alert')} Discrepancy documented: ${esc(PFT.reasonLabel(PFT.DISCREPANCY_REASONS, sh.resolution.reason))}${sh.resolution.note ? ' — ' + esc(sh.resolution.note) : ''} (${PFT.sum(sh.resolution.lines, x => x.qty)} unit(s))</span>` : ''}</div>` : ''}
        ${canReceive ? `<div class="cardBody row" style="padding:8px 12px;border-top:1px solid var(--border-cool)"><span class="hint">Enter what physically arrived. Fewer units keep the difference open.</span><span class="grow"></span>${sh.receipts.length ? `<button class="btn sm ghost" data-act="formOpen" data-key="disc-${sh.id}">Document discrepancy…</button>` : ''}<button class="btn sm success" data-act="receive" data-id="${sh.id}" ${ui.busy ? 'disabled' : ''}>${I('box')}Confirm receipt</button></div>` : ''}
        ${discF ? `<div class="cardBody">${inlineReason(`forms|disc-${sh.id}`, PFT.DISCREPANCY_REASONS, discF, `Close the outstanding ${outstanding} unit(s) as a documented discrepancy`, 'Document discrepancy', { name: 'resolveDisc', id: sh.id, cls: 'dangerFill' })}</div>` : ''}
      </div>`;
    }).join('')}</div>`;
  }

  function drawerView() {
    const s = S();
    const r = s.requests.find(x => x.id === ui.drawer);
    if (!r) return '';
    const row = PFT.requestRow(s, r), t = row.totals, a = me();
    const isSupplier = a.pharmacyId === r.toId, isReq = a.pharmacyId === r.fromId, sup = a.role === 'supervisor';
    const nx = row.next;
    const pct = (v) => (t.requested ? v / t.requested * 100 : 0);
    const cancelF = ui.forms['cancel-' + r.id], commentF = ui.forms['comment-' + r.id], reconF = ui.forms['recon-' + r.id], flagF = ui.forms['flag-' + r.id];
    const tl = PFT.timeline(s, r.id);
    const TL = { SUBMITTED: 'var(--primary)', RESPONDED: 'var(--teal)', SHIPPED: 'var(--violet)', RECEIVED: 'var(--success)', CANCELLED: '#98A2B3', CLOSED_REMAINING: '#98A2B3', DISCREPANCY: 'var(--danger)', FLAGGED: 'var(--danger)', UNFLAGGED: '#98A2B3', ADMIN_COMMENT: 'var(--violet)', COMMENT: 'var(--violet)', RECONSIDERATION_REQUESTED: 'var(--warning-fill)', RECONSIDERATION_ANSWERED: 'var(--teal)' };
    const canReconsider = sup && r.respondedAt && !r.cancelled && r.lines.some(l => l.approved < l.requested && !l.closedQty) && !(r.reconsideration && r.reconsideration.status === 'open');
    return `<div class="scrim${fresh('scrim')}" data-act="closeDrawer"></div><aside class="drawer${fresh('drawer-' + r.id)}" role="dialog" aria-label="Request ${r.id}">
      <div class="drawerHead"><div class="row"><h2>${r.id}</h2><span class="iim" style="padding:0;border:0">${K.copyBtn(r.id)}</span>${K.tChip(row.transfer)}${K.rChip(row.receipt)}${r.flagged ? `<span class="flag">${I('flag')}Flagged</span>` : ''}<span class="grow"></span><button class="iconBtn" data-act="closeDrawer" aria-label="Close">${I('x')}</button></div>
        <div class="route">${K.pharm(row.from, true)}<span>requests from</span>${K.pharm(row.to, true)}<span class="grow"></span><span>Submitted ${K.fmtDT(r.createdAt)} · ${esc(r.operator)}</span></div></div>
      <div class="drawerBody">
        ${nx ? `<div class="note ${(isSupplier || isReq) && nx.pharmacyId === a.pharmacyId ? 'warn' : 'info'}">${I('arrow')}<div><b>${(isSupplier || isReq) && nx.pharmacyId === a.pharmacyId ? 'Your next step' : `Waiting on Pharmacy ${PFT.pharmacy(s, nx.pharmacyId).code}`}:</b> ${esc(nx.label)}</div></div>` : ''}
        ${r.cancelled ? `<div class="note danger">${I('x')}<div><b>Cancelled</b> ${K.fmtDT(r.cancelled.at)} — ${esc(PFT.reasonLabel(PFT.CANCEL_REASONS, r.cancelled.reason))}${r.cancelled.note ? ': ' + esc(r.cancelled.note) : ''}</div></div>` : ''}
        ${r.flagged ? `<div class="note danger">${I('flag')}<div><b>Flagged for supervisor review</b> ${K.fmtShort(r.flagged.at)} — ${esc(r.flagged.note)}</div></div>` : ''}
        ${r.reconsideration ? `<div class="note ${r.reconsideration.status === 'open' ? 'warn' : 'ok'}">${I('msg')}<div><b>Reconsideration ${r.reconsideration.status === 'open' ? 'requested' : r.reconsideration.status === 'revised' ? 'answered · decision revised' : 'answered · decision kept'}</b> — ${esc(r.reconsideration.note)}${r.reconsideration.answer ? `<br>Reply: ${esc(r.reconsideration.answer)}` : ''}</div></div>` : ''}
        <div class="metrics"><div><span>Requested</span><b>${t.requested}</b></div><div><span>Approved</span><b>${r.respondedAt ? t.approved : '—'}</b></div><div><span>Rejected</span><b>${r.respondedAt ? t.rejected : '—'}</b></div><div><span>Transferred</span><b>${t.shipped}</b></div><div><span>Received</span><b>${t.received}</b></div><div><span>Remaining</span><b>${t.remaining}</b></div></div>
        <div class="fulfil"><span style="white-space:nowrap">Demand fulfilment <b style="color:var(--text)">${t.fulfillment}%</b></span><div class="bar" title="Received ${t.received}, in transit ${t.inTransit}, remaining ${t.remaining} of ${t.requested} requested"><i style="width:${pct(t.received)}%;background:var(--success)"></i><i style="width:${pct(t.inTransit)}%;background:var(--violet)"></i><i style="width:${pct(t.remaining)}%;background:var(--warning-fill)"></i></div><span class="hint">received · in transit · to ship</span></div>
        ${row.transfer === 'Completed' && row.receipt !== 'Received' ? `<div class="note info">${I('info')}<div>Transfer task is <b>Completed</b> by the supplying pharmacy; physical receipt is tracked separately (${esc(row.receipt)}).</div></div>` : ''}
        <div class="card"><div class="cardHead"><h3>Items</h3><span class="grow"></span><span class="hint">${r.lines.length} line${r.lines.length === 1 ? '' : 's'}</span></div><div class="tblWrap">${linesTable(r)}</div></div>
        ${isSupplier && row.transfer === 'Pending' ? responseEditor(r) : ''}
        ${isSupplier && r.reconsideration && r.reconsideration.status === 'open' ? reconsiderEditor(r) : ''}
        ${isSupplier && r.respondedAt && !r.cancelled && t.remaining > 0 ? shipmentForm(r) : ''}
        ${isReq && row.transfer === 'Pending' ? (cancelF ? inlineReason(`forms|cancel-${r.id}`, PFT.CANCEL_REASONS, cancelF, 'Cancel this request', 'Cancel request', { name: 'cancelReq', id: r.id, cls: 'dangerFill' }) : `<div><button class="btn sm danger" data-act="formOpen" data-key="cancel-${r.id}">${I('x')}Cancel request…</button></div>`) : ''}
        ${shipmentsSection(r, isReq)}
        <div class="sec"><h4>${I('msg')}Comments · ${r.comments.length}</h4>${r.comments.map(c => `<div class="comment ${c.admin ? 'admin' : ''}"><b>${esc(c.author)}</b>${c.admin ? ' <span class="chip s-transfer plain">Supervisor</span>' : ''} <span class="hint">${K.fmtShort(c.at)}</span><div>${esc(c.text)}</div></div>`).join('')}
          ${commentF ? `<div class="inlineForm"><textarea class="input" data-bind="forms|comment-${r.id}|text" placeholder="${sup ? 'Administrative comment visible to both pharmacies' : 'Comment visible to the other pharmacy and supervisor'}">${esc(commentF.text || '')}</textarea><div class="row"><button class="btn sm primary" data-act="comment" data-id="${r.id}">Post comment</button><button class="btn sm ghost" data-act="formClose" data-key="comment-${r.id}">Cancel</button></div></div>` : `<button class="btn sm" data-act="formOpen" data-key="comment-${r.id}">${I('msg')}Add comment</button>`}</div>
        ${sup ? `<div class="card"><div class="cardHead">${I('user')}<h3>Supervisor review</h3><span class="grow"></span><span class="hint">Supervisors cannot approve, ship or change quantities.</span></div><div class="cardBody">
          <div class="row wrap">${canReconsider ? `<button class="btn sm" data-act="formOpen" data-key="recon-${r.id}">${I('refresh')}Request reconsideration…</button>` : ''}<button class="btn sm ${r.flagged ? '' : 'danger'}" data-act="formOpen" data-key="flag-${r.id}">${I('flag')}${r.flagged ? 'Clear review flag…' : 'Flag for review…'}</button><button class="btn sm ghost" data-act="inspect" data-id="${r.toId}">Inspect Pharmacy ${row.to.code}</button><button class="btn sm ghost" data-act="inspect" data-id="${r.fromId}">Inspect Pharmacy ${row.from.code}</button></div>
          ${reconF ? `<div class="inlineForm mt8"><b>Ask Pharmacy ${row.to.code} to reconsider rejected or partial items</b><input class="input sm" data-bind="forms|recon-${r.id}|note" value="${esc(reconF.note || '')}" placeholder="What should be reconsidered (required)"><div class="row"><button class="btn sm primary" data-act="reconsider" data-id="${r.id}">Send request</button><button class="btn sm ghost" data-act="formClose" data-key="recon-${r.id}">Cancel</button></div></div>` : ''}
          ${flagF ? `<div class="inlineForm mt8"><b>${r.flagged ? 'Clear the review flag' : 'Flag this request for review'}</b><input class="input sm" data-bind="forms|flag-${r.id}|note" value="${esc(flagF.note || '')}" placeholder="${r.flagged ? 'Optional note' : 'Review note (required)'}"><div class="row"><button class="btn sm primary" data-act="flag" data-id="${r.id}">${r.flagged ? 'Clear flag' : 'Flag request'}</button><button class="btn sm ghost" data-act="formClose" data-key="flag-${r.id}">Cancel</button></div></div>` : ''}
        </div></div>` : ''}
        <div class="sec"><h4>${I('history')}Audit timeline</h4><ul class="timeline">${tl.map(e => `<li><span class="dot" style="background:${TL[e.type] || 'var(--primary)'}"></span><div>${esc(e.detail)}</div>${e.lines ? `<div class="hint">${e.lines.map(l => `${esc(PFT.product(s, l.code).name)}: ${l.approved}/${l.requested}${l.reason ? ' (' + esc(PFT.reasonLabel(PFT.REASONS, l.reason)) + (l.note ? ' — ' + esc(l.note) : '') + ')' : ''}`).join(' · ')}</div>` : ''}<div class="when">${K.fmtDT(e.at)} · ${esc(e.actor)} · ${esc(e.operator)}</div></li>`).join('')}</ul></div>
      </div></aside>`;
  }

  function modalView() {
    if (ui.modal !== 'reset') return '';
    return `<div class="modalScrim${fresh('modal')}"><div class="modal${fresh('modal2')}" role="dialog" aria-label="Reset demo data"><h3>Reset demo data?</h3><p class="muted" style="margin:0 0 12px">This restores the fictional seed scenario for all five demo accounts and clears carts, requests, shipments, notifications and audit events created in this browser. Only keys under <span class="mono">${esc(PFT.STORAGE_NAMESPACE)}</span> are removed. No PharmFlow data, account or server is touched.</p>
      <label class="fld">Type RESET to confirm<input class="input mono" id="resetConfirm" data-bind="forms|reset" value="${esc(ui.forms.reset || '')}" autocomplete="off"></label>
      <div class="row mt12"><span class="grow"></span><button class="btn" data-act="modalClose">Cancel</button><button class="btn dangerFill" data-act="doReset">${I('reset')}Reset demo</button></div></div></div>`;
  }

  /* ---------- render ---------- */
  const prevCounts = {};
  function render() {
    const ae = document.activeElement;
    const focus = ae && (ae.id || (ae.dataset && ae.dataset.bind)) ? { sel: ae.id ? `[id="${CSS.escape(ae.id)}"]` : `[data-bind="${CSS.escape(ae.dataset.bind)}"]`, s: ae.selectionStart, e: ae.selectionEnd } : null;
    const drawerScroll = (document.querySelector('.drawerBody') || {}).scrollTop || 0;
    const v = view();
    const views = { find: findView, cart: cartView, incoming: incomingView, outgoing: outgoingView, history: historyView, overview: overviewView, transfers: transfersView, pharmacies: pharmaciesView, data: dataView };
    const body = (views[v] || (isSup() ? overviewView : findView))();
    root.document.getElementById('app').innerHTML = `<div class="app">${topbar()}${sidenav()}<main class="main" id="main">${body}</main></div>${ui.drawer ? drawerView() : ''}${modalView()}`;
    seenPrev = seenNow; seenNow = new Set();
    const db = document.querySelector('.drawerBody'); if (db) db.scrollTop = drawerScroll;
    if (focus) {
      const el = document.querySelector(focus.sel);
      if (el) { el.focus(); try { if (focus.s != null) el.setSelectionRange(focus.s, focus.e); } catch (e) { /* not a text input */ } }
    }
    document.querySelectorAll('[data-count]').forEach(el => {
      const k = el.getAttribute('data-count'), to = Number(el.textContent), from = prevCounts[k];
      prevCounts[k] = to;
      if (from == null || from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const t0 = performance.now();
      const step = (t) => { const p = Math.min(1, (t - t0) / 220); el.textContent = Math.round(from + (to - from) * p); if (p < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  }
  PFT.render = render;
  let pending = null;
  /** Deferred so a blur-triggered change never destroys the field the user is moving into. */
  let pointerDown = false, deferred = false;
  const scheduleRender = () => {
    if (pointerDown) { deferred = true; return; } // let the click on the target land first
    if (!pending) pending = setTimeout(() => { pending = null; render(); }, 0);
  };
  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  document.addEventListener('pointerup', () => { setTimeout(() => { pointerDown = false; if (deferred) { deferred = false; scheduleRender(); } }, 0); }, true);

  /* ---------- actions ---------- */
  const reqById = (id) => S().requests.find(r => r.id === id);
  const A = {
    menu: (el) => { ui.menu = ui.menu === el.dataset.key ? null : el.dataset.key; },
    switch: (el) => {
      ui.account = el.dataset.id; ui.menu = null; ui.drawer = null; ui.q = ''; ui.product = null; persistUi();
      const n = PFT.unreadCount(S(), ui.account);
      const latest = PFT.notificationsFor(S(), ui.account).find(x => !x.read);
      toast(`Switched to ${me().label}`, n ? `${n} unread notification${n === 1 ? '' : 's'} · latest: ${latest.title}` : 'No unread notifications.', n ? 'bell' : undefined);
    },
    nav: (el) => { setView(el.dataset.key); ui.drawer = null; if (el.dataset.key === 'transfers') { /* keep filters */ } },
    goAction: (el) => { setView(el.dataset.view); if (isSup()) ui.sup = { filter: el.dataset.key }; else ui.tab[el.dataset.view] = el.dataset.key === 'review' && el.dataset.view === 'incoming' ? 'review' : el.dataset.key; },
    tab: (el) => { ui.tab[el.dataset.name] = el.dataset.key; },
    group: (el) => { ui.group = el.dataset.key; persistUi(); },
    toggle: (el, ev) => {
      if (ev.target.closest('[data-act="drawer"]') && ev.target.closest('[data-act="drawer"]') !== el) return;
      const k = el.dataset.key; const def = el.dataset.default === 'true';
      ui.expanded[k] = !(ui.expanded[k] == null ? def : ui.expanded[k]);
    },
    drawer: (el, ev) => { ev.stopPropagation(); ui.drawer = el.dataset.id; ui.menu = null; },
    closeDrawer: () => { ui.drawer = null; },
    try: (el) => { ui.q = el.dataset.q; autoPick(); },
    pick: (el) => { ui.product = el.dataset.code; ui.q = PFT.product(S(), ui.product).code; },
    addCart: (el) => {
      const pid = me().pharmacyId, key = el.dataset.code + '|' + el.dataset.sup;
      const input = document.getElementById('rq-' + key);
      const qty = input ? input.value : ui.reqQty[key];
      const res = act('setCartLine', { requesterId: pid, supplierId: el.dataset.sup, code: el.dataset.code, qty }, (r) => [r.updated ? 'Cart line updated' : 'Added to cart', `${PFT.product(S(), el.dataset.code).name} · ${r.line.qty} from Pharmacy ${PFT.pharmacy(S(), el.dataset.sup).code}`]);
      if (res) { delete ui.reqQty[key]; render(); const c = document.getElementById('cart'); if (c) { c.classList.remove('pulse'); void c.offsetWidth; c.classList.add('pulse'); } return false; }
    },
    cartStep: (el) => {
      const pid = me().pharmacyId, l = S().carts[pid].lines.find(x => x.id === el.dataset.id);
      const q = l.qty + Number(el.dataset.d);
      if (q < 1) return act('removeCartLine', { requesterId: pid, lineId: l.id }, ['Removed from cart', PFT.product(S(), l.code).name]);
      act('setCartLine', { requesterId: pid, supplierId: l.supplierId, code: l.code, qty: q });
    },
    rmLine: (el) => act('removeCartLine', { requesterId: me().pharmacyId, lineId: el.dataset.id }, ['Removed from cart', '']),
    rmGroup: (el) => act('removeCartGroup', { requesterId: me().pharmacyId, supplierId: el.dataset.sup }, ['Pharmacy group removed', `Pharmacy ${PFT.pharmacy(S(), el.dataset.sup).code}`]),
    submitCart: (el) => {
      if (ui.busy) return;
      ui.busy = true;
      try {
        act('submitCart', { requesterId: me().pharmacyId, draftId: el.dataset.draft }, (r) => [r.duplicate ? 'Already submitted' : `${r.requests.length} request${r.requests.length === 1 ? '' : 's'} submitted`, r.requests.join(', ') + (r.duplicate ? ' (duplicate click ignored)' : ' · suppliers notified')]);
      } finally { ui.busy = false; }
      setView('outgoing'); ui.tab.outgoing = 'all';
    },
    approveAll: (el) => { const r = reqById(el.dataset.id); r.lines.forEach(l => set(ui, `resp|${r.id}|${l.id}|approved`, String(l.requested))); },
    quickDec: (el) => { set(ui, `resp|${el.dataset.id}|${el.dataset.line}|approved`, el.dataset.v); },
    submitResponse: (el) => {
      const r = reqById(el.dataset.id), d = ui.resp[r.id] || {};
      const decisions = r.lines.map(l => ({ lineId: l.id, approved: (d[l.id] || {}).approved, reason: (d[l.id] || {}).reason, note: (d[l.id] || {}).note }));
      if (act('respondToRequest', { requestId: r.id, decisions }, (x) => ['Response submitted', `${r.id}: ${{ APPROVED: 'fully approved', PARTIAL: 'partially approved', REJECTED: 'rejected' }[x.kind]} · Pharmacy ${PFT.pharmacy(S(), r.fromId).code} notified`])) delete ui.resp[r.id];
    },
    rejectAll: (el) => { const f = ui.forms['rejectAll-' + el.dataset.id] || {}; if (act('rejectEntireRequest', { requestId: el.dataset.id, reason: f.reason, note: f.note }, ['Request rejected', el.dataset.id])) delete ui.forms['rejectAll-' + el.dataset.id]; },
    answerRecon: (el) => {
      const r = reqById(el.dataset.id), d = ui.recon[r.id] || {};
      const revisions = el.dataset.mode === 'keep' ? [] : r.lines.filter(l => d[l.id]).map(l => ({ lineId: l.id, approved: d[l.id].approved != null ? d[l.id].approved : l.approved, reason: d[l.id].reason != null ? d[l.id].reason : l.reason, note: d[l.id].note != null ? d[l.id].note : l.note }));
      if (act('answerReconsideration', { requestId: r.id, revisions, note: d._note }, ['Reconsideration answered', `${r.id} · supervisor and requester notified`])) delete ui.recon[r.id];
    },
    fillRemaining: (el) => { const r = reqById(el.dataset.id); const d = ui.ship[r.id] = ui.ship[r.id] || { iim: '', q: {} }; r.lines.forEach(l => { const m = PFT.lineMetrics(S(), r, l); if (m.remaining) d.q[l.id] = String(m.remaining); }); },
    ship: (el) => {
      if (ui.busy) return;
      const r = reqById(el.dataset.id), d = ui.ship[r.id] || { q: {} };
      ui.busy = true;
      try {
        const res = act('createShipment', { requestId: r.id, iim: d.iim, lines: Object.keys(d.q).map(k => ({ lineId: k, qty: d.q[k] === '' ? 0 : d.q[k] })) }, (sh) => ['Shipment confirmed', `${sh.id} · IIM ${sh.iim} · Pharmacy ${PFT.pharmacy(S(), r.fromId).code} notified`]);
        if (res) delete ui.ship[r.id];
      } finally { ui.busy = false; }
    },
    closeRemaining: (el) => { const f = ui.forms['close-' + el.dataset.id] || {}; if (act('closeRemaining', { requestId: el.dataset.id, reason: f.reason, note: f.note }, ['Remaining quantity closed', el.dataset.id])) delete ui.forms['close-' + el.dataset.id]; },
    receive: (el) => {
      if (ui.busy) return;
      const sh = S().shipments.find(x => x.id === el.dataset.id), d = ui.rec[sh.id] || {};
      const lines = sh.lines.map(l => ({ lineId: l.lineId, qty: d[l.lineId] != null ? d[l.lineId] : PFT.shipmentLineOutstanding(sh, l.lineId).outstanding }));
      ui.busy = true;
      try { if (act('confirmReceipt', { shipmentId: sh.id, lines }, ['Receipt confirmed', `${sh.id} · IIM ${sh.iim}`])) delete ui.rec[sh.id]; } finally { ui.busy = false; }
    },
    resolveDisc: (el) => { const f = ui.forms['disc-' + el.dataset.id] || {}; if (act('resolveDiscrepancy', { shipmentId: el.dataset.id, reason: f.reason, note: f.note }, ['Discrepancy documented', el.dataset.id])) delete ui.forms['disc-' + el.dataset.id]; },
    cancelReq: (el) => { const f = ui.forms['cancel-' + el.dataset.id] || {}; if (act('cancelRequest', { requestId: el.dataset.id, reason: f.reason, note: f.note }, ['Request cancelled', el.dataset.id])) delete ui.forms['cancel-' + el.dataset.id]; },
    comment: (el) => { const f = ui.forms['comment-' + el.dataset.id] || {}; if (act('addComment', { requestId: el.dataset.id, text: f.text }, ['Comment posted', 'Participants notified'])) delete ui.forms['comment-' + el.dataset.id]; },
    reconsider: (el) => { const f = ui.forms['recon-' + el.dataset.id] || {}; if (act('requestReconsideration', { requestId: el.dataset.id, note: f.note }, ['Reconsideration requested', 'Both pharmacies notified'])) delete ui.forms['recon-' + el.dataset.id]; },
    flag: (el) => { const r = reqById(el.dataset.id), f = ui.forms['flag-' + r.id] || {}; if (act('setFlag', { requestId: r.id, flagged: !r.flagged, note: f.note }, [r.flagged ? 'Review flag cleared' : 'Flagged for review', r.id])) delete ui.forms['flag-' + r.id]; },
    formOpen: (el) => { ui.forms[el.dataset.key] = ui.forms[el.dataset.key] || {}; },
    formClose: (el) => { delete ui.forms[el.dataset.key]; },
    kpi: (el) => { if (el.dataset.key === 'pharmacies') { setView('pharmacies'); return; } setView('transfers'); ui.sup = { filter: el.dataset.key === 'all' ? null : el.dataset.key }; },
    statusFilter: (el) => { setView('transfers'); ui.sup = { status: el.dataset.key }; },
    toggleReceipt: () => { ui.showReceipt = !ui.showReceipt; },
    clearSupFilter: () => { ui.sup.filter = null; },
    inspect: (el) => { setView('transfers'); ui.sup = { pharmacy: el.dataset.id }; ui.drawer = null; },
    clearHist: () => { ui.hist[ui.account] = {}; },
    refresh: () => act('refreshSnapshot', { sourceId: 'demo-workbook' }, ['Snapshot refreshed (simulated)', 'Estimates recalculated from the new fictional snapshot']),
    ageSnap: () => act('ageSnapshot', { days: 5 }, ['Snapshot aged to 5 days', 'Pharmacies now see a stale-data warning']),
    saveIim: () => act('setIimRule', { prefix: get(ui, 'forms|iimPrefix') ?? S().meta.iim.prefix, minDigitsAfterPrefix: get(ui, 'forms|iimDigits') ?? S().meta.iim.minDigitsAfterPrefix }, ['IIM rule saved', '']),
    readAll: () => store.mutate(s => PFT.markRead(s, ui.account)),
    openNotif: (el) => {
      const n = S().notifications.find(x => x.id === el.dataset.id);
      store.mutate(s => PFT.markRead(s, ui.account, [n.id]));
      ui.menu = null;
      if (n.requestId) {
        const r = reqById(n.requestId);
        if (isSup()) setView('transfers'); else setView(r.toId === me().pharmacyId ? 'incoming' : 'outgoing');
        ui.tab.incoming = 'all'; ui.tab.outgoing = 'all';
        ui.drawer = n.requestId;
      }
    },
    copy: (el, ev) => {
      ev.stopPropagation();
      const text = el.dataset.text;
      const done = () => toast('Copied', text);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => toast('Copy not available', text, 'err'));
      else done();
      return false;
    },
    modal: (el) => { ui.modal = el.dataset.key; ui.forms.reset = ''; ui.menu = null; },
    modalClose: () => { ui.modal = null; },
    doReset: () => {
      if (String(ui.forms.reset || '').trim().toUpperCase() !== 'RESET') { toast('Type RESET to confirm', 'Demo data was not changed.', 'err'); return false; }
      store.reset(); ui.modal = null; ui.drawer = null; ui.resp = {}; ui.ship = {}; ui.rec = {}; ui.recon = {}; ui.forms = {}; ui.q = ''; ui.product = null;
      ui.account = 'A084'; ui.views = {}; persistUi();
      toast('Demo data reset', 'Fictional seed scenario restored. Only prototype storage was cleared.');
    }
  };

  function autoPick() {
    const m = PFT.searchProducts(S(), ui.q);
    const q = ui.q.trim();
    const exact = m.find(p => p.code === q || p.gtins.includes(q));
    ui.product = exact ? exact.code : (m.length === 1 ? m[0].code : (m.some(p => p.code === ui.product) ? ui.product : null));
  }

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el) { if (ui.menu && !ev.target.closest('.menu')) { ui.menu = null; render(); } return; }
    const fn = A[el.dataset.act];
    if (!fn) return;
    if (el.tagName === 'INPUT') return;
    if (ui.menu && !el.closest('.menu') && el.dataset.act !== 'menu') ui.menu = null;
    const out = fn(el, ev);
    if (out !== false) render();
  });
  let searchTimer = null;
  document.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el.dataset.bind) set(ui, el.dataset.bind, el.value);
    const ai = el.dataset.actInput;
    if (ai === 'search') { ui.q = el.value; clearTimeout(searchTimer); searchTimer = setTimeout(() => { autoPick(); render(); }, 120); }
    if (ai === 'supSearch') { clearTimeout(searchTimer); searchTimer = setTimeout(render, 160); }
    if (ai === 'iimLive') {
      const hint = document.getElementById('iimHint-' + el.dataset.id);
      const v = el.value ? PFT.validateIim(S(), el.value) : null;
      const dup = v && v.ok && S().shipments.find(x => x.iim === v.value);
      if (hint) { hint.className = 'hint ' + (v ? (v.ok && !dup ? 'ok' : 'err') : ''); hint.textContent = v ? (v.ok ? (dup ? `Already registered as ${dup.id} on ${dup.requestId}.` : 'Format accepted. Stored exactly as typed.') : v.message) : ''; }
      el.classList.toggle('bad', !!v && (!v.ok || !!dup));
    }
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.dataset.bind) set(ui, el.dataset.bind, el.value);
    if (el.dataset.actChange === 'cartQty') {
      const pid = me().pharmacyId, l = S().carts[pid].lines.find(x => x.id === el.dataset.id);
      act('setCartLine', { requesterId: pid, supplierId: l.supplierId, code: l.code, qty: el.value });
      scheduleRender(); return;
    }
    if (el.hasAttribute('data-rr')) scheduleRender();
  });
  document.addEventListener('keydown', (ev) => {
    const el = ev.target;
    if (ev.key === 'Escape') { if (ui.modal) ui.modal = null; else if (ui.menu) ui.menu = null; else if (ui.drawer) ui.drawer = null; else return; render(); return; }
    if (ev.key !== 'Enter') return;
    if (el.id === 'q') { const m = PFT.searchProducts(S(), el.value); if (m.length) { ui.q = el.value; ui.product = (m.find(p => p.code === el.value.trim() || p.gtins.includes(el.value.trim())) || m[0]).code; ui.q = ui.product; render(); } ev.preventDefault(); return; }
    if (el.dataset.enter === 'addCart') { ev.preventDefault(); A.addCart(el); return; }
    if (el.dataset.actChange === 'cartQty') { el.blur(); }
  });
  window.addEventListener('storage', (ev) => {
    if (ev.key !== store.KEY) return;
    const before = PFT.unreadCount(S(), ui.account);
    store.reloadFromStorage();
    const after = PFT.unreadCount(S(), ui.account);
    if (after > before) { const n = PFT.notificationsFor(S(), ui.account).find(x => !x.read); toast(n.title, n.body, 'bell'); }
    render();
  });

  document.body.appendChild(toastBox);
  render();
})(window);
