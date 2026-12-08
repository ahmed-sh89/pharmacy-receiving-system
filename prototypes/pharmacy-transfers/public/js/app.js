/* PROTOTYPE V2 — app shell: top bar, notifications, side navigation, modals, render loop and events.
 * Uses only the in-browser store. It never loads PharmFlow auth, sync or Supabase code. */
(function (root) {
  'use strict';
  const PFT = root.PFT, K = PFT.ui, esc = K.esc, I = K.icon, X = PFT.app;
  const { store, S, ui, me, myPid, isSup, view, setView, fresh, seen, toast, act, get, set, btn, A, V } = X;

  /* ---------- top bar ---------- */
  const avatar = (acc) => acc.role === 'supervisor' ? `<span class="avatar" style="background:var(--navy)">SV</span>` : `<span class="avatar" style="background:${K.accent(PFT.pharmacy(S(), acc.pharmacyId))}">${esc(acc.pharmacyId.slice(1))}</span>`;
  function topbar() {
    const a = me(), unread = PFT.unreadCount(S(), a.id), sup = isSup();
    const pharmAccounts = S().accounts.filter(x => x.role === 'pharmacy');
    return `<header class="topbar">
      <button type="button" class="iconBtn burger" data-act="navToggle" aria-label="Menu">${I('list')}</button>
      <div class="brand"><img src="assets/pharmflow-mark.svg" alt=""><div><strong>PharmFlow</strong><span>Pharmacy Transfers</span></div></div>
      <div class="protoPill" title="Interactive prototype. All pharmacies, items and quantities are fictional. No live system is connected."><b>PROTOTYPE</b><span>Fictional data</span></div>
      <div class="modeSwitch" role="tablist" aria-label="Choose screen">
        <button type="button" role="tab" class="ph ${sup ? '' : 'on'}" data-act="mode" data-key="pharmacy" id="modePharmacy" aria-selected="${!sup}">${I('building')}<span>Pharmacy<small class="ar" dir="rtl">الصيدليات</small></span></button>
        <button type="button" role="tab" class="sv ${sup ? 'on' : ''}" data-act="mode" data-key="supervisor" id="modeSupervisor" aria-selected="${sup}">${I('shield')}<span>Supervisor<small class="ar" dir="rtl">المشرف</small></span></button>
      </div>
      <div class="topSpacer"></div>
      ${sup ? '' : `<div class="relative"><button type="button" class="acctBtn" data-act="menu" data-key="acct" aria-haspopup="true" aria-label="Switch pharmacy">${avatar(a)}<div class="grow"><small class="ar">أنت الآن</small><strong>${esc(a.label)}</strong></div>${I('down')}</button>
        ${ui.menu === 'acct' ? `<div class="menu acctMenu${fresh('menu-acct')}" role="menu"><h6 class="ar">بدّل إلى صيدلية أخرى</h6>${pharmAccounts.map(acc => { const n = PFT.unreadCount(S(), acc.id);
          return `<button type="button" class="menuItem ${acc.id === a.id ? 'on' : ''}" data-act="switch" data-id="${acc.id}" role="menuitem">${avatar(acc)}<div class="grow"><strong>${esc(acc.label)}</strong></div>${n ? `<span class="dotCount" title="Unread">${n}</span>` : ''}</button>`; }).join('')}</div>` : ''}</div>`}
      <button type="button" class="iconBtn hideSm" data-act="sound" title="${ui.sound ? 'Sound on' : 'Sound off'}" aria-label="Notification sound ${ui.sound ? 'on' : 'off'}">${I(ui.sound ? 'sound' : 'mute')}</button>
      <div class="relative"><button type="button" class="iconBtn" data-act="menu" data-key="notif" id="bell" aria-label="Notifications (${unread} unread)">${I('bell')}${unread ? `<span class="badge${fresh('badge-' + a.id + '-' + unread)}">${unread}</span>` : ''}</button>${ui.menu === 'notif' ? notifPanel() : ''}</div>
      <button type="button" class="btn sm freshBtn hideSm" data-act="modal" data-key="fresh" id="freshBtn" title="Start a new trial">${I('reset')}<span class="btnAr">ابدأ تجربة جديدة</span></button>
      <button type="button" class="iconBtn" data-act="modal" data-key="welcome" title="مساعدة" aria-label="مساعدة" id="helpBtn">${I('info')}</button>
      <button type="button" class="iconBtn hideSm" data-act="modal" data-key="reset" title="Reset demo data" aria-label="Reset demo data">${I('reset')}</button></header>
      <div class="modeBar ${sup ? 'sv' : 'ph'}">${sup ? `${I('shield')}<b>Supervisor Screen</b>${K.ar('شاشة المشرف — متابعة كل التحويلات ومسارها وأثرها', 'modeAr')}`
        : `${I('building')}<b>Pharmacy Screen · ${esc(a.label)}</b>${K.ar('شاشة الصيدلية — اطلب صنفاً، حوِّل، أو أكّد الاستلام', 'modeAr')}`}</div>${dirBanner()}${guideBar()}`;
  }

  /** V3.1: persistent red banner for an unread supervisor directive; it stays until «تم الاطلاع». */
  function dirBanner() {
    if (isSup()) return '';
    const list = PFT.unseenDirectives(S(), myPid());
    if (!list.length) return '';
    const d = list[list.length - 1], def = PFT.DIRECTIVE_TYPES[d.type];
    return `<div class="dirBanner" id="dirBanner" role="alert">${I('gavel')}<div class="grow dbText" dir="rtl" lang="ar"><b>توجيه من المشرف: ${esc(def.label)}</b> — <bdi dir="ltr">${esc(d.requestId)}</bdi>${d.note ? ` · ${esc(d.note)}` : ''}${d.due ? ` · ${esc(K.dueText(d.due))}` : ''}${list.length > 1 ? ` <span class="dbMore">(+${list.length - 1} توجيه آخر)</span>` : ''}</div>
      <button type="button" class="btn sm dbOpen" data-act="dirOpen" data-req="${esc(d.requestId)}"><span class="btnAr">افتح الطلب</span></button><button type="button" class="btn sm dbAck" data-act="ackDir" data-id="${d.id}" id="dbAck"><span class="btnAr">تم الاطلاع</span></button></div>`;
  }

  /** Transfer direction line inside a notification (sending → receiving pharmacy). */
  const nRoute = (n) => { const r = n.requestId && S().requests.find(x => x.id === n.requestId); return r ? K.route(PFT.pharmacy(S(), r.toId), PFT.pharmacy(S(), r.fromId), 'sm nRoute') : ''; };

  /** V3 guidance banner: states the next step of the current trial (requester → supplier → receipt → supervisor). */
  function guideBar() {
    const s = S(), a = me(), g = s.meta.guide && s.requests.find(r => r.id === s.meta.guide);
    const bar = (step, text, go) => `<div class="guideBar" id="guideBar" role="status">${step ? `<span class="gStep ar">الخطوة ${step} من 4</span>` : ''}${K.ar(text, 'gText')}${go || ''}<button type="button" class="iconBtn sm gClose" data-act="guideClose" aria-label="إخفاء">${I('x')}</button></div>`;
    const go = (label, data) => `<button type="button" class="btn sm primary gGo" data-act="guideGo" ${Object.keys(data).map(k => `data-${k}="${esc(data[k])}"`).join(' ')}><span class="btnAr">${label}</span>${I('arrow')}</button>`;
    if (!g) {
      if (!s.meta.trial || s.requests.length) return '';
      return a.id === 'A001' ? bar(1, 'الآن: أنت صيدلية 001. ابحث عن صنف، أدخل الكمية من صيدلية لديها رصيد، ثم افتح «قائمة الطلب» واضغط «إرسال الطلبات».', '')
        : bar(1, 'الآن: ابدأ من صيدلية 001: ابحث عن صنف واطلبه.', go('بدّل إلى صيدلية 001', { acc: 'A001', view: 'find' }));
    }
    const row = PFT.requestRow(s, g), sup = row.to, req = row.from, supAcc = 'A' + sup.code, reqAcc = 'A' + req.code;
    // V3.1 path: a supervisor directive sent on the trial request.
    const gd = s.meta.guideDirective && (s.directives || []).find(d => d.id === s.meta.guideDirective && d.requestId === g.id);
    if (gd && PFT.directiveStatus(s, gd) === 'new') return a.id === supAcc
      ? bar(null, `الآن: وصلك «توجيه من المشرف» (الشريط الأحمر أعلاه). اضغط «تم الاطلاع»${gd.type === 'CANCEL' ? '' : '، ثم نفّذ الطلب'}.`, go('افتح الطلب', { view: 'incoming', req: g.id, focus: 'directive' }))
      : bar(null, `تم إرسال التوجيه «${PFT.DIRECTIVE_TYPES[gd.type].label}». الآن: بدّل إلى صيدلية ${sup.code} لترى الشريط الأحمر.`, go(`بدّل إلى صيدلية ${sup.code}`, { acc: supAcc, view: 'incoming', req: g.id, focus: 'directive' }));
    if (g.cancelled) return bar(null, g.cancelled.reason === 'SUPERVISOR' ? `ألغى المشرف الطلب ${g.id}. تابع حالة التوجيه في «توجيهات المشرف».` : `تم إلغاء الطلب ${g.id}. يمكنك بدء طلب جديد أو «ابدأ تجربة جديدة».`, a.id === 'SUP' ? go('توجيهات المشرف', { view: 'directives' }) : '');
    if (g.lines.some(l => l.decision === 'pending')) return a.id === supAcc
      ? bar(2, `الآن: أنت الصيدلية المحوِّلة. راجع الطلب ${g.id}: اترك الكمية أو خفّضها أو ارفض مع السبب، ثم سجّل رقم TO.`, go('افتح الطلب', { view: 'incoming', req: g.id }))
      : a.id === 'SUP' && !gd
        ? bar(2, `الطلب ${g.id} بانتظار صيدلية ${sup.code}. جرّب «توجيه من المشرف»: افتح الطلب واختر مثلاً «نفذ التحويل» أو «حوّل كمية معينة».`, go('افتح الطلب', { view: 'transfers', req: g.id, focus: 'directive' }))
        : bar(2, `تم إرسال ${g.id}. الآن: بدّل إلى صيدلية ${sup.code} لمراجعة الطلب وتسجيل رقم TO.`, go(`بدّل إلى صيدلية ${sup.code}`, { acc: supAcc, view: 'incoming', req: g.id }) + (gd ? '' : go('أو جرّب توجيه المشرف', { acc: 'SUP', view: 'transfers', req: g.id, focus: 'directive' }).replace('btn sm primary gGo', 'btn sm ghost gGo gAlt')));
    if (row.receiveAction) return a.id === reqAcc
      ? bar(3, `الآن: وصلت الأصناف؟ افتح الطلب ${g.id} واضغط «استلمت كل الكمية» أو «استلمت كمية مختلفة».`, go('افتح الطلب', { view: 'outgoing', req: g.id, focus: 'receive' }))
      : bar(3, `تم التحويل برقم ${row.tos.join('، ')}. الآن: بدّل إلى صيدلية ${req.code} لتأكيد الاستلام.`, go(`بدّل إلى صيدلية ${req.code}`, { acc: reqAcc, view: 'outgoing', req: g.id, focus: 'receive' }));
    if (row.totals.remaining > 0) return a.id === supAcc
      ? bar(2, `الآن: سجّل رقم TO للكمية المتبقية (${row.totals.remaining}) في الطلب ${g.id}.`, go('افتح الطلب', { view: 'incoming', req: g.id }))
      : bar(2, `بقيت كمية مؤجلة في ${g.id}. بدّل إلى صيدلية ${sup.code} لتحويلها.`, go(`بدّل إلى صيدلية ${sup.code}`, { acc: supAcc, view: 'incoming', req: g.id }));
    const rejected = row.status === 'Rejected';
    return a.id === 'SUP'
      ? bar(null, (rejected ? `اكتملت الرحلة: الطلب ${g.id} مرفوض مع السبب. يمكنك «أعد فتح الطلب» من قسم «توجيه من المشرف».` : `اكتملت الرحلة: ${g.id} من طلب إلى استلام. الأثر (هل بيعت الكمية؟) يظهر في «أثر التحويلات» بعد 14 يوماً.`) + (gd ? ' حالة التوجيه في «توجيهات المشرف».' : ''), go('افتح الطلب', { view: 'transfers', req: g.id, focus: rejected ? 'directive' : '' }))
      : bar(4, rejected ? `الطلب ${g.id} مرفوض. الآن: بدّل إلى شاشة المشرف لرؤية السبب والمسار.` : `تم الاستلام. الآن: بدّل إلى شاشة المشرف لرؤية مسار الطلب وأي فرق في الكمية.`, go('بدّل إلى شاشة المشرف', { acc: 'SUP', view: 'transfers', req: g.id }));
  }

  const N_ICON = { NEW_REQUEST: ['inbox', 'blue'], TRANSFERRED: ['truck', 'purple'], PARTIAL: ['truck', 'amber'], APPROVED_LATER: ['check', 'green'], REJECTED: ['x', 'red'],
    PICKED_UP: ['truck', 'purple'], RECEIVED: ['box', 'teal'], CLOSURE: ['flag', 'gray'], CANCELLED: ['x', 'gray'], DISCREPANCY: ['alert', 'red'], BULK_INFO: ['layers', 'purple'], DIRECTIVE: ['gavel', 'red'], RESERVATION_EXPIRED: ['clock', 'amber'], UNDO_ACCEPT: ['reset', 'amber'] };
  function notifPanel() {
    const all = PFT.notificationsFor(S(), ui.account), list = ui.notifTab === 'unread' ? all.filter(n => !n.read) : all;
    const unread = all.filter(n => !n.read).length;
    return `<div class="menu notifPanel${fresh('menu-notif')}" role="dialog" aria-label="Notifications"><div class="notifHead"><h3 class="ar">الإشعارات</h3><span class="grow"></span>${unread ? `<button type="button" class="btn xs ghost ar" data-act="readAll">تعليم الكل كمقروء</button>` : ''}</div>
      <div class="notifTabs">${X.seg('notifTab', [['all', `الكل · ${all.length}`], ['unread', `غير مقروء · ${unread}`]], ui.notifTab)}</div>
      <div class="notifList">${list.length ? list.map(n => { const ic = N_ICON[n.type] || ['bell', 'blue'];
        return `<button type="button" class="nItem ${n.read ? '' : 'unread'} ${n.priority === 'high' ? 'nHigh' : ''}" data-act="openNotif" data-id="${n.id}"><span class="nIcon t-${ic[1]}">${I(ic[0])}</span><div class="grow">${K.ar(n.title, 't')}${nRoute(n)}${K.ar(n.body, 'b')}<div class="w">${K.ar(K.agoAr(n.at, X.now()))}</div></div>${n.read ? '' : '<span class="unreadDot" aria-label="Unread"></span>'}</button>`; }).join('')
        : `<div class="empty">${I('bell')}${K.ar(ui.notifTab === 'unread' ? 'لا توجد إشعارات غير مقروءة.' : 'لا توجد إشعارات.')}</div>`}</div></div>`;
  }

  /* ---------- side navigation (counters for actionable work only) ---------- */
  function sidenav() {
    const s = S(), v = view();
    const item = (key, icon, label, count, tone) => `<button type="button" class="navItem ${v === key ? 'on' : ''}" data-act="nav" data-key="${key}" id="nav-${key}">${I(icon)}<span class="grow navLab">${K.arOf(label) ? `<span class="navAr" dir="rtl" lang="ar">${K.arOf(label)}</span><small class="navEn">${label}</small>` : label}</span>${count ? `<span class="navCount t-${tone || 'blue'}" data-count="nav-${key}">${count}</span>` : ''}</button>`;
    let html;
    if (isSup()) {
      html = `<h5>Supervisor</h5>${item('overview', 'grid', 'Overview')}${item('transfers', 'list', 'Transfers')}${item('pharmacies', 'building', 'Pharmacies')}${item('directives', 'gavel', 'Supervisor Directives', PFT.directivesFor(s, { regionId: me().regionId }).filter(d => PFT.directiveStatus(s, d) === 'new').length, 'red')}${item('benefit', 'pulse', 'Transfer Benefit')}${item('bulk', 'layers', 'Bulk Transfer')}${item('rule', 'sliders', 'Availability Rule')}${item('data', 'db', 'Data Management', PFT.isStale(s, X.now()) ? '!' : '', 'red')}`;
    } else {
      const c = PFT.counters(s, ui.account);
      html = `<h5>Pharmacy Transfers</h5>${item('find', 'search', 'Find Stock')}${item('cart', 'cart', 'Transfer Cart', c.cart, 'blue')}${item('incoming', 'inbox', 'Incoming Transfers', c.incoming, 'amber')}${item('outgoing', 'send', 'Outgoing Transfers', c.outgoing, 'teal')}${item('directives', 'gavel', 'Supervisor Directives', c.directives, 'red')}${item('history', 'history', 'Transfer History')}`;
    }
    const st = PFT.isStale(s, X.now());
    return `${ui.navOpen ? '<div class="navScrim" data-act="navToggle"></div>' : ''}<nav class="side ${ui.navOpen ? 'open' : ''}" aria-label="Transfers navigation">${html}<button type="button" class="btn sm freshBtn sideFresh" data-act="modal" data-key="fresh">${I('reset')}<span class="btnAr">ابدأ تجربة جديدة</span></button><div class="sideFoot ar"><strong>منطقة تجريبية</strong><span>الرصيد: ${K.fmtShort(s.stockData.snapshotAt)}${st ? ' · <b class="negTxt">قديم</b>' : ''}</span><span>المعادلة: ${esc((PFT.TEMPLATES[s.policy.template] || PFT.TEMPLATES.sales).label)} · ${s.policy.periodDays || s.salesData.period.days} يوماً</span><span>التغطية: ${s.policy.coverDays} يوماً · حد أدنى ${s.policy.minUnits}</span></div></nav>`;
  }

  /* ---------- modals ---------- */
  function modalView() {
    if (!ui.modal) return '';
    const s = S();
    let title, body, actions;
    if (ui.modal === 'welcome') {
      return `<div class="modalScrim${fresh('modal')}"><div class="modal welcome${fresh('modal2-welcome')}" role="dialog" aria-label="Welcome"><div class="wHead"><img src="assets/pharmflow-mark.svg" alt=""><div><h3 class="ar">تحويل الأصناف بين الصيدليات</h3><span class="faint">PharmFlow · نموذج تجريبي ببيانات وهمية</span></div></div>
        ${K.ar('رحلة الصنف في 3 خطوات:', 'block wText b')}
        <ol class="journey big wJourney" dir="rtl" lang="ar"><li class="js-done"><span class="jDot">1</span><span class="jLab">${K.ar('طلب: صيدلية تطلب الصنف')}</span></li><li class="js-done"><span class="jDot">2</span><span class="jLab">${K.ar('تحويل: الصيدلية المحوِّلة تراجع وتسجّل رقم TO')}</span></li><li class="js-done"><span class="jDot">3</span><span class="jLab">${K.ar('استلام: تأكيد الكمية التي وصلت')}</span></li></ol>
        ${K.ar('للتجربة من البداية اضغط «ابدأ تجربة جديدة» واتبع شريط «الآن».', 'block hint')}
        <div class="wChoices"><button type="button" class="wChoice ph" data-act="welcomeGo" data-key="pharmacy" id="welcomePharmacy">${I('building')}<b class="ar">شاشة الصيدلية</b>${K.ar('اطلب صنفاً، راجع الطلبات الواردة وسجّل رقم TO، وأكّد الاستلام.', 'block')}</button>
          <button type="button" class="wChoice sv" data-act="welcomeGo" data-key="supervisor" id="welcomeSupervisor">${I('shield')}<b class="ar">شاشة المشرف</b>${K.ar('تابع مسار كل طلب، النقص في الاستلام، وهل بيعت الكميات المحوَّلة.', 'block')}</button></div>
        ${K.ar('يمكنك التبديل بين الشاشتين من الزر أعلى الصفحة في أي وقت.', 'block hint')}</div></div>`;
    }
    if (ui.modal === 'fresh') {
      title = 'ابدأ تجربة جديدة؟';
      body = `${K.ar('سيتم حذف كل الطلبات والتحويلات والإشعارات والتحويلات الجماعية، وإرجاع الرصيد كما كان في البداية. بعدها سيرشدك شريط «الآن» خطوة بخطوة: طلب ← تحويل ← استلام ← شاشة المشرف.')}<p class="faint mt8 ar">لا يؤثر هذا إلا على بيانات النموذج في هذا المتصفح.</p>`;
      actions = `${btn('Cancel', 'modalClose', { cls: 'ghost' })}${btn('', 'doFresh', { cls: 'primary', icon: 'reset', id: 'doFresh', html: '<span class="btnAr">نعم، ابدأ من جديد</span>' })}`;
    } else if (ui.modal === 'reset') {
      title = 'Reset demo data?';
      body = `${K.ar('سيتم استرجاع بيانات العرض التجريبية الأصلية لكل الحسابات وحذف كل ما تم في هذا المتصفح فقط.')}<p class="faint mt8">Only browser keys under <span class="mono">${esc(PFT.STORAGE_NAMESPACE)}</span> are removed.</p>`;
      actions = `${btn('Cancel', 'modalClose', { cls: 'ghost' })}${btn('Reset Demo', 'doReset', { cls: 'dangerFill', icon: 'reset', id: 'doReset' })}`;
    } else if (ui.modal === 'clearCart') {
      const c = PFT.cartGroups(s, myPid());
      title = 'Clear Cart?';
      body = K.ar(`سيتم حذف ${c.lines} سطر (${c.units} وحدة) من ${c.pharmacies} صيدلية. لا يمكن التراجع.`);
      actions = `${btn('Cancel', 'modalClose', { cls: 'ghost' })}${btn('Clear Cart', 'clearCart', { cls: 'dangerFill', icon: 'trash', id: 'confirmClear' })}`;
    } else if (ui.modal === 'policy') {
      const { d, cur } = X.ruleDraft(s), tl = (k) => esc((PFT.TEMPLATES[k] || PFT.TEMPLATES.sales).label);
      title = 'حفظ معادلة المتاح؟';
      body = `<div class="policyChange ar" dir="rtl"><div><span class="faint">القالب</span><b>${tl(cur.template)} ← ${tl(d.template)}</b></div><div><span class="faint">أيام التغطية</span><b>${cur.coverDays} ← ${d.coverDays}</b></div><div><span class="faint">الفترة</span><b>${cur.periodDays} ← ${d.periodDays}</b></div><div><span class="faint">الحد الأدنى</span><b>${cur.minUnits} ← ${d.minUnits}</b></div><div><span class="faint">مدة الحجز</span><b>${cur.reservationHours} ← ${d.reservationHours} ساعة</b></div></div>${K.ar('سيتم إعادة حساب الكميات المقترحة لكل الصيدليات فوراً. الطلبات الحالية لا تتغير، والسلال التي تتجاوز الحد الجديد ستطلب التعديل قبل الإرسال.')}`;
      actions = `${btn('Cancel', 'modalClose', { cls: 'ghost' })}${btn('Save Policy', 'savePolicy', { cls: 'primary', icon: 'check', id: 'confirmPolicy' })}`;
    } else return '';
    return `<div class="modalScrim${fresh('modal')}" data-act="modalBg"><div class="modal${fresh('modal2-' + ui.modal)}" role="dialog" aria-label="${esc(title)}"><h3>${esc(title)}</h3><div class="modalBody">${body}</div><div class="row end gap mt12">${actions}</div></div></div>`;
  }

  /* ---------- render ---------- */
  const prevCounts = {};
  function render() {
    const ae = document.activeElement;
    const focus = ae && ae !== document.body && (ae.id || (ae.dataset && ae.dataset.bind)) ? { sel: ae.id ? `[id="${CSS.escape(ae.id)}"]` : `[data-bind="${CSS.escape(ae.dataset.bind)}"]`, s: ae.selectionStart, e: ae.selectionEnd } : null;
    const db = document.querySelector('.drawerBody'), mainEl = document.getElementById('main');
    const dScroll = db ? db.scrollTop : 0, mScroll = mainEl ? mainEl.scrollTop : 0, wScroll = root.scrollY;
    const v = view();
    const fn = V[v] || (isSup() ? V.overview : V.find);
    document.body.className = (isSup() ? 'mode-sv' : 'mode-ph') + (document.body.classList.contains('printing') ? ' printing' : '');
    document.getElementById('app').innerHTML = `<div class="app">${topbar()}${sidenav()}<main class="main" id="main">${fn()}</main></div>${ui.drawer ? X.drawer() : ''}${modalView()}`;
    seen.prev = seen.now; seen.now = new Set();
    // Mobile: tables become stacked cards; each cell carries its column label.
    document.querySelectorAll('table.tbl').forEach(t => {
      const ths = [...t.querySelectorAll(':scope > thead th')];
      if (!ths.length) return;
      const heads = ths.map(th => th.textContent.trim()), ars = heads.map(h => K.arOf(h.replace(/\(\d+ d\)/, '(60 d)')));
      // Arabic header first, English code-name below (exports read the data model, not the DOM).
      ths.forEach((th, i) => { if (ars[i]) { th.innerHTML = `<span class="thAr" dir="rtl" lang="ar">${ars[i]}</span><small class="thEn">${th.innerHTML}</small>`; } });
      t.querySelectorAll(':scope > tbody > tr').forEach(tr => { let i = 0; [...tr.children].forEach(td => { const span = td.colSpan || 1; if (span === 1 && heads[i]) { td.setAttribute('data-label', heads[i]); if (ars[i]) td.setAttribute('data-ar', ars[i]); } i += span; }); });
    });
    const db2 = document.querySelector('.drawerBody'); if (db2) db2.scrollTop = dScroll;
    const m2 = document.getElementById('main'); if (m2) m2.scrollTop = mScroll;
    root.scrollTo(0, wScroll);
    if (ui.drawerFocus) {
      const t = document.querySelector(`.drawerBody [data-anchor="${ui.drawerFocus}"]`);
      ui.drawerFocus = null;
      if (t) setTimeout(() => t.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 30);
    }
    if (focus) {
      const el = document.querySelector(focus.sel);
      if (el && !el.disabled) { el.focus({ preventScroll: true }); try { if (focus.s != null) el.setSelectionRange(focus.s, focus.e); } catch (e) { /* not a text field */ } }
    }
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.querySelectorAll('[data-count]').forEach(el => {
      const k = el.getAttribute('data-count') + '@' + ui.account, txt = el.textContent.trim(), to = Number(txt), from = prevCounts[k];
      prevCounts[k] = to;
      if (!/^\d+$/.test(txt) || from == null || from === to || reduce) return;
      el.classList.add('bump');
      const t0 = performance.now();
      const step = (t) => { const p = Math.min(1, (t - t0) / 240); el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); else el.classList.remove('bump'); };
      requestAnimationFrame(step);
    });
  }
  PFT.render = render;

  /** Deferred so a blur-triggered change never destroys the control the user is clicking. */
  let pending = null, pointerDown = false, deferred = false;
  const scheduleRender = () => {
    if (pointerDown) { deferred = true; return; }
    if (!pending) pending = setTimeout(() => { pending = null; render(); }, 0);
  };
  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  document.addEventListener('pointerup', () => { setTimeout(() => { pointerDown = false; if (deferred) { deferred = false; scheduleRender(); } }, 0); }, true);

  /* ---------- shell actions ---------- */
  function switchTo(id, quiet) {
    if (id === ui.account && !quiet) { ui.menu = null; return; }
    ui.account = id; ui.menu = null; ui.drawer = null; ui.q = ''; ui.product = null; ui.err = {}; ui.phDetail = null; ui.bulkView = null; ui.navOpen = false; ui.mcMobile = false; X.persistUi();
    const n = PFT.unreadCount(S(), ui.account), latest = PFT.notificationsFor(S(), ui.account).find(x => !x.read);
    if (n) toast(`${n} إشعار غير مقروء`, latest.title, 'bell'); else toast(isSup() ? 'شاشة المشرف' : `شاشة الصيدلية ${me().label}`, '', 'blue');
  }
  Object.assign(A, {
    menu: (el) => { ui.menu = ui.menu === el.dataset.key ? null : el.dataset.key; },
    switch: (el) => switchTo(el.dataset.id),
    nav: (el) => { setView(el.dataset.key); ui.phDetail = null; ui.bulkView = null; ui.menu = null; ui.navOpen = false; ui.mcMobile = false; },
    navToggle: () => { ui.navOpen = !ui.navOpen; },
    mode: (el) => switchTo(el.dataset.key === 'supervisor' ? 'SUP' : ui.lastPharmacy),
    welcomeGo: (el) => { ui.welcomed = true; ui.modal = null; switchTo(el.dataset.key === 'supervisor' ? 'SUP' : ui.lastPharmacy, true); },
    setVal: (el) => { set(ui, el.dataset.path, el.dataset.v); },
    toggle: (el, ev) => {
      if (ev.target.closest('button, input, select, a') && ev.target.closest('button, input, select, a') !== el) return false;
      const k = el.dataset.key, def = el.dataset.default === 'true';
      ui.expanded[k] = !(ui.expanded[k] == null ? def : ui.expanded[k]);
    },
    drawer: (el, ev) => { if (ev.target.closest('.copy')) return false; ev.stopPropagation(); ui.drawer = el.dataset.id; ui.drawerFocus = el.dataset.focus || null; ui.menu = null; },
    closeDrawer: () => { ui.drawer = null; ui.menu = null; },
    formOpen: (el) => { ui.forms[el.dataset.key] = ui.forms[el.dataset.key] || {}; },
    formClose: (el) => { delete ui.forms[el.dataset.key]; },
    modal: (el) => { ui.modal = el.dataset.key; ui.menu = null; },
    modalClose: () => { if (ui.modal === 'welcome') { ui.welcomed = true; X.persistUi(); } ui.modal = null; },
    modalBg: (el, ev) => { if (ev.target !== el) return false; ui.modal = null; },
    doFresh: () => {
      store.freshTrial(); Object.assign(ui, { modal: null, drawer: null, dec: {}, more: {}, rec: {}, dir: {}, rule: null, forms: {}, err: {}, q: '', product: null, qty: {}, bulk: null, bulkView: null, phDetail: null, policy: null, views: {}, inc: {}, out: {}, hist: {}, navOpen: false });
      ui.sup = { period: '30' };
      switchTo('A001', true); setView('find');
      toast('بدأت تجربة جديدة', 'أنت الآن صيدلية 001. اتبع شريط «الآن».', 'blue');
    },
    guideGo: (el) => { const d = el.dataset; if (d.acc) switchTo(d.acc, true); if (d.view) setView(d.view); if (d.req) { ui.drawer = d.req; ui.drawerFocus = d.focus || null; } ui.navOpen = false; },
    guideClose: () => store.mutate(st => { st.meta.guide = null; st.meta.guideDirective = null; st.meta.trial = false; }),
    doReset: () => {
      store.reset(); Object.assign(ui, { modal: null, drawer: null, dec: {}, more: {}, rec: {}, dir: {}, rule: null, forms: {}, err: {}, q: '', product: null, qty: {}, bulk: null, bulkView: null, phDetail: null, policy: null, account: 'A001', views: {}, inc: {}, out: {}, hist: {} });
      ui.sup = { period: '30' }; X.persistUi();
      toast('تمت إعادة ضبط بيانات العرض', 'تم استرجاع البيانات التجريبية الأصلية.', 'blue');
    },
    sound: () => { ui.sound = !ui.sound; X.persistUi(); if (ui.sound) { X.beep(); toast('تم تفعيل صوت الإشعارات', '', 'blue'); } },
    readAll: () => store.mutate(s => PFT.markRead(s, ui.account)),
    openNotif: (el) => {
      const n = S().notifications.find(x => x.id === el.dataset.id);
      store.mutate(s => PFT.markRead(s, ui.account, [n.id]));
      ui.menu = null;
      if (!n.requestId) return;
      const r = S().requests.find(x => x.id === n.requestId);
      if (isSup()) setView('transfers'); else setView(r.toId === myPid() ? 'incoming' : 'outgoing');
      ui.drawer = n.requestId;
      ui.drawerFocus = n.type === 'DIRECTIVE' ? 'directive' : (n.shipmentId && !isSup() && r.fromId === myPid() ? 'receive' : null);
    },
    copy: (el, ev) => {
      ev.stopPropagation();
      const text = el.dataset.text;
      const done = () => { el.classList.add('copied'); setTimeout(() => el.classList.remove('copied'), 900); toast('تم النسخ', text, 'blue'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, done); else done();
      return false;
    }
  });

  /* ---------- events ---------- */
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el) { if (ui.menu && !ev.target.closest('.menu')) { ui.menu = null; render(); } return; }
    if (el.disabled || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'OPTION') return;
    const fn = A[el.dataset.act];
    if (!fn) return;
    if (ui.menu && !el.closest('.menu') && el.dataset.act !== 'menu') ui.menu = null;
    const out = fn(el, ev);
    if (out !== false) render();
  });
  const timers = {};
  const later = (k, ms, f) => { clearTimeout(timers[k]); timers[k] = setTimeout(f, ms); };
  function liveQty(el) {
    const key = el.dataset.key, max = Number(el.dataset.max), row = document.getElementById('qe-' + key), add = document.getElementById('add-' + key);
    const v = el.value.trim(), n = PFT.toQty(v);
    let msg = '';
    if (v && (!Number.isInteger(n) || n < 1)) msg = 'أدخل كمية صحيحة لا تقل عن 1.';
    else if (v && n > max) msg = `الحد الأقصى المتاح من هذه الصيدلية هو ${max}. يمكنك إضافة ${max} فقط.`;
    delete ui.err['add:' + key];
    el.classList.toggle('bad', !!msg);
    if (add) add.disabled = !!msg || max <= 0;
    if (row) { row.hidden = !msg; row.firstElementChild.innerHTML = msg ? `<div class="fieldErr">${K.ar(msg)}</div>` : ''; }
  }
  function liveTo(el) {
    const hint = document.getElementById(el.dataset.hint);
    const v = el.value ? PFT.validateTo(S(), el.value) : null;
    const dup = v && v.ok && S().shipments.find(x => x.to === v.value);
    const msg = !v ? 'أدخل رقم TO كما هو في نظام ERP، مثل TO-000562491' : !v.ok ? v.message : dup ? `رقم ${v.value} مسجل مسبقاً على الطلب ${dup.requestId}.` : 'صيغة رقم TO صحيحة.';
    if (hint) { hint.className = 'hint ' + (v ? (v.ok && !dup ? 'okTxt' : 'negTxt') : ''); hint.innerHTML = K.ar(msg); }
    el.classList.toggle('bad', !!v && (!v.ok || !!dup));
    el.classList.toggle('good', !!v && v.ok && !dup);
  }
  function liveDiff(el) {
    const cell = document.getElementById(el.dataset.cell);
    if (!cell) return;
    const n = PFT.toQty(el.value), req = Number(el.dataset.req);
    const d = Number.isInteger(n) ? n - req : null;
    cell.textContent = d == null ? '—' : d > 0 ? '+' + d : String(d);
    cell.className = 'diff ' + (d === 0 ? 'zero' : d != null && d < 0 ? 'neg' : '');
    el.classList.toggle('bad', d == null || d > 0 || n < 0);
  }
  document.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el.dataset.bind) set(ui, el.dataset.bind, el.value);
    const ai = el.dataset.actInput;
    if (ai === 'search') { ui.q = el.value; later('search', 120, () => { X.autoPick(); render(); }); }
    else if (ai === 'debounce') later('deb', 200, render);
    else if (ai === 'reqQty') liveQty(el);
    else if (ai === 'toLive') liveTo(el);
    else if (ai === 'decQty') liveDiff(el);
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target, ac = el.dataset.actChange;
    if (el.dataset.bind) set(ui, el.dataset.bind, el.value);
    if (ac === 'cartQty') { X.cartQtyChange(el); scheduleRender(); return; }
    if (ac === 'bulkImport') { X.bulkImport(el); return; }
    if (ac === 'simFail') { ui.forms.simFail = el.checked; return; }
    if (el.hasAttribute('data-rr')) scheduleRender();
  });
  document.addEventListener('keydown', (ev) => {
    const el = ev.target;
    if (ev.key === 'Escape') { if (ui.modal === 'welcome') { ui.welcomed = true; X.persistUi(); ui.modal = null; } else if (ui.modal) ui.modal = null; else if (ui.navOpen) ui.navOpen = false; else if (ui.menu) ui.menu = null; else if (ui.drawer) ui.drawer = null; else return; render(); return; }
    if (ev.key !== 'Enter') return;
    if (el.id === 'q') {
      const m = PFT.searchProducts(S(), el.value), q = el.value.trim();
      if (m.length) { ui.product = (m.find(p => p.code === q || p.gtins.includes(q)) || m[0]).code; ui.q = ui.product; render(); }
      ev.preventDefault(); return;
    }
    if (el.dataset.enter === 'addCart') { ev.preventDefault(); A.addCart(el); render(); return; }
    if (el.dataset.actChange === 'cartQty') el.blur();
  });
  root.addEventListener('storage', (ev) => {
    if (ev.key !== store.KEY) return;
    const before = PFT.unreadCount(S(), ui.account);
    store.reloadFromStorage();
    const after = PFT.unreadCount(S(), ui.account);
    if (after > before) { const n = PFT.notificationsFor(S(), ui.account).find(x => !x.read); toast(n.title, n.body, 'bell'); }
    render();
  });

  let wasMobile = X.isMobile();
  root.addEventListener('resize', () => later('rs', 120, () => { const m = X.isMobile(); if (m !== wasMobile) { wasMobile = m; ui.navOpen = false; render(); } }));
  root.addEventListener('hashchange', () => { const id = X.fromHash(); if (id && id !== ui.account) { switchTo(id); render(); } });
  document.body.appendChild(X.toastBox);
  if (!ui.welcomed) ui.modal = 'welcome';
  X.persistUi();
  render();
  // V3.2: release expired reservations while the page is open (both pharmacies are notified).
  setInterval(() => { if (store.sweep()) render(); }, 60000);
})(window);
