/* Pharmacy Transfers PROTOTYPE — browser acceptance walk-through (Playwright).
 * Usage: node prototypes/pharmacy-transfers/tests/e2e.cjs http://localhost:4317/ [screenshotDir] */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://localhost:4317/';
const shots = process.argv[3] || null;
const results = [];
const ok = (n, msg) => { results.push(`PASS ${n} ${msg}`); };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const origins = new Set(); const errors = [];
  page.on('request', r => origins.add(new URL(r.url()).origin));
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
  const click = (sel) => page.locator(sel).first().click();
  const lastToast = async () => (await page.locator('.toast').last().innerText()).replace(/\s+/g, ' ');
  const as = async (acc) => { await click('[data-act="menu"][data-key="acct"]'); await click(`[data-act="switch"][data-id="${acc}"]`); };
  const search = async (q) => { await page.fill('#q', q); await page.waitForTimeout(250); };
  const add = async (code, sup, qty) => { await page.fill(`[id="rq-${code}|${sup}"]`, String(qty)); await click(`[data-act="addCart"][data-code="${code}"][data-sup="${sup}"]`); await page.waitForTimeout(60); };
  const openReq = async (id) => { await click(`[data-act="drawer"][data-id="${id}"]`); await page.waitForSelector('.drawer'); };
  const closeDrawer = () => page.keyboard.press('Escape');

  await page.goto(base);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.topbar');
  assert.match(await page.innerText('.protoPill'), /PROTOTYPE/);

  // 1-2 one item across pharmacies, split quantity
  await search('0010234');
  assert.equal(await page.locator('.split table.tbl tbody tr').count(), 3);
  ok(1, 'item 0010234 shows 3 supplying pharmacies in region (305 excluded)');
  await add('0010234', 'P100', 3); await add('0010234', 'P200', 2); await add('0010234', 'P112', 5);
  assert.match(await page.innerText('.selTotal'), /10\s*units from 3 pharmacies/);
  ok(2, 'Panadol split 3 + 2 + 5 = 10 shown immediately');
  await shot('01-find-stock');

  // 3-4 more items, cart preserved and grouped
  await search('Brufen'); await add('0003418', 'P200', 4);
  await search('Concor');
  const concor = await page.locator('.product .mono').first().innerText();
  await add(concor, 'P200', 4);
  await page.waitForTimeout(350);
  assert.equal((await page.innerText('#cart .cartStats')).replace(/\s+/g, ' ').match(/(\d+) Items (\d+) Units (\d+) Pharmacies/i).slice(1).join(','), '5,18,3');
  assert.equal(await page.locator('#cart .cGroup').nth(2).locator('.cLine').count(), 3);
  ok(3, 'different items from Pharmacy 200 grouped in one draft group');
  ok(4, 'cart preserved while searching other items');
  await add(concor, 'P200', 3);
  assert.match(await lastToast(), /Cart line updated/);
  assert.equal(await page.locator('#cart .cGroup').nth(2).locator('.cLine').count(), 3, 'no duplicate line');
  await shot('02-cart');

  // 5 submit independent requests per supplier
  await click('[data-act="submitCart"]');
  assert.match(await lastToast(), /3 requests submitted TR-000125, TR-000126, TR-000127/);
  ok(5, 'submitted TR-000125/126/127, one per supplying pharmacy');

  // 6-7 a later request to the same supplier is new and grouped with the earlier one
  await click('[data-act="nav"][data-key="find"]');
  await search('0010234'); await add('0010234', 'P100', 1);
  await click('[data-act="submitCart"]');
  assert.match(await lastToast(), /TR-000128/);
  await click('[data-act="tab"][data-name="outgoing"][data-key="all"]');
  const g100 = page.locator('.group').filter({ has: page.locator('.groupHead .pcode', { hasText: '100' }) });
  assert.ok(await g100.locator('text=TR-000125').count() && await g100.locator('text=TR-000128').count());
  ok(6, 'new request TR-000128 created after TR-000125 was submitted');
  ok(7, 'both independent requests shown under Pharmacy 100 group');
  await click('[data-act="group"][data-key="item"]');
  assert.ok(await page.locator('.group', { hasText: 'Panadol Extend' }).locator('tbody tr').count() >= 4);
  await shot('03-outgoing-by-item');
  await click('[data-act="group"][data-key="pharmacy"]');

  // 8-10 supplier 200 responds: full, partial, reject; reasons enforced
  await as('A200');
  assert.ok(Number(await page.innerText('.iconBtn .badge')) >= 1);
  await click('[data-act="nav"][data-key="incoming"]');
  await openReq('TR-000127');
  ok(8, 'Pharmacy 200 sees TR-000127 in Incoming Requests');
  const rowsSel = '.editor tbody tr';
  const rowFor = (name) => page.locator(rowsSel, { hasText: name });
  await rowFor('Panadol').locator('[data-act="quickDec"]', { hasText: 'Full' }).click();
  await rowFor('Brufen').locator('input.qty').fill('2'); await rowFor('Brufen').locator('input.qty').press('Tab'); await page.waitForTimeout(60);
  await rowFor('Concor').locator('[data-act="quickDec"]', { hasText: 'Reject' }).click();
  await click('[data-act="submitResponse"]');
  assert.match(await lastToast(), /Select a reason/);
  await rowFor('Brufen').locator('select').selectOption('RESERVED');
  await rowFor('Concor').locator('select').selectOption('OTHER');
  await click('[data-act="submitResponse"]');
  assert.match(await lastToast(), /Enter the reason text/);
  await rowFor('Concor').locator('input:not(.qty)').fill('Held for a clinic order');
  await rowFor('Brufen').locator('input.qty').fill('9'); await rowFor('Brufen').locator('input.qty').press('Tab'); await page.waitForTimeout(60);
  assert.match(await rowFor('Brufen').innerText(), /0 – 4 only/);
  await rowFor('Brufen').locator('input.qty').fill('2'); await rowFor('Brufen').locator('input.qty').press('Tab'); await page.waitForTimeout(60);
  await shot('04-response-editor');
  await click('[data-act="submitResponse"]');
  assert.match(await lastToast(), /partially approved/);
  ok(9, 'Panadol full, Brufen partial (2/4), Concor rejected');
  ok(10, 'reason required for partial/reject; text required for Other Reason; over-approval flagged');

  // 11-14 shipments
  const iim = '#iim-TR-000127';
  await page.fill(iim, '3-0012584'); await page.waitForTimeout(50);
  assert.match(await page.innerText('#iimHint-TR-000127'), /start with 2-00/);
  await page.fill(iim, '2-0012584'); await page.locator(iim).press('Tab'); await page.waitForTimeout(60);
  const shipRows = page.locator('.sec:has(h3:text("Register IIM shipment")) tbody tr');
  await shipRows.filter({ hasText: 'Panadol' }).locator('input').fill('2');
  await shipRows.filter({ hasText: 'Brufen' }).locator('input').fill('1');
  await shipRows.filter({ hasText: 'Brufen' }).locator('input').press('Tab'); await page.waitForTimeout(60);
  await click('[data-act="ship"]');
  assert.match(await lastToast(), /Shipment confirmed .* IIM 2-0012584/);
  ok(11, 'shipment confirmed with IIM 2-0012584');
  await page.fill(iim, '2-0012584'); await page.locator(iim).press('Tab'); await page.waitForTimeout(60);
  await shipRows.filter({ hasText: 'Brufen' }).locator('input').fill('1'); await shipRows.filter({ hasText: 'Brufen' }).locator('input').press('Tab'); await page.waitForTimeout(60);
  await click('[data-act="ship"]');
  assert.match(await lastToast(), /already registered/);
  await page.fill(iim, '2-0012585'); await page.locator(iim).press('Tab'); await page.waitForTimeout(60);
  await shipRows.filter({ hasText: 'Brufen' }).locator('input').fill('5'); await shipRows.filter({ hasText: 'Brufen' }).locator('input').press('Tab'); await page.waitForTimeout(60);
  await click('[data-act="ship"]');
  assert.match(await lastToast(), /only 1 unit\(s\) remain/);
  await click('[data-act="fillRemaining"]');
  await click('[data-act="ship"]');
  assert.match(await lastToast(), /IIM 2-0012585/);
  assert.match(await page.innerText('.drawerHead'), /Completed/);
  assert.equal(await page.locator('.shipCard').count(), 2);
  ok(12, 'two IIM shipments registered on TR-000127');
  ok(13, 'Brufen split across shipments (1 + 1)');
  ok(14, 'over-transfer, duplicate IIM and over-approval prevented');
  await shot('05-shipments');
  await closeDrawer();

  // 15-17 receipt by requester, independent per shipment
  await as('A084');
  await click('[data-act="menu"][data-key="notif"]');
  assert.ok(await page.locator('.nItem', { hasText: 'TR-000127' }).count() >= 2);
  ok(17, 'requester received approval and shipment notifications');
  await page.locator('.nItem', { hasText: 'TR-000127' }).first().click();
  await page.waitForSelector('.drawer');
  const ship1 = page.locator('.shipCard', { hasText: '2-0012584' });
  await ship1.locator('tbody tr', { hasText: 'Panadol' }).locator('input').fill('1');
  await ship1.locator('tbody tr', { hasText: 'Panadol' }).locator('input').press('Tab'); await page.waitForTimeout(60);
  await page.locator('.shipCard', { hasText: '2-0012584' }).locator('[data-act="receive"]').click();
  assert.match(await page.locator('.shipCard', { hasText: '2-0012584' }).innerText(), /Partially Received/);
  await page.locator('.shipCard', { hasText: '2-0012584' }).locator('tbody tr', { hasText: 'Panadol' }).locator('input').fill('3');
  await page.locator('.shipCard', { hasText: '2-0012584' }).locator('tbody tr', { hasText: 'Panadol' }).locator('input').press('Tab'); await page.waitForTimeout(60);
  await page.locator('.shipCard', { hasText: '2-0012584' }).locator('[data-act="receive"]').click();
  assert.match(await lastToast(), /cannot exceed/);
  await page.locator('.shipCard', { hasText: '2-0012585' }).locator('[data-act="receive"]').click();
  assert.match(await page.innerText('.drawerHead'), /Completed[\s\S]*Partially Received/);
  ok(15, 'partial receipt on shipment 1 and full receipt on shipment 2, independently');
  ok(16, 'transfer Completed while receipt is Partially Received');
  await page.locator('.shipCard', { hasText: '2-0012584' }).locator('[data-key^="disc-"]').click();
  await page.locator('.inlineForm select').selectOption('DAMAGED_TRANSIT');
  await click('[data-act="resolveDisc"]');
  assert.match(await page.innerText('.drawerHead'), /Received/);
  await shot('06-receipt');
  await closeDrawer();

  // 18 history
  await click('[data-act="nav"][data-key="history"]');
  await page.fill('[data-bind$="|iim"]', '2-0012585'); await page.locator('[data-bind$="|iim"]').press('Tab'); await page.waitForTimeout(60);
  assert.equal(await page.locator('.card .tbl').first().locator('tbody tr').count(), 1);
  await click('[data-act="clearHist"]');
  await page.fill('[data-bind$="|code"]', '0010234'); await page.locator('[data-bind$="|code"]').press('Tab'); await page.waitForTimeout(60);
  assert.ok(await page.locator('.card .tbl').first().locator('tbody tr').count() >= 4);
  ok(18, 'history filters by IIM and item code; summaries by pharmacy and item rendered');
  await shot('07-history');

  // 19-20 supervisor
  await as('SUP');
  const kpi = async (k) => Number(await page.locator(`[data-act="kpi"][data-key="${k}"] b`).innerText());
  await page.waitForTimeout(300);
  assert.equal(await kpi('all'), 13);
  assert.equal(await kpi('awaiting-response'), 5);
  assert.equal(await kpi('completed'), 4);
  assert.equal(await kpi('rejected'), 1);
  await shot('08-supervisor-overview');
  await click('[data-act="kpi"][data-key="awaiting-response"]');
  assert.equal(await page.locator('.main .tbl > tbody > tr.click').count(), 5);
  ok(19, 'KPIs computed from records (13 total, 5 pending, 4 completed, 1 rejected) and KPI filter opens 5 records');
  await click('[data-act="clearSupFilter"]');
  await openReq('TR-000127');
  await click('[data-act="formOpen"][data-key="comment-TR-000127"]');
  await page.fill('textarea[data-bind="forms|comment-TR-000127|text"]', 'Please keep Concor for the clinic order.');
  await click('[data-act="comment"]');
  await click('[data-act="formOpen"][data-key="flag-TR-000127"]');
  await page.fill('[data-bind="forms|flag-TR-000127|note"]', 'Review Concor rejection');
  await click('[data-act="flag"]');
  await click('[data-act="formOpen"][data-key="recon-TR-000127"]');
  await page.fill('[data-bind="forms|recon-TR-000127|note"]', 'Can 2 more Brufen be released?');
  await click('[data-act="reconsider"]');
  const tl = await page.innerText('.timeline');
  assert.match(tl, /Administrative comment/); assert.match(tl, /Flagged for supervisor review/); assert.match(tl, /requested reconsideration/);
  ok(20, 'supervisor comment, flag and reconsideration recorded in the audit timeline');
  await shot('09-supervisor-drawer');
  await closeDrawer();

  // 21 persistence
  await page.reload(); await page.waitForSelector('.topbar');
  assert.match(await page.innerText('.acctBtn'), /Regional Supervisor/);
  await click('[data-act="nav"][data-key="overview"]');
  assert.equal(await kpi('all'), 13);
  await as('A200');
  await click('[data-act="nav"][data-key="incoming"]');
  await click('[data-act="tab"][data-name="incoming"][data-key="review"]');
  assert.ok(await page.locator('text=TR-000127').count());
  ok(21, 'state persists after refresh and account switching; reconsideration reaches Pharmacy 200');
  await as('SUP');
  await click('[data-act="nav"][data-key="pharmacies"]'); await shot('10-pharmacies');
  await click('[data-act="nav"][data-key="data"]'); await shot('11-data-management');

  // 22 reset only prototype keys
  await page.evaluate(() => localStorage.setItem('PHARMFLOW_SIDEBAR_COLLAPSED', 'keep'));
  await click('[data-act="modal"][data-key="reset"]');
  await click('[data-act="doReset"]');
  assert.match(await lastToast(), /Type RESET/);
  await page.fill('#resetConfirm', 'RESET');
  await click('[data-act="doReset"]');
  const after = await page.evaluate(() => ({ keep: localStorage.getItem('PHARMFLOW_SIDEBAR_COLLAPSED'), n: JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('pharmflow.prototype.pharmacyTransfers.state')))).requests.length }));
  assert.deepEqual(after, { keep: 'keep', n: 9 });
  ok(22, 'reset restored 9 seed requests and left non-prototype storage untouched');

  // 23 layout at 1366x768: no horizontal page overflow on main screens
  for (const acc of ['A084', 'SUP']) {
    await as(acc);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, 'no horizontal overflow for ' + acc);
  }
  ok(23, 'no horizontal overflow at 1366×768');

  // 24 network isolation
  const blocked = await page.evaluate(() => window.__PFT_BLOCKED_REQUESTS__.length);
  assert.deepEqual([...origins], [new URL(base).origin]);
  assert.equal(blocked, 0);
  ok(24, `all requests same-origin (${[...origins].join(', ')}); no blocked or external calls`);
  assert.deepEqual(errors, []);
  results.push('PASS console: no errors');
  await browser.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('FAIL', e); process.exit(1); });
