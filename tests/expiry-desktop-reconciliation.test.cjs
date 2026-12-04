const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {IDBFactory}=require('fake-indexeddb');
function storage(map=new Map()){return {get length(){return map.size},key:i=>[...map.keys()][i],getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}}
function harness(db=new IDBFactory(),session=storage()){
 const c={indexedDB:db,sessionStorage:session,localStorage:storage(),structuredClone,crypto:require('node:crypto').webcrypto,scope:'u/p',auth:'auth',AuthState:{user:{id:'u'}},expiryDraftScope:()=>c.scope,expirySignedAuthIdentity:()=>c.auth,expiryPharmacyId:()=> 'p',expiryIsHandheld:()=>false,expiryDeviceId:()=> 'PC',ExpiryCaptureEngine:{},navigator:{locks:{request:async(n,o,f)=>f(c.locked?null:{})}},authRpc:async(n,a)=>{c.calls.push({n,a});if(c.error)throw Error(c.error);return c.rows},rows:[],calls:[]};c.window=c;vm.createContext(c);
 for(const file of ['expiry-capture-store','expiry-operation','expiry-evidence','expiry-clear-session'])vm.runInContext(fs.readFileSync('js/'+file+'.js','utf8'),c);
 vm.runInContext('this.store=ExpiryDraftStore;this.op=ExpiryOperation;',c);return {c,db,session};
}
function draft(id='op'){return {scope:'u/p',status:'UNCERTAIN',item:{identifierDisplay:'001'},quantity:'1',operation:{id,pharmacyId:'p',sessionId:'original',payload:{source:'PC',kind:'KNOWN',device_id:'PC',worker_id:null,identifier_display:'001',raw_scan:'001',scan_format:'PLAIN',quantity:1,expiry_month:3,expiry_year:2028,batch_no:'LOT',sample_serial:'SERIAL',item_code:'I',item_name:'Item'}}}}
function receipt(d){return {...d.operation.payload,operation_id:d.operation.id,pharmacy_id:'p',created_by:'u',acknowledgement:{operation_id:d.operation.id,state_id:'state',event_id:'event'}}}
test('Refresh reconciles lost ACK for exact committed Desktop capture; retired Clear UI has no role and no save RPC runs',async()=>{const h=harness(),d=draft();await h.c.store.put('u/p',d);const cold=harness(h.db,h.session);cold.c.rows=[receipt(d)];await cold.c.reconcileExpiryDesktopDrafts();assert.equal(await cold.c.store.get('u/p'),undefined);assert.equal(cold.c.calls.length,1);assert.equal(cold.c.calls[0].n,'list_pharmflow_expiry_desktop_session_v1');assert.equal(cold.c.calls[0].a.p_session_id,'original');await cold.c.reconcileExpiryDesktopDrafts();assert.equal(cold.c.calls.length,1)});
test('Across-tab copies reconcile only matching operation IDs, leaving genuinely pending repeated scan',async()=>{const a=harness(),one=draft('saved'),two=draft('pending');await a.c.store.put('u/p',one);const b=harness(a.db);await b.c.store.put('u/p',two);b.c.rows=[receipt(one)];await b.c.reconcileExpiryDesktopDrafts();assert.equal(await a.c.store.get('u/p'),undefined);assert.equal((await b.c.store.get('u/p')).operation.id,'pending');assert.equal((await b.c.store.list('u/p')).length,0)});
test('Network failure retains immutable operation; a later read-only retry reconciles',async()=>{const h=harness(),d=draft();await h.c.store.put('u/p',d);h.c.error='Lost reply';await assert.rejects(h.c.reconcileExpiryDesktopDrafts(),/Lost/);assert.equal((await h.c.store.get('u/p')).operation.sessionId,'original');h.c.error=null;h.c.rows=[receipt(d)];await h.c.reconcileExpiryDesktopDrafts();assert.equal(await h.c.store.get('u/p'),undefined)});
test('Payload, Serial, owner, pharmacy, missing ACK and duplicate receipt mismatches retain queue',async()=>{for(const change of [r=>r.quantity=2,r=>r.sample_serial='OTHER',r=>r.created_by='other',r=>r.pharmacy_id='other',r=>r.acknowledgement={},r=>null]){const h=harness(),d=draft(),r=receipt(d);change(r);h.c.rows=change(r)===null?[r,r]:[r];await h.c.store.put('u/p',d);await assert.rejects(h.c.reconcileExpiryDesktopDrafts());assert.equal((await h.c.store.get('u/p')).operation.id,'op')}});
test('Absent payload, closed original session, foreign pharmacy and unavailable tab lock remain blocked',async()=>{for(const mode of ['payload','closed','pharmacy','lock']){const h=harness(),d=draft();if(mode==='payload')delete d.operation.payload;if(mode==='closed')h.c.error='Session closed';if(mode==='pharmacy')d.operation.pharmacyId='foreign';if(mode==='lock')h.c.locked=true;h.c.rows=[receipt(draft())];await h.c.store.put('u/p',d);if(mode==='closed')await assert.rejects(h.c.reconcileExpiryDesktopDrafts());else await h.c.reconcileExpiryDesktopDrafts();assert.ok(await h.c.store.get('u/p'))}});
test('Concurrent queue write after server read prevents deletion of newer local snapshot',async()=>{const h=harness(),d=draft();await h.c.store.put('u/p',d);h.c.authRpc=async()=>{await h.c.store.put('u/p',{...d,quantity:'9'});return [receipt(d)]};await h.c.reconcileExpiryDesktopDrafts();assert.equal((await h.c.store.get('u/p')).quantity,'9')});
test('Account change during server read retains old account queue',async()=>{const h=harness(),d=draft();await h.c.store.put('u/p',d);h.c.authRpc=async()=>{h.c.scope='other/p';return [receipt(d)]};await assert.rejects(h.c.reconcileExpiryDesktopDrafts(),/account/);assert.ok(await h.c.store.get('u/p'))});
test('Inventory evidence is read-only and source session remains immutable across PC refresh',async()=>{const h=harness(),d=draft();await h.c.store.put('u/p',d);const snapshot=structuredClone(d);h.c.rows=[receipt(d)];await h.c.reconcileExpiryDesktopDrafts();assert.deepEqual(d,snapshot);assert.deepEqual(h.c.rows,[receipt(d)]);assert.equal(h.c.calls.every(x=>x.n.startsWith('list_')),true)});
test('Handheld reconciliation reader and guard behavior are unchanged',async()=>{const h=harness(),d=draft();d.operation.payload.source='HANDHELD';d.operation.payload.worker_id='worker';h.c.rows=[receipt(d)];await h.c.op.readReceipt(d.operation,h.c.authRpc);assert.equal(h.c.calls[0].n,'list_pharmflow_expiry_capture_receipts_v1');h.c.expiryIsHandheld=()=>true;await h.c.reconcileExpiryDesktopDrafts();assert.equal(h.c.calls.length,1)});

test('A signed-session rejection leaves the old draft available to resume after signing in', async()=>{
 const h=harness(),d=draft();
 h.c.ExpiryDraftStore=h.c.store;
 h.c.renderExpiryRecoverableDrafts=async()=>{};
 h.c.setExpiryStatus=()=>{};
 await h.c.store.put('u/p',d);
 h.c.authRpc=async(name,args)=>{
  h.c.calls.push({name,args});
  throw Object.assign(new Error('Signed session scope mismatch'),{serverRejected:true,httpStatus:400});
 };
 assert.equal(await h.c.prepareExpiryDraftRecovery(),true);
 assert.equal(h.c.ExpiryCaptureEngine.pendingDraft.draft.operation.id,d.operation.id);
 assert.deepEqual(h.c.calls.map(call=>call.name),['list_pharmflow_expiry_desktop_session_v1']);
 assert.equal((await h.c.store.get('u/p')).operation.sessionId,'original');
});
