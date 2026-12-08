/* PROTOTYPE V2 — presentation kit: formatting, icons, KPI cards, chips, donut, Arabic text helpers.
 * No business rules here. */
(function (root) {
  'use strict';
  const PFT = root.PFT;
  const K = PFT.ui = {};

  K.esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const esc = K.esc;
  /** Arabic content block: RTL only inside, codes/TO/numbers isolated as LTR. */
  K.ar = (text, cls) => `<span class="ar ${cls || ''}" dir="rtl">${esc(text).replace(/(TR-\d+|TO-\d*|BT-\d+|SH-\d+|[A-Za-z][A-Za-z0-9 .,/%-]*[A-Za-z0-9]|\d+(?:[.,]\d+)?)/g, '<bdi dir="ltr">$1</bdi>')}</span>`;
  K.auto = (text) => `<span dir="auto">${esc(text)}</span>`;
  K.fmtDT = (iso) => iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  K.fmtD = (iso) => iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
  K.fmtShort = (iso) => iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
  K.agoAr = (iso, now) => {
    const m = Math.max(0, Math.round((Date.parse(now) - Date.parse(iso)) / 60000));
    if (m < 1) return 'الآن';
    if (m < 60) return `منذ ${m} دقيقة`;
    const h = Math.round(m / 60);
    if (h < 24) return `منذ ${h} ساعة`;
    return `منذ ${Math.round(h / 24)} يوم`;
  };
  K.waitText = (iso, now) => {
    const h = Math.max(0, Math.round((Date.parse(now) - Date.parse(iso)) / 3600000));
    return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d ${h % 24} h`;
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
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    chev: '<path d="M9 6l6 6-6 6"/>', down: '<path d="M6 9l6 6 6-6"/>', left: '<path d="M15 6l-6 6 6 6"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>', copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', checks: '<path d="M2 12.5l4.5 4.5L15 8"/><path d="M11 16l1 1L22 7"/>', flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
    msg: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z"/>', truck: '<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
    box: '<path d="M21 8l-9-5-9 5 9 5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>', alert: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17h.01"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.8-4.2L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.8 4.2L21 15"/><path d="M21 20v-5h-5"/>',
    swap: '<path d="M7 4L3 8l4 4"/><path d="M3 8h13"/><path d="M17 20l4-4-4-4"/><path d="M21 16H8"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/>', excel: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/><path d="M9 12l4 5M13 12l-4 5"/>',
    print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>', upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>', shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    sound: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6"/>', mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l4 6M21 9l-4 6"/>',
    panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>', gavel: '<path d="M14 4l6 6M11 7l6 6M4 20l7-7M9.5 5.5l9 9"/>'
  };
  K.icon = (n, cls) => `<svg class="i ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
  const I = K.icon;

  /** Stable group accents per pharmacy code (cart groups, bulk pairs). */
  const ACC = ['#2F6FDB', '#0E8C98', '#7C4DE8', '#C27400', '#1F9D68', '#B4467B', '#4D6A9B', '#8C6D1F', '#2E8BC0', '#6B4E9B'];
  K.accent = (p) => ACC[Math.max(0, ['001', '002', '003', '004', '005', '006', '007', '008', '009', '010'].indexOf(p.code)) % ACC.length];
  /** Pharmacies are shown as "صيدلية 001" (3-digit code only; no names or real company codes). */
  K.pharm = (p) => p ? `<span class="pharm" dir="rtl" title="كود الصيدلية ${esc(p.code)}"><span class="pAr">صيدلية</span><bdi class="pcode" dir="ltr">${esc(p.code)}</bdi></span>` : '—';


  /** Arabic companions for the English UI (English stays the primary LTR label; Arabic is a small RTL subtitle). */
  K.AR = {
    // navigation + page titles
    'Find Stock': 'البحث عن الأصناف', 'Pending Additional': 'بانتظار تحويل الكمية الإضافية', 'Partially Completed': 'مكتمل جزئيًا', 'Remaining Qty': 'المتبقي', 'New': 'جديد', 'Seen': 'تم الاطلاع', 'Done': 'تم التنفيذ', 'Supervisor Requests': 'طلبات المشرف', 'Availability Rule': 'معادلة المتاح', 'Directive': 'طلب المشرف', 'No.': 'الرقم', 'Qty To Transfer': 'الكمية المطلوب تحويلها', 'Action': 'الإجراء', 'Due': 'الموعد', 'Issued': 'أُرسل', 'Directive Qty': 'الكمية المطلوب تحويلها', 'Available': 'المتاح', 'Transferred': 'المحوَّل', 'Daily Avg': 'متوسط يومي', 'Coverage': 'التغطية', 'Kept': 'يُحتفظ به', 'Category': 'الفئة', 'Override': 'تعديل يدوي', 'Usage': 'المبيعات/الاستهلاك', 'Transfer Cart': 'قائمة الطلب', 'Transfer Benefit': 'أثر التحويلات', 'Incoming Transfers': 'التحويلات الواردة', 'Outgoing Transfers': 'التحويلات الصادرة',
    'Transfer History': 'سجل التحويلات', 'Overview': 'نظرة عامة', 'Transfers': 'التحويلات', 'Pharmacies': 'الصيدليات', 'Bulk Transfer': 'التحويل الجماعي',
    'Data Management': 'إدارة البيانات', 'New Bulk Transfer': 'تحويل جماعي جديد', 'Review Bulk Transfer': 'مراجعة التحويل الجماعي',
    // KPIs
    'To Receive': 'بانتظار تأكيد الاستلام', 'Action Required': 'مطلوب إجراء', 'All Requests': 'كل الطلبات', 'Total Requests': 'إجمالي الطلبات', 'Total': 'الإجمالي',
    'Active Pharmacies': 'الصيدليات النشطة', 'Available Pharmacies': 'صيدليات متاحة', 'Fulfillment Rate': 'نسبة التلبية', 'Rejected / Partial': 'مرفوض / جزئي',
    'Requests Sent': 'طلبات مرسلة', 'Requests Received': 'طلبات واردة', 'Requests': 'الطلبات', 'Rows': 'الصفوف', 'Total Units': 'إجمالي الوحدات',
    'Unique Items': 'عدد الأصناف', 'Measured Transfers': 'تحويلات تم قياسها', 'Fully Sold': 'مُباع بالكامل', 'Partly Sold': 'مُباع جزئياً', 'Not Moving': 'لم يتحرك', 'Utilization Rate': 'نسبة الاستفادة', 'Sold Since Receipt': 'المُباع بعد الاستلام', 'Days Since Receipt': 'أيام منذ الاستلام', 'Sold': 'المُباع', 'Benefit': 'الأثر بعد الاستلام', 'Times': 'عدد المرات', 'Short Units': 'وحدات ناقصة', 'Transfer Benefit': 'أثر التحويلات', 'Your Stock': 'رصيدك', 'Your Sales (60 d)': 'مبيعاتك (60 يوم)', 'Pending': 'قيد الانتظار',
    // statuses (request + receiving + driver)
    'Pending Transfer': 'بانتظار التحويل', 'Awaiting Delivery': 'بانتظار الاستلام', 'Completed': 'مكتمل', 'Rejected': 'مرفوض', 'Cancelled': 'ملغي',
    'Not Transferred': 'لم يُحوَّل', 'Partially Received': 'استلام جزئي', 'Received': 'تم الاستلام', 'Received · Difference': 'تم الاستلام', 'Partial': 'جزئي', 'Pickup not recorded': 'لم يُسجَّل المندوب',
    'Waiting for Driver': 'بانتظار المندوب', 'Picked Up by Driver': 'استلمه المندوب', 'Failed': 'فشل', 'Valid': 'صحيح',
    // table headers
    'Request': 'الطلب', 'Requested': 'المطلوب', 'Transferred': 'المحوَّل', 'TO Number': 'رقم TO', 'Status': 'الحالة', 'Receiving': 'الاستلام', 'Actions': 'الإجراءات',
    'Date': 'التاريخ', 'From': 'من', 'To': 'إلى', 'Direction': 'من ← إلى', 'Type': 'النوع', 'Pharmacy': 'الصيدلية', 'Requesting Pharmacy': 'الصيدلية الطالبة', 'Item': 'الصنف',
    'Item Code': 'كود الصنف', 'Item Name': 'اسم الصنف', 'Items': 'الأصناف', 'Stock': 'الرصيد', 'Source Stock': 'رصيد المصدر', 'Sales': 'المبيعات', 'Qty': 'الكمية',
    'Requested Qty': 'الكمية المطلوبة', 'Transfer Qty': 'كمية التحويل', 'Transferred Qty': 'الكمية المحوَّلة', 'Difference': 'الفرق', 'Reason': 'السبب',
    'Rejection Reason': 'سبب الرفض', 'Remaining': 'المتبقي', 'Suggested': 'المقترح', 'Suggested Qty': 'متاح الآن', 'Units': 'الوحدات',
    'Requested Units': 'الوحدات المطلوبة', 'Fulfillment': 'التلبية', 'Time': 'الوقت', 'By': 'بواسطة', 'Method': 'الطريقة', 'Result': 'النتيجة', 'Details': 'التفاصيل',
    'Batch': 'التشغيلة', 'Title': 'العنوان', 'Created': 'تاريخ الإنشاء', 'Approved': 'الاعتماد', 'Committed': 'التنفيذ', 'Open': 'فتح', 'Add': 'إضافة', 'Add Qty': 'كمية الإضافة',
    'Remove': 'حذف', 'Delete': 'حذف', 'Update': 'تحديث', 'Transfer Now': 'حوّل الآن', 'Instruct Qty': 'الكمية الموجَّهة', 'Over Reason': 'سبب الزيادة',
    'Operational Progress': 'التقدم التشغيلي', 'Outstanding Receiving': 'استلام معلق', 'Pending Supplier Actions': 'إجراءات معلقة على المورّد',
    'Sales (60 d)': 'المبيعات (60 يوم)', 'Retained (now → new)': 'المحتفظ به (الآن ← الجديد)', 'Suggested (now → new)': 'المقترح (الآن ← الجديد)',
    // key actions
    'Incoming': 'وارد', 'Outgoing': 'صادر', 'Confirm Transfer Received': 'تأكيد استلام التحويل', 'View Details': 'عرض التفاصيل'
  };

  /** Arabic button labels (English kept as tooltip). */
  K.BTN = { 'Cancel': 'إلغاء', 'Save Policy': 'حفظ السياسة', 'Open Details': 'فتح التفاصيل', 'Clear Cart': 'تفريغ القائمة', 'Back to Edit': 'رجوع للتعديل', 'View all': 'عرض الكل',
    'View Details': 'التفاصيل', 'Upload Stock': 'رفع الرصيد', 'Upload Sales': 'رفع المبيعات', 'Upload Combined File': 'رفع ملف موحد', 'Sync Now': 'مزامنة الآن',
    'Submit Bulk Transfer': 'إرسال التحويل الجماعي', 'Review Cart': 'مراجعة قائمة الطلب', 'Review': 'مراجعة', 'Reset Demo': 'إعادة ضبط التجربة', 'Reject Request': 'رفض الطلب',
    'Reject All': 'رفض الكل', 'Register TO': 'تسجيل رقم TO', 'Receive All Items': 'استلام كل الأصناف', 'Print': 'طباعة', 'New Bulk Transfer': 'تحويل جماعي جديد',
    'Mark as Picked Up': 'تم الاستلام من المندوب', 'Keep': 'إبقاء', 'Find Stock': 'البحث عن الأصناف', 'Download Template': 'تحميل النموذج', 'Document Difference': 'توثيق الفرق',
    'Continue Searching': 'متابعة البحث', 'Confirm Transfer Received': 'تأكيد الاستلام', 'Confirm Received': 'تأكيد الاستلام', 'Close Remaining…': 'إغلاق المتبقي…',
    'Close Remaining': 'إغلاق المتبقي', 'Clear': 'مسح', 'Cancel Request…': 'إلغاء الطلب…', 'Cancel Request': 'إلغاء الطلب', 'Approve All': 'موافقة على الكل',
    'Apply to all rows': 'تطبيق على كل الصفوف', 'All Pharmacies': 'كل الصيدليات', 'All Batches': 'كل الدفعات', 'Add Row': 'إضافة صف', 'Open': 'فتح', 'View': 'عرض',
    'Send Request': 'إرسال الطلب', 'Submit Request': 'إرسال الطلب', 'Add to Cart': 'أضف لقائمة الطلب', 'Submit All': 'إرسال الطلبات', 'Submit': 'إرسال الطلب', 'Add': 'إضافة' };
  /** One-line Arabic hint per screen: what to do here. */
  K.HINT = {
    'Find Stock': 'ابحث بكود الصنف أو اسمه، اختر صيدلية لديها رصيد، أدخل الكمية واضغط +، ثم افتح «قائمة الطلب» واضغط «إرسال الطلبات».',
    'Transfer Cart': 'راجع الكميات المجمّعة لكل صيدلية، ثم اضغط «إرسال الطلبات». يصل كل طلب فوراً للصيدلية المحوِّلة.',
    'Transfer Benefit': 'هل استفادت الصيدلية من الكمية المحوَّلة؟ نقارن المبيعات بعد الاستلام بالكمية المستلمة بعد 14 و30 يوماً (بيانات مبيعات محاكاة).',
    'Incoming Transfers': 'طلبات من صيدليات أخرى تنتظر ردك: افتح الطلب، وافق أو ارفض، ثم سجّل رقم TO عند التحويل.',
    'Outgoing Transfers': 'طلباتك المرسلة مجمّعة حسب الصيدلية المحوِّلة. تابع مسار كل طلب، وعند وصول الأصناف اضغط «تأكيد الاستلام».',
    'Transfer History': 'كل التحويلات الواردة والصادرة مع إمكانية البحث والتصدير إلى Excel أو PDF.',
    'Overview': 'ملخص التحويلات في المنطقة: الطلبات المتأخرة، المعلقة، ونسبة التلبية لكل صيدلية.',
    'Transfers': 'سجل كل طلبات المنطقة. اضغط على أي طلب لرؤية تفاصيله ومساره، أو لإرسال طلب من المشرف.',
    'Pharmacies': 'أداء كل صيدلية: الطلبات المرسلة والواردة والمعلقة ونسبة التلبية.',
    'Bulk Transfer': 'وجّه عدة تحويلات بين الصيدليات دفعة واحدة، إدخالاً يدوياً أو من ملف Excel.',
    'New Bulk Transfer': 'أضف الصفوف (من، إلى، الصنف، الكمية) ثم راجع وأرسل.',
    'Review Bulk Transfer': 'راجع الطلبات الناتجة قبل الإرسال النهائي.',
    'Data Management': 'بيانات الرصيد والمبيعات التجريبية (رفع ومزامنة محاكاة).',
    'Supervisor Requests': 'كل طلبات المشرف وحالتها: جديد ← تم الاطلاع ← تم التنفيذ. الطلب يعمل على التحويل نفسه، وهذه القائمة للمتابعة فقط.',
    'Availability Rule': 'كيف نحسب الكمية المتاحة للتحويل في كل صيدلية. اضبط المعاملات أو اختر قالباً جاهزاً، وشاهد أثر ذلك على كل صنف قبل الحفظ.'
  };
  K.bi = (en, cls) => { const a = K.arOf(en); return a ? `<span class="bi ${cls || ''}"><span class="biAr" dir="rtl" lang="ar">${esc(a)}</span><small class="biEn">${esc(en)}</small></span>` : esc(en); };

  /** V3 journey in 3 steps: طلب ← تحويل ← استلام (current step highlighted). Rejection is a side status
   * ("مرفوض: السبب"), never a separate step. The supplier reviews, reduces or rejects and enters the TO in one screen. */
  K.journey = (row, big) => {
    const t = row.totals, req = row.req, steps = [['طلب', 'done'], ['تحويل', ''], ['استلام', '']];
    if (req.cancelled) steps[1] = ['ملغي', 'stop'];
    else if (req.lines.some(l => l.decision === 'pending')) steps[1][1] = 'cur';
    else if (t.approved === 0 || (t.shipped === 0 && t.remaining === 0)) steps[1] = ['مرفوض', 'stop'];
    else if (t.shipped === 0) steps[1][1] = 'cur';
    else {
      steps[1][1] = t.remaining > 0 ? 'part' : 'done';
      steps[2][1] = row.receiving === 'Received' ? (t.remaining > 0 ? 'part' : 'done') : 'cur';
    }
    return `<div class="jWrap"><ol class="journey ${big ? 'big' : ''}" dir="rtl" lang="ar" aria-label="مسار الطلب: طلب، تحويل برقم TO، استلام">${steps.map(([l, st], i) => `<li class="js-${st || 'todo'}"><span class="jDot">${st === 'done' ? I('check') : st === 'stop' ? I('x') : i + 1}</span><span class="jLab">${K.ar(l)}</span></li>`).join('')}</ol>${K.sideStatus(row)}</div>`;
  };
  /** Side status for rejected or reduced items: "مرفوض: السبب" / "مرفوض جزئياً: السبب". */
  K.sideStatus = (row) => {
    const req = row.req;
    if (req.cancelled) return `<div class="sideSt gray">${K.ar('ملغي: ' + PFT.cancelLabel(req.cancelled))}</div>`;
    if (row.label === 'Completed' || row.stage === 'additional') return '';
    // Lines reopened by a supervisor directive keep their old reason in history only.
    const rej = req.lines.filter(l => (l.reason || (l.close && l.close.reason)) && PFT.lineMetrics(PFT.app.S(), req, l).rejected > 0);
    if (!rej.length || req.lines.some(l => l.decision === 'pending')) return '';
    const reasons = [...new Set(rej.map(l => PFT.reasonLabel(PFT.REASONS, l.reason || l.close.reason)))].join('، ');
    const all = row.totals.approved === 0 || (row.totals.shipped === 0 && row.totals.remaining === 0);
    return `<div class="sideSt">${K.ar((all ? 'مرفوض: ' : 'مرفوض جزئياً: ') + reasons)}</div>`;
  };
  /** V3.2 cumulative totals line: «مطلوب 10 · استُلم 5 + 3 = 8 · متبقي 2» (each shipment has its own TO). */
  K.totalsLine = (row) => {
    const s = PFT.app.S(), t = row.totals;
    const parts = t.shipments.map(sh => PFT.sum(sh.receipts, r => PFT.sum(r.lines, x => x.qty))).filter(q => q > 0);
    const left = Math.max(0, t.requested - t.received - t.inTransit);
    const rec = parts.length > 1 ? `استُلم ${parts.join(' + ')} = ${t.received}` : `استُلم ${t.received}`;
    return `<div class="totLine" dir="rtl" lang="ar"><span>مطلوب <b>${t.requested}</b></span><span>${rec.replace(/(\d+)$/, '<b>$1</b>')}</span>${t.inTransit ? `<span>في الطريق <b>${t.inTransit}</b></span>` : ''}<span class="${left ? 'tlWarn' : 'tlOk'}">متبقي <b>${left}</b></span></div>`;
  };
  /** Direction of the items, from the sending to the receiving pharmacy (transfer headers only). */
  K.route = (fromP, toP, cls) => `<span class="route2 ${cls || ''}" dir="rtl" lang="ar"><span class="rEnd"><small>من</small>${K.pharm(fromP)}</span><span class="rArrow" aria-label="إلى">←</span><span class="rEnd"><small>إلى</small>${K.pharm(toP)}</span></span>`;

  K.arOf = (en) => K.AR[String(en).trim()] || '';
  K.arSub = (en, cls) => { const a = K.arOf(en); return a ? `<small class="arSub ${cls || ''}" dir="rtl" lang="ar">${esc(a)}</small>` : ''; };

  /** Expiry-inspired KPI: thick side accent; accent, value and icon share one semantic tone. */
  K.kpi = ({ label, value, icon, tone, sub, act, key, on, count }) => `<button type="button" class="kpi t-${tone || 'navy'} ${on ? 'on' : ''}" ${act ? `data-act="${act}" data-key="${esc(key)}"` : 'tabindex="-1" data-static="1"'}>
    <span class="kTop"><span class="kLab">${K.arOf(label) ? `<span class="kAr" dir="rtl" lang="ar">${esc(K.arOf(label))}</span>` : ""}<span class="kLabel">${esc(label)}</span></span><span class="kIcon">${I(icon || 'pulse')}</span></span>
    <b class="kVal" data-count="${esc(count || ('k-' + label))}">${value == null ? '—' : value}</b>${sub ? `<small>${sub}</small>` : ''}</button>`;
  K.kpis = (list, cls) => `<div class="kpis ${cls || ''}" style="--n:${list.length}">${list.map(K.kpi).join('')}</div>`;

  const ST = { 'Pending Additional': 'amber', 'Partially Completed': 'teal', 'Pending Transfer': 'amber', 'Awaiting Delivery': 'purple', 'Completed': 'green', 'Rejected': 'red', 'Cancelled': 'gray',
    'Not Transferred': 'gray', 'Partially Received': 'amber', 'Received': 'teal', 'Received · Difference': 'amber', '—': 'none',
    'Waiting for Driver': 'gray', 'Picked Up by Driver': 'purple', 'Pickup not recorded': 'none' };
  K.chip = (s, tone) => { if (s === '—') return '<span class="faint">—</span>'; const a = K.arOf(s); return `<span class="chip c-${tone || ST[s] || 'gray'}${a ? ' arChip' : ''}" data-en="${esc(s)}" title="${esc(s)}"${a ? ' dir="rtl" lang="ar"' : ''}>${esc(a || s)}</span>`; };
  K.bulkTag = (req) => (req.bulkId ? `<span class="tag t-purple" title="Supervisor bulk transfer">${I('layers')}${esc(req.bulkId)}</span>` : '') + K.dirTag(req);
  /** «المطلوب: نهاية اليوم» when the due date is today, else «المطلوب: <date>». */
  K.dueText = (due) => { const t = PFT.app && PFT.app.now ? PFT.app.now().slice(0, 10) : ''; return due === t ? 'المطلوب: نهاية اليوم' : 'المطلوب: ' + due; };
  /** «طلب من المشرف» badge while a supervisor directive is in force on the transfer. */
  K.dirTag = (req) => { const st = PFT.app && PFT.app.S && PFT.app.S(); return st && PFT.activeDirective && PFT.activeDirective(st, req.id) ? `<span class="tag t-red dirTag" dir="rtl" lang="ar" title="Supervisor directive">${I('gavel')}طلب من المشرف</span>` : ''; };
  const DIR_TONE = { new: 'red', seen: 'amber', done: 'green', superseded: 'gray' };
  K.DIR_TONE = DIR_TONE;
  K.dirChip = (st) => `<span class="chip c-${DIR_TONE[st]} ar dirChip" dir="rtl" lang="ar" data-st="${st}">${esc(PFT.DIRECTIVE_STATUS[st])}</span>`;
  K.STATUS_COLORS = { 'Pending Transfer': '#E0A21B', 'Awaiting Delivery': '#8B5CF6', 'Completed': '#1F9D68', 'Rejected': '#D64545', 'Cancelled': '#98A2B3' };

  K.copyBtn = (text) => `<button type="button" class="copy" title="Copy" aria-label="Copy ${esc(text)}" data-act="copy" data-text="${esc(text)}">${I('copy')}</button>`;
  K.toRef = (ref) => `<span class="toRef"><bdi dir="ltr">${esc(ref)}</bdi>${K.copyBtn(ref)}</span>`;
  K.reasonText = (id, note, list) => id ? K.ar(PFT.reasonLabel(list || PFT.REASONS, id) + (note ? ' — ' + note : '')) : '';
  K.options = (list, sel, placeholder) => `<option value="">${esc(placeholder || 'اختر السبب…')}</option>` + list.map(r => `<option value="${r.id}" ${r.id === sel ? 'selected' : ''}>${esc(r.label)}</option>`).join('');

  /** Donut with 2px surface gaps between segments, legend with counts and percentages. */
  K.donut = (segments, centerValue, centerLabel, act) => {
    const total = PFT.sum(segments, s => s.count);
    const R = 52, W = 16, Cc = 2 * Math.PI * R;
    let off = 0;
    const gap = total && segments.filter(s => s.count).length > 1 ? 2 : 0;
    const arcs = segments.filter(s => s.count).map(s => {
      const len = s.count / total * Cc;
      const a = `<circle r="${R}" cx="64" cy="64" fill="none" stroke="${s.color}" stroke-width="${W}" stroke-dasharray="${Math.max(0, len - gap)} ${Cc}" stroke-dashoffset="${-off}" transform="rotate(-90 64 64)" ${act ? `data-act="${act}" data-key="${esc(s.key || s.label)}"` : ''} class="arc"><title>${esc(s.label)}: ${s.count} (${Math.round(s.count / total * 100)}%)</title></circle>`;
      off += len;
      return a;
    }).join('');
    return `<div class="donutWrap"><svg class="donut" viewBox="0 0 128 128" role="img" aria-label="${esc(centerLabel)}"><circle r="${R}" cx="64" cy="64" fill="none" stroke="#EEF2F7" stroke-width="${W}"/>${arcs}
      <text x="64" y="62" text-anchor="middle" class="dv">${centerValue}</text><text x="64" y="80" text-anchor="middle" class="dl">${esc(centerLabel)}</text></svg>
      <div class="legend">${segments.map(s => `<button type="button" ${act ? `data-act="${act}" data-key="${esc(s.key || s.label)}"` : ''}><span class="sw" style="background:${s.color}"></span><span class="grow">${esc(s.label)}</span><b>${s.count}</b><span class="faint pct">${total ? Math.round(s.count / total * 100) : 0}%</span></button>`).join('')}</div></div>`;
  };
  K.progress = (pct, tone, label) => `<div class="prog"><div class="progBar"><i class="t-${tone}" style="width:${Math.max(0, Math.min(100, pct))}%"></i></div><span>${label}</span></div>`;
})(typeof globalThis !== 'undefined' ? globalThis : this);
