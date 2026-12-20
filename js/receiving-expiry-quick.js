"use strict";
/* Receiving → Expiry quick integration.
   Optional and presentation-side only for Receiving: it reads the Last Scan and
   never changes Receiving quantities, status, orders, the Active Order Manifest,
   the receiving ledger or its sync. Expiry writes go only through the existing
   signed-session Expiry capture RPCs (additive per Item / Batch / expiry month,
   idempotent per operation id). One shared Expiry Alert period per pharmacy. */
const ReceivingExpiryQuick=(()=>{
 const PRESET_MONTHS={M3:3,M6:6,M12:12};
 const REFRESH_MS=5*60*1000;
 const RAW_LIMIT=40;
 let setting=null,settingScope='',settingReadAt=0,settingLoad=null;
 let inFlight=null,modal=null,lastScanRef=null;

 /* ---------- context ---------- */
 const pharmacyId=()=>(typeof AuthState!=='undefined'&&AuthState.context?.pharmacy_id)||'';
 const userId=()=>(typeof AuthState!=='undefined'&&(AuthState.user?.id||AuthState.context?.user_id))||'';
 const scope=()=>pharmacyId()&&userId()?`${userId()}/${pharmacyId()}`:'';
 const handheld=()=>{try{return typeof isLikelyZebraDevice==='function'&&isLikelyZebraDevice();}catch(_){return false;}};
 const perms=()=>window.PharmFlowPermissions;
 const canSeeAlert=()=>!!scope()&&(!perms()||perms().allowed('EXPIRY',false));
 const canAdd=()=>!!scope()&&(!perms()||(perms().allowed('RECEIVING',true)&&perms().allowed('EXPIRY',true)));
 const deviceId=()=>{try{return typeof expiryDeviceId==='function'?expiryDeviceId():String(ensureDeviceId?.()||'');}catch(_){return '';}};
 const store=()=>{try{return sessionStorage;}catch(_){return null;}};
 const readJSON=(storage,key,fallback)=>{try{const v=storage?.getItem(key);return v?JSON.parse(v):fallback;}catch(_){return fallback;}};
 const writeJSON=(storage,key,value)=>{try{if(value==null)storage?.removeItem(key);else storage?.setItem(key,JSON.stringify(value));}catch(_){}};
 const normCode=v=>typeof normalizeItemCode==='function'?normalizeItemCode(v||''):String(v||'').trim().toUpperCase();
 const text=v=>String(v??'');

 /* ---------- shared Expiry Alert setting (server-owned, per pharmacy) ---------- */
 const cacheKey=()=>`pharmflow.expiryAlert.v1.${pharmacyId()}`;
 function validSetting(row){
  if(!row||!['M3','M6','M12','RANGE'].includes(row.mode))return null;
  if(row.mode==='RANGE'&&!(/^\d{4}-\d{2}-\d{2}$/.test(row.range_start||'')&&/^\d{4}-\d{2}-\d{2}$/.test(row.range_end||'')&&row.range_start<=row.range_end))return null;
  return {mode:row.mode,range_start:row.mode==='RANGE'?row.range_start:null,range_end:row.mode==='RANGE'?row.range_end:null,revision:Number(row.revision)||0,configured:row.configured===true};
 }
 function currentSetting(){
  if(settingScope!==pharmacyId()){
   setting=validSetting(readJSON(localStorage,cacheKey(),null));settingScope=pharmacyId();settingReadAt=0;
  }
  return setting;
 }
 async function loadSetting(force=false){
  const pid=pharmacyId();
  if(!pid||!canSeeAlert()||typeof authRpc!=='function')return currentSetting();
  if(!force&&settingScope===pid&&setting&&Date.now()-settingReadAt<REFRESH_MS)return setting;
  if(settingLoad?.pid===pid)return settingLoad.promise;
  const promise=(async()=>{
   const row=await authRpc('get_pharmflow_expiry_alert_setting_v1',{p_pharmacy_id:pid});
   if(pid!==pharmacyId())return currentSetting();
   const value=validSetting(Array.isArray(row)?row[0]:row);
   if(!value)throw new Error('Expiry Alert setting unavailable');
   setting=value;settingScope=pid;settingReadAt=Date.now();writeJSON(localStorage,cacheKey(),value);
   render();window.dispatchEvent?.(new CustomEvent('expiry-alert:setting',{detail:value}));
   return value;
  })();
  const settled=promise.catch(()=>currentSetting()).finally(()=>{if(settingLoad?.promise===settled)settingLoad=null;});
  settingLoad={pid,promise:settled};
  return settled;
 }
 async function saveSetting(next){
  window.PharmFlowPermissions?.require('EXPIRY',true);
  const pid=pharmacyId();const base=await loadSetting(true);
  const row=await authRpc('save_pharmflow_expiry_alert_setting_v1',{p_pharmacy_id:pid,p_mode:next.mode,
   p_range_start:next.mode==='RANGE'?next.range_start:null,p_range_end:next.mode==='RANGE'?next.range_end:null,p_expected_revision:base?.revision??0});
  const value=validSetting(Array.isArray(row)?row[0]:row);
  if(!value||pid!==pharmacyId()||value.mode!==next.mode)throw new Error('Expiry Alert save not confirmed');
  setting=value;settingScope=pid;settingReadAt=Date.now();writeJSON(localStorage,cacheKey(),value);render();
  return value;
 }

 /* ---------- dates ---------- */
 const pad=n=>String(n).padStart(2,'0');
 const isoDay=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
 /* Batch expiry from the Receiving scan: YYYY-MM-DD; day 00 means month only. */
 function parseExpiry(value){
  const m=text(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!m)return null;
  const year=+m[1],month=+m[2],dayRaw=+m[3];
  if(year<2020||year>2200||month<1||month>12)return null;
  const last=new Date(year,month,0).getDate();if(dayRaw>last)return null;
  const day=dayRaw||last;
  return {year,month,day,monthOnly:dayRaw===0,iso:`${year}-${pad(month)}-${pad(day)}`};
 }
 function addMonths(date,months){const d=new Date(date.getFullYear(),date.getMonth()+months,1);d.setDate(Math.min(date.getDate(),new Date(d.getFullYear(),d.getMonth()+1,0).getDate()));return d;}
 /* Preset: expiry on or before today + N months (already expired included).
    Custom: start ≤ expiry ≤ end (inclusive). */
 function evaluate(expiry,value=currentSetting(),today=new Date()){
  const e=parseExpiry(expiry);if(!e||!value)return null;
  const todayIso=isoDay(today);
  const inside=value.mode==='RANGE'?(e.iso>=value.range_start&&e.iso<=value.range_end)
   :e.iso<=isoDay(addMonths(today,PRESET_MONTHS[value.mode]));
  if(!inside)return null;
  return {expiry:e,expired:e.iso<todayIso,label:e.monthOnly?`${pad(e.month)}/${e.year}`:`${pad(e.day)}/${pad(e.month)}/${e.year}`,remaining:remainingText(e,today)};
 }
 function remainingText(e,today=new Date()){
  const start=new Date(today.getFullYear(),today.getMonth(),today.getDate()),end=new Date(e.year,e.month-1,e.day);
  const days=Math.round((end-start)/86400000);
  if(days<0)return 'Expired';
  if(days===0)return 'Today';
  if(days<31)return `${days} d`;
  let months=(end.getFullYear()-start.getFullYear())*12+end.getMonth()-start.getMonth();
  if(end.getDate()<start.getDate())months--;
  return `${Math.max(1,months)} mo`;
 }

 /* ---------- exact scan memory (device-local, presentation only) ---------- */
 const rawKey=(gtin,lot,expiry)=>[text(gtin).trim(),text(lot),text(expiry)].join('|');
 const rawStoreKey=()=>`pharmflow_rx_expiry_raw_v1_${scope()}`;
 function rememberScan(parsed){
  try{
   if(!scope()||!parsed)return;
   const raw=text(parsed.raw||parsed.original||'');if(!raw)return;
   const key=rawKey(parsed.identifierDisplay||parsed.gtin,parsed.lot,parsed.expiry);
   const list=readJSON(store(),rawStoreKey(),[]).filter(row=>row.key!==key);
   list.unshift({key,raw});writeJSON(store(),rawStoreKey(),list.slice(0,RAW_LIMIT));
  }catch(_){/* Receiving never depends on this memory. */}
 }
 function rawFor(scan){return readJSON(store(),rawStoreKey(),[]).find(row=>row.key===rawKey(scan.gtin,scan.lot,scan.expiry))?.raw||'';}
 /* Authoritative Expiry GS1 facts (same parser the Expiry capture and server use). */
 function gs1Facts(scan){
  const raw=rawFor(scan);if(!raw||typeof ExpiryOperation==='undefined')return null;
  try{
   const facts=ExpiryOperation.scanFacts(raw);
   if(facts.format!=='GS1'||!(facts['10']||facts['17']))return null;
   const same=a=>text(a).replace(/^0+/,'');
   if(same(facts.identifier)!==same(scan.gtin))return null;
   const exp=facts['17']?{year:2000+Number(facts['17'].slice(0,2)),month:Number(facts['17'].slice(2,4))}:null;
   return {raw:typeof cleanScannerInput==='function'?cleanScannerInput(raw):raw,identifier:facts.identifier,batch:facts['10']||null,serial:facts['21']||null,expiry:exp};
  }catch(_){return null;}
 }

 /* ---------- added-quantity tracking per local Receiving batch ---------- */
 const trackKey=()=>`pharmflow_rx_expiry_added_v1_${scope()}/${deviceId()}`;
 function tracked(scan){
  const t=readJSON(store(),trackKey(),null);
  return t&&scan&&t.itemCode===normCode(scan.itemCode)?t:{itemCode:normCode(scan?.itemCode),added:0};
 }
 function receivedBatchQty(scan){
  let batch=0;try{batch=typeof getOperationalCurrentBatchQuantity==='function'?Number(getOperationalCurrentBatchQuantity(scan.itemCode))||0:0;}catch(_){}
  return Math.max(0,batch>0?batch:Number(scan?.quantity)||0);
 }
 function suggestedQty(scan){return Math.max(0,receivedBatchQty(scan)-tracked(scan).added);}
 function recordAdded(scan,quantity){
  const t=tracked(scan);writeJSON(store(),trackKey(),{itemCode:t.itemCode,added:t.added+quantity,at:Date.now()});
 }
 /* Scanning another item starts a new Receiving batch; Expiry tracking follows it. */
 function syncTracking(scan){
  const t=readJSON(store(),trackKey(),null);
  if(t&&(!scan||t.itemCode!==normCode(scan.itemCode)))writeJSON(store(),trackKey(),null);
 }

 /* ---------- pending (uncertain) Expiry operation: exact-payload retry only ---------- */
 const pendingKey=()=>`pharmflow_rx_expiry_pending_v1_${scope()}/${deviceId()}`;
 const pending=()=>readJSON(store(),pendingKey(),null);
 const setPending=value=>writeJSON(store(),pendingKey(),value);
 const definitive=error=>error?.serverRejected===true&&[400,401,403,404,409,422].includes(Number(error.httpStatus));

 /* The live Last Scan is the only source of the card's Expiry state. An
    enriched copy passed by refreshLastScan is reused only while it still
    describes that same scan; any other item/scan (or Clear) replaces it, so a
    previous item's batch, date or status can never be shown again. */
 const scanIdentity=s=>s?[normCode(s.itemCode),text(s.transactionId),text(s.scanTime),text(s.lot),text(s.expiry)].join('|'):'';
 function currentScan(){
  const live=typeof AppState!=='undefined'&&AppState?.workspace?AppState.workspace.lastScan||null:undefined;
  if(live!==undefined&&scanIdentity(lastScanRef)!==scanIdentity(live))lastScanRef=live;
  return lastScanRef;
 }

 /* ---------- card UI ---------- */
 function ensureGroup(){
  const card=document.getElementById('lastScanCard');if(!card)return null;
  let group=document.getElementById('lastScanExpiryQuick');
  if(!group){
   group=document.createElement('div');group.id='lastScanExpiryQuick';group.className='rxExpiryQuick';group.hidden=true;
   group.innerHTML='<span class="rxExpiryAlert" role="status" hidden><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3 2 17h16L10 3Zm0 5v4m0 2.5v.5"/></svg><b data-rx-exp-date></b><small data-rx-exp-left></small></span>'+
    '<button type="button" class="rxExpiryAddButton" data-rx-exp-add hidden><span data-rx-exp-label>Add to Expiry</span></button>';
   group.querySelector('[data-rx-exp-add]').addEventListener('click',event=>{event.preventDefault();open();});
  }
  const alert=card.querySelector('.rxExpiryAlert')||group.querySelector('.rxExpiryAlert');
  const button=card.querySelector('[data-rx-exp-add]')||group.querySelector('[data-rx-exp-add]');
  if(handheld()){
   // Handheld keeps its approved layout: the warning sits on the Item Number
   // row and the action beside Clear in the Last Scan title row.
   const row=card.querySelector('.lastScanHero .lastScanMetaRow');if(!row)return null;
   if(alert.parentElement!==row)row.appendChild(alert);
   button.classList.add('rxExpiryAddHandheld');
   if(button.parentElement!==card)card.appendChild(button);
   group.hidden=true;
  }else{
   const header=card.querySelector('.cardHeader');if(!header)return null;
   button.classList.remove('rxExpiryAddHandheld');
   if(alert.parentElement!==group)group.appendChild(alert);
   if(button.parentElement!==group)group.appendChild(button);
   if(group.parentElement!==header)header.appendChild(group);
  }
  return {group,alert,button};
 }
 function render(scan){
  try{
   if(arguments.length)lastScanRef=scan||null;
   scan=currentScan();
   syncTracking(scan);
   const parts=ensureGroup();if(!parts)return;
   const {group,alert,button}=parts,label=button.querySelector('[data-rx-exp-label]'),onHandheld=handheld();
   const show=!!scan&&!!scan.itemCode&&canSeeAlert();
   if(!show){group.hidden=true;alert.hidden=true;button.hidden=true;return;}
   if(Date.now()-settingReadAt>REFRESH_MS)void loadSetting();
   const hit=evaluate(scan.expiry);
   alert.hidden=!hit;
   if(hit){
    alert.querySelector('[data-rx-exp-date]').textContent=onHandheld?'EXP '+(hit.expiry.monthOnly?hit.label.replace(/^(\d\d)\/\d\d(\d\d)$/,'$1/$2'):hit.label.replace(/^\d\d\/(\d\d)\/\d\d(\d\d)$/,'$1/$2')):'Expiry '+hit.label;
    alert.querySelector('[data-rx-exp-left]').textContent=hit.remaining;
    alert.title=`Batch ${scan.lot||'—'} expires ${hit.label}${hit.expired?' (expired)':''}`;
    alert.setAttribute('aria-label',alert.title);
   }
   const allowed=canAdd(),left=suggestedQty(scan),done=tracked(scan).added>0&&left<=0,uncertain=!!pending();
   button.hidden=!allowed;
   button.disabled=!!inFlight||done;
   button.classList.toggle('isDone',done);button.classList.toggle('isRetry',uncertain);
   label.textContent=inFlight?'Adding…':uncertain?(onHandheld?'Retry':'Retry Expiry'):done?(onHandheld?`✓ ${tracked(scan).added}`:`✓ In Expiry ${tracked(scan).added}`):onHandheld?'+ Expiry':'Add to Expiry';
   button.title=done?'This batch quantity was added to Expiry':uncertain?'The last Expiry add was not confirmed. Retry safely.':'Add this batch to Expiry';
   group.hidden=onHandheld||(alert.hidden&&button.hidden);
  }catch(error){console.warn('Expiry quick view skipped',error);}
 }

 /* ---------- Month / Year dropdowns ----------
    Same pfSelect component, options and interaction as the Expiry capture
    screen (Month 1–12 with short name; Year = this year + next 10). */
 const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 function closeSelect(el,restoreFocus=false){
  if(!el)return;el.classList.remove('is-open');el.setAttribute('aria-expanded','false');
  const menu=el.querySelector('.pfSelectMenu');if(menu)menu.hidden=true;
  el.closest('.rxExpiryDialog,.expiryAlertSettingsCard')?.classList.remove('hasOpenSelect');
  if(restoreFocus)el.focus?.({preventScroll:true});
 }
 function openSelect(el){
  if(el.dataset.disabled==='true')return;
  const root=el.closest('.rxExpiryDialog,.expiryAlertSettingsCard')||document;
  root.querySelectorAll('.pfSelect.is-open').forEach(other=>{if(other!==el)closeSelect(other);});
  el.classList.add('is-open');el.setAttribute('aria-expanded','true');
  const menu=el.querySelector('.pfSelectMenu');if(menu)menu.hidden=false;
  root.classList?.add('hasOpenSelect');
  const selected=menu?.querySelector('.pfSelectOption.is-selected')||menu?.querySelector('.pfSelectOption:not([data-value=""])');
  selected?.scrollIntoView?.({block:'nearest'});
  if(!handheld())selected?.focus?.({preventScroll:true});
 }
 function expirySelect(kind,label,initial,{years}={}){
  const el=document.createElement('div');el.className='pfSelect rxPfSelect';el.dataset.expirySelect=kind;el.dataset.value='';el.tabIndex=0;
  el.setAttribute('role','combobox');el.setAttribute('aria-label',label);el.setAttribute('aria-expanded','false');
  el.innerHTML='<button type="button" class="pfSelectTrigger" tabindex="-1"><span class="pfSelectValue"></span><svg class="pfSelectChevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4"></path></svg></button><div class="pfSelectMenu" role="listbox" hidden></div>';
  const placeholder=kind==='month'?'Month':'Year';
  let list;
  if(kind==='month')list=MONTHS.map((m,i)=>({value:String(i+1),label:`${handheld()?pad(i+1):i+1} · ${m}`}));
  else{
   const now=new Date().getFullYear(),set=new Set(years||Array.from({length:11},(_,i)=>now+i));
   if(Number(initial)>=2020&&Number(initial)<=2200)set.add(Number(initial));
   list=[...set].sort((a,b)=>a-b).map(y=>({value:String(y),label:String(y)}));
  }
  const menu=el.querySelector('.pfSelectMenu');
  [{value:'',label:placeholder},...list].forEach(o=>{
   const b=document.createElement('button');b.type='button';b.className='pfSelectOption';b.setAttribute('role','option');b.setAttribute('aria-selected','false');
   b.dataset.value=o.value;b.dataset.label=o.label;b.innerHTML='<span></span><span class="pfSelectCheck" aria-hidden="true">✓</span>';b.firstChild.textContent=o.label;
   b.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();set(o.value,true);closeSelect(el,true);});
   menu.appendChild(b);
  });
  function set(v,emit=false){
   v=text(v);if(!list.some(o=>o.value===v))v='';el.dataset.value=v;
   const opt=list.find(o=>o.value===v);el.querySelector('.pfSelectValue').textContent=opt?.label||placeholder;
   menu.querySelectorAll('.pfSelectOption').forEach(o=>{const on=o.dataset.value===v;o.classList.toggle('is-selected',on);o.setAttribute('aria-selected',String(on));});
   if(emit)el.dispatchEvent(new Event('change',{bubbles:true}));
  }
  Object.defineProperty(el,'value',{configurable:true,get:()=>el.dataset.value||'',set:v=>set(kind==='month'&&v!==''&&v!=null?String(Number(v)):v)});
  Object.defineProperty(el,'readOnly',{configurable:true,get:()=>el.dataset.disabled==='true',set:on=>{
   el.dataset.disabled=on?'true':'false';el.setAttribute('aria-disabled',String(!!on));el.tabIndex=on?-1:0;
   el.querySelector('.pfSelectTrigger').disabled=!!on;if(on)closeSelect(el);}});
  el.querySelector('.pfSelectTrigger').addEventListener('click',event=>{event.preventDefault();event.stopPropagation();el.classList.contains('is-open')?closeSelect(el,true):openSelect(el);});
  el.addEventListener('keydown',event=>{
   const open=el.classList.contains('is-open'),options=[...menu.querySelectorAll('.pfSelectOption')],index=options.indexOf(document.activeElement);
   if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
    event.preventDefault();if(!open){openSelect(el);return;}
    const next=event.key==='Home'?0:event.key==='End'?options.length-1:Math.max(0,Math.min(options.length-1,index+(event.key==='ArrowDown'?1:-1)));
    options[next]?.focus({preventScroll:true});options[next]?.scrollIntoView?.({block:'nearest'});return;
   }
   if((event.key==='Enter'||event.key===' ')&&open&&index>=0){event.preventDefault();options[index].click();return;}
   if((event.key==='Enter'||event.key===' ')&&!open&&event.target===el){event.preventDefault();openSelect(el);return;}
   if(event.key==='Tab'&&open)closeSelect(el);
  });
  set(initial==null||initial===''?'':String(Number(initial)));
  return el;
 }
 document.addEventListener?.('pointerdown',event=>{
  document.querySelectorAll('.rxPfSelect.is-open').forEach(el=>{if(!el.contains(event.target))closeSelect(el);});
 },true);

 /* ---------- modal ---------- */
 function restoreScanner(){
  setTimeout(()=>{
   if(handheld()){window.hhFocusActiveScanner?.(true);window.hhRepairScannerFocus?.('receiving-expiry-quick');}
   else if(typeof focusScannerInput==='function'){try{focusScannerInput();}catch(_){}}
  },30);
 }
 function close(){
  if(!modal)return;
  if(modal.busy)return;
  modal.overlay.remove();document.removeEventListener('keydown',modal.key,true);modal=null;restoreScanner();render();
 }
 async function resolveWorkers(){
  let workers=Array.isArray(ExpiryCaptureEngine?.workers)&&ExpiryCaptureEngine.workers.length?ExpiryCaptureEngine.workers:null;
  if(!workers){const rows=await authRpc('list_pharmacy_expiry_workers',{p_pharmacy_id:pharmacyId()});workers=Array.isArray(rows)?rows:[];}
  let saved='';try{saved=(handheld()?sessionStorage:localStorage).getItem(ExpiryCaptureEngine.storageKey())||'';}catch(_){}
  const selected=(ExpiryCaptureEngine?.selectedWorkerId&&workers.some(w=>w.worker_id===ExpiryCaptureEngine.selectedWorkerId)?ExpiryCaptureEngine.selectedWorkerId:'')||
   (workers.some(w=>w.worker_id===saved)?saved:'')||workers.find(w=>w.worker_name===(handheld()?'Handheld':'Desktop'))?.worker_id||(workers.length===1?workers[0].worker_id:'');
  return {workers,selected};
 }
 async function manualIdentifier(scan){
  const own=text(scan.gtin).trim();if(own)return own;
  const rows=await authRpc('list_pharmflow_global_item_identifiers_v2',{p_item_code:scan.itemCode})||[];
  return text(rows?.[0]?.identifier_display).trim();
 }
 function field(labelText,input,note){
  const wrap=document.createElement('label');const caption=document.createElement('span');caption.textContent=labelText;
  if(note){const n=document.createElement('em');n.textContent=note;caption.appendChild(n);}
  wrap.append(caption,input);return wrap;
 }
 function input(type,value,attrs={}){
  const el=document.createElement('input');el.type=type;el.value=value??'';el.autocomplete='off';
  Object.entries(attrs).forEach(([k,v])=>el.setAttribute(k,v));return el;
 }
 async function open(){
  if(modal||inFlight)return;
  const scan=currentScan();
  if(!scan?.itemCode||!canAdd())return;
  const prior=pending();
  const facts=prior?null:gs1Facts(scan);
  const exp=facts?.expiry||(()=>{const e=parseExpiry(scan.expiry);return e?{year:e.year,month:e.month}:null;})();
  const overlay=document.createElement('div');overlay.id='receivingExpiryQuickOverlay';overlay.className='rxExpiryOverlay'+(handheld()?' isHandheld':'');
  const form=document.createElement('form');form.className='rxExpiryDialog';form.setAttribute('role','dialog');form.setAttribute('aria-modal','true');form.setAttribute('aria-labelledby','rxExpiryTitle');form.noValidate=true;
  const head=document.createElement('header');const title=document.createElement('strong');title.id='rxExpiryTitle';title.textContent='Add to Expiry';
  const x=document.createElement('button');x.type='button';x.className='rxExpiryClose';x.setAttribute('aria-label','Close');x.textContent='×';head.append(title,x);
  const item=document.createElement('div');item.className='rxExpiryItem';
  const name=document.createElement('b');name.textContent=prior?prior.payload.item_name:text(scan.itemName);
  const meta=document.createElement('small');meta.textContent=prior?`${prior.payload.item_code} · not confirmed — retry the same add`:`${scan.itemCode}${facts?' · from 2D barcode':''}`;
  item.append(name,meta);
  const grid=document.createElement('div');grid.className='rxExpiryFields';
  const p=prior?.payload;
  const qty=input('number',p?p.quantity:(suggestedQty(scan)||''),{inputmode:'numeric',min:'1',max:'99999',step:'1','aria-label':'Quantity'});
  const batch=input('text',p?(p.batch_no||''):(facts?facts.batch||'':text(scan.lot)),{maxlength:facts?'20':'128','aria-label':'Batch',spellcheck:'false',autocapitalize:'off'});
  const month=expirySelect('month','Expiry month',p?p.expiry_month:exp?.month);
  const year=expirySelect('year','Expiry year',p?p.expiry_year:exp?.year);
  const lockBatch=!!p||!!facts?.batch,lockExpiry=!!p||!!facts?.expiry,lockQty=!!p;
  batch.readOnly=lockBatch;month.readOnly=lockExpiry;year.readOnly=lockExpiry;qty.readOnly=lockQty;
  const workerSelect=document.createElement('select');workerSelect.className='rxExpirySelect';workerSelect.setAttribute('aria-label','Operator');workerSelect.disabled=true;
  const expiryRow=document.createElement('div');expiryRow.className='rxExpiryDateRow';expiryRow.append(month,year);
  const expiryLabel=document.createElement('div');expiryLabel.className='rxExpiryField rxExpiryFieldWide';
  const expiryCaption=document.createElement('span');expiryCaption.textContent='Expiry';if(lockExpiry&&facts){const n=document.createElement('em');n.textContent='2D';expiryCaption.appendChild(n);}
  expiryLabel.append(expiryCaption,expiryRow);
  const operatorField=field('Operator',workerSelect);operatorField.classList.add('rxExpiryFieldWide');
  grid.append(field('Quantity',qty),field('Batch',batch,lockBatch&&facts?'2D':''),expiryLabel,operatorField);
  const status=document.createElement('p');status.className='rxExpiryStatus';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const footer=document.createElement('footer');const cancel=document.createElement('button');cancel.type='button';cancel.className='rxExpiryCancel';cancel.textContent='Cancel';
  const confirm=document.createElement('button');confirm.type='submit';confirm.className='rxExpiryConfirm';confirm.textContent=prior?'Check / Retry':'Add to Expiry';
  footer.append(cancel,confirm);form.append(head,item,grid,status,footer);overlay.appendChild(form);document.body.appendChild(overlay);
  const key=event=>{
   if(!modal)return;
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();const open=form.querySelector('.pfSelect.is-open');if(open){closeSelect(open,true);return;}close();return;}
   if(event.key!=='Tab')return;
   const nodes=[...form.querySelectorAll('button:not(:disabled):not(.pfSelectTrigger):not(.pfSelectOption),input:not([readonly]):not(:disabled),select:not(:disabled),.pfSelect:not([data-disabled="true"])')];
   const first=nodes[0],last=nodes[nodes.length-1];
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  };
  document.addEventListener('keydown',key,true);
  modal={overlay,key,busy:false};
  x.onclick=close;cancel.onclick=close;overlay.addEventListener('mousedown',event=>{if(event.target===overlay)close();});
  // Handheld: never raise the soft keyboard on open. Desktop: start at the first empty field.
  if(handheld())confirm.focus({preventScroll:true});
  else (!qty.value?qty:!lockExpiry&&!month.value?month:!lockExpiry&&!year.value?year:confirm).focus({preventScroll:true});
  confirm.disabled=true;status.textContent='Loading Operators…';
  try{
   const {workers,selected}=await resolveWorkers();if(!modal||modal.overlay!==overlay)return;
   workerSelect.replaceChildren(new Option('Select operator',''),...workers.map(w=>new Option(text(w.worker_name),text(w.worker_id))));
   workerSelect.value=p?p.worker_id:selected;workerSelect.disabled=!!p;status.textContent='';confirm.disabled=false;
  }catch(error){status.textContent='Operators unavailable — retry when connected';status.classList.add('isError');}
  // The operation being sent. Once a send is uncertain, only this exact
  // payload and operation id may be retried (never a new id).
  let current=prior||null;
  const lockAll=()=>{[qty,batch,month,year].forEach(el=>el.readOnly=true);workerSelect.disabled=true;};
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(!modal||modal.busy||confirm.disabled)return;
   status.classList.remove('isError','isSuccess');
   const fail=(message,focus)=>{status.textContent=message;status.classList.add('isError');focus?.focus?.();};
   if(!current){
    const q=Number(qty.value),mm=/^\d{1,2}$/.test(month.value.trim())?Number(month.value):NaN,yy=/^\d{4}$/.test(year.value.trim())?Number(year.value):NaN,b=batch.value.trim();
    if(!Number.isInteger(q)||q<1||q>99999)return fail('Enter quantity',qty);
    if(!Number.isInteger(mm)||mm<1||mm>12)return fail('Select expiry month',month);
    if(!Number.isInteger(yy)||yy<2020||yy>2200)return fail('Select expiry year',year);
    if(!workerSelect.value)return fail('Select operator',workerSelect);
    if(!facts?.batch&&b&&typeof ExpiryOperation!=='undefined'&&ExpiryOperation.batchIsScannerPayload(b))return fail('Use Scan Barcode, not Batch',batch);
    let identifier,raw,format;
    if(facts){identifier=facts.identifier;raw=facts.raw;format='GS1';}
    else{
     try{identifier=await manualIdentifier(scan);}catch(_){identifier='';}
     if(!identifier)return fail('Item has no usable identifier');
     raw=identifier;format='PLAIN';
    }
    const source=typeof expiryCurrentSource==='function'?expiryCurrentSource():(handheld()?'HANDHELD':'PC');
    const payload={kind:'KNOWN',identifier_display:identifier,raw_scan:raw,scan_format:format,quantity:q,expiry_month:mm,expiry_year:yy,
     worker_id:workerSelect.value,batch_no:(facts?facts.batch:(b||null)),sample_serial:facts?.serial||null,device_id:deviceId(),source,
     item_code:text(scan.itemCode),item_name:text(scan.itemName),category:text((typeof getItemByCode==='function'?getItemByCode(scan.itemCode)?.category:'')||'')};
    current={operationId:crypto.randomUUID(),payload,itemCode:normCode(scan.itemCode),scope:scope(),attempted:false};
   }
   modal.busy=true;lockAll();confirm.disabled=cancel.disabled=x.disabled=true;
   confirm.textContent='Adding…';status.textContent='Adding to Expiry…';
   const op=current,result=await submit(op);
   if(!modal||modal.overlay!==overlay)return;
   modal.busy=false;cancel.disabled=x.disabled=false;
   if(result.ok){
    current=null;
    // A late answer for an item the worker already left is saved on the
    // server but must not touch the current item's tracking or card.
    const live=currentScan();
    if(live&&normCode(live.itemCode)===op.itemCode&&scanIdentity(live)===scanIdentity(scan))recordAdded(live,op.payload.quantity);
    status.textContent=`✓ Added ${op.payload.quantity} to Expiry`;status.classList.add('isSuccess');
    render();setTimeout(()=>{if(modal?.overlay===overlay)close();},handheld()?450:700);
    return;
   }
   confirm.disabled=false;
   if(result.uncertain){
    confirm.textContent='Check / Retry';
    return fail('Not confirmed. Receiving is unaffected. Retry the same add — it will not duplicate.');
   }
   // Definitive rejection before any Expiry write: the form can be corrected.
   current=null;confirm.textContent='Add to Expiry';
   if(!lockQty)qty.readOnly=false;if(!lockBatch)batch.readOnly=false;if(!lockExpiry){month.readOnly=false;year.readOnly=false;}
   workerSelect.disabled=!!p;
   fail(result.message||'Expiry rejected this add. Receiving is unaffected.');
  });
 }

 /* One operation id per add. A lost response retries the exact same payload and
    operation id; the server returns the original acknowledgement (no duplicate). */
 async function submit(op){
  if(inFlight)return inFlight;
  inFlight=(async()=>{
   render();
   const committed=row=>{const ack=ExpiryOperation.acknowledgement(row,op.operationId,'KNOWN');
    if(ack.confirmed_capture&&Object.entries(op.payload).some(([k,v])=>ack.confirmed_capture[k]!==v))throw new Error('Confirmed capture mismatch');return ack;};
   try{
    window.PharmFlowPermissions?.require('EXPIRY',true);
    if(op.scope!==scope()||op.payload.device_id!==deviceId())return {ok:false,message:'Account changed — add not sent'};
    const isHandheld=op.payload.source==='HANDHELD';
    if(op.attempted){
     // Check the earlier, unconfirmed send first. Reservation never writes inventory.
     const row=await authRpc('reserve_pharmflow_expiry_capture_v1',{p_pharmacy_id:pharmacyId(),p_operation_id:op.operationId});
     const check=Array.isArray(row)?row[0]:row;
     if(check?.operation_id!==op.operationId)return {ok:false,uncertain:true};
     if(check.status==='COMMITTED'){const ack=committed(check.result);setPending(null);return {ok:true,ack};}
     if(check.status!=='RESERVED')return {ok:false,uncertain:true};
    }
    if(!op.sessionId)op.sessionId=await ensureExpiryActiveSession(isHandheld?{}:{fresh:true});
    if(op.scope!==scope())return {ok:false,message:'Account changed — add not sent'};
    op.attempted=true;setPending(op);
    const rpc=isHandheld?'save_pharmflow_expiry_session_capture_v2':'save_pharmflow_expiry_desktop_capture_v1';
    let value;
    try{value=await authRpc(rpc,{p_pharmacy_id:pharmacyId(),p_session_id:op.sessionId,p_operation_id:op.operationId,p_capture:op.payload});}
    catch(error){
     // A definitive server rejection rolled the whole transaction back.
     if(definitive(error)){setPending(null);return {ok:false,message:friendly(error)};}
     return {ok:false,uncertain:true};
    }
    try{const ack=committed(value);setPending(null);return {ok:true,ack};}
    catch(_){return {ok:false,uncertain:true};}
   }catch(error){
    // Failures before the save request (permission, session, check) wrote nothing new.
    if(!op.attempted)return {ok:false,message:friendly(error)};
    return {ok:false,uncertain:true};
   }finally{inFlight=null;setTimeout(render,0);}
  })();
  return inFlight;
 }
 function friendly(error){
  const m=text(error?.message);
  if(/PERMISSION_DENIED|not permitted|42501/i.test(m))return 'Expiry add is not permitted for this account';
  if(/Active pharmacy worker|Operator/i.test(m))return 'Select an active Operator';
  if(/expired|revoked|Sign In/i.test(m))return 'Sign-in expired — sign in again, then retry';
  if(/batch/i.test(m))return 'Check the Batch';
  if(/expiry/i.test(m))return 'Check the expiry date';
  return m?`Expiry rejected: ${m}`:'Expiry rejected this add';
 }

 /* ---------- Settings: Expiry Alert card (pharmacy administrators) ---------- */
 function ensureSettingsCard(){
  const panel=document.getElementById('settingsOperatorsPanel');if(!panel)return null;
  let card=document.getElementById('expiryAlertSettingsCard');
  if(card)return card;
  card=document.createElement('section');card.id='expiryAlertSettingsCard';card.className='contentCard expiryAlertSettingsCard';card.hidden=true;
  card.innerHTML=`<div class="cardHeader"><div><h2>Expiry Alert</h2><p class="settingsDescription">Receiving shows an expiry warning for batches inside this period. Shared by Desktop and Handheld.</p></div></div>
   <div class="expiryAlertModes" role="radiogroup" aria-label="Expiry Alert period">
    <button type="button" role="radio" data-mode="M3">3 months</button><button type="button" role="radio" data-mode="M6">6 months</button><button type="button" role="radio" data-mode="M12">12 months</button><button type="button" role="radio" data-mode="RANGE">Custom</button>
   </div>
   <form class="expiryAlertRange pfhPage" hidden novalidate>
    <div class="pfhField expiryAlertYearField"><span>Full year</span><div data-alert-year-slot></div></div>
    <div class="pfhField pfhDateField"><span id="expiryAlertLabelFrom">From</span><button class="pfhControl pfhDateButton" type="button" data-pfh-date="from" aria-labelledby="expiryAlertLabelFrom expiryAlertDateFrom" aria-haspopup="dialog" aria-expanded="false"><span id="expiryAlertDateFrom">Select date</span></button><input type="hidden" name="from" data-alert-start></div>
    <div class="pfhField pfhDateField"><span id="expiryAlertLabelTo">To</span><button class="pfhControl pfhDateButton" type="button" data-pfh-date="to" aria-labelledby="expiryAlertLabelTo expiryAlertDateTo" aria-haspopup="dialog" aria-expanded="false"><span id="expiryAlertDateTo">Select date</span></button><input type="hidden" name="to" data-alert-end></div>
   </form>
   <div class="expiryAlertActions"><button type="button" class="primaryButton" data-alert-save>Save</button><span class="expiryAlertMessage" role="status" aria-live="polite"></span></div>`;
  const operators=document.getElementById('expiryWorkersSettingsCard');
  if(operators?.parentElement===panel)panel.insertBefore(card,operators);else panel.appendChild(card);
  let mode='M6';
  const buttons=[...card.querySelectorAll('[data-mode]')],range=card.querySelector('.expiryAlertRange'),start=card.querySelector('[data-alert-start]'),end=card.querySelector('[data-alert-end]'),message=card.querySelector('.expiryAlertMessage'),save=card.querySelector('[data-alert-save]');
  // Same calendar as Receiving History (From / To, any past or future date,
  // ranges may span years) plus a one-step complete calendar year.
  const now=new Date().getFullYear();
  const yearSelect=expirySelect('year','Full calendar year','',{years:Array.from({length:12},(_,i)=>now-1+i)});
  yearSelect.querySelector('.pfSelectValue').textContent='Select year';
  card.querySelector('[data-alert-year-slot]').replaceWith(yearSelect);
  range.addEventListener('submit',event=>event.preventDefault());
  let picker=null;
  if(typeof pfhDatePicker==='function')picker=pfhDatePicker(range,()=>{syncYear();message.textContent='';},{beforeOpen:()=>closeSelect(yearSelect)});
  else{start.type=end.type='date';start.hidden=end.hidden=false;range.querySelectorAll('.pfhDateButton').forEach(b=>b.hidden=true);}
  const syncYear=()=>{const y=start.value.slice(0,4);const full=y&&start.value===`${y}-01-01`&&end.value===`${y}-12-31`;yearSelect.value=full?y:'';if(!full)yearSelect.querySelector('.pfSelectValue').textContent='Select year';};
  yearSelect.addEventListener('change',()=>{const y=yearSelect.value;if(!y)return;start.value=`${y}-01-01`;end.value=`${y}-12-31`;picker?.sync();message.textContent='';});
  const paint=()=>{buttons.forEach(b=>{const on=b.dataset.mode===mode;b.setAttribute('aria-checked',String(on));b.classList.toggle('isSelected',on);b.tabIndex=on?0:-1;});range.hidden=mode!=='RANGE';if(range.hidden){picker?.close();closeSelect(yearSelect);}};
  card.fill=value=>{mode=value?.mode||'M6';start.value=value?.range_start||'';end.value=value?.range_end||'';picker?.sync();syncYear();paint();message.textContent='';};
  buttons.forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.mode;paint();message.textContent='';}));
  save.addEventListener('click',async()=>{
   if(save.disabled)return;
   const next={mode,range_start:mode==='RANGE'?start.value:null,range_end:mode==='RANGE'?end.value:null};
   message.className='expiryAlertMessage';
   if(mode==='RANGE'&&(!next.range_start||!next.range_end||next.range_start>next.range_end)){message.textContent=!next.range_start||!next.range_end?'Select From and To dates':'To must be on or after From';message.classList.add('isError');return;}
   save.disabled=true;message.textContent='Saving…';
   try{card.fill(await saveSetting(next));message.textContent='✓ Saved';message.classList.add('isSuccess');}
   catch(error){message.textContent=/CONFLICT/.test(text(error?.message))?'Changed on another device — reloaded, review and save again':friendly(error).replace('Expiry rejected: ','');message.classList.add('isError');if(/CONFLICT/.test(text(error?.message)))card.fill(await loadSetting(true));}
   finally{save.disabled=false;}
  });
  paint();return card;
 }
 async function refreshSettingsCard(){
  const card=ensureSettingsCard();if(!card)return;
  const pid=pharmacyId();card.hidden=true;
  if(!pid||handheld()||!perms()?.allowed('EXPIRY',true))return;
  try{const admin=await authRpc('is_pharmacy_admin',{p_pharmacy_id:pid});if(pid!==pharmacyId()||admin!==true)return;card.fill(await loadSetting(true));card.hidden=false;}catch(_){}
 }

 /* ---------- lifecycle ---------- */
 window.addEventListener?.('auth:context-ready',()=>{settingReadAt=0;currentSetting();void loadSetting(true);void refreshSettingsCard();render();});
 window.addEventListener?.('pharmflow:permissions-ready',()=>{void loadSetting();render();});
 document.addEventListener?.('visibilitychange',()=>{if(document.visibilityState==='visible'&&Date.now()-settingReadAt>60000)void loadSetting(true);});
 if(typeof AppEvents!=='undefined'&&AppEvents.on)AppEvents.on('route:changed',p=>{if(p?.routeName==='settings')void refreshSettingsCard();else if(Date.now()-settingReadAt>60000)void loadSetting(true);});

 return {render,rememberScan,evaluate,parseExpiry,remainingText,loadSetting,saveSetting,suggestedQty,submit,open,close,refreshSettingsCard,_state:()=>({setting,pending:pending()})};
})();
window.ReceivingExpiryQuick=ReceivingExpiryQuick;
