// Receiving → Expiry quick integration: alert period, batch alert, optional
// Add to Expiry (idempotent, additive), permission gating and strict separation
// from Receiving state. Offline: DOM via linkedom, RPCs mocked.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const {parseHTML}=require('linkedom');
const read=p=>fs.readFileSync(p,'utf8');
const CARD='<section id="lastScanCard"><div class="cardHeader"><h3>Last Scan</h3></div><div class="lastScanHero"><div class="lastScanMetaRow"><div>Item Number</div></div></div></section>';
function memoryStorage(){const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
function fixture({handheld=false,allowed={RECEIVING:[true,true],EXPIRY:[true,true]},batchQty=5,rpc}={}){
 const {document,window}=parseHTML(`<!doctype html><html><body${handheld?' class="zebraDevice"':''}>${CARD}<section id="settingsOperatorsPanel"></section></body></html>`);
 // linkedom has no HTMLSelectElement.value; mirror the browser contract.
 const selectProto=Object.getPrototypeOf(document.createElement('select'));
 Object.defineProperty(selectProto,'value',{configurable:true,get(){const v=this.__value;return v!==undefined&&[...this.querySelectorAll('option')].some(o=>o.value===v)?v:(this.querySelector('option')?.value||'');},set(v){this.__value=String(v);}});
 const calls=[],workspace={lastScan:null,receivingHistory:[{transactionId:'T1',quantity:5}],orderData:[{itemCode:'100234',receivedQty:5}],activeOrders:['PO-1']};
 const timers=[];
 const c={document,window:null,console,JSON,Math,Date,Promise,Error,Array,Object,Number,String,RegExp,Set,Map,
  CustomEvent:class{constructor(t,o){this.type=t;this.detail=o?.detail;}},Option:window.Option||class{constructor(t,v){const o=document.createElement('option');o.textContent=t;o.value=v;return o;}},
  Event:window.Event,localStorage:memoryStorage(),sessionStorage:memoryStorage(),crypto:{randomUUID:()=>crypto.randomUUID()},
  setTimeout:(f)=>{timers.push(f);return timers.length;},clearTimeout:()=>{},
  AuthState:{user:{id:'U1'},context:{pharmacy_id:'P1',user_id:'U1'}},AppState:{workspace},
  isLikelyZebraDevice:()=>handheld,ensureDeviceId:()=>'DEV1',normalizeItemCode:x=>String(x||'').trim().toUpperCase(),
  getOperationalCurrentBatchQuantity:()=>batchQty,getItemByCode:()=>({category:'Tablets'}),
  ExpiryCaptureEngine:{workers:[{worker_id:'W-DESK',worker_name:'Desktop'},{worker_id:'W-HH',worker_name:'Handheld'}],selectedWorkerId:'',storageKey:()=>'pf_worker'},
  expiryCurrentSource:()=>handheld?'HANDHELD':'PC',expiryDeviceId:()=>'DEV1',
  ensureExpiryActiveSession:async()=>{calls.push(['session']);return 'S1';},
  PharmFlowPermissions:{allowed:(m,w=false)=>!!allowed[m]?.[w?1:0],require(m,w){if(!this.allowed(m,w))throw new Error(`${m}: modification is not permitted.`);}},
 };
 c.window=c;c.addEventListener=()=>{};c.dispatchEvent=()=>{};
 c.authRpc=async(name,args)=>{calls.push([name,JSON.parse(JSON.stringify(args))]);return rpc?rpc(name,args,calls):null;};
 vm.createContext(c);
 vm.runInContext(read('js/expiry-operation.js'),c);
 vm.runInContext(read('js/receiving-expiry-quick.js'),c);
 const Q=vm.runInContext('ReceivingExpiryQuick',c);
 // refreshLastScan renders the live Last Scan; mirror that contract.
 const renderCard=Q.render;Q.render=scan=>{workspace.lastScan=scan;return renderCard(scan);};
 const flush=async()=>{for(let i=0;i<20;i++){await new Promise(r=>setImmediate(r));while(timers.length)timers.shift()();}};
 return {c,Q,calls,workspace,document,flush,renderCard};
}
const fields=dialog=>{const [qty,batch]=dialog.querySelectorAll('input'),[month,year]=dialog.querySelectorAll('.pfSelect');return [qty,batch,month,year];};
const SCAN={itemName:'PANADOL EXTRA',itemCode:'100234',gtin:'06281086010234',lot:'AB123',expiry:'2027-03-31',quantity:1,transactionId:'T1',scanTime:'2026-12-19T10:00:00Z'};
const ackFor=(args)=>({operation_id:args.p_operation_id,state_id:'ST1',event_id:crypto.randomUUID()});
const setSetting=(f,value)=>f.c.localStorage.setItem('pharmflow.expiryAlert.v1.P1',JSON.stringify(value));

test('alert period: 3, 6 and 12 months (expired included), outside range and unavailable expiry show nothing',()=>{
 const {Q}=fixture(),today=new Date(2026,11,19);
 const s=m=>({mode:m,revision:1});
 assert.ok(Q.evaluate('2027-03-18',s('M3'),today));
 assert.equal(Q.evaluate('2027-03-20',s('M3'),today),null);
 assert.ok(Q.evaluate('2027-06-19',s('M6'),today));
 assert.equal(Q.evaluate('2027-06-20',s('M6'),today),null);
 assert.ok(Q.evaluate('2027-12-19',s('M12'),today));
 assert.equal(Q.evaluate('2027-12-20',s('M12'),today),null);
 const expired=Q.evaluate('2026-11-30',s('M3'),today);assert.equal(expired.expired,true);assert.equal(expired.remaining,'Expired');
 assert.equal(Q.evaluate('',s('M12'),today),null);
 assert.equal(Q.evaluate('2027-13-01',s('M12'),today),null);
 assert.equal(Q.evaluate('2027-03-31',null,today),null);
 assert.equal(Q.evaluate('2027-02-28',s('M3'),today).remaining,'2 mo');
 assert.equal(Q.evaluate('2027-06-19',s('M6'),today).remaining,'6 mo');
 assert.equal(Q.evaluate('2027-01-08',s('M3'),today).remaining,'20 d');
});
test('custom range: explicit start/end inclusive, full year 2027, month-only GS1 dates use month end',()=>{
 const {Q}=fixture(),today=new Date(2026,11,19),y2027={mode:'RANGE',range_start:'2027-01-01',range_end:'2027-12-31'};
 assert.ok(Q.evaluate('2027-01-01',y2027,today));assert.ok(Q.evaluate('2027-12-31',y2027,today));
 assert.equal(Q.evaluate('2026-12-31',y2027,today),null);assert.equal(Q.evaluate('2028-01-01',y2027,today),null);
 const monthOnly=Q.evaluate('2027-02-00',y2027,today);assert.ok(monthOnly);assert.equal(monthOnly.label,'02/2027');assert.equal(Q.evaluate('2027-07-19',y2027,today).label,'07/2027','month and year only, never the day');assert.equal(monthOnly.expiry.iso,'2027-02-28');
 assert.equal(Q.evaluate('2026-11-15',{mode:'RANGE',range_start:'2026-11-01',range_end:'2026-11-30'},today).expired,true);
});
test('the setting is one server read per pharmacy shared by Desktop and Handheld, and it is cached for offline display',async()=>{
 for(const handheld of [false,true]){
  const f=fixture({handheld,rpc:n=>n==='get_pharmflow_expiry_alert_setting_v1'?{mode:'RANGE',range_start:'2027-01-01',range_end:'2027-12-31',revision:3,configured:true}:null});
  const value=await f.Q.loadSetting(true);
  assert.equal(value.mode,'RANGE');assert.deepEqual(f.calls.filter(x=>x[0]==='get_pharmflow_expiry_alert_setting_v1').map(x=>x[1]),[{p_pharmacy_id:'P1'}]);
  assert.equal(JSON.parse(f.c.localStorage.getItem('pharmflow.expiryAlert.v1.P1')).range_end,'2027-12-31');
 }
});
test('batch-specific alert inside the existing card on Desktop and Handheld; different Batches of one product evaluate separately',()=>{
 for(const handheld of [false,true]){
  const f=fixture({handheld});setSetting(f,{mode:'M6',revision:1});
  f.Q.render({...SCAN,lot:'NEAR',expiry:'2027-02-28'});
  const alert=f.document.querySelector('.rxExpiryAlert');
  assert.equal(alert.hidden,false);assert.equal(alert.querySelector('[data-rx-exp-date]').textContent,handheld?'EXP 02/27':'Expiry 02/2027');assert.match(alert.getAttribute('title'),/Batch NEAR/);
  assert.ok(handheld?alert.parentElement.classList.contains('lastScanMetaRow'):alert.closest('.cardHeader'),'alert stays inside the existing card');
  f.Q.render({...SCAN,lot:'FAR',expiry:'2029-01-31'});
  assert.equal(alert.hidden,true,'same product, later batch: no alert');
  const button=f.document.querySelector('[data-rx-exp-add]');assert.equal(button.hidden,false,'Add to Expiry stays optional');
  f.Q.render(null);assert.equal(button.hidden,true);assert.equal(alert.hidden,true);
 }
});
test('Add to Expiry is shown only with Receiving write + Expiry write; alert needs Expiry read; server rejects are surfaced',()=>{
 const cases=[[{RECEIVING:[true,true],EXPIRY:[true,false]},false,true],[{RECEIVING:[true,false],EXPIRY:[true,true]},false,true],[{RECEIVING:[true,true],EXPIRY:[false,false]},false,false],[{RECEIVING:[true,true],EXPIRY:[true,true]},true,true]];
 for(const [allowed,button,alert] of cases){
  const f=fixture({allowed});setSetting(f,{mode:'M12',revision:1});f.Q.render(SCAN);
  const b=f.document.querySelector('[data-rx-exp-add]'),a=f.document.querySelector('.rxExpiryAlert');
  assert.equal(!!b&&!b.hidden&&!!b.closest('.cardHeader:not([hidden])')&&!b.closest('[hidden]'),button,JSON.stringify(allowed));
  assert.equal(!!a&&!a.hidden&&!a.closest('[hidden]'),alert,JSON.stringify(allowed));
 }
});
test('GS1 scan: exact raw scan, Batch and expiry come from the authoritative parser; quantity reuses the Receiving batch quantity',async()=>{
 const f=fixture({rpc:(n,a)=>n==='save_pharmflow_expiry_desktop_capture_v1'?ackFor(a):null});setSetting(f,{mode:'M12',revision:1});
 const raw='01062810860102341727033110AB123';
 f.Q.rememberScan({raw,identifierDisplay:SCAN.gtin,gtin:SCAN.gtin,lot:'AB123',expiry:'2027-03-31'});
 f.Q.render(SCAN);await f.Q.open();await f.flush();
 const dialog=f.document.querySelector('.rxExpiryDialog');
 const [qty,batch,month,year]=fields(dialog);
 assert.equal(qty.value,'5');assert.equal(batch.value,'AB123');assert.equal(batch.readOnly,true);assert.equal(month.value,'3');assert.match(month.textContent,/3 · Mar/);assert.equal(year.value,'2027');assert.equal(month.readOnly,true);
 assert.equal(dialog.querySelector('select').value,'W-DESK');
 dialog.dispatchEvent(new f.document.defaultView.Event('submit',{cancelable:true}));await f.flush();
 const save=f.calls.find(x=>x[0]==='save_pharmflow_expiry_desktop_capture_v1')[1];
 assert.deepEqual(Object.keys(save).sort(),['p_capture','p_operation_id','p_pharmacy_id','p_session_id']);
 assert.equal(save.p_session_id,'S1');
 assert.deepEqual({...save.p_capture},{kind:'KNOWN',identifier_display:'06281086010234',raw_scan:raw,scan_format:'GS1',quantity:5,expiry_month:3,expiry_year:2027,worker_id:'W-DESK',batch_no:'AB123',sample_serial:null,device_id:'DEV1',source:'PC',item_code:'100234',item_name:'PANADOL EXTRA',category:'Tablets'});
 assert.equal(vm.runInContext('ExpiryOperation',f.c).scanFacts(save.p_capture.raw_scan).identifier,save.p_capture.identifier_display);
});
test('no 2D barcode (supplement): manual expiry, quantity and Batch on the selected Receiving product; PLAIN source; Handheld uses its session RPC',async()=>{
 const f=fixture({handheld:true,rpc:(n,a)=>n==='save_pharmflow_expiry_session_capture_v2'?{...ackFor(a),confirmed_capture:a.p_capture,pharmacy_id:'P1'}:null});
 const scan={...SCAN,gtin:'BT 122585',lot:'',expiry:''};f.Q.render(scan);await f.Q.open();await f.flush();
 const dialog=f.document.querySelector('.rxExpiryDialog'),[qty,batch,month,year]=fields(dialog);
 assert.equal(batch.readOnly,false);assert.equal(month.readOnly,false);assert.equal(month.value,'');
 assert.notEqual(f.document.activeElement?.tagName,'INPUT','Handheld must not raise the soft keyboard on open');
 batch.value=' L-0042 ';month.value='9';year.value='2027';qty.value='3';
 dialog.dispatchEvent(new f.document.defaultView.Event('submit',{cancelable:true}));await f.flush();
 const save=f.calls.find(x=>x[0]==='save_pharmflow_expiry_session_capture_v2')[1].p_capture;
 assert.equal(save.scan_format,'PLAIN');assert.equal(save.raw_scan,'BT 122585');assert.equal(save.identifier_display,'BT 122585');
 assert.equal(save.batch_no,'L-0042');assert.equal(save.expiry_month,9);assert.equal(save.quantity,3);assert.equal(save.source,'HANDHELD');assert.equal(save.worker_id,'W-HH');
});
test('quantity 5 then a separate quantity 3 sends 5 and 3 (server adds to 8); an added batch is not re-sent',async()=>{
 let state=0;
 const f=fixture({rpc:(n,a)=>{if(n==='save_pharmflow_expiry_desktop_capture_v1'){state+=a.p_capture.quantity;return ackFor(a);}return null;}});
 assert.equal(f.Q.suggestedQty(SCAN),5);
 f.Q.render(SCAN);await f.Q.open();await f.flush();
 let dialog=f.document.querySelector('.rxExpiryDialog');dialog.dispatchEvent(new f.document.defaultView.Event('submit',{cancelable:true}));await f.flush();
 assert.equal(f.Q.suggestedQty(SCAN),0,'the same batch quantity is never proposed again');
 assert.match(f.document.querySelector('[data-rx-exp-add]').textContent,/In Expiry 5/);assert.equal(f.document.querySelector('[data-rx-exp-add]').disabled,true);
 f.c.getOperationalCurrentBatchQuantity=()=>8;f.Q.render(SCAN);
 assert.equal(f.Q.suggestedQty(SCAN),3,'only the new quantity is proposed');
 await f.Q.open();await f.flush();dialog=f.document.querySelector('.rxExpiryDialog');
 assert.equal(dialog.querySelector('input').value,'3');
 dialog.dispatchEvent(new f.document.defaultView.Event('submit',{cancelable:true}));await f.flush();
 const sent=f.calls.filter(x=>x[0]==='save_pharmflow_expiry_desktop_capture_v1').map(x=>x[1].p_capture.quantity);
 assert.deepEqual(sent,[5,3]);assert.equal(state,8);
 assert.equal(new Set(f.calls.filter(x=>x[0]==='save_pharmflow_expiry_desktop_capture_v1').map(x=>x[1].p_operation_id)).size,2,'each add is its own operation');
});
test('double click is single-flight; a lost response retries the same operation id and payload; a committed check returns the original ack',async()=>{
 let release,attempt=0;const committed={};
 const f=fixture({rpc:(n,a)=>{
  if(n==='save_pharmflow_expiry_desktop_capture_v1'){attempt++;
   if(attempt===1)return new Promise((_,reject)=>{release=()=>{committed[a.p_operation_id]=ackFor(a);reject(Object.assign(new Error('network'),{serverRejected:false}));};});
   return committed[a.p_operation_id]||ackFor(a);}
  if(n==='reserve_pharmflow_expiry_capture_v1')return committed[a.p_operation_id]?{operation_id:a.p_operation_id,status:'COMMITTED',result:committed[a.p_operation_id]}:{operation_id:a.p_operation_id,status:'RESERVED'};
 }});
 const op={operationId:crypto.randomUUID(),payload:{kind:'KNOWN',quantity:5,device_id:'DEV1',source:'PC'},scope:'U1/P1',itemCode:'100234'};
 const first=f.Q.submit(op),second=f.Q.submit(op);
 await f.flush();release();
 const [r1,r2]=await Promise.all([first,second]);
 assert.equal(r1,r2);assert.equal(r1.uncertain,true);
 assert.equal(f.calls.filter(x=>x[0]==='save_pharmflow_expiry_desktop_capture_v1').length,1,'double click sends once');
 assert.equal(f.Q._state().pending.operationId,op.operationId,'uncertain add is retained for exact retry');
 const r3=await f.Q.submit(op);
 assert.equal(r3.ok,true);assert.equal(r3.ack.event_id,committed[op.operationId].event_id,'committed check returns the original acknowledgement');
 assert.equal(f.calls.filter(x=>x[0]==='save_pharmflow_expiry_desktop_capture_v1').length,1,'retry after commit does not send again');
 assert.equal(f.Q._state().pending,null);
});
test('retry of an uncommitted add re-sends the identical payload with the same id; a definitive rejection writes nothing and clears it',async()=>{
 let n=0;const f=fixture({rpc:(name,a)=>{
  if(name==='reserve_pharmflow_expiry_capture_v1')return {operation_id:a.p_operation_id,status:'RESERVED'};
  if(name==='save_pharmflow_expiry_desktop_capture_v1'){n++;if(n===1)throw Object.assign(new Error('timeout'),{serverRejected:false});return ackFor(a);}
 }});
 const op={operationId:crypto.randomUUID(),payload:{kind:'KNOWN',quantity:2,device_id:'DEV1',source:'PC'},scope:'U1/P1',itemCode:'100234'};
 assert.equal((await f.Q.submit(op)).uncertain,true);
 assert.equal((await f.Q.submit(op)).ok,true);
 const saves=f.calls.filter(x=>x[0]==='save_pharmflow_expiry_desktop_capture_v1').map(x=>x[1]);
 assert.equal(saves.length,2);assert.deepEqual(saves[0],saves[1]);
 const g=fixture({rpc:name=>{if(name==='save_pharmflow_expiry_desktop_capture_v1')throw Object.assign(new Error('Invalid expiry'),{serverRejected:true,httpStatus:400});}});
 const r=await g.Q.submit({operationId:crypto.randomUUID(),payload:{kind:'KNOWN',quantity:2,device_id:'DEV1',source:'PC'},scope:'U1/P1',itemCode:'100234'});
 assert.equal(r.ok,false);assert.equal(!!r.uncertain,false);assert.match(r.message,/expiry/i);assert.equal(g.Q._state().pending,null);
});
test('Expiry failure never touches Receiving: quantities, ledger, last scan, order status and manifest stay byte-identical; no Receiving RPC is called',async()=>{
 const f=fixture({rpc:n=>{if(n==='save_pharmflow_expiry_desktop_capture_v1')throw Object.assign(new Error('offline'),{serverRejected:false});}});
 f.workspace.lastScan={...SCAN};const before=JSON.stringify(f.workspace);
 f.Q.render(f.workspace.lastScan);await f.Q.open();await f.flush();
 const dialog=f.document.querySelector('.rxExpiryDialog');dialog.dispatchEvent(new f.document.defaultView.Event('submit',{cancelable:true}));await f.flush();
 assert.match(dialog.querySelector('.rxExpiryStatus').textContent,/Receiving is unaffected/);
 assert.equal(JSON.stringify(f.workspace),before);
 const names=f.calls.map(x=>x[0]).filter(x=>x!=='session');
 assert.ok(names.every(x=>/expiry|^list_pharmacy_expiry_workers$/.test(x)),names.join());
 assert.ok(!names.some(x=>/receiving|manifest|cloud|order/.test(x)));
 assert.match(f.document.querySelector('[data-rx-exp-add]').textContent,/Retry/);
});
test('users without Expiry write cannot add: the client refuses before any Expiry RPC',async()=>{
 const f=fixture({allowed:{RECEIVING:[true,true],EXPIRY:[true,false]}});
 const r=await f.Q.submit({operationId:crypto.randomUUID(),payload:{kind:'KNOWN',quantity:1,device_id:'DEV1',source:'PC'},scope:'U1/P1',itemCode:'100234'});
 assert.equal(r.ok,false);assert.match(r.message,/not permitted/);
 assert.equal(f.calls.length,0);
});
test('wiring: Last Scan render hook, exact-scan memory, scanner-focus guard, rpcRules, script and stylesheet tags',()=>{
 const ui=read('ui.js'),receiving=read('js/receiving.js'),hh=read('js/handheld-runtime.js'),perm=read('js/permissions.js'),index=read('index.html');
 assert.equal((ui.match(/window\.ReceivingExpiryQuick\?\.render\(/g)||[]).length,2);
 assert.match(receiving,/window\.ReceivingExpiryQuick\?\.rememberScan\(parsed\);\s*\n\s*const current=masterRecord\?\.found/);
 assert.match(hh,/getElementById\("receivingExpiryQuickOverlay"\)\) return true;/);
 assert.match(perm,/get_pharmflow_expiry_alert_setting_v1=\['EXPIRY',false\]/);assert.match(perm,/save_pharmflow_expiry_alert_setting_v1=\['EXPIRY',true\]/);
 assert.match(index,/<script src="js\/receiving-expiry-quick\.js\?v=[^"]+"><\/script>/);assert.match(index,/css\/receiving-expiry-quick\.css\?v=/);
 assert.ok(index.indexOf('<script src="js/receiving-expiry-quick.js?v')>index.indexOf('<script src="js/expiry.js'),'loads after the Expiry capture modules');
 // The module never calls Receiving writers.
 const src=read('js/receiving-expiry-quick.js');
 for(const writer of ['receiveOrderItem','receiveAutoAllocatedItem','addReceivingTransaction','setLastScan','append_pharmflow','save_pharmflow_active_order','updateItemReceivedQuantity','pharmflow_expiry_current_state'])assert.ok(!src.includes(writer),writer);
});
test('migration: deny-by-default table, membership + Expiry checks, admin-only save, revision guard, authenticated-only execute',()=>{
 const sql=read('supabase/migrations/20261219232455_expiry_alert_setting.sql');
 assert.match(sql,/enable row level security/);assert.match(sql,/revoke all on table public\.pharmflow_expiry_alert_settings_v1 from public, anon, authenticated/);
 assert.match(sql,/require_access\(p_pharmacy_id,'EXPIRY',false,'get_pharmflow_expiry_alert_setting_v1'/);
 assert.match(sql,/require_access\(p_pharmacy_id,'EXPIRY',true,'save_pharmflow_expiry_alert_setting_v1'/);
 assert.match(sql,/is_pharmacy_admin\(p_pharmacy_id\) is not true/);assert.match(sql,/EXPIRY_ALERT_CONFLICT/);
 assert.equal((sql.match(/security definer/g)||[]).length,2);assert.equal((sql.match(/set search_path to 'pg_catalog','public'/g)||[]).length,2);
 assert.match(sql,/revoke all on function public\.save_pharmflow_expiry_alert_setting_v1\(uuid,text,date,date,bigint\) from public, anon/);
});

test('stale alert: the card always follows the live Last Scan; a previous item batch/date is never shown again (Desktop + Handheld)',()=>{
 for(const handheld of [false,true]){
  const f=fixture({handheld});setSetting(f,{mode:'M12',revision:1});
  f.Q.render({...SCAN,lot:'OLD',expiry:'2027-08-31'});
  const alert=f.document.querySelector('.rxExpiryAlert');assert.equal(alert.hidden,false);assert.match(alert.getAttribute('title'),/Batch OLD/);
  // Another item outside the period becomes the live Last Scan; any later
  // repaint (setting refresh, modal close, permissions) must use it.
  f.workspace.lastScan={...SCAN,itemCode:'200999',itemName:'OTHER',lot:'NEW',expiry:'2030-01-31',transactionId:'T2',scanTime:'2026-12-19T10:05:00Z'};
  f.renderCard();
  assert.equal(alert.hidden,true,'previous item alert disappears');
  // Clear: no live scan means no Expiry state at all.
  f.workspace.lastScan=null;f.renderCard();
  assert.equal(alert.hidden,true);assert.equal(f.document.querySelector('[data-rx-exp-add]').hidden,true);
 }
});
test('stale alert/CLEAR root cause: [hidden] wins over the display rules of the moved alert, the action and the saved acknowledgement',()=>{
 const css=read('css/receiving-expiry-quick.css'),surface=read('css/receiving-surface.css');
 assert.match(css,/\.rxExpiryAlert\[hidden\],\.rxExpiryAddButton\[hidden\]\{display:none!important\}/);
 assert.match(surface,/body\.zebraDevice\.zebraReceivingActive \.handheldScanSavedAck\[hidden\]\{visibility:hidden!important\}/);
 const ui=read('ui.js');
 // CLEAR stays a UI-only reset: it never calls a Receiving writer.
 const clear=ui.slice(ui.indexOf('.getElementById("btnHandheldClearLastScan")'),ui.indexOf('GET CURRENT LAST SCAN ITEM'));
 assert.match(clear,/AppState\.workspace\.lastScan=null;/);assert.ok(!/authRpc\(|receiveOrderItem\(|enqueue\w*\(|recordUnassignedReceiving\(/.test(clear));
});
test('a late Expiry answer for the previous item never changes the new item tracking',async()=>{
 let release;const f=fixture({rpc:(n,a)=>n==='save_pharmflow_expiry_desktop_capture_v1'?new Promise(r=>{release=()=>r(ackFor(a));}):null});
 f.Q.render(SCAN);await f.Q.open();await f.flush();
 f.document.querySelector('.rxExpiryDialog').dispatchEvent(new f.document.defaultView.Event('submit',{cancelable:true}));await f.flush();
 f.workspace.lastScan={...SCAN,itemCode:'200999',itemName:'OTHER',lot:'',expiry:'',transactionId:'T2',scanTime:'2026-12-19T10:05:00Z'};
 release();await f.flush();
 assert.equal(f.Q.suggestedQty(f.workspace.lastScan),5,'new item keeps its own full quantity');
 assert.doesNotMatch(f.document.querySelector('[data-rx-exp-add]').textContent,/✓/);
});
test('Month / Year dropdowns: Expiry pfSelect component, Jan–Dec and this year + 10 (same as Expiry); Handheld labels; GS1 locks them',async()=>{
 for(const handheld of [false,true]){
  const f=fixture({handheld});f.Q.render({...SCAN,lot:'',expiry:''});await f.Q.open();await f.flush();
  const [, , month,year]=fields(f.document.querySelector('.rxExpiryDialog'));
  assert.equal(f.document.querySelectorAll('.rxExpiryDialog input').length,2,'no manual month/year text entry');
  const m=[...month.querySelectorAll('.pfSelectOption')].map(o=>o.dataset.label),y=[...year.querySelectorAll('.pfSelectOption')].map(o=>o.dataset.value);
  assert.equal(m.length,13);assert.equal(m[0],'Month');assert.equal(m[1],handheld?'01 · Jan':'1 · Jan');assert.equal(m[12],handheld?'12 · Dec':'12 · Dec');
  const now=new Date().getFullYear();assert.deepEqual(y.slice(1),Array.from({length:11},(_,i)=>String(now+i)));
  month.querySelector('[data-value="8"]').click();year.querySelector(`[data-value="${now+1}"]`).click();
  assert.equal(month.value,'8');assert.equal(year.value,String(now+1));assert.match(month.textContent,/Aug/);
  assert.equal(month.readOnly,false);
 }
});
test('Settings custom range: Receiving History calendar (From/To) plus one-step complete year 2027; multi-year ranges save as chosen',async()=>{
 let pickerArgs=null;const saved=[];
 const f=fixture({rpc:(n,a)=>{if(n==='is_pharmacy_admin')return true;if(n==='get_pharmflow_expiry_alert_setting_v1')return {mode:'M6',revision:2,configured:true};
  if(n==='save_pharmflow_expiry_alert_setting_v1'){saved.push(a);return {mode:a.p_mode,range_start:a.p_range_start,range_end:a.p_range_end,revision:3,configured:true};}}});
 f.c.pfhDatePicker=(form,onChange,opts)=>{pickerArgs={form,onChange,opts};return {sync(){},close(){}};};
 await f.Q.refreshSettingsCard();await f.flush();
 const card=f.document.getElementById('expiryAlertSettingsCard');assert.equal(card.hidden,false);
 assert.ok(pickerArgs&&pickerArgs.form.querySelectorAll('[data-pfh-date]').length===2,'reuses the Receiving History date picker');
 card.querySelector('[data-mode="RANGE"]').click();
 const year=card.querySelector('.pfSelect');year.querySelector('[data-value="2027"]').click();
 assert.equal(card.querySelector('[data-alert-start]').value,'2027-01-01');assert.equal(card.querySelector('[data-alert-end]').value,'2027-12-31');
 card.querySelector('[data-alert-save]').click();await f.flush();
 assert.deepEqual([saved[0].p_mode,saved[0].p_range_start,saved[0].p_range_end],['RANGE','2027-01-01','2027-12-31']);
 // Any From/To, independent of today, spanning several years.
 card.querySelector('[data-alert-start]').value='2026-03-15';card.querySelector('[data-alert-end]').value='2028-09-30';pickerArgs.onChange();
 assert.equal(year.value,'','not a single full year');
 card.querySelector('[data-alert-save]').click();await f.flush();
 assert.deepEqual([saved[1].p_range_start,saved[1].p_range_end],['2026-03-15','2028-09-30']);
 card.querySelector('[data-alert-start]').value='2028-01-01';card.querySelector('[data-alert-end]').value='2027-01-01';
 card.querySelector('[data-alert-save]').click();await f.flush();
 assert.equal(saved.length,2,'To before From is refused locally');assert.match(card.querySelector('.expiryAlertMessage').textContent,/on or after From/);
});
