/* PROTOTYPE V2 — Excel / PDF / Print exports and the Bulk Transfer Excel template + import.
 * Exports reuse the exact rows the screen shows (same selectors, same filters).
 * SheetJS is vendored locally and loaded lazily; nothing leaves the browser. */
(function (root) {
  'use strict';
  const PFT = root.PFT, K = PFT.ui, esc = K.esc, X = PFT.app;
  const { S, ui, A, toast } = X;
  let xlsxPromise = null;
  function loadXlsx() {
    if (root.XLSX) return Promise.resolve(root.XLSX);
    if (!xlsxPromise) xlsxPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/sheetjs-0.20.3/xlsx.full.min.js';
      s.onload = () => resolve(root.XLSX);
      s.onerror = () => { xlsxPromise = null; reject(new Error('xlsx')); };
      document.head.appendChild(s);
    });
    return xlsxPromise;
  }
  PFT.loadXlsx = loadXlsx;

  const reasonsOf = (state, req) => req.lines.map(l => l.reason ? `${PFT.itemName(state, l.code)}: ${PFT.reasonLabel(PFT.REASONS, l.reason)}${l.note ? ' — ' + l.note : ''}` : l.close ? `${PFT.itemName(state, l.code)}: ${PFT.reasonLabel(PFT.REASONS, l.close.reason)}` : '').filter(Boolean).join(' | ');
  function transferRecords(rows) {
    const s = S();
    return rows.map(r => ({ 'Request': r.req.id, 'Bulk Batch': r.req.bulkId || '', 'Date': K.fmtDT(r.req.createdAt), 'From': r.to.code, 'From Name': r.to.name, 'To': r.from.code, 'To Name': r.from.name,
      'Status': r.status, 'Receiving': r.receiving, 'Items': r.itemCount, 'Requested': r.totals.requested, 'Approved': r.req.respondedAt ? r.totals.approved : '', 'Transferred': r.totals.shipped,
      'Received': r.totals.received, 'Rejected': r.req.respondedAt ? r.totals.rejected : '', 'Remaining': r.totals.remaining, 'TO Numbers': r.tos.join(', '), 'Reasons': reasonsOf(s, r.req) }));
  }
  function itemRecords(rows, search) {
    return PFT.historyByItem(S(), rows, search).map(x => ({ 'Item Code': x.code, 'Item Name': x.name, 'Request': x.row.req.id, 'Date': K.fmtDT(x.row.req.createdAt), 'From': x.row.to.code, 'To': x.row.from.code,
      'Requested': x.m.requested, 'Transferred': x.m.shipped, 'Received': x.m.received, 'Rejected': x.row.req.respondedAt ? x.m.rejected : '', 'TO Numbers': x.tos.join(', '), 'Status': x.row.status,
      'Reason': x.line.reason ? PFT.reasonLabel(PFT.REASONS, x.line.reason) + (x.line.note ? ' — ' + x.line.note : '') : x.line.close ? PFT.reasonLabel(PFT.REASONS, x.line.close.reason) : '' }));
  }
  /** Same selection as the visible table for each export scope. */
  function dataset(scope) {
    const s = S(), stamp = K.fmtDT(X.now());
    if (scope === 'history') {
      const f = X.histF(), rows = X.histRows();
      const item = f.mode === 'item';
      return { title: `Transfer History — ${X.me().label}`, sub: `${item ? 'By Item' : 'By Transfer'} · ${[f.direction || 'All directions', f.status || 'All statuses', f.search && `Search “${f.search}”`, f.from && `From ${f.from}`, f.to && `To ${f.to}`].filter(Boolean).join(' · ')} · Generated ${stamp}`, records: item ? itemRecords(rows, f.search) : transferRecords(rows), file: `Transfer_History_${item ? 'By_Item' : 'By_Transfer'}` };
    }
    if (scope === 'transfers') {
      const f = ui.sup.t || {}, rows = X.supTransferRows();
      return { title: 'Transfers Register — Supervisor', sub: `${[f.status || 'All statuses', f.pharmacy && 'Pharmacy ' + PFT.pharmacy(s, f.pharmacy).code, f.search && `Search “${f.search}”`, f.from && `From ${f.from}`, f.to && `To ${f.to}`, f.period && f.period !== 'all' && `Last ${f.period} days`].filter(Boolean).join(' · ')} · Generated ${stamp}`, records: transferRecords(rows), file: 'Transfers_Register' };
    }
    if (scope === 'bulk') {
      const b = s.bulks.find(x => x.id === ui.bulkView), sum = PFT.bulkSummary(s, b);
      return { title: `Bulk Transfer ${b.id}${b.title ? ' — ' + b.title : ''}`, sub: `Operational ${sum.operationalPct}% · Fulfillment ${sum.fulfilmentPct}% · Generated ${stamp}`, records: transferRecords(sum.rows), file: `Bulk_${b.id}` };
    }
    return { title: '', sub: '', records: [], file: 'export' };
  }

  A.export = (el) => {
    const d = dataset(el.dataset.scope), fmt = el.dataset.fmt;
    root.__PFT_LAST_EXPORT__ = { scope: el.dataset.scope, fmt, count: d.records.length, title: d.title };
    if (!d.records.length) { toast('لا توجد بيانات للتصدير', 'غيّر الفلاتر ثم حاول مرة أخرى.', 'amber'); return false; }
    if (fmt === 'xlsx') {
      loadXlsx().then(XLSX => {
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(d.records);
        ws['!cols'] = Object.keys(d.records[0]).map(k => ({ wch: Math.min(40, Math.max(10, k.length + 2)) }));
        XLSX.utils.book_append_sheet(wb, ws, 'Transfers');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[d.title], [d.sub], ['Fictional prototype data — not for operational use.']]), 'About');
        XLSX.writeFile(wb, `PharmFlow_${d.file}_${X.now().slice(0, 10)}.xlsx`);
        toast('تم تصدير ملف Excel', `${d.records.length} سطر`, 'green');
      }, () => toast('تعذر تحميل مكتبة Excel', '', 'red'));
      return false;
    }
    printDoc(d, fmt === 'pdf');
    return false;
  };

  function printDoc(d, pdf) {
    const cols = Object.keys(d.records[0]);
    let area = document.getElementById('printArea');
    if (!area) { area = document.createElement('div'); area.id = 'printArea'; document.body.appendChild(area); }
    area.innerHTML = `<div class="printHead"><img src="assets/pharmflow-mark.svg" alt=""><div><h1>${esc(d.title)}</h1><p>${esc(d.sub)}</p></div><span class="proto">PROTOTYPE · fictional data</span></div>
      <table><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${d.records.map(r => `<tr>${cols.map(c => `<td dir="auto">${esc(r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="printFoot">${d.records.length} rows</p>`;
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); root.removeEventListener('afterprint', done); };
    root.addEventListener('afterprint', done);
    toast(pdf ? 'اختر "Save as PDF" في نافذة الطباعة' : 'جاري فتح نافذة الطباعة', `${d.records.length} سطر بنفس الفلاتر الظاهرة`, 'blue');
    setTimeout(() => { try { root.print(); } finally { setTimeout(done, 400); } }, 60);
  }

  /* ---------- Bulk template + import ---------- */
  const HEAD = ['Item Code', 'From Pharmacy', 'To Pharmacy', 'Qty', 'Over Reason'];
  A.bulkTemplate = () => {
    loadXlsx().then(XLSX => {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([HEAD, ['1078456', '700', '100', 4, ''], ['1023654', '700', '100', 2, ''], ['1054872', '900', '200', 3, '']]);
      ws['!cols'] = HEAD.map(() => ({ wch: 16 }));
      ['A2', 'A3', 'A4', 'B2', 'B3', 'B4', 'C2', 'C3', 'C4'].forEach(c => { if (ws[c]) ws[c].t = 's'; });
      XLSX.utils.book_append_sheet(wb, ws, 'Bulk Transfer');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Fictional template for the PharmFlow Pharmacy Transfers prototype.'], ['Item Code: product code (text).'], ['From / To Pharmacy: pharmacy codes 100–950.'], ['Qty: positive whole number.'], ['Over Reason: required only when Qty exceeds the Suggested Qty.']]), 'Instructions');
      XLSX.writeFile(wb, 'PharmFlow_Bulk_Transfer_Template.xlsx');
      root.__PFT_LAST_EXPORT__ = { scope: 'template', fmt: 'xlsx', count: 3 };
      toast('تم تنزيل القالب', 'بيانات تجريبية فقط.', 'green');
    }, () => toast('تعذر تحميل مكتبة Excel', '', 'red'));
    return false;
  };
  X.bulkImport = (input) => {
    const file = input.files && input.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast('الملف كبير جداً', 'الحد الأقصى 2 ميجابايت.', 'red'); input.value = ''; return; }
    Promise.all([loadXlsx(), file.arrayBuffer()]).then(([XLSX, buf]) => {
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json(ws, { raw: false, defval: '' });
      const norm = (o, k) => { const key = Object.keys(o).find(x => x.trim().toLowerCase() === k.toLowerCase()); return key ? String(o[key]).trim() : ''; };
      const missing = HEAD.slice(0, 4).filter(h => !raw.length || !Object.keys(raw[0]).some(k => k.trim().toLowerCase() === h.toLowerCase()));
      if (missing.length) { toast('الملف لا يطابق القالب', `الأعمدة المطلوبة غير موجودة: ${missing.join('، ')}`, 'red'); return; }
      const rows = raw.map(o => ({ id: 'imp' + Math.random().toString(36).slice(2, 9), code: norm(o, 'Item Code'), from: norm(o, 'From Pharmacy'), to: norm(o, 'To Pharmacy'), qty: norm(o, 'Qty'), overReason: norm(o, 'Over Reason') }))
        .filter(r => r.code || r.from || r.to || r.qty);
      if (!rows.length) { toast('الملف فارغ', '', 'red'); return; }
      ui.bulk.rows = rows; ui.bulk.checked = true; ui.bulk.step = 'edit';
      const v = PFT.validateBulk(S(), ui.account, rows);
      toast(v.ok ? 'تم استيراد الملف' : 'تم استيراد الملف مع أخطاء', v.ok ? `${rows.length} سطر جاهز للمراجعة.` : `${v.errorRows} سطر يحتاج تصحيح قبل الإرسال. لن يتم إرسال أي جزء من الدفعة.`, v.ok ? 'green' : 'amber');
      PFT.render();
    }, () => toast('تعذر قراءة الملف', 'تأكد أن الملف بصيغة Excel أو CSV.', 'red')).finally(() => { input.value = ''; });
  };
})(window);
