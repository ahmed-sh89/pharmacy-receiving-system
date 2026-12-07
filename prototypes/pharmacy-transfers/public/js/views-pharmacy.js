/* PROTOTYPE V2 — pharmacy views: Find Stock + Mini Cart, Transfer Cart, Incoming, Outgoing, Transfer History. */
(function (root) {
  'use strict';
  const PFT = root.PFT, K = PFT.ui, esc = K.esc, I = K.icon, X = PFT.app;
  const { S, ui, me, myPid, fresh, act, fe, pageHead, btn, addBtn, trashBtn, empty, A, V, toast, setView } = X;

  /* ---------- Find Stock ---------- */
  V.find = function () {
    const s = S(), pid = myPid();
    const matches = PFT.searchProducts(s, ui.q);
    const product = ui.product ? PFT.product(s, ui.product) : null;
    const showList = ui.q.trim() && matches.length && !(product && (product.code === ui.q.trim() || product.gtins.includes(ui.q.trim())));
    const stale = PFT.isStale(s, X.now());
    let body = '';
    if (product) {
      const rows = PFT.stockRows(s, pid, product.code);
      const myStock = PFT.stockOf(s, pid, product.code), mySales = PFT.salesOf(s, pid, product.code);
      const avail = rows.filter(r => r.canAdd > 0).length;
      body = `<div class="productHead${fresh('ph-' + product.code)}"><span class="code"><bdi dir="ltr">${esc(product.code)}</bdi></span><h2>${esc(product.name)}</h2><span class="grow"></span><span class="faint">Sales period: last ${s.salesData.period.days} days</span></div>
        ${K.kpis([
          { label: 'Your Stock', value: myStock == null ? '—' : myStock, icon: 'box', tone: 'navy', count: 'f-stock' },
          { label: `Your Sales (${s.salesData.period.days} d)`, value: mySales == null ? '—' : mySales, icon: 'pulse', tone: 'blue', count: 'f-sales' },
          { label: 'Available Pharmacies', value: avail, icon: 'building', tone: 'green', count: 'f-avail' }
        ], 'compact')}
        ${stale ? `<div class="note warn">${I('alert')}${K.ar('بيانات Stock قديمة. قد لا تعكس الكميات الحالية، تواصل مع المشرف لتحديث البيانات.')}</div>` : ''}
        <div class="card"><table class="tbl findTbl"><thead><tr><th>Pharmacy</th><th class="num">Stock</th><th class="num">Sales (${s.salesData.period.days} d)</th><th class="num">Suggested Qty</th><th class="num">Requested Qty</th><th class="num">Add</th></tr></thead><tbody>
        ${rows.length ? rows.map(r => {
          const key = product.code + '|' + r.pharmacy.id;
          const disabled = r.canAdd <= 0;
          const val = ui.qty[key] != null ? ui.qty[key] : '';
          return `<tr class="${disabled ? 'muted' : ''}"><td>${K.pharm(r.pharmacy, true)}</td><td class="num">${r.stock}</td><td class="num">${r.sales == null ? `<span class="warnTxt" title="Sales data missing">${I('alert')}—</span>` : r.sales}</td>
            <td class="num"><b class="sugg ${r.suggested ? '' : 'zero'}">${r.suggested == null ? '—' : r.suggested}</b>${r.inCart ? `<small class="inCart">${r.inCart} in cart</small>` : ''}</td>
            <td class="num"><input class="input qty ${X.hasErr('add', key) ? 'bad' : ''}" id="rq-${esc(key)}" data-bind="qty|${esc(key)}" data-act-input="reqQty" data-max="${r.canAdd}" data-key="${esc(key)}" data-enter="addCart" data-code="${product.code}" data-sup="${r.pharmacy.id}" inputmode="numeric" value="${esc(val)}" placeholder="${disabled ? '—' : 'max ' + r.canAdd}" ${disabled ? 'disabled' : ''} aria-label="Requested quantity from ${r.pharmacy.code}"></td>
            <td class="num">${addBtn('', 'addCart', { cls: 'icon', disabled, data: { code: product.code, sup: r.pharmacy.id }, title: disabled ? 'No suggested quantity available' : 'Add to cart', id: 'add-' + key })}</td></tr>
            <tr class="errRow" id="qe-${esc(key)}"${X.hasErr('add', key) ? '' : ' hidden'}><td colspan="6">${r.missingSales ? '' : fe('add', key)}</td></tr>
            ${r.missingSales ? `<tr class="errRow"><td colspan="6"><div class="fieldWarn">${K.ar('بيانات المبيعات غير متوفرة لهذا الصنف في هذه الصيدلية، لذلك لا توجد كمية مقترحة.')}</div></td></tr>` : ''}`;
        }).join('') : `<tr><td colspan="6">${empty('No other pharmacy holds this item', '', 'box')}</td></tr>`}
        </tbody></table></div>`;
    } else {
      body = `<div class="hero">${I('search')}<h3>Search an item to see Stock in nearby pharmacies</h3><p class="faint">Try one of the demo items:</p><div class="chips">${s.products.slice(0, 6).map(p => `<button type="button" class="tryChip" data-act="try" data-q="${p.code}"><bdi dir="ltr">${p.code}</bdi> ${esc(p.name)}</button>`).join('')}</div></div>`;
    }
    const search = `<div class="searchBox"><span class="sIcon">${I('search')}</span><input id="q" class="bigSearch" data-act-input="search" value="${esc(ui.q)}" placeholder="Search by item code, barcode or name" autocomplete="off" aria-label="Search items">${ui.q ? `<button type="button" class="clearQ" data-act="clearQ" aria-label="Clear">${I('x')}</button>` : ''}
      ${showList ? `<div class="suggest">${matches.slice(0, 8).map(p => `<button type="button" data-act="pick" data-code="${p.code}"><bdi dir="ltr" class="mono">${p.code}</bdi><span>${esc(p.name)}</span></button>`).join('')}</div>` : ''}
      ${ui.q.trim() && !matches.length ? `<div class="suggest">${K.ar('لا توجد أصناف مطابقة.', 'pad')}</div>` : ''}</div>`;
    return `<div class="findLayout ${(X.isMobile() ? ui.mcMobile : ui.miniCart) ? 'withCart' : 'cartClosed'}"><section class="findMain">${pageHead('Find Stock', '')}${search}${body}</section>${miniCart()}</div>`;
  };

  function miniCart() {
    const s = S(), c = PFT.cartGroups(s, myPid());
    const open = X.isMobile() ? ui.mcMobile : ui.miniCart;
    if (!open) return `<aside class="miniCart closed"><button type="button" class="mcToggle" data-act="toggleMini" aria-label="Open cart" title="Open cart"><span class="mcIcon">${I('cart')}${c.lines ? `<span class="badge">${c.lines}</span>` : ''}</span><span class="mcBarText"><b>Transfer Cart</b><small>${c.lines} item${c.lines === 1 ? '' : 's'} · ${c.units} units</small></span><span class="mcBarGo">${I('chev')}</span></button></aside>`;
    return `<aside class="miniCart" id="miniCart" aria-label="Mini cart"><div class="mcHead">${I('cart')}<h3>Transfer Cart</h3><span class="grow"></span><button type="button" class="iconBtn sm" data-act="toggleMini" aria-label="Collapse cart" title="Collapse">${I(X.isMobile() ? 'x' : 'panel')}</button></div>
      <div class="mcBody">${c.groups.length ? c.groups.map(g => `<div class="mcGroup" style="--acc:${K.accent(g.supplier)}"><div class="mcPh">${K.pharm(g.supplier, true)}</div>
        ${g.lines.map(l => `<div class="mcLine${fresh('mc-' + l.id)}"><span class="grow">${esc(l.product.name)}</span><b>${l.qty}</b>${trashBtn('rmLine', { id: l.id }, 'Remove ' + l.product.name)}</div>`).join('')}</div>`).join('')
        : `<div class="mcEmpty">${K.ar('السلة فارغة. أضف أصنافاً من نتائج البحث.')}</div>`}</div>
      <div class="mcFoot"><div class="mcSum"><span><b data-count="mc-ph">${c.pharmacies}</b> Pharmacies</span><span><b data-count="mc-it">${c.items}</b> Items</span><span><b data-count="mc-u">${c.units}</b> Units</span></div>
        ${btn('Review Cart', 'nav', { cls: 'primary block', icon: 'arrow', data: { key: 'cart' }, disabled: !c.lines })}</div></aside>`;
  }

  A.toggleMini = () => { if (X.isMobile()) ui.mcMobile = !ui.mcMobile; else { ui.miniCart = !ui.miniCart; X.persistUi(); } };
  A.try = (el) => { ui.q = el.dataset.q; autoPick(); };
  A.pick = (el) => { ui.product = el.dataset.code; ui.q = el.dataset.code; };
  A.clearQ = () => { ui.q = ''; ui.product = null; };
  A.addCart = (el) => {
    const pid = myPid(), code = el.dataset.code, sup = el.dataset.sup, key = code + '|' + sup;
    const input = document.getElementById('rq-' + key);
    const qty = input ? input.value : ui.qty[key];
    const res = act('addToCart', { requesterId: pid, supplierId: sup, code, qty }, (r) => ['تمت الإضافة إلى السلة', `${PFT.itemName(S(), code)} — ${r.line.qty} وحدة من صيدلية ${PFT.pharmacy(S(), sup).code}`], 'add');
    if (!res) { const k = 'add:qty'; if (ui.err[k]) { ui.err['add:' + key] = ui.err[k]; delete ui.err[k]; } return; }
    delete ui.qty[key];
  };
  function autoPick() {
    const m = PFT.searchProducts(S(), ui.q), q = ui.q.trim();
    const exact = m.find(p => p.code === q || p.gtins.includes(q));
    ui.product = exact ? exact.code : (m.length === 1 ? m[0].code : (m.some(p => p.code === ui.product) ? ui.product : null));
  }
  X.autoPick = autoPick;

  /* ---------- Transfer Cart ---------- */
  V.cart = function () {
    const s = S(), pid = myPid(), c = PFT.cartGroups(s, pid), issues = PFT.cartIssues(s, pid);
    const kpis = K.kpis([
      { label: 'Pharmacies', value: c.pharmacies, icon: 'building', tone: 'navy', count: 'c-ph' },
      { label: 'Unique Items', value: c.items, icon: 'box', tone: 'blue', count: 'c-it' },
      { label: 'Total Units', value: c.units, icon: 'layers', tone: 'teal', count: 'c-u' }
    ], 'compact');
    const actions = `<div class="row gap">${btn('Continue Searching', 'nav', { cls: 'ghost', icon: 'left', data: { key: 'find' } })}<span class="grow"></span>${c.lines ? btn('Clear Cart', 'modal', { cls: 'danger', icon: 'trash', data: { key: 'clearCart' } }) : ''}${btn(`Submit All Requests${c.pharmacies > 1 ? ` (${c.pharmacies})` : ''}`, 'submitCart', { cls: 'approve', icon: 'send', data: { draft: c.draftId }, disabled: !c.lines || Object.keys(issues).length > 0, id: 'submitAll' })}</div>`;
    const issueNote = Object.keys(issues).length ? `<div class="note danger">${I('alert')}${K.ar(`يوجد ${Object.keys(issues).length} سطر يتجاوز الكمية المقترحة الحالية بعد تحديث البيانات أو السياسة. عدّل الكمية أو احذف السطر قبل الإرسال.`)}</div>` : '';
    const groups = c.groups.map(g => {
      const open = ui.expanded['cg-' + g.supplier.id] !== false;
      const units = PFT.sum(g.lines, l => l.qty);
      const bad = g.lines.some(l => issues[l.id]);
      return `<div class="group${fresh('cg-' + g.supplier.id)}" style="--acc:${K.accent(g.supplier)}">
        <div class="groupHead" data-act="toggle" data-key="cg-${g.supplier.id}" data-default="true"><span class="chev ${open ? 'open' : ''}">${I('chev')}</span>${K.pharm(g.supplier, true)}<span class="faint">${g.lines.length} item${g.lines.length === 1 ? '' : 's'} · ${units} units</span><span class="grow"></span>
          ${btn(`Submit to ${g.supplier.code}`, 'submitCart', { cls: 'sm approveGhost', icon: 'send', data: { draft: c.draftId, sup: g.supplier.id }, disabled: bad })}${trashBtn('rmGroup', { sup: g.supplier.id }, 'Remove pharmacy ' + g.supplier.code)}</div>
        ${open ? `<table class="tbl"><thead><tr><th style="width:120px">Item Code</th><th>Item Name</th><th class="num" style="width:200px">Requested Qty</th><th class="num" style="width:80px">Remove</th></tr></thead><tbody>
          ${g.lines.map(l => `<tr class="${issues[l.id] ? 'badRow' : ''}"><td class="mono"><bdi dir="ltr">${l.code}</bdi></td><td>${esc(l.product.name)}</td>
            <td class="num"><div class="qtyMax"><input class="input qty ${issues[l.id] || X.hasErr('cart', l.id) ? 'bad' : ''}" data-act-change="cartQty" data-id="${l.id}" value="${l.qty}" inputmode="numeric" aria-label="Requested quantity ${esc(l.product.name)}"><small>max ${l.max}</small></div></td>
            <td class="num">${trashBtn('rmLine', { id: l.id }, 'Remove ' + l.product.name)}</td></tr>
            ${issues[l.id] || X.hasErr('cart', l.id) ? `<tr class="errRow"><td colspan="4">${X.hasErr('cart', l.id) ? fe('cart', l.id) : `<div class="fieldErr">${K.ar(issues[l.id].message)}</div>`}</td></tr>` : ''}`).join('')}</tbody></table>` : ''}</div>`;
    }).join('');
    return `${pageHead('Transfer Cart', 'Each pharmacy becomes one transfer request.')}${kpis}${issueNote}
      ${c.lines ? `<div class="groups">${groups}</div>${fe('submit')}<div class="stickyActions">${actions}</div>` : `<div class="card">${empty('Your cart is empty', K.ar('ابحث عن صنف وأضف الكمية المطلوبة من الصيدليات المتاحة.'), 'cart')}<div class="center pad">${btn('Find Stock', 'nav', { cls: 'primary', icon: 'search', data: { key: 'find' } })}</div></div>`}`;
  };
  A.rmLine = (el) => act('removeCartLine', { requesterId: myPid(), lineId: el.dataset.id }, ['تم حذف الصنف من السلة', '', 'red']);
  A.rmGroup = (el) => act('removeCartGroup', { requesterId: myPid(), supplierId: el.dataset.sup }, ['تم حذف الصيدلية من السلة', `صيدلية ${PFT.pharmacy(S(), el.dataset.sup).code}`, 'red']);
  A.clearCart = () => { act('clearCart', { requesterId: myPid() }, ['تم تفريغ السلة', '', 'red']); ui.modal = null; };
  A.submitCart = (el) => {
    if (ui.busy) return false;
    ui.busy = true;
    try {
      const res = act('submitCart', { requesterId: myPid(), draftId: el.dataset.draft, supplierId: el.dataset.sup || undefined }, (r) => r.duplicate ? ['تم الإرسال مسبقاً', 'تم تجاهل الضغط المكرر.', 'blue'] : [`تم إرسال ${r.requests.length} طلب تحويل`, r.requests.join('، ') + ' — تم إشعار الصيدليات.'], 'submit');
      if (res && !PFT.cartGroups(S(), myPid()).lines) setView('outgoing');
    } finally { ui.busy = false; }
  };
  X.cartQtyChange = (el) => act('setCartQty', { requesterId: myPid(), lineId: el.dataset.id, qty: el.value }, null, 'cart');

  /* ---------- shared request table helpers ---------- */
  const reqCell = (r, noDate) => `<div class="reqCell"><span class="reqTop"><b class="mono"><bdi dir="ltr">${r.req.id}</bdi></b>${K.bulkTag(r.req)}</span>${noDate ? '' : `<small>${K.fmtShort(r.req.createdAt)}</small>`}</div>`;
  const tosCell = (r) => r.tos.length ? `<div class="tos">${r.tos.map(K.toRef).join('')}</div>` : '<span class="faint">—</span>';
  X.reqCell = reqCell; X.tosCell = tosCell;

  /* ---------- Incoming Transfers ---------- */
  V.incoming = function () {
    const s = S(), pid = myPid();
    const all = PFT.incoming(s, pid);
    const f = ui.inc.filter || 'all';
    const tests = { all: () => true, action: r => r.supplierAction, pending: r => r.supplier === 'Pending Transfer', completed: r => r.supplier === 'Completed', rejected: r => r.supplier === 'Rejected' };
    const rows = all.filter(tests[f] || tests.all);
    const kpis = K.kpis([
      { label: 'Action Required', value: all.filter(tests.action).length, icon: 'alert', tone: 'amber', act: 'incFilter', key: 'action', on: f === 'action', count: 'i-a' },
      { label: 'Pending Transfer', value: all.filter(tests.pending).length, icon: 'clock', tone: 'amber', act: 'incFilter', key: 'pending', on: f === 'pending', count: 'i-p' },
      { label: 'Completed', value: all.filter(tests.completed).length, icon: 'check', tone: 'green', act: 'incFilter', key: 'completed', on: f === 'completed', count: 'i-c' },
      { label: 'Rejected', value: all.filter(tests.rejected).length, icon: 'x', tone: 'red', act: 'incFilter', key: 'rejected', on: f === 'rejected', count: 'i-r' },
      { label: 'All Requests', value: all.length, icon: 'inbox', tone: 'navy', act: 'incFilter', key: 'all', on: f === 'all', count: 'i-t' }
    ]);
    return `${pageHead('Incoming Transfers', 'Requests other pharmacies sent to you.')}${kpis}
      <div class="card"><table class="tbl hover sepRows"><thead><tr><th>Request</th><th>Requesting Pharmacy</th><th class="num">Items</th><th class="num">Requested Units</th><th>Status</th><th class="num">Open</th></tr></thead><tbody>
      ${rows.length ? rows.map(r => `<tr class="${r.supplierAction ? 'actionRow' : ''}${fresh('inc-' + r.req.id)}" data-act="drawer" data-id="${r.req.id}"><td>${reqCell(r)}</td><td>${K.pharm(r.from, true)}</td><td class="num">${r.itemCount}</td><td class="num">${r.totals.requested}</td>
        <td class="jTd">${K.journey(r)}<div class="chips">${K.chip(r.supplier)}${r.supplier === 'Completed' ? K.chip(r.receiving) : ''}${K.adminChip(PFT.openAdminFor(s, r.req).length ? (PFT.adminSummary(s, r.req)) : null)}</div></td>
        <td class="num">${btn(r.supplierAction ? 'Open' : 'View', 'drawer', { cls: 'sm ' + (r.supplierAction ? 'primary' : 'ghost'), data: { id: r.req.id } })}</td></tr>`).join('')
        : `<tr><td colspan="6">${empty('No requests in this view', '', 'inbox')}</td></tr>`}</tbody></table></div>`;
  };
  A.incFilter = (el) => { ui.inc.filter = el.dataset.key; };

  /* ---------- Outgoing Transfers ---------- */
  V.outgoing = function () {
    const s = S(), pid = myPid();
    const all = PFT.outgoing(s, pid);
    const f = ui.out.filter || 'all';
    const rows = all.filter(r => f === 'all' || (f === 'receive' ? r.receiveAction : r.status === f));
    const k = (label, key, icon, tone) => ({ label, value: key === 'receive' ? all.filter(r => r.receiveAction).length : all.filter(r => r.status === key).length, icon, tone, act: 'outFilter', key, on: f === key, count: 'o-' + key });
    const kpis = K.kpis([k('To Receive', 'receive', 'box', 'teal'), k('Pending Transfer', 'Pending Transfer', 'clock', 'amber'), k('Awaiting Delivery', 'Awaiting Delivery', 'truck', 'purple'), k('Completed', 'Completed', 'check', 'green'), k('Rejected', 'Rejected', 'x', 'red')]);
    const groups = new Map();
    rows.forEach(r => { if (!groups.has(r.to.id)) groups.set(r.to.id, []); groups.get(r.to.id).push(r); });
    const body = [...groups.entries()].sort((a, b) => a[1][0].to.code.localeCompare(b[1][0].to.code)).map(([id, list]) => {
      const p = PFT.pharmacy(s, id);
      return `<div class="group${fresh('og-' + id)}" style="--acc:${K.accent(p)}"><div class="groupHead static"><span class="gCode">${K.pharm(p, true)}</span><span class="gAr" dir="rtl" lang="ar">${K.ar(`الصيدلية المحوِّلة · ${list.length === 1 ? 'طلب واحد' : list.length + ' طلبات'}`)}</span></div>
        <table class="tbl sepRows outTbl"><colgroup><col style="width:14%"><col style="width:8%"><col style="width:9%"><col style="width:8%"><col style="width:15%"><col style="width:30%"><col style="width:16%"></colgroup><thead><tr><th>Request</th><th class="num">Requested</th><th class="num">Transferred</th><th class="num">Rejected</th><th>TO Number</th><th>Status</th><th class="num">Actions</th></tr></thead><tbody>
        ${list.map(r => {
          const reasons = [...new Set(r.req.lines.filter(l => l.reason || (l.close && l.close.reason)).map(l => PFT.reasonLabel(PFT.REASONS, l.reason || l.close.reason)))];
          return `<tr class="${r.receiveAction ? 'actionRow teal' : ''}"><td>${reqCell(r)}</td><td class="num">${r.totals.requested}</td><td class="num">${r.totals.shipped}${r.totals.remaining ? `<small class="faint block">+${r.totals.remaining} later</small>` : ''}</td>
            <td class="num">${r.req.respondedAt ? r.totals.rejected : '—'}${reasons.length ? `<small class="block reasonTxt">${K.ar(reasons.join('، '))}</small>` : ''}</td><td>${tosCell(r)}</td>
            <td class="jTd">${K.journey(r)}<div class="chips">${K.chip(r.status)}${r.partial ? K.chip('Partial', 'amber') : ''}${r.receiving !== '—' && r.receiving !== r.status && r.receiving !== 'Not Transferred' ? K.chip(r.receiving) : ''}</div></td>
            <td class="num actTd"><div class="actCol">${r.receiveAction ? btn('Confirm Transfer Received', 'drawer', { cls: 'sm receive two', icon: 'box', html: `<span class="btnTx"><span dir="rtl" lang="ar">تأكيد الاستلام</span><small>Confirm Received</small></span>`, title: 'Confirm Transfer Received · تأكيد استلام التحويل', data: { id: r.req.id, focus: 'receive' } }) : ''}${btn('View Details', 'drawer', { cls: 'sm ghost', data: { id: r.req.id } })}</div></td></tr>`;
        }).join('')}</tbody></table></div>`;
    }).join('');
    return `${pageHead('Outgoing Transfers', 'Requests you sent, grouped by supplying pharmacy.')}${kpis}${rows.length ? `<div class="groups">${body}</div>` : `<div class="card">${empty('No requests in this view', '', 'send')}</div>`}`;
  };
  A.outFilter = (el) => { ui.out.filter = el.dataset.key; };

  /* ---------- Transfer History (shared by pharmacies; supervisor uses Transfers) ---------- */
  const histF = () => (ui.hist[ui.account] = ui.hist[ui.account] || { mode: 'transfer', direction: '', status: '', search: '', from: '', to: '' });
  X.histF = histF;
  X.histRows = () => { const f = histF(); return PFT.historyRows(S(), ui.account, { direction: f.direction, status: f.status, search: f.search, from: f.from, to: f.to }, X.now()); };
  V.history = function () {
    const s = S(), f = histF();
    const base = PFT.historyRows(s, ui.account, { direction: f.direction, search: f.search, from: f.from, to: f.to }, X.now());
    const rows = f.status ? base.filter(r => r.status === f.status) : base;
    const k = (label, st, icon, tone) => ({ label, value: st ? base.filter(r => r.status === st).length : base.length, icon, tone, act: 'histStatus', key: st, on: (f.status || '') === st, count: 'h-' + (st || 'all') });
    const kpis = K.kpis([k('Total', '', 'list', 'navy'), k('Pending Transfer', 'Pending Transfer', 'clock', 'amber'), k('Awaiting Delivery', 'Awaiting Delivery', 'truck', 'purple'), k('Completed', 'Completed', 'check', 'green'), k('Rejected', 'Rejected', 'x', 'red')]);
    const filters = `<div class="filters"><div class="searchSm">${I('search')}<input class="input" data-bind="hist|${ui.account}|search" data-act-input="debounce" value="${esc(f.search)}" placeholder="Search item code or name, pharmacy, request or TO" aria-label="Search history"></div>
      <label class="fl">From<input type="date" class="input" data-bind="hist|${ui.account}|from" data-rr value="${esc(f.from)}"></label><label class="fl">To<input type="date" class="input" data-bind="hist|${ui.account}|to" data-rr value="${esc(f.to)}"></label>
      ${X.seg(`hist|${ui.account}|direction`, [['', 'All'], ['Incoming', 'Incoming'], ['Outgoing', 'Outgoing']], f.direction)}
      <select class="input" data-bind="hist|${ui.account}|status" data-rr aria-label="Status">${X.statusOptions(f.status)}</select>
      <span class="grow"></span>${X.seg(`hist|${ui.account}|mode`, [['transfer', 'By Transfer'], ['item', 'By Item']], f.mode)}</div>
      <div class="row gap exportBar"><span class="faint">${rows.length} transfer${rows.length === 1 ? '' : 's'} match the filters</span><span class="grow"></span>${exportButtons('history')}</div>`;
    return `${pageHead('Transfer History', '')}${kpis}<div class="card">${filters}${f.mode === 'item' ? byItemTable(rows, f.search) : byTransferTable(rows, true)}</div>`;
  };
  A.histStatus = (el) => { histF().status = el.dataset.key; };
  const exportButtons = (scope) => `${btn('Excel', 'export', { cls: 'sm ghost excelBtn', icon: 'excel', data: { scope, fmt: 'xlsx' } })}${btn('PDF', 'export', { cls: 'sm ghost', icon: 'file', data: { scope, fmt: 'pdf' } })}${btn('Print', 'export', { cls: 'sm ghost', icon: 'print', data: { scope, fmt: 'print' } })}`;
  X.exportButtons = exportButtons;

  function byTransferTable(rows, withDirection) {
    const s = S();
    return `<table class="tbl hover"><thead><tr><th style="width:28px"></th><th>Request</th>${withDirection ? '<th>Direction</th>' : ''}<th>From</th><th>To</th><th class="num">Requested</th><th class="num">Transferred</th><th>TO Number</th><th>Status</th><th>Receiving</th></tr></thead><tbody>
    ${rows.length ? rows.map(r => {
      const open = !!ui.expanded['h-' + r.req.id];
      return `<tr data-act="toggle" data-key="h-${r.req.id}" class="${open ? 'openRow' : ''}"><td><span class="chev ${open ? 'open' : ''}">${I('chev')}</span></td><td>${reqCell(r)}</td>${withDirection ? `<td>${r.direction ? `<span class="dir ${r.direction === 'Incoming' ? 'in' : 'out'}">${r.direction}</span>` : '—'}</td>` : ''}
        <td>${K.pharm(r.to)}</td><td>${K.pharm(r.from)}</td><td class="num">${r.totals.requested}</td><td class="num">${r.totals.shipped}</td><td>${X.tosCell(r)}</td><td><div class="chips">${K.chip(r.status)}${r.partial ? K.chip('Partial', 'amber') : ''}</div></td><td>${K.chip(r.receiving)}</td></tr>
        ${open ? `<tr class="detailRow"><td></td><td colspan="${withDirection ? 9 : 8}">${X.lineDetail(r)}<div class="row gap mt8">${btn('Open Details', 'drawer', { cls: 'sm ghost', icon: 'eye', data: { id: r.req.id } })}</div></td></tr>` : ''}`;
    }).join('') : `<tr><td colspan="10">${empty('No transfers match these filters', '', 'history')}</td></tr>`}</tbody></table>`;
  }
  X.byTransferTable = byTransferTable;

  /** Compact per-line detail used in expandable rows (history, supervisor register). */
  X.lineDetail = function (r) {
    const s = S();
    return `<table class="tbl inner"><thead><tr><th>Item Code</th><th>Item Name</th><th class="num">Requested</th><th class="num">Approved</th><th class="num">Transferred</th><th class="num">Received</th><th class="num">Rejected</th><th>Reason</th></tr></thead><tbody>
      ${r.req.lines.map(l => { const m = PFT.lineMetrics(s, r.req, l); const reason = l.reason ? K.reasonText(l.reason, l.note) : (l.close ? K.reasonText(l.close.reason, l.close.note) : (m.remaining ? `<span class="chip c-amber soft">${m.remaining} to transfer later</span>` : ''));
        const extra = m.instructed ? ` <span class="chip c-purple soft">+${m.instructed} after supervisor action</span>` : '';
        return `<tr><td class="mono"><bdi dir="ltr">${l.code}</bdi></td><td>${esc(PFT.itemName(s, l.code))}</td><td class="num">${l.requested}</td><td class="num">${r.req.respondedAt ? m.approved : '—'}</td><td class="num">${m.shipped}</td><td class="num">${m.received}</td><td class="num ${m.rejected ? 'neg' : ''}">${r.req.respondedAt ? m.rejected : '—'}</td><td>${(reason || '<span class="faint">—</span>') + extra}</td></tr>`; }).join('')}</tbody></table>`;
  };

  function byItemTable(rows, search) {
    const items = PFT.historyByItem(S(), rows, search);
    return `<table class="tbl"><thead><tr><th>Item Code</th><th>Item Name</th><th>Request</th><th>From</th><th>To</th><th class="num">Requested</th><th class="num">Transferred</th><th class="num">Received</th><th class="num">Rejected</th><th>TO Number</th><th>Status</th></tr></thead><tbody>
      ${items.length ? items.map(x => `<tr><td class="mono"><bdi dir="ltr">${x.code}</bdi></td><td>${esc(x.name)}</td><td>${X.reqCell(x.row)}</td><td>${K.pharm(x.row.to)}</td><td>${K.pharm(x.row.from)}</td><td class="num">${x.m.requested}</td><td class="num">${x.m.shipped}</td><td class="num">${x.m.received}</td><td class="num">${x.row.req.respondedAt ? x.m.rejected : '—'}</td><td>${x.tos.length ? `<div class="tos">${x.tos.map(K.toRef).join('')}</div>` : '<span class="faint">—</span>'}</td><td>${K.chip(x.row.status)}</td></tr>`).join('')
        : `<tr><td colspan="11">${empty('No item movements match these filters', '', 'box')}</td></tr>`}</tbody></table>`;
  }
  X.byItemTable = byItemTable;
})(window);
