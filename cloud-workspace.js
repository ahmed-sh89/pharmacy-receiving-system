"use strict";


/* B10 Clean23 — 10-minute hard idle sleep failsafe.
   Root cause reductions remain authoritative. This is only a final safety net:
   after 10 minutes with no real user/receiving activity, all app network reads
   are blocked and the UI is locked until a full page Refresh. */
(function installPharmFlowIdleSleep(){
    if(window.PharmFlowIdleSleep) return;
    const IDLE_MS=10*60*1000;
    let timer=null;
    let lastActivity=Date.now();
    let active=false;

    const api=window.PharmFlowIdleSleep={
        get active(){ return active; },
        get lastActivityAt(){ return lastActivity; },
        markActivity(){
            if(active) return;
            lastActivity=Date.now();
            arm();
        },
        enter: enterIdleSleep,
        resume: resumeIdleSleep
    };

    function ensureOverlay(){
        let el=document.getElementById('pf-idle-sleep-overlay');
        if(el) return el;
        el=document.createElement('div');
        el.id='pf-idle-sleep-overlay';
        el.setAttribute('role','dialog');
        el.setAttribute('aria-modal','true');
        el.setAttribute('aria-labelledby','pf-idle-title');
        el.innerHTML=`<div class="pf-idle-card">
            <div class="pf-idle-logo-card" aria-hidden="true"><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'%3E%3Cg fill='%230879e8'%3E%3Crect x='8' y='10' width='4' height='76' rx='1.5'/%3E%3Crect x='16' y='10' width='2' height='76' rx='1'/%3E%3Crect x='22' y='10' width='6' height='76' rx='1.5'/%3E%3Crect x='32' y='10' width='3' height='76' rx='1'/%3E%3Cpath d='M40 10h20c19 0 29 10 29 26S79 62 60 62H50v24H40zm10 10v32h10c12 0 19-5 19-16S72 20 60 20z'/%3E%3C/g%3E%3Cg transform='translate(64 36) rotate(-38)'%3E%3Crect x='-12' y='-5' width='24' height='10' rx='5' fill='%23f4f8fc' stroke='%23a7c5dc'/%3E%3Cpath d='M0-4.5h-7a4.5 4.5 0 0 0 0 9h7z' fill='%230879e8'/%3E%3Cpath d='M0-4.5v9' stroke='%2391b9d9'/%3E%3Cpath d='M-8-2.5h5' stroke='%23d7f1ff' stroke-width='1.2' stroke-linecap='round'/%3E%3C/g%3E%3C/svg%3E" alt=""></div>
            <div class="pf-idle-brand"><span>Pharm</span><strong>Flow</strong></div>
            <h1 id="pf-idle-title">Session Paused</h1>
            <p><span class="pf-idle-clock" aria-hidden="true"></span>No activity for 10 minutes.</p>
            <button id="pf-idle-refresh" type="button" aria-label="Resume PharmFlow">
                <span class="pf-idle-restart" aria-hidden="true">↻</span>
                <span>Resume PharmFlow</span>
            </button>
        </div>`;
        // Visuals are owned by css/identity.css; idle behavior stays here.
        document.body.appendChild(el);
        const resume=el.querySelector('#pf-idle-refresh');
        resume.addEventListener('click',()=>resumeIdleSleep(),true);
        return el;
    }

    function blockWhileIdle(ev){
        if(!active) return;
        const t=ev.target;
        if(t && t.closest && t.closest('#pf-idle-refresh')) return;
        if(ev.type==='keydown' && ev.key==='Enter' && !ev.repeat){
            ev.preventDefault();
            ev.stopImmediatePropagation();
            resumeIdleSleep();
            return;
        }
        ev.preventDefault();
        ev.stopImmediatePropagation();
    }

    ['keydown','keypress','keyup','beforeinput','input','change','submit','click','dblclick','pointerdown','pointerup','touchstart','touchend','mousedown','mouseup'].forEach(type=>{
        document.addEventListener(type,blockWhileIdle,true);
    });

    function arm(){
        clearTimeout(timer);
        const remain=Math.max(0,IDLE_MS-(Date.now()-lastActivity));
        timer=setTimeout(enterIdleSleep,remain);
    }

    function resumeIdleSleep(){
        if(!active) return;
        active=false;
        lastActivity=Date.now();
        ensureOverlay().classList.remove('pf-show');
        document.documentElement.classList.remove('pf-idle-sleep-active');
        arm();
        // Permission reads blocked by the idle network guard need a fresh,
        // in-app recovery only after the guard has actually been lifted.
        window.dispatchEvent(new CustomEvent('pharmflow:idle-resume'));

        /* Resume the already-authenticated runtime immediately. The previous
           implementation reloaded the whole document, which repeated auth,
           workspace authority and archive hydration. Background authority
           reconciliation remains server-first but no longer blocks the UI. */
        try{
            if((!window.PharmFlowPermissions || window.PharmFlowPermissions.allowed('RECEIVING')) && typeof reconcileRestoredWorkspaceWithCloud==='function'){
                Promise.resolve(reconcileRestoredWorkspaceWithCloud({reason:'idle-resume',silent:true}))
                    .then(result=>{ if(result?.cleared && typeof refreshEntireUI==='function') refreshEntireUI(); })
                    .catch(()=>{});
            }
            if((!window.PharmFlowPermissions || window.PharmFlowPermissions.allowed('EXPIRY')) && typeof refreshExpiryCurrentState==='function' && document.getElementById('zebraExpiryShell')?.classList.contains('active')){
                Promise.resolve(refreshExpiryCurrentState()).catch(()=>{});
            }
            setTimeout(()=>{ try{ focusScannerInput?.(); focusExpiryScanner?.(); }catch(_){} },0);
        }catch(_){}
    }

    async function enterIdleSleep(){
        if(active) return;
        active=true;
        clearTimeout(timer);
        try{
            if(typeof window.flushCloudWorkspaceQueue==='function'){
                await Promise.race([
                    Promise.resolve(window.flushCloudWorkspaceQueue()),
                    new Promise(r=>setTimeout(r,1500))
                ]);
            }
        }catch(_){ }
        ensureOverlay().classList.add('pf-show');
        document.documentElement.classList.add('pf-idle-sleep-active');
    }

    // Hard network guard: once asleep, stale/legacy timers cannot reach Supabase.
    if(typeof window.fetch==='function' && !window.__pfIdleFetchWrapped){
        const nativeFetch=window.fetch.bind(window);
        window.__pfIdleFetchWrapped=true;
        window.fetch=function(...args){
            if(active){
                const err=new Error('PHARMFLOW_IDLE_SLEEP');
                err.code='PHARMFLOW_IDLE_SLEEP';
                return Promise.reject(err);
            }
            return nativeFetch(...args);
        };
    }

    const activity=()=>api.markActivity();
    ['pointerdown','touchstart','keydown','input'].forEach(type=>document.addEventListener(type,activity,true));
    document.addEventListener('DOMContentLoaded',()=>{ ensureOverlay(); arm(); },{once:true});
    if(document.readyState!=='loading'){ ensureOverlay(); arm(); }
    else arm();
})();

/* =====================================================
   PHARMFLOW PHASE 2C.7.1 — MULTI-PC CLOUD WORKSPACE FIX
   - Never overwrite cloud workspace from a fresh empty PC
   - Hydrate as soon as Auth context + AppState are both ready
   - Keep local-first scan speed
===================================================== */

const PharmFlowCloudWorkspace = {
    applyingRemote:false,
    initialized:false,
    pollTimer:null,
    saveTimer:null,
    contextWatchTimer:null,
    lastCloudUpdate:null,
    pendingKey:"PHARMFLOW_CLOUD_TX_QUEUE_V1",
    deviceId:null,
    hydratedPharmacyId:null,
    hydrationPromise:null,
    generation:null,
    generationCheckBusy:false,
    suppressNextClearRpc:false,
    activeAccountScope:"",
    reconcilePromise:null,
    lastAppliedWorkspaceSignature:"",
    contextSwitching:false,
    /* Phase 2C.10.4.7 — no structural cloud WRITE is allowed during
       sign-in until server generation + Active Manifest authority are ready. */
    loginAuthorityReady:false,
    statusTimer:null,
    visibleStatus:"",
    activeManifestRevision:0,
    activeManifestPresent:false,
    lastManifestResponseEmpty:false,
    activeManifestBusy:false,
    activeManifestReadSerial:0,
    manifestBootstrapPromise:null,
    receivingSyncBusy:false,
    receivingSyncPromise:null,
    lastReceivingSnapshotComplete:false,
    lastTransactionReadSucceeded:false,
    receivingSyncTimer:null,
    receivingFlushPromise:null,
    lastReceivingSyncAt:null,
    lastReceivingSyncError:null,
    /* B10 Clean 14 — server cursors prevent full-ledger/full-manifest downloads
       on every poll. Cursors are runtime-only and reset on account change. */
    receivingCursorCreatedAt:null,
    receivingCursorTransactionId:null,
    receivingBootstrapComplete:false,
    /* Delta V4 — the cursor belongs to one reader ("v4" or "v3") and, for V4,
       to the server's active-order scope it was built under (receivingCursorKey).
       A new scope (order activated/closed, workspace generation) restarts the
       pass from the beginning so no row of a newly active order is skipped. */
    receivingCursorMode:null,
    receivingCursorKey:null,
    receivingDeltaV4Unavailable:false,
    receivingDeltaV4Prefetch:null,
    /* Order Cycle Identity — open cycle per active order, from Delta V4:
       { ORDER: {cycleId, startedAt} }. A re-uploaded order number is a new
       cycle and never inherits receipts of an earlier cycle. */
    orderCycles:{},
    orderCyclesPharmacyId:null,
    receivingAuthorityScope:null,
    manifestMetaBusy:false,
    /* B10 Clean16 — one adaptive READ scheduler + foreground de-duplication.
       Prevent refresh/focus/visibility from starting overlapping authority reads. */
    lastReceivingActivityAt:0,
    lastGenerationPollAt:0,
    lastManifestMetaPollAt:0,
    lastReceivingPollAt:0,
    foregroundSyncPromise:null,
    lastForegroundSyncAt:0,
    /* B10 Clean17 — one startup authority flight and dirty-only compatibility saves. */
    startupAuthorityPromise:null,
    startupAuthorityReady:false,
    startupAuthorityScope:null,
    startupAuthorityError:null,
    lastSavedWorkspaceSignature:"",
    /* B10 Clean21 — compatibility Cloud Workspace writes are structural and
       dirty-driven only. Local autosave/heartbeat events must never create
       Supabase writes while the operator is idle. */
    lastStructuralCloudSignature:"",
    /* B10 Clean18 — canonical read gates. These live at the RPC-owning
       functions, so legacy/startup/UI callers cannot recreate 1 s / 3 s
       bursts by bypassing the adaptive scheduler. */
    lastGenerationReadAt:0,
    lastManifestFullReadAt:0,
    lastTransactionReadAt:0
};

function cloudWorkspacePharmacyId(){
    return (typeof AuthState!=="undefined" && AuthState.context) ? AuthState.context.pharmacy_id : null;
}

function cloudWorkspaceDeviceId(){
    if(PharmFlowCloudWorkspace.deviceId) return PharmFlowCloudWorkspace.deviceId;
    PharmFlowCloudWorkspace.deviceId = (typeof ensureDeviceId==="function" ? ensureDeviceId() : (crypto.randomUUID?.() || String(Date.now())));
    return PharmFlowCloudWorkspace.deviceId;
}

/* The manifest is the structural authority.  A missing or empty manifest
   after Reset must clear every active-order projection and notify the same UI
   listeners used by a normal structural update. */
function applyAuthoritativeEmptyActiveOrders(source){
    if(typeof AppState==="undefined") return false;

    AppState.workspace=createEmptyWorkspace();
    resetStatistics();
    rebuildStateIndexes();
    deleteWorkspaceSnapshot?.();

    /* Empty manifest is also the authoritative end of the current-order
       GTIN projection. Clear that derived cache through its public order
       application path so mounted Data Health views cannot retain the last
       order's matched count. */
    if(typeof applyMasterGTINToCurrentOrder==="function"){
        void applyMasterGTINToCurrentOrder({silent:true});
    }

    AppEvents.emit("files:updated",{source});
    AppEvents.emit("receiving:updated",{source});
    refreshEntireUI?.();
    window.refreshOpenManageOrders?.();
    return true;
}

function renderCloudWorkspaceStatus(state, detail=""){
    document.documentElement.dataset.cloudWorkspaceState=state;

    let el=document.getElementById("cloudWorkspaceStatus");
    const host=
        document.getElementById("orderScopeControl") ||
        document.querySelector(
            ".currentReceivingCard, .dashboardWorkspaceCard, .dashboardHeader, .topBarRight"
        );

    if(host && !el){
        el=document.createElement("span");
        el.id="cloudWorkspaceStatus";
        el.className="cloudWorkspaceStatus";
        host.appendChild(el);
    }

    if(el){
        el.textContent=
            state==="synced"
                ? "● SYNCED"
                : state==="syncing"
                    ? "● SYNCING"
                    : state==="offline"
                        ? "● OFFLINE — PENDING SYNC"
                        : "● CLOUD";

        el.title=detail||"PharmFlow Cloud Workspace";
    }

    PharmFlowCloudWorkspace.visibleStatus=state;
}

function setCloudWorkspaceStatus(state, detail=""){
    if(PharmFlowCloudWorkspace.statusTimer){
        clearTimeout(PharmFlowCloudWorkspace.statusTimer);
        PharmFlowCloudWorkspace.statusTimer=null;
    }

    /* SYNCED is final and can be shown immediately.
       SYNCING/OFFLINE are delayed so sub-second network transitions
       do not create the rapid flashing reported on the Dashboard. */
    if(state==="synced"){
        renderCloudWorkspaceStatus(state,detail);
        return;
    }

    const delay=state==="offline" ? 1800 : 900;

    PharmFlowCloudWorkspace.statusTimer=setTimeout(()=>{
        renderCloudWorkspaceStatus(state,detail);
        PharmFlowCloudWorkspace.statusTimer=null;
    },delay);
}

function cloudQueueStorageKey(){
    const scope =
        typeof getAuthenticatedWorkspaceScope==="function"
            ? getAuthenticatedWorkspaceScope()
            : "";

    return scope
        ? `${PharmFlowCloudWorkspace.pendingKey}__${scope}`
        : `${PharmFlowCloudWorkspace.pendingKey}__NO_AUTH_CONTEXT`;
}

function readCloudQueue(){
    try{
        return JSON.parse(
            localStorage.getItem(cloudQueueStorageKey()) || "[]"
        ) || [];
    }catch(_){
        return [];
    }
}

function writeCloudQueue(rows){
    try{
        localStorage.setItem(
            cloudQueueStorageKey(),
            JSON.stringify(rows||[])
        );
    }catch(_){}
}
function queueCloudWorkspaceTransaction(tx){
    if(!tx || PharmFlowCloudWorkspace.applyingRemote) return;

    const q=readCloudQueue();

    if(!q.some(row=>row.transactionId===tx.transactionId)){
        q.push(tx);
        writeCloudQueue(q);
    }

    /* Fire-and-forget is safe because flushCloudWorkspaceQueue is now a
       single-flight worker. Rapid +/- can no longer create overlapping
       stale queue writers. */
    flushCloudWorkspaceQueue();
}

/* A new scan records the order cycle this device has verified at that moment
   (scanCycleId), on the queued copy and on the local receipt. Re-queued older
   receipts keep whatever they already carry and are never re-stamped. */
function queueNewReceivingTransaction(tx){
    if(!tx || PharmFlowCloudWorkspace.applyingRemote) return;
    if(tx.cloudSynced!==true && !tx.scanCycleId && tx.unassigned!==true){
        const order=normalizeOrderNumber(tx.selectedOrderNumber||tx.orderId||tx.orderNumber||"");
        const cycle=order?verifiedCurrentOrderCycle(order):null;
        if(cycle?.cycleId){
            tx.scanCycleId=cycle.cycleId;
            const local=(AppState?.workspace?.receivingHistory||[])
                .find(row=>row.transactionId===tx.transactionId);
            if(local && !local.scanCycleId) local.scanCycleId=cycle.cycleId;
        }
    }
    queueCloudWorkspaceTransaction(tx);
}

/* Upload decision for a queued receipt (V4 only; V3 fallback unchanged):
   SEND, DEFER (cycle not verified yet; stays queued) or HOLD (the order cycle
   the scan belongs to has ended or been replaced; stays queued for review and
   is never sent into a later cycle). */
function receivingQueuedTxCycleDecision(tx){
    if(tx?.cycleHold===true) return "HOLD";
    if(!receivingOrderCycleV4Mode() || tx?.unassigned===true) return "SEND";
    const order=normalizeOrderNumber(tx?.selectedOrderNumber||tx?.orderId||tx?.orderNumber||"");
    if(!order || !tx?.scanCycleId) return "SEND";
    const cycle=verifiedCurrentOrderCycle(order);
    if(cycle) return cycle.cycleId===tx.scanCycleId ? "SEND" : "HOLD";
    return receivingOrderCyclesCoverLocalManifest() && !getActiveReceivingOrderSetForCloud().has(order)
        ? "HOLD" : "DEFER";
}

function holdQueuedReceivingTransactions(ids,reason){
    const wanted=new Set([...ids].map(value=>toSafeString(value)).filter(Boolean));
    if(!wanted.size) return;
    const queue=readCloudQueue();
    let changed=false;
    for(const row of queue){
        if(row && wanted.has(toSafeString(row.transactionId)) && row.cycleHold!==true){
            row.cycleHold=true;
            row.cycleHoldReason=reason;
            changed=true;
        }
    }
    if(changed) writeCloudQueue(queue);
    for(const row of (AppState?.workspace?.receivingHistory||[])){
        if(row && wanted.has(toSafeString(row.transactionId)) && row.cloudSynced!==true && row.cycleHold!==true){
            row.cycleHold=true;
            row.cycleHoldReason=reason;
        }
    }
}

function removeCloudQueueTransactions(transactionIds){
    const ids=new Set(
        (transactionIds||[])
            .map(value=>toSafeString(value))
            .filter(Boolean)
    );

    if(!ids.size) return;

    const latest=readCloudQueue();

    writeCloudQueue(
        latest.filter(row=>!ids.has(toSafeString(row?.transactionId||"")))
    );
}

async function uploadCloudReceivingTransaction(tx,pharmacyId){
    const resolution=tx?.gtinResolution;
    const learnedQuantity=toNumber(tx?.quantity,0)>0 &&
        ["PHARMACY_LEARNED","GLOBAL_LEARNED"].includes(resolution?.kind) &&
        toSafeString(resolution.mappingId) &&
        toSafeString(resolution.mappingRevision) &&
        toSafeString(resolution.identifierKey) &&
        normalizeItemCode(resolution.resolvedItemCode);
    if(toNumber(tx?.quantity,0)>0&&(resolution?.kind==="GLOBAL_LEARNED"||resolution?.contractVersion===4)&&!learnedQuantity) throw new Error("Complete learned mapping provenance required");
    const versionedLearned=learnedQuantity&&(resolution.kind==="GLOBAL_LEARNED"||resolution.contractVersion===4);
    const rpcName=learnedQuantity
        ? (versionedLearned?"append_pharmflow_learned_transaction_v4":"append_pharmflow_learned_transaction_v3")
        : "append_pharmflow_receiving_action_v4";
    /* Existing durable learned receipts may have been queued before the
       transaction state retained alphanumeric displays. Their authoritative
       V2 key remains with the mapping provenance, so use it on retry rather
       than the legacy digits-only transaction field. */
    const identifierDisplay=learnedQuantity
        ? toSafeString(
            resolution.identifierDisplay ||
            resolution.identifierKey ||
            tx.gtin ||
            ""
        ).trim()
        : toSafeString(tx.gtin||"");
    const params={
        p_pharmacy_id:pharmacyId,
        p_transaction_id:tx.transactionId,
        p_order_number:toSafeString(
            tx.selectedOrderNumber ||
            tx.orderId ||
            ""
        ),
        p_item_code:toSafeString(tx.itemCode||""),
        p_item_name:toSafeString(tx.itemName||""),
        p_gtin:identifierDisplay,
        p_quantity:toNumber(tx.quantity,0),
        p_source:toSafeString(tx.source||"RECEIVING"),
        p_device_id:toSafeString(
            tx.deviceId ||
            cloudWorkspaceDeviceId()
        ),
        p_occurred_at:tx.dateTime||nowISO(),
        p_payload:tx
    };
    if(learnedQuantity){
        params.p_mapping_id=toSafeString(resolution.mappingId);
        params.p_mapping_revision=toSafeString(resolution.mappingRevision);
    }
    if(versionedLearned) params.p_mapping_scope=resolution.kind==="GLOBAL_LEARNED"?"GLOBAL":"PHARMACY";
    let acknowledgement;
    try{
        acknowledgement=await authRpc(rpcName,params);
    }catch(error){
        /* Temporary pre-migration compatibility only. Never downgrade on a
           validation, authorization, network or server error. */
        const message=String(error?.message||"");
        if(!learnedQuantity && /PGRST202|function .*append_pharmflow_receiving_action_v4.*does not exist|append_pharmflow_receiving_action_v4.*schema cache/i.test(message)){
            acknowledgement=await authRpc("append_pharmflow_cloud_transaction_v2",params);
        }else{
            throw error;
        }
    }
    const ackRow=Array.isArray(acknowledgement)?acknowledgement[0]:acknowledgement;
    if((versionedLearned&&ackRow?.acknowledged!==true)||(!learnedQuantity && ackRow && ackRow.acknowledged===false)){
        throw new Error("Receiving action was not acknowledged by the server");
    }

    const local=(AppState?.workspace?.receivingHistory||[])
        .find(row=>row.transactionId===tx.transactionId);

    if(local){
        local.cloudSynced=true;
    }

    AppEvents.emit("receiving:cloud-confirmed",{transactionId:tx.transactionId});

    return tx.transactionId;
}

async function flushCloudWorkspaceQueue(){
    if(PharmFlowCloudWorkspace.receivingFlushPromise){
        return PharmFlowCloudWorkspace.receivingFlushPromise;
    }

    PharmFlowCloudWorkspace.receivingFlushPromise=(async()=>{
        const pharmacyId=cloudWorkspacePharmacyId();

        if(!navigator.onLine || !pharmacyId || typeof authRpc!=="function"){
            if(readCloudQueue().length){
                setCloudWorkspaceStatus("offline","Receiving changes pending sync");
            }
            return false;
        }

        setCloudWorkspaceStatus("syncing","Syncing receiving changes");

        let syncedAny=false;
        let failedInPass=false;
        const deferred=new Set();
        PharmFlowCloudWorkspace.receivingQueueDeferred=deferred;

        /* Small controlled concurrency keeps a burst of 50–100 +/- actions
           responsive without launching one independent flush per click. */
        const CHUNK_SIZE=1;

        while(
            navigator.onLine &&
            cloudWorkspacePharmacyId()===pharmacyId
        ){
            const latestQueue=readCloudQueue();
            const held=[];
            const sendable=latestQueue.filter(row=>{
                const id=toSafeString(row?.transactionId||"");
                if(deferred.has(id) || row?.cycleHold===true) return false;
                const decision=receivingQueuedTxCycleDecision(row);
                if(decision==="HOLD") held.push(id);
                else if(decision==="DEFER") deferred.add(id);
                return decision==="SEND";
            });
            if(held.length){
                holdQueuedReceivingTransactions(held,"ORDER_CYCLE_CHANGED");
                Logger.warn("Queued receipts held: their order cycle ended",{count:held.length});
            }

            if(!sendable.length){
                break;
            }

            const chunk=sendable.slice(0,CHUNK_SIZE);

            const results=await Promise.all(
                chunk.map(async tx=>{
                    try{
                        const transactionId=
                            await uploadCloudReceivingTransaction(tx,pharmacyId);

                        return {
                            ok:true,
                            transactionId
                        };
                    }
                    catch(error){
                        Logger.warn(
                            "Receiving transaction upload failed",
                            {
                                transactionId:tx?.transactionId,
                                error:error?.message||String(error)
                            }
                        );

                        PharmFlowCloudWorkspace.lastReceivingSyncError=
                            error?.message || String(error);

                        return {
                            ok:false,
                            transactionId:tx?.transactionId,
                            error
                        };
                    }
                })
            );

            const successes=results
                .filter(row=>row.ok)
                .map(row=>row.transactionId);

            if(successes.length){
                syncedAny=true;

                /* Critical: remove successful IDs from the LATEST queue.
                   Never replace localStorage with an old snapshot. */
                removeCloudQueueTransactions(successes);
            }

            const failures=results.filter(row=>!row.ok);

            if(failures.length){
                failedInPass=true;
                break;
            }
        }

        const queued=readCloudQueue();
        const heldCount=queued.filter(row=>row?.cycleHold===true).length;
        const remaining=queued.filter(row=>row?.cycleHold!==true);

        if(syncedAny){
            saveWorkspaceSnapshot?.();
        }

        if(remaining.length){
            setCloudWorkspaceStatus(
                navigator.onLine ? "syncing" : "offline",
                `${remaining.length} receiving change(s) pending`+
                    (heldCount?` • ${heldCount} held for review`:"")
            );

            return false;
        }

        PharmFlowCloudWorkspace.lastReceivingSyncError=null;
        /* Held receipts stay in this device's queue (never sent into a later
           order cycle, never discarded); they do not block other sync work. */
        setCloudWorkspaceStatus("synced",heldCount
            ? `Receiving synchronized • ${heldCount} receipt(s) held for review`
            : "Receiving synchronized");

        return !failedInPass;
    })();

    try{
        return await PharmFlowCloudWorkspace.receivingFlushPromise;
    }
    finally{
        PharmFlowCloudWorkspace.receivingFlushPromise=null;

        /* A new transaction may have arrived between the final queue read and
           promise teardown. Immediately start one more pass if needed. */
        const deferred=PharmFlowCloudWorkspace.receivingQueueDeferred||new Set();
        if(
            navigator.onLine &&
            readCloudQueue().some(row=>row?.cycleHold!==true &&
                !deferred.has(toSafeString(row?.transactionId||""))) &&
            cloudWorkspacePharmacyId()
        ){
            setTimeout(()=>flushCloudWorkspaceQueue(),0);
        }
    }
}



function currentCloudAccountScope(){
    return typeof getAuthenticatedWorkspaceScope==="function"
        ? getAuthenticatedWorkspaceScope()
        : "";
}

function stopCloudWorkspacePendingOperations(){
    cancelPendingCloudWorkspaceSave?.();

    PharmFlowCloudWorkspace.hydrationPromise=null;
    PharmFlowCloudWorkspace.hydrationOwner=null;
    PharmFlowCloudWorkspace.reconcilePromise=null;
    PharmFlowCloudWorkspace.startupAuthorityPromise=null;
    PharmFlowCloudWorkspace.startupAuthorityOwner=null;
    PharmFlowCloudWorkspace.receivingSyncOwner=null;
    PharmFlowCloudWorkspace.receivingSyncPromise=null;
    PharmFlowCloudWorkspace.receivingSyncBusy=false;
    PharmFlowCloudWorkspace.startupAuthorityReady=false;
    PharmFlowCloudWorkspace.startupAuthorityError=null;
    PharmFlowCloudWorkspace.lastSavedWorkspaceSignature="";
    PharmFlowCloudWorkspace.lastStructuralCloudSignature="";
    PharmFlowCloudWorkspace.generationCheckBusy=false;
    PharmFlowCloudWorkspace.applyingRemote=false;
}

function resetRuntimeForAuthenticatedContextChange(newScope){
    if(!newScope) return false;

    const oldScope=String(
        PharmFlowCloudWorkspace.activeAccountScope || ""
    );

    if(oldScope===newScope){
        return false;
    }

    PharmFlowCloudWorkspace.contextSwitching=true;

    try{
        stopCloudWorkspacePendingOperations();

        /* The OLD queue remains under the old account-scoped key.
           The new account starts with its own isolated queue. */
        PharmFlowCloudWorkspace.deviceId=null;
        PharmFlowCloudWorkspace.hydratedPharmacyId=null;
        PharmFlowCloudWorkspace.lastCloudUpdate=null;
        PharmFlowCloudWorkspace.lastAppliedWorkspaceSignature="";
        PharmFlowCloudWorkspace.activeManifestRevision=0;
        PharmFlowCloudWorkspace.activeManifestPresent=false;
        PharmFlowCloudWorkspace.lastManifestResponseEmpty=false;
        PharmFlowCloudWorkspace.activeManifestReadSerial=0;
        PharmFlowCloudWorkspace.manifestAuthorityScope=null;
        PharmFlowCloudWorkspace.activeManifestRead=null;
        PharmFlowCloudWorkspace.activeManifestBusy=false;
        PharmFlowCloudWorkspace.lastManifestPullAt=null;
        PharmFlowCloudWorkspace.lastManifestPullError=null;

        PharmFlowCloudWorkspace.receivingCursorCreatedAt=null;
        PharmFlowCloudWorkspace.receivingCursorTransactionId=null;
        PharmFlowCloudWorkspace.receivingBootstrapComplete=false;
        PharmFlowCloudWorkspace.receivingCursorMode=null;
        PharmFlowCloudWorkspace.receivingCursorKey=null;
        PharmFlowCloudWorkspace.receivingDeltaV4Unavailable=false;
        PharmFlowCloudWorkspace.receivingDeltaV4Prefetch=null;
        PharmFlowCloudWorkspace.orderCycles={};
        PharmFlowCloudWorkspace.orderCyclesPharmacyId=null;
        PharmFlowCloudWorkspace.receivingAuthorityScope=null;
        PharmFlowCloudWorkspace.startupAuthorityScope=null;
        PharmFlowCloudWorkspace.manifestBootstrapPromise=null;
        PharmFlowCloudWorkspace.receivingSyncPromise=null;
        PharmFlowCloudWorkspace.lastReceivingSnapshotComplete=false;
        PharmFlowCloudWorkspace.lastTransactionReadSucceeded=false;
        PharmFlowCloudWorkspace.manifestMetaBusy=false;
        PharmFlowCloudWorkspace.generation=null;
        PharmFlowCloudWorkspace.lastGenerationReadAt=0;
        PharmFlowCloudWorkspace.lastManifestFullReadAt=0;
        PharmFlowCloudWorkspace.lastTransactionReadAt=0;
        PharmFlowCloudWorkspace.loginAuthorityReady=false;
        PharmFlowCloudWorkspace.suppressNextClearRpc=true;

        if(typeof AppState!=="undefined"){
            AppState.workspace=createEmptyWorkspace();
            AppState.session=createEmptySession();

            if(AppState.archive){
                AppState.archive.orders=[];
                AppState.archive.transactions=[];
            }

            if(typeof resetStatistics==="function"){
                resetStatistics();
            }
            if(typeof rebuildStateIndexes==="function"){
                rebuildStateIndexes();
            }
        }

        /*
           2C.11.4.7 — SERVER-FIRST LOGIN HYDRATION

           Do NOT restore the account-scoped browser workspace before the
           Supabase authorities have answered. A stale local snapshot could
           otherwise render finalized/old Order numbers for ~1 second after
           sign-in, then disappear when Active Order Manifest reconciled.

           Keep runtime intentionally empty during login. The authoritative
           Active Order Manifest / Cloud Workspace will hydrate immediately
           afterwards. The scoped local snapshot remains only as persistence,
           never as the first authenticated render.
        */
        if(typeof AppState!=="undefined"){
            AppState.workspace=createEmptyWorkspace();
            AppState.session=createEmptySession();
            ensureDeviceId?.();
            resetStatistics?.();
            rebuildStateIndexes?.();
        }

        PharmFlowCloudWorkspace.activeAccountScope=newScope;

        try{
            localStorage.setItem(
                "PHARMFLOW_LAST_AUTH_ACCOUNT_SCOPE_V1",
                newScope
            );
        }catch(_){}

        if(typeof refreshEntireUI==="function"){
            refreshEntireUI();
        }

        return true;
    }finally{
        PharmFlowCloudWorkspace.contextSwitching=false;
    }
}

function ensureCloudAccountContextIsolation(){
    const scope=currentCloudAccountScope();

    if(!scope){
        return false;
    }

    // Initialize local containers before ANY auth/focus/timer reader can
    // populate them. startApplication joins this one-time initialization.
    if(typeof initializeState==="function") initializeState();
    return resetRuntimeForAuthenticatedContextChange(scope);
}

function stableCloudWorkspaceSignature(cloudState,row){
    try{
        const workspace=cloudState?.workspace || {};

        const signatureObject={
            pharmacy:cloudWorkspacePharmacyId()||"",
            orderId:workspace.orderId||"",
            orderName:workspace.orderName||"",
            active:!!workspace.active,
            orderFiles:(workspace.orderFiles||[]).map(file=>[
                file?.documentId||file?.orderNumber||"",
                file?.name||"",
                file?.rowCount||0
            ]),
            orderData:(workspace.orderData||[]).map(item=>[
                item?.itemCode||"",
                Number(item?.orderedQty||0),
                Number(item?.receivedQty||0),
                !!item?.manual
            ]),
            transactionCount:(workspace.receivingHistory||[]).length,
            generation:Number(PharmFlowCloudWorkspace.generation||0)
        };

        return JSON.stringify(signatureObject);
    }catch(_){
        return String(row?.updated_at||"");
    }
}

window.ensureCloudAccountContextIsolation=ensureCloudAccountContextIsolation;


async function getCloudWorkspaceGeneration(options={}){
    const pharmacyId=cloudWorkspacePharmacyId();
    if(!navigator.onLine || !pharmacyId || typeof authRpc!=="function") return null;

    const now=Date.now();
    if(
        options?.force!==true &&
        PharmFlowCloudWorkspace.generation!==null &&
        now-Number(PharmFlowCloudWorkspace.lastGenerationReadAt||0)<30000
    ){
        return Number(PharmFlowCloudWorkspace.generation||0);
    }
    PharmFlowCloudWorkspace.lastGenerationReadAt=now;

    const value=await authRpc("get_pharmflow_workspace_generation",{
        p_pharmacy_id:pharmacyId
    });

    const generation=Number(
        Array.isArray(value) ? value[0] : value
    );

    return Number.isFinite(generation) ? generation : 0;
}

/* =====================================================
   PHASE 2C.10.4.1 — GENERATION FENCE PRE-WRITE SYNC
   Before an Order import changes local workspace structure, refresh the
   server generation. If another PC performed Reset, clear the stale local
   workspace BEFORE parsing/importing the new file. This prevents a valid
   post-reset upload from being rejected as STALE_WORKSPACE_GENERATION and
   prevents old local state from resurrecting.
===================================================== */
async function syncWorkspaceGenerationBeforeStructuralWrite(){
    const serverGeneration=await getCloudWorkspaceGeneration();

    if(serverGeneration===null){
        throw new Error(
            "Unable to verify the current workspace generation on Supabase."
        );
    }

    const localGeneration=PharmFlowCloudWorkspace.generation;

    if(
        localGeneration!==null &&
        Number(localGeneration)!==Number(serverGeneration)
    ){
        clearLocalWorkspaceFromRemoteReset(serverGeneration);
    }else{
        PharmFlowCloudWorkspace.generation=Number(serverGeneration);
    }

    return Number(serverGeneration);
}

window.syncWorkspaceGenerationBeforeStructuralWrite=
    syncWorkspaceGenerationBeforeStructuralWrite;

function cancelPendingCloudWorkspaceSave(){
    if(PharmFlowCloudWorkspace.saveTimer){
        clearTimeout(PharmFlowCloudWorkspace.saveTimer);
        PharmFlowCloudWorkspace.saveTimer=null;
    }
}

function clearLocalWorkspaceFromRemoteReset(newGeneration){
    cancelPendingCloudWorkspaceSave();
    writeCloudQueue([]);

    PharmFlowCloudWorkspace.applyingRemote=true;
    PharmFlowCloudWorkspace.suppressNextClearRpc=true;

    if(typeof resetOperationalStateToDefault==="function"){
        resetOperationalStateToDefault();
    }else{
        clearCurrentWorkspace();
        AppState.session=createEmptySession();
        deleteWorkspaceSnapshot();
    }

    PharmFlowCloudWorkspace.generation=Number(newGeneration||0);
    PharmFlowCloudWorkspace.lastCloudUpdate=null;
    PharmFlowCloudWorkspace.applyingRemote=false;

    if(typeof refreshAllUI==="function") refreshAllUI();
    if(typeof navigateTo==="function") navigateTo("dashboard");
    setCloudWorkspaceStatus("synced","Current workspace reset from another PC");
}

async function reconcileWorkspaceGeneration(){
    const pharmacyId=cloudWorkspacePharmacyId();

    if(
        !navigator.onLine ||
        !pharmacyId ||
        typeof authRpc!=="function" ||
        PharmFlowCloudWorkspace.generationCheckBusy
    ){
        return false;
    }

    PharmFlowCloudWorkspace.generationCheckBusy=true;

    try{
        const serverGeneration=await getCloudWorkspaceGeneration();

        if(serverGeneration===null) return false;

        if(PharmFlowCloudWorkspace.generation===null){
            PharmFlowCloudWorkspace.generation=serverGeneration;
            return true;
        }

        if(Number(serverGeneration)!==Number(PharmFlowCloudWorkspace.generation)){
            clearLocalWorkspaceFromRemoteReset(serverGeneration);
            return true;
        }

        return false;
    }catch(error){
        Logger.warn("Workspace generation check failed",error);
        return false;
    }finally{
        PharmFlowCloudWorkspace.generationCheckBusy=false;
    }
}

window.reconcileWorkspaceGeneration=reconcileWorkspaceGeneration;




function serializeActiveOrderManifest(){
    const workspace=AppState?.workspace || {};

    const orderData=(workspace.orderData||[]).map(item=>{
        const clone=deepClone(item);

        /* Receiving quantities are transaction state, not upload structure.
           PC2 will receive them through cloud transactions. */
        clone.receivedQty=0;
        clone.remainingQty=toNumber(clone.orderedQty,0);
        clone.status=toNumber(clone.orderedQty,0)>0
            ? "PENDING"
            : (clone.manual===true ? "MANUAL" : "PENDING");

        return clone;
    });

    return {
        orderId:workspace.orderId||null,
        orderName:workspace.orderName||"",
        createdAt:workspace.createdAt||null,
        startedAt:workspace.startedAt||null,
        active:!!workspace.active,
        selectedOrderNumber:
            workspace.selectedOrderNumber || "",
        selectedOrderNumbers:Array.isArray(workspace.selectedOrderNumbers)
            ? deepClone(workspace.selectedOrderNumbers)
            : [],
        /* Handheld assignment is shared access scope, not a desktop-only
           view preference. It must travel with the Active Order Manifest so
           refreshes and Handheld devices restore the exact same assignment. */
        handheldOrderNumbers:Array.isArray(workspace.handheldOrderNumbers)
            ? deepClone(workspace.handheldOrderNumbers)
            : [],
        handheldScopeConfigured:
            workspace.handheldScopeConfigured===true,
        orderFiles:deepClone(workspace.orderFiles||[]),
        mappingFiles:deepClone(workspace.mappingFiles||[]),
        orderData,
        mappingData:deepClone(workspace.mappingData||[])
    };
}

window.serializeActiveOrderManifest=serializeActiveOrderManifest;

/* Handheld assignment is authoritative Active Order Manifest state.
   Keep one persistence path: update the proposed scope locally, persist the
   complete manifest, and roll back if the verified server write fails. */
async function setHandheldAssignedOrderNumbers(orderNumbers, options={}){
    const scope=activeOrderAuthorityScope();
    if(!window.PharmFlowPermissions?.require('RECEIVING',true)) return false;
    /* Assignment is a server-authoritative structural write. Refresh the
       generation/revision fence BEFORE mutating local assignment state.
       Otherwise prepare/apply can replace the proposed selection with the
       current server manifest, producing the observed "no toast / KPI 0 /
       assignment disappears after refresh" failure pattern. */
    const prepared=
        typeof prepareActiveOrderManifestWrite==="function"
            ? await prepareActiveOrderManifestWrite()
            : false;

    if(prepared!==true || scope!==activeOrderAuthorityScope()){
        return false;
    }

    const previousOrders=deepClone(
        AppState?.workspace?.handheldOrderNumbers||[]
    );
    const previousConfigured=
        AppState?.workspace?.handheldScopeConfigured===true;

    const activeOrders=new Set(
        typeof getActiveReceivingOrderNumbers==="function"
            ? getActiveReceivingOrderNumbers()
                .map(order=>String(order||"").trim().toUpperCase())
                .filter(Boolean)
            : []
    );
    // Per-order UI intents must not carry a stale full-list snapshot over a
    // different row or administrator's confirmed assignment. Merge only the
    // requested changes after the generation/revision preparation above.
    const changes=options?.changes;
    if(changes!==undefined && (!Array.isArray(changes) || !changes.length ||
       changes.some(change=>typeof change?.assigned!=='boolean' ||
           !activeOrders.has(String(change?.orderNumber||'').trim().toUpperCase()))))return false;
    const selected=new Set((changes?previousOrders:(Array.isArray(orderNumbers)?orderNumbers:[]))
        .map(order=>String(order||'').trim().toUpperCase()).filter(order=>activeOrders.has(order)));
    if(changes)for(const change of changes){
        const order=String(change.orderNumber).trim().toUpperCase();
        if(change.assigned)selected.add(order);else selected.delete(order);
    }
    const nextOrders=[...selected];

    AppState.workspace.handheldOrderNumbers=nextOrders;
    AppState.workspace.handheldScopeConfigured=true;

    const saved=await saveActiveOrderManifest({silent:true});
    if(scope!==activeOrderAuthorityScope()) return false;
    if(saved===true){
        saveWorkspaceSnapshot?.();
        return true;
    }

    /* saveActiveOrderManifest may already have pulled newer server authority
       after a stale-write rejection. Do not overwrite that authoritative state
       with an older browser snapshot. Roll back only when the browser still
       holds the exact failed proposal. */
    const currentOrders=[...new Set(
        (AppState?.workspace?.handheldOrderNumbers||[])
            .map(order=>String(order||"").trim().toUpperCase())
            .filter(Boolean)
    )];
    const proposalStillLocal=
        AppState?.workspace?.handheldScopeConfigured===true &&
        currentOrders.length===nextOrders.length &&
        currentOrders.every(order=>nextOrders.includes(order));

    if(proposalStillLocal){
        AppState.workspace.handheldOrderNumbers=previousOrders;
        AppState.workspace.handheldScopeConfigured=previousConfigured;
        saveWorkspaceSnapshot?.();
    }
    return false;
}

window.setHandheldAssignedOrderNumbers=setHandheldAssignedOrderNumbers;

async function patchActiveOrderPriorities(changes){
    const pharmacyId=cloudWorkspacePharmacyId();
    const normalized=Array.from(new Map(
        (Array.isArray(changes)?changes:[])
            .map(change=>[
                toSafeString(change?.itemCode||change?.itemNumber||"").trim(),
                toSafeString(change?.priorityType||"").trim().toUpperCase()
            ])
            .filter(([itemCode,priorityType])=>
                itemCode && ["","SHORT","NEW"].includes(priorityType)
            )
    ),([itemCode,priorityType])=>({itemCode,priorityType}));

    if(
        !navigator.onLine || !pharmacyId ||
        typeof authRpc!=="function" || !normalized.length
    ){
        return false;
    }

    try{
        const result=await authRpc(
            "patch_pharmflow_item_priorities_v2",
            {
                p_pharmacy_id:pharmacyId,
                p_changes:normalized,
                p_expected_generation:Number(
                    PharmFlowCloudWorkspace.generation||0
                ),
                p_expected_revision:Number(
                    PharmFlowCloudWorkspace.activeManifestRevision||0
                )
            }
        );
        const row=Array.isArray(result)?result[0]:result;

        if(!row || Number(row.changed_items||0)!==normalized.length){
            throw new Error("Priority patch verification failed");
        }

        PharmFlowCloudWorkspace.activeManifestRevision=
            Number(row.revision||0);
        PharmFlowCloudWorkspace.lastPrioritySaveError=null;
        return true;
    }catch(error){
        const message=error?.message||String(error);
        PharmFlowCloudWorkspace.lastPrioritySaveError=message;

        if(
            message.includes("STALE_ACTIVE_ORDER_MANIFEST_REVISION") ||
            message.includes("STALE_WORKSPACE_GENERATION")
        ){
            try{
                await pullActiveOrderManifest({force:true,clearIfMissing:true});
            }catch(_){}
        }

        Logger.error("Item priority patch failed",{
            pharmacyId,
            changes:normalized.length,
            error:message
        });
        return false;
    }
}

window.patchActiveOrderPriorities=patchActiveOrderPriorities;

async function saveActiveOrderManifest(options={}){
    const scope=activeOrderAuthorityScope();
    const pharmacyId=cloudWorkspacePharmacyId();
    const silent=options?.silent===true;

    const manifest=serializeActiveOrderManifest();

    const fileCount=Array.isArray(manifest.orderFiles)
        ? manifest.orderFiles.length
        : 0;

    const itemCount=Array.isArray(manifest.orderData)
        ? manifest.orderData.length
        : 0;

    if(
        !navigator.onLine ||
        !pharmacyId ||
        typeof authRpc!=="function" ||
        fileCount<=0 ||
        itemCount<=0
    ){
        return false;
    }

    try{
        setCloudWorkspaceStatus(
            "syncing",
            "Saving Active Orders"
        );

        const result=await authRpc(
            "save_pharmflow_active_order_manifest_v4",
            {
                p_pharmacy_id:pharmacyId,
                p_manifest:manifest,
                p_expected_generation:Number(PharmFlowCloudWorkspace.generation||0),
                p_expected_revision:Number(
                    PharmFlowCloudWorkspace.activeManifestRevision||0
                )
            }
        );

        if(scope!==activeOrderAuthorityScope()) return false;
        const row=Array.isArray(result)?result[0]:result;

        if(
            !row ||
            Number(row.order_files||0)!==fileCount ||
            Number(row.order_items||0)!==itemCount
        ){
            throw new Error(
                "Active Order Manifest verification failed after save"
            );
        }

        /* Read-after-write verification: do not report SYNCED merely
           because the RPC returned without throwing. */
        const verifyResult=await authRpc(
            "get_pharmflow_active_order_manifest_v3",
            {p_pharmacy_id:pharmacyId}
        );

        if(scope!==activeOrderAuthorityScope()) return false;
        const verify=Array.isArray(verifyResult)
            ? verifyResult[0]
            : verifyResult;

        if(
            !verify?.manifest ||
            Number(verify.order_files||0)!==fileCount ||
            Number(verify.order_items||0)!==itemCount
        ){
            throw new Error(
                "Active Order Manifest was not persisted on the server"
            );
        }

        /* Assignment is part of the manifest authority.  Verify it as well
           so the desktop never confirms an assignment that only existed in
           local memory. */
        const normalizeAssignedOrders=value=>[...new Set(
            (Array.isArray(value)?value:[])
                .map(order=>String(order||"").trim().toUpperCase())
                .filter(Boolean)
        )].sort();
        const expectedAssignedOrders=normalizeAssignedOrders(
            manifest.handheldOrderNumbers
        );
        const persistedAssignedOrders=normalizeAssignedOrders(
            verify.manifest.handheldOrderNumbers
        );
        const assignmentMatches=
            Boolean(manifest.handheldScopeConfigured)===
                Boolean(verify.manifest.handheldScopeConfigured) &&
            expectedAssignedOrders.length===persistedAssignedOrders.length &&
            expectedAssignedOrders.every(
                (order,index)=>order===persistedAssignedOrders[index]
            );

        if(!assignmentMatches){
            throw new Error(
                "Handheld assignment was not persisted on the server"
            );
        }

        const verifiedRevision=
            Number(verify.revision||row.revision||0);

        /* The read-after-write response is the authority for this structural
           write. Apply that exact verified manifest locally before reporting
           success, so an older overlapping read cannot leave the browser on
           pre-upload state until the normal 10s read throttle expires. */
        if(!applyActiveOrderManifest(verify.manifest,verifiedRevision)){
            throw new Error(
                "Verified Active Order Manifest could not be applied locally"
            );
        }

        PharmFlowCloudWorkspace.activeManifestRevision=verifiedRevision;
        PharmFlowCloudWorkspace.lastManifestFullReadAt=Date.now();

        PharmFlowCloudWorkspace.activeManifestPresent=true;
        PharmFlowCloudWorkspace.lastManifestSaveError=null;
        PharmFlowCloudWorkspace.lastManifestSaveAt=nowISO();

        setCloudWorkspaceStatus(
            "synced",
            `${fileCount} Active Order file(s) shared`
        );

        return true;
    }
    catch(error){
        if(scope!==activeOrderAuthorityScope()) return false;
        const message=error?.message || String(error);

        /* Another device changed the Active Orders after this browser last
           read them. Never overwrite that newer server structure with this
           stale local copy. Pull the authority now; the explicit structural
           caller will report failure and may retry from the fresh revision. */
        if(message.includes("STALE_ACTIVE_ORDER_MANIFEST_REVISION")){
            try{
                await pullActiveOrderManifest({force:true,clearIfMissing:true});
            }catch(_){}
        }

        PharmFlowCloudWorkspace.lastManifestSaveError=
            message;

        Logger.error(
            "Active Order Manifest server save failed",
            {
                pharmacyId,
                fileCount,
                itemCount,
                error:message
            }
        );

        setCloudWorkspaceStatus(
            "offline",
            "Active Orders pending server sync"
        );

        if(!silent){
            showToast?.(
                "Active Orders cloud save failed: "+message,
                "error"
            );
        }

        return false;
    }
}

function applyActiveOrderManifest(manifest,revision){
    if(!manifest || typeof manifest!=="object"){
        return false;
    }

    const incomingFiles=Array.isArray(manifest.orderFiles)
        ? manifest.orderFiles
        : [];

    if(!incomingFiles.length){
        return false;
    }

    const currentHistory=deepClone(
        AppState?.workspace?.receivingHistory || []
    );

    const currentLastScan=AppState?.workspace?.lastScan || null;

    AppState.workspace={
        ...createEmptyWorkspace(),
        ...manifest,
        receivingHistory:currentHistory,
        lastScan:currentLastScan
    };

    rebuildStateIndexes();

    /* A manifest refresh must not erase newer priority clicks that are still
       waiting for their small server patch. */
    window.applyPendingItemPrioritySelections?.();

    /* B10 Clean15.7 — the Active Order Manifest is structural authority only.
       Its orderData carries the uploaded/order structure and can contain stale
       receivedQty values. We deliberately preserved the device transaction
       ledger above, so immediately project that ledger back onto the freshly
       applied structure BEFORE statistics, persistence, events, or rendering.

       Without this step a manifest refresh can visually roll Received back
       (for example 3 -> 0/1) while the device-local Batch Qty correctly keeps
       counting. The next scan then appears to restart Received from 1.
       Rebuilding here preserves every successful local/cloud transaction and
       keeps Batch Qty independent from the shared cumulative Received total. */
    if(typeof rebuildReceivingQuantitiesFromLedger === "function"){
        rebuildReceivingQuantitiesFromLedger();
    }

    recalculateStatistics();
    saveWorkspaceSnapshot();

    PharmFlowCloudWorkspace.activeManifestRevision=
        Number(revision||0);
    PharmFlowCloudWorkspace.activeManifestPresent=true;

    /* Order structure is ready on this PC even if the legacy
       cloud-workspace snapshot endpoint is unavailable. */
    PharmFlowCloudWorkspace.hydratedPharmacyId=
        cloudWorkspacePharmacyId();

    AppEvents.emit(
        "files:updated",
        {source:"active-manifest"}
    );
    AppEvents.emit(
        "receiving:updated",
        {source:"active-manifest"}
    );

    refreshEntireUI?.();
    return true;
}

// Identity fences cover in-flight reads and assignment writes, including same-pharmacy account switches.
function activeOrderAuthorityScope(){
    return [AuthState?.identityEpoch||0,AuthState?.user?.id||AuthState?.context?.user_id||'',
        cloudWorkspacePharmacyId()||'',!!AuthState?.session,!!AuthState?.mustChangePassword].join('/');
}
window.activeOrderAuthorityScope=activeOrderAuthorityScope;

async function pullActiveOrderManifest(options={}){
    const pharmacyId=cloudWorkspacePharmacyId();
    const now=Date.now();
    const scope=activeOrderAuthorityScope();
    const pending=PharmFlowCloudWorkspace.activeManifestRead;
    if(pending?.scope===scope){
        if(options.clearIfMissing===true)pending.options.clearIfMissing=true;
        if(options.forceApply===true)pending.options.forceApply=true;
        return pending.promise;
    }
    options={...options};

    if(
        options?.force!==true &&
        PharmFlowCloudWorkspace.manifestAuthorityScope===scope &&
        !PharmFlowCloudWorkspace.lastManifestPullError &&
        PharmFlowCloudWorkspace.lastManifestFullReadAt>0 &&
        now-PharmFlowCloudWorkspace.lastManifestFullReadAt<10000
    ){
        return PharmFlowCloudWorkspace.activeManifestPresent===true;
    }

    if(
        !navigator.onLine ||
        !pharmacyId ||
        typeof authRpc!=="function" ||
        PharmFlowCloudWorkspace.contextSwitching
    ){
        return false;
    }

    PharmFlowCloudWorkspace.activeManifestBusy=true;
    PharmFlowCloudWorkspace.lastManifestResponseEmpty=false;
    const request={scope,options,promise:null,revision:Number(PharmFlowCloudWorkspace.activeManifestRevision||0)};
    const promise=(async()=>{
    // Yield once so even a synchronous permission rejection shares this request.
    await Promise.resolve();
    try{
        if(scope!==activeOrderAuthorityScope()) return false;
        const result=await authRpc(
            "get_pharmflow_active_order_manifest_v3",
            {p_pharmacy_id:pharmacyId}
        );
        if(scope!==activeOrderAuthorityScope()) return false;
        PharmFlowCloudWorkspace.lastManifestFullReadAt=Date.now();
        PharmFlowCloudWorkspace.manifestAuthorityScope=scope;
        PharmFlowCloudWorkspace.activeManifestReadSerial++;

        const row=Array.isArray(result)?result[0]:result;
        if(Number(PharmFlowCloudWorkspace.activeManifestRevision||0)>request.revision &&
           Number(row?.revision||0)<Number(PharmFlowCloudWorkspace.activeManifestRevision||0))return true;

        PharmFlowCloudWorkspace.lastManifestPullAt=nowISO();
        PharmFlowCloudWorkspace.lastManifestPullError=null;

        if(!row?.manifest){
            if(pharmacyId===cloudWorkspacePharmacyId()) PharmFlowCloudWorkspace.lastManifestResponseEmpty=true;
            PharmFlowCloudWorkspace.activeManifestPresent=false;
            PharmFlowCloudWorkspace.activeManifestRevision=0;

            Logger.warn("No Active Order Manifest row returned",{pharmacyId});

            if(options?.clearIfMissing===true){
                /* Server-empty is authoritative after reset/sign-in. Never let
                   stale local orders survive and later resurrect themselves. */
                applyAuthoritativeEmptyActiveOrders("server-authority-empty");
            }
            return false;
        }

        const incomingFiles=
            Array.isArray(row.manifest?.orderFiles)
                ? row.manifest.orderFiles
                : [];

        const incomingData=
            Array.isArray(row.manifest?.orderData)
                ? row.manifest.orderData
                : [];

        if(!incomingFiles.length || !incomingData.length){
            if(pharmacyId===cloudWorkspacePharmacyId()) PharmFlowCloudWorkspace.lastManifestResponseEmpty=true;
            PharmFlowCloudWorkspace.activeManifestPresent=false;
            PharmFlowCloudWorkspace.activeManifestRevision=0;

            Logger.warn(
                "Active Order Manifest returned without active order data",
                {
                    pharmacyId,
                    revision:Number(row.revision||0),
                    files:incomingFiles.length,
                    items:incomingData.length
                }
            );

            if(options?.clearIfMissing===true){
                applyAuthoritativeEmptyActiveOrders("server-authority-empty-manifest");
            }

            return false;
        }

        PharmFlowCloudWorkspace.activeManifestPresent=true;

        const revision=Number(row.revision||0);
        // A pre-save read may finish after read-after-write confirmation.
        if(revision<Number(PharmFlowCloudWorkspace.activeManifestRevision||0))return true;

        const localFiles=
            Array.isArray(AppState?.workspace?.orderFiles)
                ? AppState.workspace.orderFiles
                : [];

        const localData=
            Array.isArray(AppState?.workspace?.orderData)
                ? AppState.workspace.orderData
                : [];

        const localSignature=JSON.stringify(
            localFiles.map(file=>[
                normalizeOrderNumber(
                    file?.documentId ||
                    file?.orderNumber ||
                    ""
                ),
                Number(file?.rows??file?.rowCount??0)
            ])
        );

        const remoteSignature=JSON.stringify(
            incomingFiles.map(file=>[
                normalizeOrderNumber(
                    file?.documentId ||
                    file?.orderNumber ||
                    ""
                ),
                Number(file?.rows??file?.rowCount??0)
            ])
        );

        /* Assignment changes are authority changes too. A manifest can keep
           identical Order files/data while only its Handheld scope changes. */
        const normalizeAssignmentScope=value=>
            [...new Set(
                (Array.isArray(value)?value:[])
                    .map(order=>String(order||"").trim().toUpperCase())
                    .filter(Boolean)
            )].sort();

        const localHandheldScope=JSON.stringify({
            configured:AppState?.workspace?.handheldScopeConfigured===true,
            orders:normalizeAssignmentScope(
                AppState?.workspace?.handheldOrderNumbers
            )
        });
        const remoteHandheldScope=JSON.stringify({
            configured:row.manifest?.handheldScopeConfigured===true,
            orders:normalizeAssignmentScope(
                row.manifest?.handheldOrderNumbers
            )
        });

        const mustApply=
            options?.forceApply===true ||
            !localFiles.length ||
            !localData.length ||
            revision>
                Number(
                    PharmFlowCloudWorkspace
                        .activeManifestRevision||0
                ) ||
            localSignature!==remoteSignature ||
            localHandheldScope!==remoteHandheldScope;

        if(mustApply){
            const applied=applyActiveOrderManifest(
                row.manifest,
                revision
            );

            if(applied){
                setCloudWorkspaceStatus(
                    "synced",
                    "Active Orders loaded"
                );
            }

            return applied;
        }

        PharmFlowCloudWorkspace.activeManifestRevision=revision;
        return true;
    }
    catch(error){
        if(scope!==activeOrderAuthorityScope()) return false;
        PharmFlowCloudWorkspace.lastManifestPullError=
            error?.message || String(error);

        Logger.warn(
            "Active Order Manifest pull failed",
            error
        );

        setCloudWorkspaceStatus(
            "offline",
            "Active Order sync failed"
        );

        return false;
    }
    finally{
        if(PharmFlowCloudWorkspace.activeManifestRead===request){
            PharmFlowCloudWorkspace.activeManifestRead=null;
            PharmFlowCloudWorkspace.activeManifestBusy=false;
        }
    }
    })();
    request.promise=promise;
    PharmFlowCloudWorkspace.activeManifestRead=request;
    return promise;
}

async function pullActiveOrderManifestAuthority(options={}){
    // pullActiveOrderManifest already joins the scoped in-flight read.
    // A failed transport must not become four serial requests and delays.
    return pullActiveOrderManifest({...options,force:true});
}

/* A Handheld assignment is a small authorization change, but it still uses
   the manifest generation fence. Refresh that authority immediately before
   the write so an operator never has to retry after a normal page refresh. */
async function prepareActiveOrderManifestWrite(){
    const scope=activeOrderAuthorityScope();
    const generation=await getCloudWorkspaceGeneration({force:true});
    if(generation===null || scope!==activeOrderAuthorityScope()) return false;

    const pulled=await pullActiveOrderManifestAuthority({
        forceApply:true,
        clearIfMissing:true
    });
    if(!pulled || scope!==activeOrderAuthorityScope()) return false;

    PharmFlowCloudWorkspace.generation=Number(generation);
    return true;
}

async function clearActiveOrderManifest(){
    const pharmacyId=cloudWorkspacePharmacyId();

    if(
        !pharmacyId ||
        typeof authRpc!=="function"
    ){
        return false;
    }

    try{
        await authRpc(
            "clear_pharmflow_active_order_manifest_v2",
            {p_pharmacy_id:pharmacyId}
        );

        PharmFlowCloudWorkspace.activeManifestRevision=0;
        PharmFlowCloudWorkspace.activeManifestPresent=false;
        return true;
    }catch(error){
        Logger.warn("Active Order Manifest clear failed",error);
        return false;
    }
}

window.saveActiveOrderManifest=saveActiveOrderManifest;
window.pullActiveOrderManifest=pullActiveOrderManifest;
window.prepareActiveOrderManifestWrite=prepareActiveOrderManifestWrite;
window.clearActiveOrderManifest=clearActiveOrderManifest;

/* B10 Clean 9 — structural Active Order authority.
   REMOVE must update the dedicated Active Order Manifest, not only the legacy
   Cloud Workspace snapshot. The manifest is what restores Active Orders on
   refresh/other PCs, so a successful structural change is not acknowledged
   until the server manifest exactly reflects the current local structure. */
function currentActiveManifestSignature(){
    const manifest=serializeActiveOrderManifest();
    const files=Array.isArray(manifest?.orderFiles)?manifest.orderFiles:[];
    const data=Array.isArray(manifest?.orderData)?manifest.orderData:[];
    return {
        manifest,
        fileCount:files.length,
        itemCount:data.length,
        orders:files.map(file=>normalizeOrderNumber(file?.documentId||file?.orderNumber||""))
            .filter(Boolean).sort()
    };
}

async function verifyActiveOrderManifestMatchesLocal(){
    const pharmacyId=cloudWorkspacePharmacyId();
    if(!pharmacyId || typeof authRpc!=="function") return false;

    const local=currentActiveManifestSignature();
    const result=await authRpc(
        "get_pharmflow_active_order_manifest_v3",
        {p_pharmacy_id:pharmacyId}
    );
    const row=Array.isArray(result)?result[0]:result;

    if(local.fileCount===0){
        const remoteFiles=Array.isArray(row?.manifest?.orderFiles)?row.manifest.orderFiles:[];
        const remoteData=Array.isArray(row?.manifest?.orderData)?row.manifest.orderData:[];
        return !row?.manifest || (remoteFiles.length===0 && remoteData.length===0);
    }

    if(!row?.manifest) return false;
    const remoteFiles=Array.isArray(row.manifest.orderFiles)?row.manifest.orderFiles:[];
    const remoteData=Array.isArray(row.manifest.orderData)?row.manifest.orderData:[];
    const remoteOrders=remoteFiles.map(file=>normalizeOrderNumber(file?.documentId||file?.orderNumber||""))
        .filter(Boolean).sort();

    return remoteFiles.length===local.fileCount &&
        remoteData.length===local.itemCount &&
        JSON.stringify(remoteOrders)===JSON.stringify(local.orders);
}

async function syncActiveOrderManifestAfterStructuralChange(){
    const local=currentActiveManifestSignature();
    let saved=false;

    if(local.fileCount===0){
        saved=await clearActiveOrderManifest();
    }else{
        saved=await saveActiveOrderManifest({silent:true});
    }
    if(saved!==true) return false;

    try{
        return await verifyActiveOrderManifestMatchesLocal();
    }catch(error){
        Logger.error("Active Order Manifest structural verification failed",error);
        return false;
    }
}

window.verifyActiveOrderManifestMatchesLocal=verifyActiveOrderManifestMatchesLocal;
window.syncActiveOrderManifestAfterStructuralChange=syncActiveOrderManifestAfterStructuralChange;




async function repairMissingActiveOrderManifestFromLocal(){
    /* Phase 2C.10.4.0: intentionally disabled. Local browser state is NEVER
       allowed to recreate a missing server manifest. Supabase is authority. */
    return false;
}

window.repairMissingActiveOrderManifestFromLocal=
    repairMissingActiveOrderManifestFromLocal;


async function bootstrapActiveOrdersOnEmptyDevice(){
    if(AppState.workspace?.orderFiles?.length && AppState.workspace?.orderData?.length)return true;
    return restoreCloudWorkspaceOnLogin();
}

window.bootstrapActiveOrdersOnEmptyDevice=
    bootstrapActiveOrdersOnEmptyDevice;

function isAuthoritativeEmptyActiveOrderManifest(previousReadSerial=0){
    return !!(
        PharmFlowCloudWorkspace.activeManifestReadSerial>previousReadSerial &&
        PharmFlowCloudWorkspace.lastManifestPullAt &&
        !PharmFlowCloudWorkspace.lastManifestPullError &&
        PharmFlowCloudWorkspace.activeManifestPresent!==true &&
        !(Array.isArray(AppState?.workspace?.orderData) && AppState.workspace.orderData.length) &&
        !(Array.isArray(AppState?.workspace?.orderFiles) && AppState.workspace.orderFiles.length)
    );
}


async function forceCloudWorkspaceSnapshot(reason="manual"){
    const pharmacyId=cloudWorkspacePharmacyId();

    if(
        !navigator.onLine ||
        !pharmacyId ||
        typeof authRpc!=="function"
    ){
        setCloudWorkspaceStatus("offline","Pending sync");
        return false;
    }

    try{
        ensureCloudAccountContextIsolation();

        if(PharmFlowCloudWorkspace.hydratedPharmacyId!==pharmacyId){
            await restoreCloudWorkspaceOnLogin();
        }

        cancelPendingCloudWorkspaceSave();

        if(options.includeUnassigned!==true && (
            !Array.isArray(AppState?.workspace?.orderData) ||
            !AppState.workspace.orderData.length
        )){
            return false;
        }

        setCloudWorkspaceStatus("syncing");

        if(PharmFlowCloudWorkspace.generation===null){
            PharmFlowCloudWorkspace.generation=
                await getCloudWorkspaceGeneration();
        }

        await authRpc("save_pharmflow_cloud_workspace_guarded",{
            p_pharmacy_id:pharmacyId,
            p_workspace:serializeCurrentWorkspace(),
            p_device_id:cloudWorkspaceDeviceId(),
            p_expected_generation:Number(
                PharmFlowCloudWorkspace.generation||0
            )
        });

        PharmFlowCloudWorkspace.lastAppliedWorkspaceSignature=
            stableCloudWorkspaceSignature(
                serializeCurrentWorkspace(),
                {}
            );
        markCurrentStructureCloudSynced();

        setCloudWorkspaceStatus("synced",reason);
        return true;
    }catch(error){
        const message=String(error?.message||"");

        if(message.includes("WORKSPACE_RESET_CONFLICT")){
            await reconcileWorkspaceGeneration();
            return false;
        }

        setCloudWorkspaceStatus("offline",message||"Pending sync");
        return false;
    }
}

window.forceCloudWorkspaceSnapshot=forceCloudWorkspaceSnapshot;


/*
   2C.11.4.12 — STRUCTURAL WORKSPACE PERSISTENCE

   Active Order Manifest is the structural authority, while the legacy full
   Cloud Workspace remains a compatibility/session snapshot. Structural
   operations such as Finalize, Remove Active Order and Reset may legitimately
   leave an EMPTY workspace. The ordinary autosave intentionally refuses to
   save an empty workspace, so using it after a structural deletion leaves a
   stale server snapshot that can hydrate the deleted Order back into the UI.

   This is the one canonical structural-save path. It ALWAYS persists the
   complete current workspace, including EMPTY, and cancels any pending normal
   autosave before writing. Finalize keeps a compatibility wrapper below so
   previously verified callers are not changed.
*/
async function syncCloudWorkspaceAfterStructuralChange(reason="Workspace structure synchronized"){
    const pharmacyId=cloudWorkspacePharmacyId();

    if(
        !navigator.onLine ||
        !pharmacyId ||
        typeof authRpc!=="function"
    ){
        setCloudWorkspaceStatus("offline","Finalize workspace sync unavailable");
        return false;
    }

    try{
        ensureCloudAccountContextIsolation();

        cancelPendingCloudWorkspaceSave();

        if(PharmFlowCloudWorkspace.generation===null){
            PharmFlowCloudWorkspace.generation=
                await getCloudWorkspaceGeneration();
        }

        setCloudWorkspaceStatus("syncing","Finalizing workspace");

        const snapshot=serializeCurrentWorkspace();

        const saved=await authRpc(
            "save_pharmflow_cloud_workspace_guarded",
            {
                p_pharmacy_id:pharmacyId,
                p_workspace:snapshot,
                p_device_id:cloudWorkspaceDeviceId(),
                p_expected_generation:Number(
                    PharmFlowCloudWorkspace.generation||0
                )
            }
        );

        if(saved!==true){
            throw new Error("Server did not confirm finalized workspace snapshot");
        }

        PharmFlowCloudWorkspace.lastAppliedWorkspaceSignature=
            stableCloudWorkspaceSignature(snapshot,{});
        markCurrentStructureCloudSynced();

        PharmFlowCloudWorkspace.lastCloudUpdate=nowISO();

        setCloudWorkspaceStatus("synced",reason);
        return true;
    }
    catch(error){
        const message=String(error?.message||"");

        if(message.includes("WORKSPACE_RESET_CONFLICT")){
            await reconcileWorkspaceGeneration();
        }

        setCloudWorkspaceStatus(
            "offline",
            message || "Finalize workspace sync failed"
        );

        return false;
    }
}

window.syncCloudWorkspaceAfterStructuralChange=syncCloudWorkspaceAfterStructuralChange;

/* Canonical structural persistence for Active Receiving.
   Order structure is persisted to the Active Order Manifest FIRST, then the
   compatibility Cloud Workspace snapshot. A caller may show success only when
   BOTH authorities confirm the same state. */
async function syncReceivingStructureAfterChange(reason="Receiving structure synchronized"){
    const manifestSaved=await syncActiveOrderManifestAfterStructuralChange();
    if(manifestSaved!==true){
        setCloudWorkspaceStatus("offline","Active Order structure not confirmed");
        return false;
    }

    const workspaceSaved=await syncCloudWorkspaceAfterStructuralChange(reason);
    if(workspaceSaved!==true) return false;

    const verified=await verifyActiveOrderManifestMatchesLocal();
    if(verified!==true){
        setCloudWorkspaceStatus("offline","Active Order structure verification failed");
        return false;
    }
    return true;
}
window.syncReceivingStructureAfterChange=syncReceivingStructureAfterChange;

async function syncCloudWorkspaceAfterFinalize(reason="Finalize synchronized"){
    return syncCloudWorkspaceAfterStructuralChange(reason);
}
window.syncCloudWorkspaceAfterFinalize=syncCloudWorkspaceAfterFinalize;


function currentCloudWorkspaceSignature(){
    return stableCloudWorkspaceSignature(serializeCurrentWorkspace(),{});
}

function currentStructuralCloudSignature(){
    try{
        return JSON.stringify(serializeActiveOrderManifest());
    }catch(_){
        return "";
    }
}

function markCurrentStructureCloudSynced(){
    PharmFlowCloudWorkspace.lastStructuralCloudSignature=
        currentStructuralCloudSignature();
}

async function saveCloudWorkspaceSnapshot(){
    const pharmacyId=cloudWorkspacePharmacyId();
    if(!navigator.onLine || typeof authRpc!=="function" || !pharmacyId) return;
    if(PharmFlowCloudWorkspace.hydratedPharmacyId!==pharmacyId) return;
    /* Explicit clear has its own RPC. A fresh empty PC must never erase the cloud. */
    if(!Array.isArray(AppState?.workspace?.orderData) || !AppState.workspace.orderData.length) return;

    const signature=currentCloudWorkspaceSignature();
    if(signature===PharmFlowCloudWorkspace.lastSavedWorkspaceSignature) return;

    try{
        setCloudWorkspaceStatus("syncing");
        if(PharmFlowCloudWorkspace.generation===null){
            PharmFlowCloudWorkspace.generation=await getCloudWorkspaceGeneration();
        }

        await authRpc("save_pharmflow_cloud_workspace_guarded",{
            p_pharmacy_id:pharmacyId,
            p_workspace:serializeCurrentWorkspace(),
            p_device_id:cloudWorkspaceDeviceId(),
            p_expected_generation:Number(PharmFlowCloudWorkspace.generation||0)
        });

        PharmFlowCloudWorkspace.lastSavedWorkspaceSignature=signature;
        PharmFlowCloudWorkspace.lastAppliedWorkspaceSignature=signature;
        setCloudWorkspaceStatus("synced");
    }catch(error){
        const message=String(error?.message||"");

        if(message.includes("WORKSPACE_RESET_CONFLICT")){
            cancelPendingCloudWorkspaceSave();
            await reconcileWorkspaceGeneration();
            return;
        }

        setCloudWorkspaceStatus("offline",message);
    }
}


function getActiveReceivingOrderSetForCloud(){
    const values=
        typeof getActiveReceivingOrderNumbers==="function"
            ? getActiveReceivingOrderNumbers()
            : [];

    return new Set(
        values
            .map(normalizeOrderNumber)
            .filter(Boolean)
    );
}

function rebuildReceivingQuantitiesFromLedger(){
    const items=Array.isArray(AppState?.workspace?.orderData)
        ? AppState.workspace.orderData
        : [];

    if(!items.length){
        return;
    }

    const totals=new Map();
    const activeOrders=getActiveReceivingOrderSetForCloud();

    (AppState.workspace.receivingHistory||[]).forEach(tx=>{
        const code=normalizeItemCode(tx?.itemCode||"");
        if(!code || tx?.unassigned===true){
            return;
        }

        const txOrder=normalizeOrderNumber(
            tx?.selectedOrderNumber ||
            tx?.orderId ||
            tx?.orderNumber ||
            ""
        );

        /*
           Current receiving rows are pharmacy/order scoped.
           Legacy rows without an order are retained for compatibility.
        */
        if(
            txOrder &&
            activeOrders.size &&
            !activeOrders.has(txOrder)
        ){
            return;
        }

        // A receipt of an earlier cycle of a re-uploaded order never counts.
        if(typeof receivingTxInCurrentOrderCycle==="function" && !receivingTxInCurrentOrderCycle(tx)){
            return;
        }

        totals.set(
            code,
            (totals.get(code)||0)+toNumber(tx?.quantity,0)
        );
    });

    items.forEach(item=>{
        const code=normalizeItemCode(item?.itemCode||"");
        item.receivedQty=Math.max(
            0,
            toNumber(totals.get(code),0)
        );

        if(typeof updateItemCalculatedFields==="function"){
            updateItemCalculatedFields(item);
        }
    });
}

/* The Active Order Manifest is the only authority for uploaded order
   structure. The legacy Cloud Workspace remains a compatibility source for
   non-structural state, but it must never replace orderFiles/orderData after
   the Manifest has loaded. The receiving ledger remains authoritative for
   quantities once its initial bootstrap completes. */
function restoreCompatibilityWorkspaceState(cloudState){
    const preserveManifestStructure=
        PharmFlowCloudWorkspace.activeManifestPresent===true;

    const manifestStructure=preserveManifestStructure
        ? {
            orderId:AppState?.workspace?.orderId||null,
            orderName:AppState?.workspace?.orderName||"",
            createdAt:AppState?.workspace?.createdAt||null,
            startedAt:AppState?.workspace?.startedAt||null,
            active:!!AppState?.workspace?.active,
            selectedOrderNumber:
                AppState?.workspace?.selectedOrderNumber||"",
            selectedOrderNumbers:deepClone(
                AppState?.workspace?.selectedOrderNumbers||[]
            ),
            handheldOrderNumbers:deepClone(
                AppState?.workspace?.handheldOrderNumbers||[]
            ),
            handheldScopeConfigured:
                AppState?.workspace?.handheldScopeConfigured===true,
            orderFiles:deepClone(AppState?.workspace?.orderFiles||[]),
            mappingFiles:deepClone(AppState?.workspace?.mappingFiles||[]),
            orderData:deepClone(AppState?.workspace?.orderData||[]),
            mappingData:deepClone(AppState?.workspace?.mappingData||[])
        }
        : null;

    const preserveLedger=
        PharmFlowCloudWorkspace.receivingBootstrapComplete===true;
    const authoritativeHistory=preserveLedger
        ? deepClone(AppState?.workspace?.receivingHistory||[])
        : null;

    const restored=restoreWorkspaceState(cloudState);
    if(!restored){
        return restored;
    }

    if(manifestStructure){
        Object.assign(AppState.workspace,manifestStructure);
    }

    if(preserveLedger){
        AppState.workspace.receivingHistory=authoritativeHistory;
    }

    rebuildStateIndexes();

    if(preserveLedger){
        rebuildReceivingQuantitiesFromLedger();
    }

    recalculateStatistics();
    return true;
}

function normalizeCloudReceivingTransaction(tx){
    const payload=
        tx?.payload && typeof tx.payload==="object"
            ? tx.payload
            : {};

    const orderNumber=normalizeOrderNumber(
        tx?.order_number ||
        tx?.orderId ||
        payload?.selectedOrderNumber ||
        payload?.orderId ||
        ""
    );

    return {
        transactionId:toSafeString(
            tx?.transaction_id ||
            tx?.transactionId ||
            payload?.transactionId ||
            ""
        ),
        orderId:orderNumber,
        selectedOrderNumber:orderNumber,
        dateTime:
            tx?.occurred_at ||
            tx?.dateTime ||
            payload?.dateTime ||
            nowISO(),
        itemCode:normalizeItemCode(
            tx?.item_code ||
            tx?.itemCode ||
            payload?.itemCode ||
            ""
        ),
        itemName:toSafeString(
            tx?.item_name ||
            tx?.itemName ||
            payload?.itemName ||
            ""
        ),
        gtin:toSafeString(
            tx?.gtin ||
            payload?.gtin ||
            ""
        ),
        quantity:toNumber(
            tx?.quantity ?? payload?.quantity,
            0
        ),
        lot:toSafeString(payload?.lot||""),
        expiry:toSafeString(payload?.expiry||""),
        serial:toSafeString(payload?.serial||""),
        source:toSafeString(
            tx?.source ||
            payload?.source ||
            "CLOUD"
        ),
        deviceId:toSafeString(
            tx?.device_id ||
            payload?.deviceId ||
            "REMOTE"
        ),
        deviceType:toSafeString(
            payload?.deviceType ||
            payload?.device_type ||
            ""
        ).toUpperCase(),
        correctionReason:toSafeString(payload?.correctionReason||""),
        correctsTransactionId:toSafeString(payload?.correctsTransactionId||""),
        manual:payload?.manual===true,
        unassigned:payload?.unassigned===true,
        orderCycleId:toSafeString(tx?.order_cycle_id||tx?.orderCycleId||""),
        syncCreatedAt:toSafeString(tx?.sync_created_at||tx?.syncCreatedAt||""),
        cloudSynced:true
    };
}


function mergeCloudReceivingLedger(rows,options={}){
    let changed=false;

    for(const raw of (Array.isArray(rows)?rows:[]).slice().reverse()){
        const tx=normalizeCloudReceivingTransaction(raw);

        if(
            !tx.transactionId ||
            !tx.itemCode
        ){
            continue;
        }

        const existing=(AppState.workspace.receivingHistory||[])
            .find(row=>row.transactionId===tx.transactionId);

        if(existing){
            if(existing.cloudSynced!==true){
                existing.cloudSynced=true;
                changed=true;
            }
            if(tx.orderCycleId && existing.orderCycleId!==tx.orderCycleId){existing.orderCycleId=tx.orderCycleId;changed=true;}
            if(tx.syncCreatedAt && !existing.syncCreatedAt){existing.syncCreatedAt=tx.syncCreatedAt;}
            continue;
        }

        /*
           Do not require the old full Cloud Workspace to be hydrated.
           The Active Order Manifest is sufficient as long as the item exists.
        */
        const item=getItemByCode(tx.itemCode);
        const txOrder=normalizeOrderNumber(tx.selectedOrderNumber||tx.orderId||"");
        const activeOrders=getActiveReceivingOrderSetForCloud();

        /* Explicit Unassigned records from the authenticated pharmacy ledger
           remain available for allocation without creating manifest items. */
        const explicitUnassigned=tx.unassigned===true && !txOrder;
        if(!item && !explicitUnassigned && (!txOrder || !activeOrders.has(txOrder))){
            continue;
        }

        const added=addReceivingTransaction(tx);

        if(added){
            changed=true;
        }
    }

    /*
       Rebuild quantities from the transaction ledger instead of applying
       remote deltas incrementally. Every PC therefore converges to the
       same receiving state after refresh/sign-in. A multi-page Delta V4
       pass defers this to one rebuild after its last page.
    */
    if(options?.deferRebuild!==true){
        rebuildReceivingQuantitiesFromLedger();
    }

    return changed;
}


function applyCloudTransaction(tx){
    return mergeCloudReceivingLedger([tx]);
}

async function repairSharedReceivingLedgerFromLocal(){
    if(
        PharmFlowCloudWorkspace.applyingRemote ||
        PharmFlowCloudWorkspace.contextSwitching ||
        !Array.isArray(AppState?.workspace?.receivingHistory) ||
        !AppState.workspace.receivingHistory.length
    ){
        return true;
    }

    for(const tx of AppState.workspace.receivingHistory){
        if(!tx?.transactionId || tx.cloudSynced===true) continue;
        queueCloudWorkspaceTransaction(deepClone(tx));
    }

    return await flushCloudWorkspaceQueue();
}

/* Delta V4: the server returns only the current workspace (rows of orders in
   the Active Order Manifest plus every orderless/Unassigned row). V3 stays as
   the fallback when V4 is not deployed or cannot prove a safe resume point. */
const RECEIVING_DELTA_V4_RPC="list_pharmflow_workspace_transactions_delta_v4";
const RECEIVING_DELTA_V4_PAGE_LIMIT=1000;
const RECEIVING_DELTA_V4_MAX_PASSES=3;

/* Order Cycle Identity (approved rule). A receipt of an active order counts
   only for that order's current cycle.
   V4 (fail closed): the current cycle must be verified on this device, i.e.
   read from the server for the very order files this device shows (a
   re-uploaded order has a new file id, so its old cycle is never trusted).
   A confirmed receipt counts only with positive evidence: its server cycle
   id, its server save time inside the cycle, or the verified cycle this
   device recorded when it scanned it. A local receipt not yet confirmed
   counts unless it belongs to another cycle or is held for review.
   V3 fallback (pre-migration server): unchanged legacy rule. */
const ORDER_CYCLE_MAP_STORAGE_PREFIX="pharmflow.orderCycles.v1.";

function receivingOrderCycleV4Mode(){
    return PharmFlowCloudWorkspace.receivingDeltaV4Unavailable!==true;
}

function receivingLocalOrderFileSignature(order){
    return (Array.isArray(AppState?.workspace?.orderFiles)?AppState.workspace.orderFiles:[])
        .filter(file=>normalizeOrderNumber(file?.documentId||file?.orderNumber||"")===order)
        .map(file=>toSafeString(file?.id||""))
        .filter(Boolean)
        .sort()
        .join("|");
}

/* The verified map is cached per pharmacy so an offline reload keeps showing
   confirmed receipts of unchanged orders; every V4 pass replaces it. */
function receivingOrderCycleMap(){
    const cloud=PharmFlowCloudWorkspace;
    const pharmacyId=cloudWorkspacePharmacyId();
    if(pharmacyId && cloud.orderCyclesPharmacyId!==pharmacyId){
        cloud.orderCyclesPharmacyId=pharmacyId;
        if(!Object.keys(cloud.orderCycles||{}).length){
            let stored={};
            try{ stored=JSON.parse(localStorage.getItem(ORDER_CYCLE_MAP_STORAGE_PREFIX+pharmacyId)||"{}")||{}; }
            catch(_){ stored={}; }
            cloud.orderCycles=stored && typeof stored==="object" && !Array.isArray(stored) ? stored : {};
        }
    }
    return cloud.orderCycles||{};
}

function persistReceivingOrderCycleMap(){
    const pharmacyId=PharmFlowCloudWorkspace.orderCyclesPharmacyId||cloudWorkspacePharmacyId();
    if(!pharmacyId) return;
    try{ localStorage.setItem(ORDER_CYCLE_MAP_STORAGE_PREFIX+pharmacyId,JSON.stringify(PharmFlowCloudWorkspace.orderCycles||{})); }
    catch(_){}
}

function verifiedCurrentOrderCycle(order){
    const entry=receivingOrderCycleMap()[order];
    if(!entry?.cycleId || !entry.files) return null;
    return entry.files===receivingLocalOrderFileSignature(order) ? entry : null;
}

/* True when the last applied V4 cycle map was read for exactly the active
   orders and files this device shows now. */
function receivingOrderCyclesCoverLocalManifest(){
    const cloud=PharmFlowCloudWorkspace;
    return !!cloud.orderCyclesLocalSignature &&
        cloud.orderCyclesLocalSignature===receivingLocalManifestSignature();
}

function receivingLocalManifestSignature(){
    return JSON.stringify([...getActiveReceivingOrderSetForCloud()].sort()
        .map(order=>[order,receivingLocalOrderFileSignature(order)]));
}

function receivingTxInCurrentOrderCycle(tx){
    const order=normalizeOrderNumber(tx?.selectedOrderNumber||tx?.orderId||tx?.orderNumber||"");
    if(!order) return true;
    if(!receivingOrderCycleV4Mode()){
        const cycle=PharmFlowCloudWorkspace.orderCycles?.[order];
        if(!cycle?.cycleId) return true;
        if(tx?.orderCycleId) return tx.orderCycleId===cycle.cycleId;
        if(tx?.syncCreatedAt && cycle.startedAt){
            const stored=Date.parse(tx.syncCreatedAt),started=Date.parse(cycle.startedAt);
            if(Number.isFinite(stored) && Number.isFinite(started)) return stored>=started;
        }
        return true;
    }
    if(tx?.cycleHold===true) return false;
    const cycle=verifiedCurrentOrderCycle(order);
    if(tx?.cloudSynced!==true){
        if(!tx?.scanCycleId) return true;
        return !!cycle && tx.scanCycleId===cycle.cycleId;
    }
    if(!cycle) return false;
    if(tx?.orderCycleId) return tx.orderCycleId===cycle.cycleId;
    if(tx?.syncCreatedAt && cycle.startedAt){
        const stored=Date.parse(tx.syncCreatedAt),started=Date.parse(cycle.startedAt);
        if(Number.isFinite(stored) && Number.isFinite(started)) return stored>=started;
    }
    if(tx?.scanCycleId) return tx.scanCycleId===cycle.cycleId;
    return false;
}

function receivingOrderCyclesFromPage(page){
    const cycles={};
    const source=page?.order_cycles && typeof page.order_cycles==="object" ? page.order_cycles : {};
    for(const [key,value] of Object.entries(source)){
        const order=normalizeOrderNumber(key);
        if(order && value?.cycle_id) cycles[order]={cycleId:String(value.cycle_id),startedAt:value.started_at||null};
    }
    return cycles;
}

/* Called on the first page of every V4 pass. A cycle is verified for the
   local order files only when the page was read for the same manifest
   revision and the same active orders this device shows; otherwise an
   unchanged cycle keeps its earlier verification and a new cycle stays
   unverified until the next consistent pass.
   Confirmed local receipts of an order whose cycle is new to this PC and that
   do not carry that cycle are dropped from the local workspace copy (the
   server ledger keeps them, untouched); the pass restores every receipt that
   belongs to the current cycle. Returns true when counts must be rebuilt. */
function applyReceivingOrderCycles(cycles,page=null){
    const cloud=PharmFlowCloudWorkspace;
    const previous=receivingOrderCycleMap();
    const consistent=!!page && receivingDeltaV4MatchesLocalOrders(page) &&
        Number(page?.manifest_revision||0)===Number(cloud.activeManifestRevision||0);
    let verificationChanged=false;
    for(const [order,entry] of Object.entries(cycles)){
        const before=previous[order];
        if(consistent) entry.files=receivingLocalOrderFileSignature(order)||null;
        else if(before?.cycleId===entry.cycleId && before?.files) entry.files=before.files;
        else entry.files=null;
        if((before?.cycleId||null)!==entry.cycleId || (before?.files||null)!==entry.files) verificationChanged=true;
    }
    if(Object.keys(previous).some(order=>!cycles[order])) verificationChanged=true;
    cloud.orderCycles=cycles;
    cloud.orderCyclesLocalSignature=consistent ? receivingLocalManifestSignature() : null;
    persistReceivingOrderCycleMap();
    if(verificationChanged && typeof setTimeout==="function"){
        // Receipts waiting for a verified cycle can continue now.
        setTimeout(()=>{
            if(readCloudQueue().length) flushCloudWorkspaceQueue();
            window.PharmFlowReceivingScanQueue?.resume?.();
        },0);
    }
    const changed=new Set(Object.keys(cycles).filter(order=>previous[order]?.cycleId!==cycles[order].cycleId));
    if(!changed.size || !Array.isArray(AppState?.workspace?.receivingHistory)) return verificationChanged;
    const before=AppState.workspace.receivingHistory.length;
    AppState.workspace.receivingHistory=AppState.workspace.receivingHistory.filter(tx=>{
        const order=normalizeOrderNumber(tx?.selectedOrderNumber||tx?.orderId||tx?.orderNumber||"");
        if(!order || !changed.has(order)) return true;
        if(tx?.orderCycleId) return tx.orderCycleId===cycles[order].cycleId;
        return tx?.cloudSynced!==true;
    });
    const dropped=AppState.workspace.receivingHistory.length!==before;
    if(dropped && typeof rebuildStateIndexes==="function") rebuildStateIndexes();
    return dropped || verificationChanged;
}

/* X / Close Order: the order left the Active Order Manifest on the server.
   Its confirmed receipts are removed from this browser's workspace copy only
   (the server ledger keeps every row). Its receipts not yet confirmed are
   kept with their original order and held for review, so a later upload of
   the same order number can never take them over. */
function releaseClosedOrderLocalReceipts(orderNumber){
    const order=normalizeOrderNumber(orderNumber||"");
    const result={removed:0,held:0};
    if(!order || !Array.isArray(AppState?.workspace?.receivingHistory)) return result;
    const orderOf=tx=>normalizeOrderNumber(tx?.selectedOrderNumber||tx?.orderId||tx?.orderNumber||"");
    const hold=new Set();
    AppState.workspace.receivingHistory=AppState.workspace.receivingHistory.filter(tx=>{
        if(tx?.unassigned===true || orderOf(tx)!==order) return true;
        if(tx?.cloudSynced===true){ result.removed++; return false; }
        if(tx?.transactionId) hold.add(tx.transactionId);
        return true;
    });
    for(const row of readCloudQueue()){
        if(row?.unassigned!==true && orderOf(row)===order && row?.transactionId) hold.add(row.transactionId);
    }
    result.held=hold.size;
    holdQueuedReceivingTransactions(hold,"ORDER_CLOSED");
    const cycles=receivingOrderCycleMap();
    if(cycles[order]){ delete cycles[order]; persistReceivingOrderCycleMap(); }
    PharmFlowCloudWorkspace.orderCyclesLocalSignature=null;
    if(result.removed && typeof rebuildStateIndexes==="function") rebuildStateIndexes();
    rebuildReceivingQuantitiesFromLedger();
    saveWorkspaceSnapshot?.();
    return result;
}

/* Read the authoritative V4 cycle state now (after upload and Close Order),
   instead of waiting for the next poll. */
async function refreshReceivingOrderCyclesNow(){
    try{
        if(PharmFlowCloudWorkspace.receivingSyncBusy){
            await PharmFlowCloudWorkspace.receivingSyncPromise?.catch?.(()=>false);
        }
        const synced=await pullCloudWorkspaceTransactions({force:true});
        rebuildReceivingQuantitiesFromLedger();
        return synced;
    }catch(error){
        Logger.warn("Order cycle refresh failed; the next sync retries",error);
        return false;
    }
}

function receivingScanCycleContext(){
    if(!receivingOrderCycleV4Mode()) return null;
    if(!receivingOrderCyclesCoverLocalManifest()) return null;
    const orders={};
    for(const order of getActiveReceivingOrderSetForCloud()){
        const cycle=verifiedCurrentOrderCycle(order);
        if(!cycle) return null;
        orders[order]=cycle.cycleId;
    }
    return {orders};
}
/* A durable Handheld scan accepted under one cycle state must not be applied
   to a different cycle: HOLD when an order it would receive into has a new
   cycle (or was not active when it was accepted), DEFER while unverified. */
function receivingScanCycleConflict(context,plan){
    if(!context?.orders || !receivingOrderCycleV4Mode()) return null;
    for(const entry of (Array.isArray(plan)?plan:[])){
        const order=normalizeOrderNumber(entry?.orderNumber||"");
        if(!order) continue;
        const accepted=context.orders[order];
        if(!accepted) return "HOLD";
        const cycle=verifiedCurrentOrderCycle(order);
        if(!cycle) return "DEFER";
        if(cycle.cycleId!==accepted) return "HOLD";
    }
    return null;
}
if(typeof window!=="undefined"){
    window.releaseClosedOrderLocalReceipts=releaseClosedOrderLocalReceipts;
    window.refreshReceivingOrderCyclesNow=refreshReceivingOrderCyclesNow;
    window.receivingScanCycleContext=receivingScanCycleContext;
    window.receivingScanCycleConflict=receivingScanCycleConflict;
}

function isReceivingDeltaV4Unavailable(error){
    const message=[error?.code,error?.message,error?.details,error?.hint]
        .filter(Boolean).join(" ");
    return /PGRST202|list_pharmflow_workspace_transactions_delta_v4.*(does not exist|schema cache)|Receiving sync horizon unavailable/i.test(message);
}

function receivingDeltaV4ScopeKey(page){
    const orders=(Array.isArray(page?.active_orders)?page.active_orders:[])
        .map(value=>normalizeOrderNumber(value)).filter(Boolean).sort();
    // The open cycle of each order is part of the scope: a re-uploaded order
    // number restarts the pass, like a newly activated order.
    const cycles=receivingOrderCyclesFromPage(page);
    return JSON.stringify([
        page?.workspace_generation??null,
        page?.manifest_generation??null,
        orders,
        orders.map(order=>cycles[order]?.cycleId||null)
    ]);
}

function receivingDeltaV4MatchesLocalOrders(page){
    const server=new Set((Array.isArray(page?.active_orders)?page.active_orders:[])
        .map(value=>normalizeOrderNumber(value)).filter(Boolean));
    const local=getActiveReceivingOrderSetForCloud();
    if(server.size!==local.size) return false;
    for(const order of server){
        if(!local.has(order)) return false;
    }
    return true;
}

function receivingDeltaV4CanResume(){
    const cloud=PharmFlowCloudWorkspace;
    return cloud.receivingCursorMode==="v4" &&
        cloud.receivingBootstrapComplete===true &&
        !!cloud.receivingCursorKey &&
        !!cloud.receivingCursorCreatedAt;
}

function receivingDeltaV4FirstPageParams(pharmacyId){
    const resume=receivingDeltaV4CanResume();
    return {
        p_pharmacy_id:pharmacyId,
        p_after_created_at:resume?PharmFlowCloudWorkspace.receivingCursorCreatedAt:null,
        p_after_transaction_id:resume?PharmFlowCloudWorkspace.receivingCursorTransactionId:null,
        p_limit:RECEIVING_DELTA_V4_PAGE_LIMIT,
        p_pass_horizon:null
    };
}

/* Startup sends the first V4 page together with the manifest and generation
   reads (one network wave instead of three). The page is only used when it
   was requested for the same scope and cursor, and only after the manifest is
   applied; a page whose manifest revision or workspace generation differs
   from what was applied is discarded and read again. */
function startReceivingDeltaV4Prefetch(pharmacyId,scope){
    if(PharmFlowCloudWorkspace.receivingDeltaV4Unavailable===true ||
       !pharmacyId || typeof authRpc!=="function"){
        PharmFlowCloudWorkspace.receivingDeltaV4Prefetch=null;
        return null;
    }
    const params=receivingDeltaV4FirstPageParams(pharmacyId);
    const promise=Promise.resolve().then(()=>authRpc(RECEIVING_DELTA_V4_RPC,params));
    promise.catch(()=>{});
    const prefetch={scope,key:JSON.stringify(params),promise,at:Date.now()};
    PharmFlowCloudWorkspace.receivingDeltaV4Prefetch=prefetch;
    return prefetch;
}

function takeReceivingDeltaV4Prefetch(params,readScope){
    const prefetch=PharmFlowCloudWorkspace.receivingDeltaV4Prefetch;
    PharmFlowCloudWorkspace.receivingDeltaV4Prefetch=null;
    if(!prefetch || prefetch.scope!==readScope || prefetch.key!==JSON.stringify(params) ||
       Date.now()-Number(prefetch.at||0)>15000) return null;
    return prefetch.promise;
}

function receivingDeltaV4PageMatchesAppliedAuthority(page){
    const cloud=PharmFlowCloudWorkspace;
    if(Number(page?.manifest_revision||0)!==Number(cloud.activeManifestRevision||0)) return false;
    if(cloud.generation!==null && cloud.generation!==undefined &&
       page?.workspace_generation!==null && page?.workspace_generation!==undefined &&
       Number(page.workspace_generation)!==Number(cloud.generation)) return false;
    return true;
}

async function pullReceivingLedgerDeltaV4(pharmacyId,readScope){
    const cloud=PharmFlowCloudWorkspace;
    const scopeChanged=()=>pharmacyId!==cloudWorkspacePharmacyId() ||
        (typeof activeOrderAuthorityScope==="function" && readScope!==activeOrderAuthorityScope());
    let changedAny=false;
    let merged=false;

    for(let pass=0;pass<RECEIVING_DELTA_V4_MAX_PASSES;pass++){
        const resume=receivingDeltaV4CanResume();
        let afterCreatedAt=resume?cloud.receivingCursorCreatedAt:null;
        let afterTransactionId=resume?cloud.receivingCursorTransactionId:null;
        let passHorizon=null;
        let passKey=null;
        let finalPage=null;
        let restart=false;

        while(true){
            const params={
                p_pharmacy_id:pharmacyId,
                p_after_created_at:afterCreatedAt,
                p_after_transaction_id:afterTransactionId,
                p_limit:RECEIVING_DELTA_V4_PAGE_LIMIT,
                p_pass_horizon:passHorizon
            };
            let result=null;
            const prefetched=passKey===null?takeReceivingDeltaV4Prefetch(params,readScope):null;
            if(prefetched){
                try{
                    result=await prefetched;
                    const early=Array.isArray(result)?result[0]:result;
                    if(!receivingDeltaV4PageMatchesAppliedAuthority(early)) result=null;
                }catch(_){
                    result=null;
                }
                if(scopeChanged()) return {aborted:true};
            }
            if(result===null){
                result=await authRpc(RECEIVING_DELTA_V4_RPC,params);
            }
            if(scopeChanged()) return {aborted:true};

            const page=Array.isArray(result)?result[0]:result;
            if(!page || typeof page!=="object" || !Array.isArray(page.rows)){
                throw new Error("Receiving ledger response invalid");
            }

            const key=receivingDeltaV4ScopeKey(page);
            if(passKey===null){
                passKey=key;
                // Every later page of this pass is bounded by the first
                // page's horizon, so the final safe_cursor covers the pass.
                passHorizon=page.pass_horizon||null;
                if(resume && key!==cloud.receivingCursorKey){
                    restart=true;
                    break;
                }
                if(applyReceivingOrderCycles(receivingOrderCyclesFromPage(page),page)){
                    changedAny=true;
                    merged=true;
                }
            }
            else if(key!==passKey){
                restart=true;
                break;
            }

            if(page.rows.length){
                cloud.applyingRemote=true;
                if(mergeCloudReceivingLedger(page.rows,{deferRebuild:true})){
                    changedAny=true;
                }
                merged=true;
            }

            finalPage=page;
            if(page.has_more!==true || !page.rows.length) break;
            afterCreatedAt=page.next_cursor?.created_at??null;
            afterTransactionId=page.next_cursor?.transaction_id??null;
            if(!afterCreatedAt) throw new Error("Receiving ledger cursor missing");
        }

        if(restart){
            // The active-order scope changed: read the new scope from the start.
            cloud.receivingCursorKey=null;
            cloud.receivingBootstrapComplete=false;
            continue;
        }

        const safe=finalPage?.safe_cursor||{};
        cloud.receivingCursorMode="v4";
        cloud.receivingCursorCreatedAt=safe.created_at??null;
        cloud.receivingCursorTransactionId=safe.transaction_id??"";
        cloud.receivingBootstrapComplete=!!safe.created_at;
        // Rows the local manifest could not place yet are re-read once the
        // local manifest catches up with the server's active orders.
        cloud.receivingCursorKey=receivingDeltaV4MatchesLocalOrders(finalPage)?passKey:null;
        if(merged) rebuildReceivingQuantitiesFromLedger();
        return {changedAny,snapshotComplete:true};
    }

    if(merged) rebuildReceivingQuantitiesFromLedger();
    return {changedAny,snapshotComplete:false};
}

async function pullCloudWorkspaceTransactions(options={}){
    const pharmacyId=cloudWorkspacePharmacyId();
    const readScope=typeof activeOrderAuthorityScope==="function"?activeOrderAuthorityScope():pharmacyId;
    const now=Date.now();

    /* A second startup/resume caller must join the authoritative read already
       in flight. The previous throttle check ran first and returned success
       merely because that request had started, even though it had not yielded
       a complete ledger snapshot yet. */
    if(PharmFlowCloudWorkspace.receivingSyncBusy){
        return PharmFlowCloudWorkspace.receivingSyncPromise
            ? await PharmFlowCloudWorkspace.receivingSyncPromise
            : false;
    }

    if(
        options?.force!==true &&
        PharmFlowCloudWorkspace.lastTransactionReadAt>0 &&
        now-PharmFlowCloudWorkspace.lastTransactionReadAt<2500
    ){
        return PharmFlowCloudWorkspace.lastTransactionReadSucceeded===true;
    }

    if(
        !navigator.onLine ||
        !pharmacyId ||
        typeof authRpc!=="function" ||
        PharmFlowCloudWorkspace.contextSwitching
    ){
        return false;
    }

    const readOwner={};
    PharmFlowCloudWorkspace.receivingSyncOwner=readOwner;
    PharmFlowCloudWorkspace.receivingSyncBusy=true;
    PharmFlowCloudWorkspace.lastTransactionReadAt=now;
    PharmFlowCloudWorkspace.lastTransactionReadSucceeded=false;

    const syncPromise=(async()=>{
      try{
        if(
            !Array.isArray(AppState?.workspace?.orderData) ||
            !AppState.workspace.orderData.length
        ){
            // A successful empty manifest is already authoritative. The
            // unchanged metadata poll discovers new orders; a failed metadata
            // poll invalidates this answer so full-read recovery remains live.
            if(typeof pullActiveOrderManifest==="function" &&
               (PharmFlowCloudWorkspace.manifestAuthorityScope!==readScope || PharmFlowCloudWorkspace.lastManifestResponseEmpty!==true)){
                await pullActiveOrderManifest();
            }
        }

        if(options.includeUnassigned!==true && (
            !Array.isArray(AppState?.workspace?.orderData) ||
            !AppState.workspace.orderData.length
        )){
            return false;
        }

        /* B10 Clean14: fetch 500-row pages until the server confirms the end
           of the snapshot. Later polls ask only for rows after this cursor,
           avoiding repeated full-ledger downloads. */
        const pageLimit=500;
        let changedAny=false;
        let snapshotComplete=false;
        let useV3=PharmFlowCloudWorkspace.receivingDeltaV4Unavailable===true;

        if(!useV3){
            try{
                const v4=await pullReceivingLedgerDeltaV4(pharmacyId,readScope);
                if(v4.aborted) return false;
                changedAny=v4.changedAny;
                snapshotComplete=v4.snapshotComplete;
            }
            catch(error){
                if(PharmFlowCloudWorkspace.receivingSyncOwner!==readOwner) return false;
                if(!isReceivingDeltaV4Unavailable(error)) throw error;
                Logger.warn("Receiving Delta V4 unavailable; using V3",error);
                PharmFlowCloudWorkspace.receivingDeltaV4Unavailable=true;
                useV3=true;
            }
        }

        if(useV3 && PharmFlowCloudWorkspace.receivingCursorMode!=="v3"){
            // A V4 cursor is scoped to the current workspace; V3 reads the
            // whole ledger and must start from its own beginning.
            PharmFlowCloudWorkspace.receivingCursorMode="v3";
            PharmFlowCloudWorkspace.receivingCursorKey=null;
            PharmFlowCloudWorkspace.receivingCursorCreatedAt=null;
            PharmFlowCloudWorkspace.receivingCursorTransactionId=null;
            PharmFlowCloudWorkspace.receivingBootstrapComplete=false;
        }

        while(useV3){
            const rows=await authRpc(
                "list_pharmflow_cloud_transactions_delta_v3",
                {
                    p_pharmacy_id:pharmacyId,
                    p_after_created_at:PharmFlowCloudWorkspace.receivingBootstrapComplete
                        ? PharmFlowCloudWorkspace.receivingCursorCreatedAt
                        : null,
                    p_after_transaction_id:PharmFlowCloudWorkspace.receivingBootstrapComplete
                        ? PharmFlowCloudWorkspace.receivingCursorTransactionId
                        : null,
                    p_limit:pageLimit
                }
            );

            if(pharmacyId!==cloudWorkspacePharmacyId() ||
               (typeof activeOrderAuthorityScope==="function" && readScope!==activeOrderAuthorityScope())) return false;
            const batch=Array.isArray(rows)?rows:[];
            if(!batch.length){
                PharmFlowCloudWorkspace.receivingBootstrapComplete=true;
                snapshotComplete=true;
                break;
            }

            PharmFlowCloudWorkspace.applyingRemote=true;
            if(mergeCloudReceivingLedger(batch)){
                changedAny=true;
            }

            const last=batch[batch.length-1];
            PharmFlowCloudWorkspace.receivingCursorCreatedAt=
                last?.sync_created_at || PharmFlowCloudWorkspace.receivingCursorCreatedAt;
            PharmFlowCloudWorkspace.receivingCursorTransactionId=
                last?.transaction_id || PharmFlowCloudWorkspace.receivingCursorTransactionId;
            PharmFlowCloudWorkspace.receivingBootstrapComplete=true;
            if(batch.length<pageLimit){
                snapshotComplete=true;
                break;
            }
        }

        // Publish completion before any renderer observes the new ledger.
        PharmFlowCloudWorkspace.lastReceivingSyncAt=nowISO();
        PharmFlowCloudWorkspace.lastReceivingSyncError=null;
        PharmFlowCloudWorkspace.lastReceivingSnapshotComplete=snapshotComplete;
        PharmFlowCloudWorkspace.lastTransactionReadSucceeded=snapshotComplete;
        if(snapshotComplete)PharmFlowCloudWorkspace.receivingAuthorityScope=readScope;

        if(changedAny){
            rebuildStateIndexes();
            recalculateStatistics();
            saveWorkspaceSnapshot();

            AppEvents.emit(
                "receiving:updated",
                {source:"cloud-ledger-delta",synchronized:true}
            );

            if(typeof refreshEntireUI==="function"){
                refreshEntireUI();
            }
            else if(typeof refreshAllUI==="function"){
                refreshAllUI();
            }
        }

        if(!changedAny && typeof UI!=="undefined" && UI.initialized===true &&
           document.getElementById('page-dashboard')?.dataset.receivingState!==getReceivingHydrationState().toLowerCase())refreshEntireUI?.();
        // V3 only leaves its loop complete; a V4 scope that never settled is not ready.
        return snapshotComplete;
      }
      catch(error){
        if(PharmFlowCloudWorkspace.receivingSyncOwner!==readOwner)return false;
        Logger.warn("Receiving delta pull failed",error);
        PharmFlowCloudWorkspace.lastReceivingSyncError=error?.message || String(error);
        setCloudWorkspaceStatus("offline","Receiving sync unavailable");
        PharmFlowCloudWorkspace.lastReceivingSnapshotComplete=false;
        PharmFlowCloudWorkspace.lastTransactionReadSucceeded=false;
        return false;
      }
      finally{
        if(PharmFlowCloudWorkspace.receivingSyncOwner===readOwner){
            PharmFlowCloudWorkspace.applyingRemote=false;
            PharmFlowCloudWorkspace.receivingSyncBusy=false;
        }
      }
    })();
    PharmFlowCloudWorkspace.receivingSyncPromise=syncPromise;
    // Empty-authority path can finish synchronously. Cleanup must reference the
    // promise only after initialization, while preserving overlapping callers.
    try{ return await syncPromise; }
    finally{
        if(PharmFlowCloudWorkspace.receivingSyncPromise===syncPromise){
            PharmFlowCloudWorkspace.receivingSyncPromise=null;
        }
    }
}

async function pollActiveOrderManifestMeta(){
    const pharmacyId=cloudWorkspacePharmacyId();
    if(
        !navigator.onLine || !pharmacyId || typeof authRpc!=="function" ||
        PharmFlowCloudWorkspace.manifestMetaBusy ||
        PharmFlowCloudWorkspace.contextSwitching
    ) return false;

    PharmFlowCloudWorkspace.manifestMetaBusy=true;
    try{
        const result=await authRpc(
            "get_pharmflow_active_order_manifest_meta_v1",
            {p_pharmacy_id:pharmacyId}
        );
        const row=Array.isArray(result)?result[0]:result;
        const serverPresent=!!row?.manifest_present;
        const serverRevision=Number(row?.revision||0);
        const localHasOrders=!!(
            Array.isArray(AppState?.workspace?.orderData) &&
            AppState.workspace.orderData.length
        );

        if(!serverPresent){
            if(PharmFlowCloudWorkspace.activeManifestPresent || localHasOrders){
                await pullActiveOrderManifest({clearIfMissing:true});
            }
            return true;
        }

        if(
            !localHasOrders ||
            !PharmFlowCloudWorkspace.activeManifestPresent ||
            serverRevision>Number(PharmFlowCloudWorkspace.activeManifestRevision||0)
        ){
            await pullActiveOrderManifest({clearIfMissing:true});
        }
        return true;
    }catch(error){
        PharmFlowCloudWorkspace.lastManifestResponseEmpty=false;
        Logger.warn("Active Order Manifest metadata poll failed",error);
        return false;
    }finally{
        PharmFlowCloudWorkspace.manifestMetaBusy=false;
    }
}

async function restoreCloudWorkspaceOnLogin(){
    ensureCloudAccountContextIsolation();
    const pharmacyId=cloudWorkspacePharmacyId(),scope=activeOrderAuthorityScope();
    if(!navigator.onLine || !pharmacyId || typeof authRpc!=="function" || !AppState.workspace)return false;
    if(PharmFlowCloudWorkspace.hydrationPromise && PharmFlowCloudWorkspace.hydrationOwner?.scope===scope)return PharmFlowCloudWorkspace.hydrationPromise;
    const owner={scope};
    PharmFlowCloudWorkspace.hydrationOwner=owner;
    const pending=Promise.resolve().then(async()=>{
        try{
            setCloudWorkspaceStatus("syncing");
            // Generation, manifest and the first ledger page are independent
            // server reads: send them together. The ledger page is applied
            // only after the manifest and generation below have settled.
            const serial=PharmFlowCloudWorkspace.activeManifestReadSerial;
            startReceivingDeltaV4Prefetch(pharmacyId,scope);
            const [generationRead,manifestRead]=await Promise.allSettled([
                getCloudWorkspaceGeneration(),
                pullActiveOrderManifestAuthority({clearIfMissing:true})
            ]);
            if(generationRead.status==="rejected")throw generationRead.reason;
            const generation=generationRead.value;
            if(scope!==activeOrderAuthorityScope() || generation===null)return false;
            PharmFlowCloudWorkspace.generation=generation;
            if(manifestRead.status==="rejected")throw manifestRead.reason;
            const manifestReady=manifestRead.value;
            if(scope!==activeOrderAuthorityScope())return false;
            if(!manifestReady && !isAuthoritativeEmptyActiveOrderManifest(serial))return false;
            // Manifest + ledger are the authorities. A legacy workspace read
            // cannot repair a failed authority read and must not delay startup.
            const complete=await pullCloudWorkspaceTransactions({force:true,includeUnassigned:true});
            if(scope!==activeOrderAuthorityScope() || complete!==true)return false;
            PharmFlowCloudWorkspace.hydratedPharmacyId=pharmacyId;
            setCloudWorkspaceStatus("synced");
            return true;
        }catch(error){
            if(scope===activeOrderAuthorityScope())setCloudWorkspaceStatus("offline",error.message||"");
            return false;
        }finally{
            if(PharmFlowCloudWorkspace.hydrationOwner===owner)PharmFlowCloudWorkspace.hydrationPromise=null;
        }
    });
    PharmFlowCloudWorkspace.hydrationPromise=pending;
    return pending;
}


function getReceivingHydrationState(){
    const cloud=PharmFlowCloudWorkspace;
    if(!cloudWorkspacePharmacyId() || cloud.contextSwitching) return "LOADING";
    if(cloud.startupAuthorityError && !cloud.startupAuthorityPromise) return "ERROR";
    if(cloud.startupAuthorityReady!==true || cloud.hydratedPharmacyId!==cloudWorkspacePharmacyId()) return "LOADING";
    if(cloud.startupAuthorityScope!==activeOrderAuthorityScope() || cloud.manifestAuthorityScope!==activeOrderAuthorityScope()) return "LOADING";
    if(cloud.activeManifestPresent===false && cloud.lastManifestResponseEmpty===true) return "EMPTY";
    if(cloud.activeManifestPresent===true && AppState.workspace?.orderFiles?.length &&
       AppState.workspace?.orderData?.length && cloud.receivingAuthorityScope===activeOrderAuthorityScope()) return "READY";
    return "LOADING";
}
window.getReceivingHydrationState=getReceivingHydrationState;

async function ensureStartupCloudAuthority(){
    if(window.PharmFlowPermissions && !window.PharmFlowPermissions.snapshot()){
        try{await window.PharmFlowPermissions.whenReady?.();}catch(_){}
    }
    if(window.PharmFlowPermissions && !window.PharmFlowPermissions.allowed("RECEIVING")){
        // Unavailable permission reads are not an authoritative revocation.
        // Keep local orders/input intact while the UI remains fail-closed.
        if(!window.PharmFlowPermissions.snapshot()){
            PharmFlowCloudWorkspace.startupAuthorityError='Unable to verify Receiving access. Retry connection.';
            if(typeof UI!=='undefined'&&UI.initialized===true)refreshEntireUI?.();
            return false;
        }
        ensureCloudAccountContextIsolation?.();
        if(typeof createEmptyWorkspace==='function')AppState.workspace=createEmptyWorkspace();
        if(AppState.archive){AppState.archive.orders=[];AppState.archive.transactions=[];}
        return true;
    }
    ensureCloudAccountContextIsolation();
    const pharmacyId=cloudWorkspacePharmacyId();
    if(!pharmacyId) return false;
    const authorityScope=activeOrderAuthorityScope();

    if(
        PharmFlowCloudWorkspace.startupAuthorityReady===true &&
        PharmFlowCloudWorkspace.hydratedPharmacyId===pharmacyId &&
        PharmFlowCloudWorkspace.startupAuthorityScope===authorityScope &&
        PharmFlowCloudWorkspace.manifestAuthorityScope===authorityScope &&
        (PharmFlowCloudWorkspace.lastManifestResponseEmpty===true || PharmFlowCloudWorkspace.receivingAuthorityScope===authorityScope)
    ){
        return true;
    }

    if(PharmFlowCloudWorkspace.startupAuthorityPromise && PharmFlowCloudWorkspace.startupAuthorityOwner?.scope===authorityScope){
        return PharmFlowCloudWorkspace.startupAuthorityPromise;
    }

    // A new authority flight must not reuse a recently failed transport answer.
    PharmFlowCloudWorkspace.lastTransactionReadAt=0;
    const startupOwner={scope:authorityScope};
    PharmFlowCloudWorkspace.startupAuthorityOwner=startupOwner;
    PharmFlowCloudWorkspace.startupAuthorityPromise=(async()=>{
        PharmFlowCloudWorkspace.loginAuthorityReady=false;
        PharmFlowCloudWorkspace.startupAuthorityError=null;
        try{
            const restored=await restoreCloudWorkspaceOnLogin();
            if(authorityScope!==activeOrderAuthorityScope()) return false;
            if(restored!==true) throw new Error(PharmFlowCloudWorkspace.lastManifestPullError || PharmFlowCloudWorkspace.lastReceivingSyncError || "Unable to confirm Receiving data");
            await repairSharedReceivingLedgerFromLocal();
            if(authorityScope!==activeOrderAuthorityScope()) return false;
            PharmFlowCloudWorkspace.loginAuthorityReady=true;
            PharmFlowCloudWorkspace.startupAuthorityReady=true;
            PharmFlowCloudWorkspace.startupAuthorityScope=authorityScope;
            if(getReceivingHydrationState()==="LOADING")throw new Error("Receiving data is incomplete. Retry synchronization.");
            const now=Date.now();
            PharmFlowCloudWorkspace.lastGenerationPollAt=now;
            PharmFlowCloudWorkspace.lastManifestMetaPollAt=now;
            PharmFlowCloudWorkspace.lastReceivingPollAt=now;
            setCloudWorkspaceStatus("synced","Server authority reconciled after sign-in");
            return true;
        }catch(error){
            if(authorityScope!==activeOrderAuthorityScope()) return false;
            PharmFlowCloudWorkspace.startupAuthorityError=error?.message||"Unable to load Receiving data";
            PharmFlowCloudWorkspace.loginAuthorityReady=false;
            PharmFlowCloudWorkspace.startupAuthorityReady=false;
            Logger.error("Sign-in cloud authority bootstrap failed",error);
            setCloudWorkspaceStatus("offline",error?.message||"Unable to reconcile server authority");
            return false;
        }finally{
            if(PharmFlowCloudWorkspace.startupAuthorityOwner===startupOwner){
                PharmFlowCloudWorkspace.startupAuthorityPromise=null;
                if(typeof UI!=="undefined" && UI.initialized===true)refreshEntireUI?.();
            }
        }
    })();

    return PharmFlowCloudWorkspace.startupAuthorityPromise;
}
window.ensureStartupCloudAuthority=ensureStartupCloudAuthority;

async function retryReceivingHydration(){
    if(PharmFlowCloudWorkspace.startupAuthorityPromise)return PharmFlowCloudWorkspace.startupAuthorityPromise;
    PharmFlowCloudWorkspace.startupAuthorityReady=false;
    PharmFlowCloudWorkspace.startupAuthorityError=null;
    PharmFlowCloudWorkspace.lastTransactionReadAt=0;
    refreshEntireUI?.();
    await window.PharmFlowPermissions?.resume?.();
    return ensureStartupCloudAuthority();
}
window.retryReceivingHydration=retryReceivingHydration;

async function reconcileCloudWorkspaceAuthority(){
    ensureCloudAccountContextIsolation();

    if(PharmFlowCloudWorkspace.reconcilePromise){
        return PharmFlowCloudWorkspace.reconcilePromise;
    }

    PharmFlowCloudWorkspace.reconcilePromise=(async()=>{
        const pharmacyId=cloudWorkspacePharmacyId();

        const resetDetected=await reconcileWorkspaceGeneration();
        if(resetDetected){
            if(typeof restoreHistoricalArchive==="function"){
                restoreHistoricalArchive().catch?.(()=>{});
            }
            return true;
        }

        if(
            !navigator.onLine ||
            !pharmacyId ||
            typeof authRpc!=="function" ||
            PharmFlowCloudWorkspace.applyingRemote ||
            PharmFlowCloudWorkspace.contextSwitching ||
            PharmFlowCloudWorkspace.hydratedPharmacyId!==pharmacyId
        ){
            return false;
        }

        if(PharmFlowCloudWorkspace.saveTimer){
            return false;
        }

        try{
            const result=await authRpc(
                "get_pharmflow_cloud_workspace",
                {p_pharmacy_id:pharmacyId}
            );

            const row=Array.isArray(result)?result[0]:result;
            const cloudState=row?.workspace;

            const cloudHasOrder=!!(
                cloudState?.workspace &&
                Array.isArray(cloudState.workspace.orderData) &&
                cloudState.workspace.orderData.length
            );

            const localHasOrder=!!(
                Array.isArray(AppState?.workspace?.orderData) &&
                AppState.workspace.orderData.length
            );

            if(cloudHasOrder){
                const signature=stableCloudWorkspaceSignature(
                    cloudState,
                    row
                );

                const changed=
                    signature !==
                    String(
                        PharmFlowCloudWorkspace
                            .lastAppliedWorkspaceSignature || ""
                    );

                if(changed || !localHasOrder){
                    PharmFlowCloudWorkspace.applyingRemote=true;

                    /* B11 Clean5: Last Scan is device-local UI state. Preserve
                       the current device result while applying the legacy
                       workspace snapshot; a remote snapshot must never clear
                       or replace the operator's newer scan card. */
                    const deviceLocalLastScan=AppState?.workspace?.lastScan
                        ? deepClone(AppState.workspace.lastScan)
                        : null;

                    restoreCompatibilityWorkspaceState(cloudState);
                    AppState.workspace.lastScan=deviceLocalLastScan;

                    saveWorkspaceSnapshot();

                    PharmFlowCloudWorkspace.lastCloudUpdate=
                        row?.updated_at || null;

                    PharmFlowCloudWorkspace
                        .lastAppliedWorkspaceSignature=signature;

                    if(typeof refreshEntireUI==="function"){
                        refreshEntireUI();
                    }

                    PharmFlowCloudWorkspace.applyingRemote=false;
                }
            }
            else if(localHasOrder && !PharmFlowCloudWorkspace.activeManifestPresent){
                /* Phase 2C.10.3.4: the dedicated Active Order Manifest is the
                   structural authority for uploaded orders. An empty legacy
                   cloud-workspace snapshot must never erase orders restored
                   from that manifest on PC2/PC3. */
                PharmFlowCloudWorkspace.applyingRemote=true;

                applyAuthoritativeEmptyActiveOrders("reconcile-authority-empty");

                PharmFlowCloudWorkspace
                    .lastAppliedWorkspaceSignature="EMPTY";

                PharmFlowCloudWorkspace.applyingRemote=false;
            }

            return true;
        }
        catch(error){
            Logger.warn(
                "Cloud authority reconciliation failed",
                error
            );
            return false;
        }
        finally{
            PharmFlowCloudWorkspace.applyingRemote=false;
        }
    })();

    try{
        return await PharmFlowCloudWorkspace.reconcilePromise;
    }finally{
        PharmFlowCloudWorkspace.reconcilePromise=null;
    }
}

window.reconcileCloudWorkspaceAuthority=
    reconcileCloudWorkspaceAuthority;
window.repairSharedReceivingLedgerFromLocal=repairSharedReceivingLedgerFromLocal;
window.pullCloudWorkspaceTransactions=pullCloudWorkspaceTransactions;

function attemptCloudWorkspaceHydration(){
    ensureCloudAccountContextIsolation();

    const pharmacyId=cloudWorkspacePharmacyId();
    if(!pharmacyId || typeof AppState==="undefined" || !AppState.workspace) return;
    if(!PharmFlowCloudWorkspace.startupAuthorityError &&
       (PharmFlowCloudWorkspace.hydratedPharmacyId!==pharmacyId || PharmFlowCloudWorkspace.startupAuthorityScope!==activeOrderAuthorityScope()))ensureStartupCloudAuthority();
}

function initializePharmFlowCloudWorkspace(){
    if(PharmFlowCloudWorkspace.initialized) return;
    PharmFlowCloudWorkspace.initialized=true;
    AppEvents.on("receiving:transaction",queueNewReceivingTransaction);

    /* Active Order structure has explicit owners: upload, remove, finalize
       and reset. Generic files:updated events are render/local-persistence
       notifications only. They must never write the server Manifest because
       a stale browser snapshot could replace newer orders from another PC. */
    AppEvents.on("files:updated",event=>{
        try{
            saveWorkspaceSnapshot?.();
        }catch(_){}
    });
    /* Phase 2C.10.3.8 — CRITICAL DATA-SAFETY RULE
       workspace:cleared is a LOCAL lifecycle event used by several flows
       (Handheld detach/end-session, archive/finalize transitions, remote reset
       application, account switching). It MUST NEVER implicitly delete shared
       server state. Intentional Reset Current Workspace already performs its
       explicit authenticated server clears in app.js before local reset.

       The old listener was the root cause of Active Orders / Receiving Ledger
       disappearing after a device-local Handheld/session cleanup. */
    AppEvents.on("workspace:cleared",()=>{
        if(PharmFlowCloudWorkspace.suppressNextClearRpc){
            PharmFlowCloudWorkspace.suppressNextClearRpc=false;
        }
        setCloudWorkspaceStatus(
            navigator.onLine ? "synced" : "offline",
            navigator.onLine ? "Local workspace updated" : "Local workspace updated offline"
        );
    });
    window.addEventListener("online",async()=>{
        PharmFlowCloudWorkspace.lastForegroundSyncAt=0;
        try{
            const ready=await syncForegroundAuthority();
            if(ready===true && typeof PharmacyApp!=="undefined" && PharmacyApp.initialized!==true && typeof startApplication==="function")await startApplication();
        }catch(_){}
    });
    window.addEventListener("offline",()=>setCloudWorkspaceStatus("offline"));
    window.addEventListener("auth:context-ready",()=>{
        ensureCloudAccountContextIsolation();
        PharmFlowCloudWorkspace.startupAuthorityReady=false;
        ensureStartupCloudAuthority();
        // The finalized archive decides which orderless receipts are history
        // for the dashboard counters. Start it with the receiving authority
        // (after permissions) so it never adds a round trip to startup.
        Promise.resolve(window.PharmFlowPermissions?.whenReady?.()).then(()=>{
            if((!window.PharmFlowPermissions || window.PharmFlowPermissions.allowed("RECEIVING")) &&
               typeof restoreHistoricalArchive==="function"){
                return restoreHistoricalArchive({ifNotLoaded:true});
            }
        }).catch(()=>{});
    });

    /* B10 Clean20 — Idle polling consolidation (building on Clean16).
       Clean14 already made receiving reads incremental, but this branch had
       regressed to independent fixed 1 s + 3 s loops. Restore one adaptive
       scheduler: immediate writes remain immediate; background READs back off. */
    /* B10 Clean20 — receiving activity, not generic page activity, owns the
       fast-sync window. Merely touching/focusing the page must not keep a
       workstation in 3-second cloud polling indefinitely. */
    const markReceivingCloudActivity=()=>{
        PharmFlowCloudWorkspace.lastReceivingActivityAt=Date.now();
    };
    AppEvents.on("receiving:transaction",markReceivingCloudActivity);
    AppEvents.on("receiving:transaction",()=>window.PharmFlowIdleSleep?.markActivity());

    const runAdaptiveCloudSync=async()=>{
        PharmFlowCloudWorkspace.pollTimer=null;
        PharmFlowCloudWorkspace.receivingSyncTimer=null;

        if(document.visibilityState!=="visible"){
            PharmFlowCloudWorkspace.pollTimer=setTimeout(runAdaptiveCloudSync,15000);
            return;
        }

        ensureCloudAccountContextIsolation();
        if(PharmFlowCloudWorkspace.startupAuthorityReady!==true || PharmFlowCloudWorkspace.startupAuthorityScope!==activeOrderAuthorityScope()){
            if(!PharmFlowCloudWorkspace.startupAuthorityError)await ensureStartupCloudAuthority();
            PharmFlowCloudWorkspace.pollTimer=setTimeout(runAdaptiveCloudSync,15000);
            return;
        }
        if(PharmFlowCloudWorkspace.contextSwitching){
            PharmFlowCloudWorkspace.pollTimer=setTimeout(runAdaptiveCloudSync,3000);
            return;
        }

        const now=Date.now();
        const receivingActive=(now-Number(PharmFlowCloudWorkspace.lastReceivingActivityAt||0))<30000;
        const receivingEvery=receivingActive ? 3000 : 15000;
        /* The metadata RPC returns one tiny row. Fifteen seconds keeps other
           workstations current without re-downloading the full Manifest. */
        const manifestEvery=15000;
        const generationEvery=60000;

        try{
            await repairSharedReceivingLedgerFromLocal();

            if(now-PharmFlowCloudWorkspace.lastReceivingPollAt>=receivingEvery){
                PharmFlowCloudWorkspace.lastReceivingPollAt=now;
                await pullCloudWorkspaceTransactions();
            }
            if(now-PharmFlowCloudWorkspace.lastManifestMetaPollAt>=manifestEvery){
                PharmFlowCloudWorkspace.lastManifestMetaPollAt=now;
                await pollActiveOrderManifestMeta();
            }
            if(now-PharmFlowCloudWorkspace.lastGenerationPollAt>=generationEvery){
                PharmFlowCloudWorkspace.lastGenerationPollAt=now;
                await reconcileWorkspaceGeneration();
            }
            attemptCloudWorkspaceHydration();
        }finally{
            PharmFlowCloudWorkspace.pollTimer=setTimeout(
                runAdaptiveCloudSync,
                receivingActive ? 3000 : 15000
            );
        }
    };

    /* focus + visibilitychange commonly fire together on mobile. Run exactly
       one foreground authority reconciliation and reuse it for both events. */
    const syncForegroundAuthority=()=>{
        if(window.PharmFlowIdleSleep?.active)return Promise.resolve(false);
        const now=Date.now();
        if(PharmFlowCloudWorkspace.foregroundSyncPromise){
            return PharmFlowCloudWorkspace.foregroundSyncPromise;
        }
        if(now-PharmFlowCloudWorkspace.lastForegroundSyncAt<1500){
            return Promise.resolve(true);
        }
        PharmFlowCloudWorkspace.lastForegroundSyncAt=now;

        PharmFlowCloudWorkspace.foregroundSyncPromise=(async()=>{
            // Focus/visibility also start permission recovery. Wait for it before
            // invoking the existing authority/sync path; do not race denied RPCs.
            if(window.PharmFlowPermissions){
                await window.PharmFlowPermissions.resume();
                if(!window.PharmFlowPermissions.allowed("RECEIVING"))return false;
            }
            if(PharmFlowCloudWorkspace.loginAuthorityReady===true)await reconcileWorkspaceGeneration();
            if(PharmFlowCloudWorkspace.startupAuthorityReady!==true || PharmFlowCloudWorkspace.startupAuthorityScope!==activeOrderAuthorityScope()){
                return await ensureStartupCloudAuthority();
            }
            const hasLocalOrders=
                Array.isArray(AppState?.workspace?.orderFiles) &&
                AppState.workspace.orderFiles.length &&
                Array.isArray(AppState?.workspace?.orderData) &&
                AppState.workspace.orderData.length;

            if(hasLocalOrders){
                await pullActiveOrderManifest({clearIfMissing:true});
            }else{
                await bootstrapActiveOrdersOnEmptyDevice();
            }

            // Dedicated Manifest + ledger own active Receiving. Applying the
            // compatibility snapshot here could replace the fresh manifest and
            // rebuild/render the entire workspace again after a picker/focus event.
            await flushCloudWorkspaceQueue();
            await pullCloudWorkspaceTransactions();
            return true;
        })().finally(()=>{
            PharmFlowCloudWorkspace.foregroundSyncPromise=null;
        });
        return PharmFlowCloudWorkspace.foregroundSyncPromise;
    };

    PharmFlowCloudWorkspace.contextWatchTimer=setInterval(
        attemptCloudWorkspaceHydration,
        10000
    );
    runAdaptiveCloudSync();

    window.addEventListener("pharmflow:permissions-ready",()=>{
        if(!PharmFlowCloudWorkspace.foregroundSyncPromise)PharmFlowCloudWorkspace.lastForegroundSyncAt=0;
        if(window.PharmFlowPermissions?.allowed("RECEIVING"))syncForegroundAuthority().catch(()=>{});
        if(window.PharmFlowPermissions?.allowed("EXPIRY") && typeof refreshExpiryCurrentState==='function' && document.getElementById('zebraExpiryShell')?.classList.contains('active')){
            Promise.resolve(refreshExpiryCurrentState()).catch(()=>{});
        }
    });
    window.addEventListener("focus",()=>{
        syncForegroundAuthority().catch(()=>{});
    });

    document.addEventListener("visibilitychange",()=>{
        if(document.visibilityState==="visible"){
            syncForegroundAuthority().catch(()=>{});
        }
    });
    attemptCloudWorkspaceHydration();
}

/* Bind immediately; do not wait 100 ms and risk missing auth:context-ready. */
initializePharmFlowCloudWorkspace();
