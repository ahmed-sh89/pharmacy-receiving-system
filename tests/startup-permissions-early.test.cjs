"use strict";
/* Startup: the permission read for the pharmacy this same user opened last is
   sent together with get_my_app_context. It is accepted only after the server
   context confirms the same user and pharmacy; everything else reads again. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {parseHTML}=require('linkedom');
const source=fs.readFileSync('js/permissions.js','utf8');
const auth=fs.readFileSync('js/auth.js','utf8');
const good=(pid='p',extra={})=>({pharmacy_id:pid,receiving:'FULL',expiry:'FULL',data_access:'PHARMACY_ONLY',system_administrator:false,...extra});
const tick=()=>new Promise(r=>setImmediate(r));
function harness(rpc){
 const {document}=parseHTML('<html><body><main class="mainContent"><section id="page-receiving"><input id="barcodeInput"></section></main></body></html>');
 const window={CustomEvent:class{constructor(type){this.type=type;}},addEventListener(){},dispatchEvent(){return true;}};
 document.addEventListener=()=>{};
 const state={identityEpoch:0,context:null,user:{id:'u'},session:{access_token:'token'},mustChangePassword:false};
 const calls=[];
 const c={window,document,AuthState:state,navigator:{onLine:true},MutationObserver:class{observe(){}},queueMicrotask,setTimeout,clearTimeout,Date,CustomEvent:window.CustomEvent,
  authRpc:async(name,args)=>{calls.push(args.p_pharmacy_id);return rpc(args.p_pharmacy_id,calls.length);},AppRouter:{currentRoute:'receiving'},navigateTo(){},prepareAuthSessionForPermissions:async()=>{}};
 vm.createContext(c);vm.runInContext(source,c);
 return {p:window.PharmFlowPermissions,state,calls};
}
const confirm=(h,pid='p',user='u')=>{h.state.context={pharmacy_id:pid,user_id:user,member_role:'admin'};};

test('confirmed same user and pharmacy: one request, sent before the context answer',async()=>{
 const h=harness(async pid=>good(pid));
 assert.equal(h.p.prefetch('p'),true);await tick();
 assert.deepEqual(h.calls,['p'],'sent before any context exists');
 confirm(h);await h.p.load();
 assert.deepEqual(h.calls,['p'],'no second read');
 assert.equal(h.p.state(),'ready');assert.equal(h.p.allowed('RECEIVING',true),true);
});
test('server context names another pharmacy: the early answer is ignored and the real pharmacy is read',async()=>{
 const h=harness(async pid=>good(pid,pid==='old'?{receiving:'FULL'}:{receiving:'READ_ONLY'}));
 h.p.prefetch('old');confirm(h,'new');await h.p.load();
 assert.deepEqual(h.calls,['old','new']);
 assert.equal(h.p.snapshot().pharmacy_id,'new');assert.equal(h.p.allowed('RECEIVING',true),false);
});
test('another identity (epoch or user) never adopts the early answer',async()=>{
 const h=harness(async pid=>good(pid));
 h.p.prefetch('p');h.state.identityEpoch++;confirm(h);await h.p.load();
 assert.deepEqual(h.calls,['p','p']);
 const h2=harness(async pid=>good(pid));
 h2.p.prefetch('p');h2.state.user={id:'v'};confirm(h2,'p','v');await h2.p.load();
 assert.deepEqual(h2.calls,['p','p']);
});
test('early read failure reads again; a denial still fails closed',async()=>{
 const h=harness(async (pid,n)=>{if(n===1)throw Error('offline');return good(pid);});
 h.p.prefetch('p');confirm(h);await h.p.load();
 assert.deepEqual(h.calls,['p','p']);assert.equal(h.p.state(),'ready');
 const d=harness(async()=>{throw Object.assign(Error('denied'),{httpStatus:403,serverRejected:true});});
 d.p.prefetch('p');confirm(d);await assert.rejects(d.p.load());
 assert.equal(d.p.allowed('RECEIVING'),false);
});
test('an invalid early response is still rejected by the same validation',async()=>{
 const h=harness(async (pid,n)=>n===1?good('other'):good(pid));
 h.p.prefetch('p');confirm(h);await assert.rejects(h.p.load(),/invalid server response/);
 assert.equal(h.p.allowed('RECEIVING'),false);
});
test('clear (sign-out) drops the early read; no prefetch without session, with context, or during password change',async()=>{
 const h=harness(async pid=>good(pid));
 h.p.prefetch('p');h.p.clear();confirm(h);await h.p.load();
 assert.deepEqual(h.calls,['p','p']);
 for(const mutate of [s=>{s.session=null;},s=>{s.mustChangePassword=true;},s=>{s.context={pharmacy_id:'p'};},s=>{s.user=null;}]){
  const x=harness(async pid=>good(pid));mutate(x.state);assert.equal(x.p.prefetch('p'),false);assert.deepEqual(x.calls,[]);
 }
 assert.equal(harness(async()=>good()).p.prefetch(''),false);
});
test('stale early read (over 15 s) is not reused',async()=>{
 const h=harness(async pid=>good(pid));
 const realNow=Date.now;h.p.prefetch('p');
 try{Date.now=()=>realNow()+16000;confirm(h);await h.p.load();}finally{Date.now=realNow;}
 assert.deepEqual(h.calls,['p','p']);
});

function fn(src,name){const at=src.indexOf('function '+name+'(');assert.ok(at>=0,name);return src.slice(at,src.indexOf('\n}',at)+2);}
test('pharmacy hint is bound to the signed-in user and removed on sign-out',()=>{
 const store=new Map();
 const c={AuthState:{user:{id:'u'}},JSON,String,AUTH_STARTUP_PHARMACY_HINT_KEY:'k',localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}};
 vm.createContext(c);for(const n of ['rememberStartupPharmacyHint','readStartupPharmacyHint'])vm.runInContext(fn(auth,n),c);
 const pid='8b1a7074-81a4-41c5-b999-da73c0f6ca43';
 c.rememberStartupPharmacyHint({user_id:'u',pharmacy_id:pid});assert.equal(c.readStartupPharmacyHint(),pid);
 c.AuthState.user={id:'v'};assert.equal(c.readStartupPharmacyHint(),'');
 c.AuthState.user={id:'u'};c.rememberStartupPharmacyHint(null);assert.equal(c.readStartupPharmacyHint(),'');
 store.set('k','{"user":"u","pharmacy":"not-a-uuid"}');assert.equal(c.readStartupPharmacyHint(),'');
 assert.match(auth,/const AUTH_STARTUP_PHARMACY_HINT_KEY = "pharmflow\.startupPharmacyHint\.v1";/);
 // Both sign-out paths (session cleared, stored session rejected) remove it.
 assert.match(auth,/removeItem\(AUTH_STORAGE_KEY\);\n\s*localStorage\.removeItem\("pharmflow\.startupPharmacyHint\.v1"\)/);
 assert.match(auth,/removeItem\(AUTH_REFRESH_LOCK_KEY\);\n\s*localStorage\.removeItem\("pharmflow\.startupPharmacyHint\.v1"\)/);
});
test('startup sends the hinted permission read before the context read resolves',async()=>{
 const order=[];let ctx;
 const c={AuthState:{mustChangePassword:false,user:{id:'u'}},Promise,String,globalThis:null,
  getSupabaseAccessToken:()=>'t',hasPendingAccessStep:()=>false,readStartupPharmacyHint:()=>'p',
  claimAssignedAdminIfAvailable:async()=>{order.push('claim');return null;},
  loadMyAppContext:()=>{order.push('context');return new Promise(r=>ctx=r);},claimedAssignmentMissingFromContext:()=>false};
 c.globalThis=c;c.PharmFlowPermissions={prefetch:pid=>{order.push('permissions:'+pid);}};
 vm.createContext(c);vm.runInContext('async '+fn(auth,'loadStartupAccessContext'),c);
 const run=c.loadStartupAccessContext();await tick();
 assert.deepEqual(order,['permissions:p','claim','context']);ctx({pharmacy_id:'p'});await run;
});
