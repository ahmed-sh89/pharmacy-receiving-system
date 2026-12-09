"use strict";

/* =====================================================
   PHARMACY RECEIVING SYSTEM V3
   APPLICATION CORE
===================================================== */


/* =====================================================
   APP RUNTIME
===================================================== */

const PharmacyApp = {

    initialized:false,

    autosaveTimer:null,

    modules:{

        state:false,

        router:false,

        ui:false,

        excel:false,

        masterGTIN:false,

        scanner:false,

        receiving:false,

        session:false,

        reports:false

    }

};


function applyBrandIdentity(){
    const brand=APP_CONFIG.brand||{}; const name=brand.name||APP_CONFIG.appName||"PharmFlow"; const tagline=brand.tagline||"Pharmacy Operations Platform";
    document.querySelectorAll("[data-brand-name]").forEach(el=>el.textContent=name);
    document.querySelectorAll("[data-brand-tagline]").forEach(el=>el.textContent=tagline);
    document.querySelectorAll(".pharmflowQuickAction[data-page]").forEach(button=>{ if(button.dataset.pharmflowBound==="1")return; button.dataset.pharmflowBound="1"; button.addEventListener("click",()=>{ if(typeof navigateTo==="function")navigateTo(button.dataset.page); }); });
}

/* =====================================================
   APPLICATION START
===================================================== */

window.addEventListener(
    "DOMContentLoaded",
    bootstrapMedryvo
);

async function bootstrapMedryvo(){
    globalThis.PharmFlowRenderGate?.suspend();
    try{
        applyBrandIdentity();
        document.body.classList.add("authLocked");

        if(typeof initializeAuth === "function"){
            await initializeAuth();

            if(typeof loadStartupAccessContext === "function" && getSupabaseAccessToken()){
                // Claim and context run together; any claimed assignment the
                // context lacks reloads context and permissions before render.
                await loadStartupAccessContext().catch(()=>{});
            }else{
                if(typeof finishPendingAccessIfPossible === "function" && getSupabaseAccessToken()){
                    await finishPendingAccessIfPossible({registrationStatus:false}).catch(()=>{});
                }

                if(typeof loadMyAppContext === "function" && getSupabaseAccessToken()){
                    await loadMyAppContext().catch(()=>{});
                }
            }

            if(typeof loadMyRegistrationStatus === "function" && getSupabaseAccessToken()){
                await loadMyRegistrationStatus().catch(()=>{});
            }

            if(typeof renderAuthState === "function"){
                renderAuthState();
            }

            if(typeof hasApplicationAccess === "function" && hasApplicationAccess()){
                document.body.classList.remove("authLocked");
                await startApplication();
            }
            return;
        }

        document.body.classList.remove("authLocked");
        await startApplication();
    }
    catch(error){
        console.error("PharmFlow authentication bootstrap failed", error);
        if(typeof setAuthMessage === "function"){
            setAuthMessage(error.message || "Unable to initialize secure access.", "error");
        }
        // A failed bootstrap must not leave its error hidden behind normal Loading.
        // Keep the protected workspace covered; expose the existing retry surface.
        showAuthenticationStartupFailure();
    }
    finally{
        if(globalThis.PharmFlowRenderGate?.resume()) refreshEntireUI?.();
    }
}

function showAuthenticationStartupFailure(){
    // Authentication failures stay in the secure sign-in surface, never boot
    // protected modules or share Receiving's synchronization error state.
    document.body.classList.add("authLocked");
    finishAuthBootState();
    document.body.classList.remove("workspaceBooting");
    document.getElementById("authGate")?.classList.add("visible");
}

window.bootProtectedApplication = async function(){
    document.body.classList.remove("authLocked");
    await startApplication();
};


/* =====================================================
   MAIN INITIALIZATION
===================================================== */

async function startApplication(){
    // Auth render and bootstrap can enter concurrently. Both await the same
    // startup, rather than resetting/rendering the runtime twice.
    if(PharmacyApp.startPromise) return PharmacyApp.startPromise;
    globalThis.PharmFlowRenderGate?.suspend();
    const pending=Promise.resolve().then(async()=>{

    /* Do not expose partially hydrated KPI/dashboard markup while the
       authoritative workspace is still loading. */
    document.body.classList.add("workspaceBooting");

    if(PharmacyApp.initialized){
        /*
           Re-authentication in the same tab must also be server-first.
           Never render the previous/stale runtime before cloud authority.
        */
        let authorityReady=false;
        try{
            ensureCloudAccountContextIsolation?.();

            if(typeof ensureStartupCloudAuthority==="function"){
                authorityReady=await ensureStartupCloudAuthority()===true;
            }else if(typeof restoreCloudWorkspaceOnLogin==="function"){
                authorityReady=await restoreCloudWorkspaceOnLogin()===true;
            }

            if(!authorityReady){
                showWorkspaceStartupAuthorityFailure();
                return;
            }

            if((!window.PharmFlowPermissions || window.PharmFlowPermissions.allowed("RECEIVING")) && typeof restoreHistoricalArchive==="function"){
                await Promise.resolve(restoreHistoricalArchive());
            }

            globalThis.PharmFlowRenderGate ? globalThis.PharmFlowRenderGate.renderNow(()=>refreshEntireUI?.()) : refreshEntireUI?.();
        }finally{
            if(authorityReady){
                document.body.classList.remove("workspaceBooting");
            }
        }
        return;
    }

    try{

        Logger.info(
            "Starting",
            APP_CONFIG.appName,
            APP_CONFIG.version
        );


        setInitialSystemStatus();


        initializeState();

        PharmacyApp.modules.state = true;

        /* The finalized archive decides which orderless receipts are already
           history (Extra Items, Receiving Activity). Read it in parallel with
           the receiving authority so the first dashboard render uses it,
           instead of showing a count that changes when it arrives later. */
        const startupArchive=
            (!window.PharmFlowPermissions || window.PharmFlowPermissions.allowed("RECEIVING")) &&
            typeof restoreHistoricalArchive==="function"
                ? Promise.resolve(restoreHistoricalArchive({ifNotLoaded:true})).catch(()=>false)
                : null;

        /*
           2C.11.4.8 — BLOCK FIRST UI RENDER UNTIL SERVER AUTHORITY.
           cloud-workspace.js is loaded before app.js, so the function is
           available here. An empty runtime is hydrated from the authoritative
           Active Order Manifest / Cloud Workspace before router/UI startup.
        */
        if(typeof ensureStartupCloudAuthority==="function"){
            if(await ensureStartupCloudAuthority()!==true){
                const error=new Error("Receiving authority is not ready");
                error.code="PHARMFLOW_STARTUP_AUTHORITY_NOT_READY";
                throw error;
            }
        }else if(typeof restoreCloudWorkspaceOnLogin==="function"){
            if(await restoreCloudWorkspaceOnLogin()!==true){
                const error=new Error("Receiving authority is not ready");
                error.code="PHARMFLOW_STARTUP_AUTHORITY_NOT_READY";
                throw error;
            }
        }else{
            const error=new Error("Receiving authority is unavailable");
            error.code="PHARMFLOW_STARTUP_AUTHORITY_NOT_READY";
            throw error;
        }

        /* Legacy compatibility guard, after authoritative hydration only. */
        if((!window.PharmFlowPermissions || window.PharmFlowPermissions.allowed("RECEIVING")) && typeof reconcileRestoredWorkspaceWithCloud === "function"){
            await reconcileRestoredWorkspaceWithCloud({reason:"startup"});
        }


        if(!PharmacyApp.modules.router)startRouter();

        PharmacyApp.modules.router = true;


        if(!PharmacyApp.modules.ui)initializeUI();

        PharmacyApp.modules.ui = true;


        initializeOptionalModules();

        /* Phase 2C.6.4: keep the System Global GTIN Master authoritative, but
           do not block the first Receiving render on a full master download.
           Receiving workspace authority has already settled above. The master
           sync continues immediately in the background and keeps its existing
           error handling/cache semantics. */
        if(typeof ensureGlobalMasterGTINReady === "function"){
            Promise.resolve(
                ensureGlobalMasterGTINReady({forceCloud:true,silent:true})
            ).catch(error=>{
                Logger.warn("System Global GTIN sync unavailable during startup",error);
            });
        }

        await refreshSafeAccountIdentity();

        startAutosaveEngine();


        bindApplicationLifecycleEvents();

        if(startupArchive){
            // Bounded: a slow archive read never holds the workspace closed.
            await Promise.race([startupArchive,new Promise(resolve=>setTimeout(resolve,3000))]);
        }


        globalThis.PharmFlowRenderGate ? globalThis.PharmFlowRenderGate.renderNow(refreshEntireUI) : refreshEntireUI();


        focusScannerInput();


        PharmacyApp.initialized = true;

        document.body.classList.remove("workspaceBooting");


        setSystemStatus(
            "READY",
            "ready"
        );


        Logger.info(
            "Application ready"
        );

        window.initializePharmFlowVersionCheck?.();

    }
    catch(error){

        if(error?.code==="PHARMFLOW_STARTUP_AUTHORITY_NOT_READY"){
            showWorkspaceStartupAuthorityFailure();
            return;
        }

        document.body.classList.remove("workspaceBooting");

        handleFatalStartupError(
            error
        );

    }

    });
    PharmacyApp.startPromise=pending;
    try{return await pending;}
    finally{
        if(PharmacyApp.startPromise===pending)PharmacyApp.startPromise=null;
        if(globalThis.PharmFlowRenderGate?.resume()) refreshEntireUI?.();
    }
}

function showWorkspaceStartupAuthorityFailure(){
    // Keep genuine failures visible in the existing Receiving surface. Its
    // hydration guard disables scanning and owns the single in-app Retry.
    if(!PharmacyApp.modules.router){startRouter();PharmacyApp.modules.router=true;}
    if(!PharmacyApp.modules.ui){initializeUI();PharmacyApp.modules.ui=true;}
    globalThis.PharmFlowRenderGate ? globalThis.PharmFlowRenderGate.renderNow(refreshEntireUI) : refreshEntireUI();
    document.body.classList.remove("workspaceBooting");
}


/* =====================================================
   INITIAL SYSTEM STATUS
===================================================== */

function setInitialSystemStatus(){

    const status =
        document.getElementById(
            "systemStatus"
        );


    if(!status){
        return;
    }


    status.textContent =
        "STARTING";


    status.className =
        "systemStatus warning";

}


/* =====================================================
   OPTIONAL MODULE INITIALIZATION
===================================================== */

function initializeOptionalModules(){

    /*
       Every module is checked before execution.
       This prevents one missing function from
       stopping the whole application.
    */


    initializeModuleSafely(
        "excel",
        "initializeExcel"
    );


    initializeModuleSafely(
        "masterGTIN",
        "initializeMasterGTIN"
    );


    initializeModuleSafely(
        "scanner",
        "initializeScanner"
    );


    initializeModuleSafely(
        "receiving",
        "initializeReceiving"
    );


    initializeModuleSafely(
        "supabase",
        "initializeSupabaseCloud"
    );


    initializeModuleSafely(
        "session",
        "initializeSession"
    );


    initializeModuleSafely(
        "reports",
        "initializeReports"
    );

    initializeModuleSafely(
        "orders",
        "initializeOrderLifecycle"
    );

}


/* =====================================================
   SAFE MODULE INITIALIZER
===================================================== */

function initializeModuleSafely(
    moduleName,
    functionName
){

    const initializer =
        window[functionName];


    if(
        typeof initializer !==
        "function"
    ){

        Logger.warn(
            moduleName +
            " module not initialized yet:",
            functionName +
            " is not available"
        );

        PharmacyApp.modules[
            moduleName
        ] = false;

        return false;

    }


    try{

        initializer();

        PharmacyApp.modules[
            moduleName
        ] = true;


        Logger.info(
            moduleName +
            " module initialized"
        );


        return true;

    }
    catch(error){

        PharmacyApp.modules[
            moduleName
        ] = false;


        Logger.error(
            moduleName +
            " module initialization failed",
            error
        );


        return false;

    }

}


/* =====================================================
   AUTOSAVE ENGINE
===================================================== */

function startAutosaveEngine(){

    stopAutosaveEngine();


    if(
        !APP_CONFIG.autosave.enabled ||
        !AppState.settings.autosaveEnabled
    ){

        Logger.info(
            "Autosave disabled"
        );

        return;

    }


    PharmacyApp.autosaveTimer =
        setInterval(
            function(){

                saveApplicationState(
                    false
                );

            },
            APP_CONFIG
                .autosave
                .intervalMs
        );


    Logger.info(
        "Autosave started",
        APP_CONFIG
            .autosave
            .intervalMs +
        "ms"
    );

}


/* =====================================================
   STOP AUTOSAVE
===================================================== */

function stopAutosaveEngine(){

    if(
        PharmacyApp.autosaveTimer
    ){

        clearInterval(
            PharmacyApp.autosaveTimer
        );


        PharmacyApp.autosaveTimer =
            null;

    }

}


/* =====================================================
   SAVE APPLICATION STATE
===================================================== */

function saveApplicationState(
    notifyUser = true
){

    try{

        const success =
            saveWorkspaceSnapshot();


        if(!success){

            if(notifyUser){

                showToast(
                    "Unable to save workspace",
                    "error"
                );

            }


            return false;

        }


        if(notifyUser){

            showToast(
                "Workspace saved",
                "success"
            );

        }


        refreshSessionUI();


        return true;

    }
    catch(error){

        Logger.error(
            "Save failed",
            error
        );


        if(notifyUser){

            showToast(
                "Save failed",
                "error"
            );

        }


        return false;

    }

}


/* =====================================================
   SAVE AFTER IMPORTANT CHANGE
===================================================== */

function saveAfterImportantChange(){

    if(
        !APP_CONFIG
            .autosave
            .saveAfterEveryTransaction
    ){

        return;

    }


    saveApplicationState(false);

}


let pendingReceivingSnapshot=false;

/* Durable receiving queue persistence is synchronous elsewhere. Coalesce the
   redundant full compatibility snapshot so it cannot block scan feedback. */
function scheduleReceivingWorkspaceSnapshot(){
    if(pendingReceivingSnapshot) return;
    pendingReceivingSnapshot=true;
    const persist=()=>{
        pendingReceivingSnapshot=false;
        saveAfterImportantChange();
    };
    if(typeof requestIdleCallback==="function") requestIdleCallback(persist,{timeout:2000});
    else setTimeout(persist,0);
}

function flushPendingReceivingWorkspaceSnapshot(){
    if(!pendingReceivingSnapshot) return;
    pendingReceivingSnapshot=false;
    saveAfterImportantChange();
}


/* =====================================================
   APPLICATION LIFECYCLE EVENTS
===================================================== */

function bindApplicationLifecycleEvents(){

    window.addEventListener(
        "beforeunload",
        function(){
            flushPendingReceivingWorkspaceSnapshot();
            saveApplicationState(
                false
            );

        }
    );


    document.addEventListener(
        "visibilitychange",
        function(){

            if(
                document.visibilityState ===
                "hidden"
            ){

                saveApplicationState(
                    false
                );

            }

        }
    );


    window.addEventListener(
        "focus",
        function(){

            if((!window.PharmFlowPermissions || window.PharmFlowPermissions.allowed("RECEIVING")) && typeof reconcileRestoredWorkspaceWithCloud === "function"){
                reconcileRestoredWorkspaceWithCloud({reason:"window-focus",silent:true})
                    .then(result=>{
                        if(result && result.cleared && typeof refreshEntireUI === "function"){
                            refreshEntireUI();
                        }
                    })
                    .catch(()=>{});
            }

            if(
                AppRouter.currentRoute ===
                "dashboard" ||
                AppRouter.currentRoute ===
                "receiving"
            ){

                focusScannerInput();

            }

        }
    );


    AppEvents.on(
        "receiving:updated",
        function(data){
            if(data?.itemCode && data?.transactionId) scheduleReceivingWorkspaceSnapshot();
            else saveAfterImportantChange();
        }
    );


    AppEvents.on(
        "files:updated",
        function(){

            saveAfterImportantChange();

        }
    );


    AppEvents.on(
        "session:updated",
        function(){

            saveAfterImportantChange();

        }
    );

}


/* =====================================================
   MANUAL SAVE BUTTON
===================================================== */

function handleSaveNow(){

    saveApplicationState(
        true
    );

}


/* =====================================================
   CLOSE CURRENT ORDER
===================================================== */

function requestCloseCurrentOrder(){

    /* Phase 2C.4: legacy Close Current Order must never bypass the
       authoritative manual receiving finalization workflow. */
    if(typeof requestFinalizeReceiving === "function"){
        requestFinalizeReceiving();
        return;
    }

    showToast(
        "Use Finalize Receiving from the Receiving page",
        "warning"
    );
}


/* =====================================================
   RESET CURRENT WORKSPACE
===================================================== */

function requestResetWorkspace(){

    showConfirmModal(

        "Reset Current Workspace",

        "This will permanently discard the CURRENT UNFINALIZED order and its receiving workspace so the same Order Number can be uploaded again. Finalized historical orders and Global GTIN Master are not deleted.",

        function(){

            resetCurrentWorkspace();

        }

    );

}


/* =====================================================
   RESET WORKSPACE
===================================================== */

async function resetCurrentWorkspace(){

    const activeOrderNumbers=(()=>{
        const seen=new Set();
        const values=[];
        const files=Array.isArray(AppState?.workspace?.orderFiles)
            ? AppState.workspace.orderFiles
            : [];

        files.forEach(file=>{
            const raw=file?.documentId || file?.orderNumber || "";
            const value=typeof normalizeOrderNumber==="function"
                ? normalizeOrderNumber(raw)
                : String(raw||"").trim().toUpperCase().replace(/\s+/g,"");

            if(value && !seen.has(value)){
                seen.add(value);
                values.push(value);
            }
        });

        return values;
    })();

    const withTimeout=(promise,ms,message)=>Promise.race([
        Promise.resolve(promise),
        new Promise((_,reject)=>setTimeout(
            ()=>reject(new Error(message)),
            ms
        ))
    ]);

    try{
        showLoading("Resetting current workspace...");

        if(
            typeof authRpc!=="function" ||
            typeof AuthState==="undefined" ||
            !AuthState.context?.pharmacy_id
        ){
            throw new Error(
                "Pharmacy cloud context is unavailable. Sign in again before resetting."
            );
        }

        const pharmacyId=AuthState.context.pharmacy_id;

        /* A live PC/Handheld link should be ended, but it must never hold the
           entire Reset screen for a minute. */
        if(
            AppState?.session?.cloud===true &&
            AppState?.session?.role==="PC" &&
            typeof leaveCloudSession==="function"
        ){
            try{
                await withTimeout(
                    leaveCloudSession(),
                    6500,
                    "Live session did not close in time"
                );
            }catch(error){
                Logger.warn("Reset continuing after session-close timeout",error);
            }
        }

        if(typeof cancelPendingCloudWorkspaceSave==="function"){
            cancelPendingCloudWorkspaceSave();
        }

        /* Temporary review media is Storage API owned. Clean it before the
           database reset so SQL never attempts forbidden storage.objects DML. */
        if(typeof nrV2ClearReceivingQueue==="function"){
            await withTimeout(
                nrV2ClearReceivingQueue(),
                12000,
                "Needs Review cleanup timed out"
            );
        }

        if(typeof PharmFlowCloudWorkspace!=="undefined"){
            PharmFlowCloudWorkspace.suppressNextClearRpc=true;
        }

        /*
           ONE server transaction:
           - increments workspace generation
           - discards unfinished order/source registry
           - clears shared cloud workspace

           A stale PC with the old generation is then physically unable
           to save its old order back to Supabase.
        */
        const resetReceipt=await withTimeout(
            authRpc("atomic_reset_pharmflow_current_workspace_v4",{
                p_pharmacy_id:pharmacyId,
                p_confirmation:"RESET CURRENT WORKSPACE"
            }),
            15000,
            "Cloud reset timed out. Nothing was cleared locally — please try again."
        );

        const receipt=Array.isArray(resetReceipt)?resetReceipt[0]:resetReceipt;
        if(!receipt || receipt.success!==true){
            throw new Error("Server did not confirm the workspace reset");
        }
        const newGeneration=Number(receipt.generation||0);

        if(typeof PharmFlowCloudWorkspace!=="undefined"){
            PharmFlowCloudWorkspace.generation=
                Number.isFinite(newGeneration) ? newGeneration : 0;

            PharmFlowCloudWorkspace.hydratedPharmacyId=pharmacyId;
            PharmFlowCloudWorkspace.lastCloudUpdate=null;

            if(typeof writeCloudQueue==="function"){
                writeCloudQueue([]);
            }
        }

        if(typeof resetOperationalStateToDefault==="function"){
            resetOperationalStateToDefault();
        }else{
            clearCurrentWorkspace();
            AppState.session=createEmptySession();
            ensureDeviceId();
            deleteWorkspaceSnapshot();
        }

        /* Server reset is authoritative. Never retain a connected local session
           or stale operational counters after a confirmed reset. */
        AppState.session=createEmptySession();
        ensureDeviceId();
        AppState.workspace.active=false;
        AppState.workspace.orderData=[];
        AppState.workspace.orderFiles=[];
        AppState.workspace.receivingHistory=[];
        AppState.workspace.selectedOrderNumbers=[];
        AppState.workspace.selectedOrderNumber="";
        AppEvents.emit("files:updated",{source:"workspace-reset"});
        AppEvents.emit("receiving:updated",{source:"workspace-reset"});
        resetStatistics?.();
        deleteWorkspaceSnapshot?.();
        stopCloudPolling?.();

        if(typeof ReceivingEngine!=="undefined"){
            ReceivingEngine.recentScans=[];
            ReceivingEngine.lastTransaction=null;
        }

        refreshEntireUI();
        navigateTo("dashboard");
        if(typeof refreshNeedsReviewCounters==="function"){
            await refreshNeedsReviewCounters();
        }
        hideLoading();

        const resetMessage=
            "Current workspace reset successfully · Active orders removed: "+
            Number(receipt.active_orders_deleted||0)+
            " · Receiving transactions removed: "+
            Number(receipt.receiving_transactions_deleted||0)+
            " · Needs Review cleared";

        showToast(resetMessage,"success",12000);
        if(typeof showPharmFlowOperationReceipt==="function"){
            showPharmFlowOperationReceipt(resetMessage,"success");
        }

        /* Everything below is background maintenance only.
           Reset success does not wait for it. */
        Promise.resolve().then(async()=>{
            try{
                if(typeof refreshOrderLifecycleRegistry==="function"){
                    await refreshOrderLifecycleRegistry();
                }
            }catch(_){}

            try{
                if((!window.PharmFlowPermissions || window.PharmFlowPermissions.allowed("RECEIVING")) && typeof restoreHistoricalArchive==="function"){
                    await restoreHistoricalArchive();
                }
            }catch(_){}

            try{
                if(typeof syncGlobalMasterGTINFromCloud==="function"){
                    await syncGlobalMasterGTINFromCloud();
                }
            }catch(_){}
        });

        focusScannerInput();
        return true;

    }catch(error){
        Logger.error("Workspace reset failed",error);

        showToast(
            error?.message || "Unable to reset workspace",
            "error"
        );

        return false;

    }finally{
        hideLoading();
    }
}


/* =====================================================
   DELETE ALL HISTORICAL DATA
===================================================== */

function requestDeleteAllHistory(){

    const previousReceipt=document.getElementById("historicalDeleteReceipt");
    if(previousReceipt){
        previousReceipt.hidden=true;
        previousReceipt.textContent="";
        previousReceipt.className="operationReceipt";
    }

    showConfirmModal(

        "Delete All Historical Data",

        "This will permanently delete all RECEIVED order history for this pharmacy from Supabase and this browser. Active uploaded orders, Global GTIN Master, Returns Archive, users, and other pharmacies are not affected. This action cannot be undone.",

        async function(){

            if(
                typeof deleteAllHistoricalData ===
                "function"
            ){

                await deleteAllHistoricalData();

            }
            else{

                showToast(
                    "Historical database module is not ready yet",
                    "warning"
                );

            }

        }

    );

}


/* =====================================================
   SAFE ACCOUNT IDENTITY — PHASE 2C.6.4
===================================================== */

function safeAccountFallbackName(){
    const email=toSafeString(typeof AuthState!=="undefined" ? AuthState.context?.email : "").trim();
    return email && email.includes("@") ? email.split("@")[0] : "User";
}

function looksLikeSensitiveCredential(value){
    const text=toSafeString(value).trim();
    if(!text){ return false; }
    /* Conservative display-only protection. A value that strongly resembles a password
       is never rendered as an identity. It can still be corrected from Edit Account. */
    const hasLower=/[a-z]/.test(text), hasUpper=/[A-Z]/.test(text), hasDigit=/\d/.test(text), hasSymbol=/[^A-Za-z0-9\s]/.test(text);
    return text.length>=8 && hasLower && hasUpper && hasDigit && hasSymbol;
}

async function refreshSafeAccountIdentity(){
    if(typeof AuthState==="undefined" || !AuthState.context){ return; }
    const c=AuthState.context;
    const fallback=safeAccountFallbackName();
    let userName=toSafeString(c.display_name).trim() || fallback;
    if(looksLikeSensitiveCredential(userName)){ userName=fallback; }
    let pharmacyName=toSafeString(c.pharmacy_name).trim() || "Pharmacy";
    if(looksLikeSensitiveCredential(pharmacyName)){ pharmacyName="Pharmacy"; }
    const role=formatAuthRoleLabel(c.system_role || c.member_role || "user");

    const pairs=[
        ["accountPharmacyName",pharmacyName],
        ["accountUserName",userName],
        ["accountUserRole",role],
        ["settingsPharmacyName",pharmacyName],
        ["settingsPharmacyCode",toSafeString(c.pharmacy_code)||"-"],
        ["settingsSignedInUser",toSafeString(c.email)||"-"],
        ["settingsUserRole",role],
        ["dashboardPharmacyName",pharmacyName],
        ["dashboardPharmacyCode",toSafeString(c.pharmacy_code)||"—"],
        ["dashboardUserRole",role]
    ];
    pairs.forEach(([id,value])=>{ const el=document.getElementById(id); if(el){ el.textContent=value; } });

    const nameInput=document.getElementById("accountDisplayNameInput");
    if(nameInput){ nameInput.value=userName===fallback ? "" : userName; }
    const pharmacyInput=document.getElementById("accountPharmacyNameInput");
    if(pharmacyInput){ pharmacyInput.value=pharmacyName==="Pharmacy" ? "" : pharmacyName; }

    const canRenamePharmacy = typeof isPharmacyAdmin==="function" ? isPharmacyAdmin() : (String(c.member_role||"").toLowerCase()==="admin" || String(c.system_role||"").toLowerCase()==="owner");
    const pharmacyField=pharmacyInput?.closest(".accountEditField");
    if(pharmacyField){ pharmacyField.hidden=!canRenamePharmacy; }
}

function openAccountEditPanel(){
    const panel=document.getElementById("accountEditPanel");
    if(!panel){ return; }
    refreshSafeAccountIdentity();
    panel.classList.remove("hidden");
    panel.setAttribute("aria-hidden","false");
    setTimeout(()=>document.getElementById("accountDisplayNameInput")?.focus(),20);
}

function closeAccountEditPanel(){
    const panel=document.getElementById("accountEditPanel");
    if(!panel){ return; }
    panel.classList.add("hidden");
    panel.setAttribute("aria-hidden","true");
}

async function saveAccountProfileChanges(){
    if(typeof authRpc!=="function" || typeof AuthState==="undefined" || !AuthState.context){
        showToast("Account service is unavailable","error"); return false;
    }
    const displayName=toSafeString(document.getElementById("accountDisplayNameInput")?.value).trim();
    const pharmacyName=toSafeString(document.getElementById("accountPharmacyNameInput")?.value).trim();
    if(!displayName){ showToast("Enter your user name","warning"); return false; }

    showLoading("Saving account...");
    try{
        await authRpc("update_my_display_name",{p_display_name:displayName});
        const canRenamePharmacy = typeof isPharmacyAdmin==="function" ? isPharmacyAdmin() : false;
        if(canRenamePharmacy && pharmacyName && AuthState.context.pharmacy_id){
            await authRpc("update_my_pharmacy_name",{p_pharmacy_id:AuthState.context.pharmacy_id,p_pharmacy_name:pharmacyName});
        }
        if(typeof loadMyAppContext==="function"){ await loadMyAppContext(); }
        if(typeof renderAuthState==="function"){ renderAuthState(); }
        await refreshSafeAccountIdentity();
        closeAccountEditPanel();
        if(typeof refreshEntireUI==="function"){ refreshEntireUI(); }
        showToast("Account updated","success");
        return true;
    }catch(error){
        Logger.error("Account update failed",error);
        showToast(error.message||"Unable to update account","error");
        return false;
    }finally{ hideLoading(); }
}


/* =====================================================
   PHASE 2C.6.5 — ROBUST ACCOUNT EDIT INTERACTIVITY
===================================================== */
function setupAccountEditDelegation(){
    if(document.documentElement.dataset.accountEditBound==="1") return;
    document.documentElement.dataset.accountEditBound="1";

    document.addEventListener("click",event=>{
        const edit=event.target.closest?.("#btnEditAccountProfile");
        if(edit){ event.preventDefault(); openAccountEditPanel(); return; }

        const cancel=event.target.closest?.("#btnCancelAccountProfile");
        if(cancel){ event.preventDefault(); closeAccountEditPanel(); return; }

        const save=event.target.closest?.("#btnSaveAccountProfile");
        if(save){ event.preventDefault(); saveAccountProfileChanges(); }
    },true);
}

setupAccountEditDelegation();
window.addEventListener("load",setupAccountEditDelegation);
window.addEventListener("auth:context-ready",()=>{
    refreshSafeAccountIdentity();
    setupAccountEditDelegation();
});

/* =====================================================
   FILE BUTTON BINDINGS
===================================================== */

function bindCoreApplicationButtons(){

    document.getElementById("btnEditAccountProfile")?.addEventListener("click",openAccountEditPanel);
    document.getElementById("btnCancelAccountProfile")?.addEventListener("click",closeAccountEditPanel);
    document.getElementById("btnSaveAccountProfile")?.addEventListener("click",saveAccountProfileChanges);
document
        .getElementById(
            "btnCloseCurrentOrder"
        )
        ?.addEventListener(
            "click",
            requestCloseCurrentOrder
        );


    document
        .getElementById(
            "btnResetWorkspace"
        )
        ?.addEventListener(
            "click",
            requestResetWorkspace
        );


    document
        .getElementById(
            "btnDeleteAllHistory"
        )
        ?.addEventListener(
            "click",
            requestDeleteAllHistory
        );


    document
        .getElementById(
            "btnLoadOrders"
        )
        ?.addEventListener(
            "click",
            function(){

                document
                    .getElementById(
                        "orderFileInput"
                    )
                    ?.click();

            }
        );
document
        .getElementById(
            "btnPrepareZebraWork"
        )
        ?.addEventListener(
            "click",
            function(){

                if(
                    typeof prepareZebraWorkFile ===
                    "function"
                ){
                    prepareZebraWorkFile();
                }
                else{
                    showToast(
                        "Zebra preparation is not ready yet",
                        "warning"
                    );
                }
            }
        );


    document
        .getElementById(
            "btnLoadZebraWork"
        )
        ?.addEventListener(
            "click",
            function(){
                document
                    .getElementById(
                        "zebraWorkFileInput"
                    )
                    ?.click();
            }
        );


    document
        .getElementById(
            "btnMergeZebraSession"
        )
        ?.addEventListener(
            "click",
            function(){

                document
                    .getElementById(
                        "zebraSessionFileInput"
                    )
                    ?.click();

            }
        );


    document
        .getElementById(
            "btnCreateSession"
        )
        ?.addEventListener(
            "click",
            function(){

                if(
                    typeof createCloudReceivingSession ===
                    "function"
                ){
                    createCloudReceivingSession();
                }
                else{
                    showToast(
                        "Cloud session module is not ready yet",
                        "warning"
                    );
                }

            }
        );


    document
        .getElementById(
            "btnJoinCloudSession"
        )
        ?.addEventListener(
            "click",
            function(){
                const input = document.getElementById("cloudSessionCodeInput");
                if(typeof joinCloudReceivingSession === "function"){
                    joinCloudReceivingSession(input ? input.value : "");
                }
            }
        );


    document
        .getElementById("cloudSessionCodeInput")
        ?.addEventListener(
            "keydown",
            function(event){
                if(event.key === "Enter"){
                    event.preventDefault();
                    if(typeof joinCloudReceivingSession === "function"){
                        joinCloudReceivingSession(event.target.value);
                    }
                }
            }
        );

    /* Phase 2C.9.8:
       Zebra QR/DataWedge may type the Session Number without Enter.
       A fast complete numeric scanner burst joins automatically. */
    {
        const joinInput = document.getElementById("cloudSessionCodeInput");
        if(joinInput && joinInput.dataset.directQrJoinBound !== "1"){
            joinInput.dataset.directQrJoinBound = "1";

            let joinScanTimer = null;
            let burstStartedAt = 0;
            let previousLength = 0;

            joinInput.addEventListener("input",function(event){
                if(
                    typeof isLikelyZebraDevice !== "function" ||
                    !isLikelyZebraDevice()
                ){
                    return;
                }

                const input = event.currentTarget;
                const digits = String(input.value || "").replace(/\D/g,"");
                input.value = digits;

                const now = Date.now();
                if(previousLength === 0 || digits.length <= previousLength){
                    burstStartedAt = now;
                }
                previousLength = digits.length;

                clearTimeout(joinScanTimer);

                if(digits.length >= 6){
                    joinScanTimer = setTimeout(()=>{
                        const current = String(input.value || "").replace(/\D/g,"");
                        const elapsed = Date.now() - burstStartedAt;

                        if(
                            current.length >= 6 &&
                            elapsed <= 1200 &&
                            typeof joinCloudReceivingSession === "function"
                        ){
                            try{ input.blur(); }catch(_){}
                            joinCloudReceivingSession(current);
                        }
                    },140);
                }
            });
        }
    }


    document
        .getElementById("btnRefreshCloudNow")
        ?.addEventListener("click",function(){
            if(typeof flushCloudPendingQueue === "function"){ flushCloudPendingQueue(); }
            if(typeof refreshCloudSnapshot === "function"){ refreshCloudSnapshot(); }
        });


    document
        .getElementById("btnLeaveCloudSession")
        ?.addEventListener("click",function(){
            if(typeof leaveCloudSession === "function"){ leaveCloudSession(); }
        });


    document
        .getElementById(
            "btnExportZebraSession"
        )
        ?.addEventListener(
            "click",
            function(){

                if(
                    typeof exportZebraSession ===
                    "function"
                ){

                    exportZebraSession();

                }
                else{

                    showToast(
                        "Session export is not ready yet",
                        "warning"
                    );

                }

            }
        );


    document
        .getElementById(
            "btnGenerateItemReport"
        )
        ?.addEventListener(
            "click",
            function(){

                if(
                    typeof generateItemReceivingReport ===
                    "function"
                ){

                    generateItemReceivingReport();

                }
                else{

                    showToast(
                        "Reports module is not ready yet",
                        "warning"
                    );

                }

            }
        );


    document
        .getElementById(
            "btnExportItemReport"
        )
        ?.addEventListener(
            "click",
            function(){

                if(
                    typeof exportCurrentItemReport ===
                    "function"
                ){

                    exportCurrentItemReport();

                }
                else{

                    showToast(
                        "Item report export is not ready yet",
                        "warning"
                    );

                }

            }
        );

}


/* =====================================================
   FILE INPUT BINDINGS
===================================================== */

function bindCoreFileInputs(){

    document
        .getElementById(
            "orderFileInput"
        )
        ?.addEventListener(
            "change",
            function(event){

                if(
                    typeof handleOrderFileSelection ===
                    "function"
                ){

                    handleOrderFileSelection(
                        event
                    );

                }

            }
        );
document
        .getElementById(
            "zebraWorkFileInput"
        )
        ?.addEventListener(
            "change",
            function(event){

                if(
                    typeof handleZebraWorkFileSelection ===
                    "function"
                ){
                    handleZebraWorkFileSelection(
                        event
                    );
                }
            }
        );


    document
        .getElementById(
            "zebraSessionFileInput"
        )
        ?.addEventListener(
            "change",
            function(event){

                if(
                    typeof handleZebraSessionSelection ===
                    "function"
                ){

                    handleZebraSessionSelection(
                        event
                    );

                }

            }
        );

}


/* =====================================================
   REPORT SEARCH BINDING
===================================================== */

function bindReportSearch(){

    const input =
        document.getElementById(
            "reportItemSearch"
        );


    if(!input){
        return;
    }


    input.addEventListener(

        "input",

        debounce(
            function(){

                const query =
                    normalizeText(
                        input.value
                    );


                if(!query){

                    renderReportItemSearchResults(
                        []
                    );

                    AppState.ui
                        .selectedReportItem =
                        null;

                    return;

                }


                let items = [];


                if(
                    typeof getHistoricalSearchableItems ===
                    "function"
                ){

                    items =
                        getHistoricalSearchableItems(query);

                }
                else{

                    items =
                        getSearchableItems();

                }


                const results =
                    searchItems(
                        items,
                        query,
                        APP_CONFIG
                            .receiving
                            .searchResultLimit
                    );


                renderReportItemSearchResults(
                    results
                );

            },
            150
        )

    );

}


/* =====================================================
   BIND CORE EVENTS
===================================================== */

function bindCoreApplicationEvents(){

    bindCoreApplicationButtons();

    bindCoreFileInputs();

    bindReportSearch();

}


/* =====================================================
   MODULE STATUS
===================================================== */

function getApplicationModuleStatus(){

    return deepClone(
        PharmacyApp.modules
    );

}


/* =====================================================
   APPLICATION HEALTH
===================================================== */

function logApplicationHealth(){

    Logger.info(
        "Application health",
        {

            initialized:
                PharmacyApp.initialized,

            modules:
                getApplicationModuleStatus(),

            state:
                getStateDebugSnapshot()

        }
    );

}


/* =====================================================
   FATAL STARTUP ERROR
===================================================== */

function handleFatalStartupError(
    error
){

    PharmacyApp.initialized =
        false;


    Logger.error(
        "Fatal application startup error",
        error
    );


    try{

        setSystemStatus(
            "ERROR",
            "error"
        );

    }
    catch(ignore){

        const status =
            document.getElementById(
                "systemStatus"
            );


        if(status){

            status.textContent =
                "ERROR";


            status.className =
                "systemStatus error";

        }

    }


    const container =
        document.getElementById(
            "toastContainer"
        );


    if(container){

        const message =
            document.createElement(
                "div"
            );


        message.className =
            "toastMessage error";


        message.textContent =
            "Application startup failed. Please check the browser console.";


        container.appendChild(
            message
        );

    }

}


/* =====================================================
   FINAL STARTUP BINDING
===================================================== */

window.addEventListener(
    "DOMContentLoaded",
    function(){

        /* Core controls are ready with the local runtime. Optional async PDF/QR
           downloads must not delay their binding through window.load. */

        try{

            bindCoreApplicationEvents();

            logApplicationHealth();

        }
        catch(error){

            Logger.error(
                "Core event binding failed",
                error
            );

        }

    }
);


/* =====================================================
   END APPLICATION CORE
===================================================== */



/* =====================================================
   PHASE 2C.6.2 — CONSISTENT LIVE DASHBOARD METRICS
===================================================== */
function calculateDashboardMetrics(){
    /* KPI entities are order-item rows, never the aggregated Item Code search
       projection. Search may merge Panadol across Orders; progress must not. */
    const orderNumbers=typeof getActiveReceivingOrderNumbers==="function"?getActiveReceivingOrderNumbers():[];
    const items=orderNumbers.length&&typeof getPerOrderReceivingRows==="function"
        ? orderNumbers.flatMap(order=>getPerOrderReceivingRows(order).map(row=>({
            orderedQty:row["Ordered Qty"],
            receivedQty:row["Received Qty"],
            manual:row.issueKey==="manual"
        })))
        : (Array.isArray(AppState?.workspace?.orderData)?AppState.workspace.orderData:[]);
    const history=Array.isArray(AppState?.workspace?.receivingHistory)?AppState.workspace.receivingHistory:[];
    let completedItems=0, remainingItems=0, remainingUnits=0, overReceivedItems=0, manualItems=0;
    items.forEach(item=>{
        const ordered=Math.max(0,toNumber(item?.orderedQty,0));
        const received=Math.max(0,toNumber(item?.receivedQty,0));
        const remaining=Math.max(0,ordered-received);
        item.remainingQty=remaining;
        if(ordered>0 && received>=ordered) completedItems++;
        remainingUnits+=remaining;
        if(remaining>0) remainingItems++;
        if(received>ordered) overReceivedItems++;
        if(item?.manual===true && received>0) manualItems++;
    });
    const scannerName=toSafeString(APP_CONFIG?.transactionSources?.scanner||"SCANNER").toUpperCase();
    const totalScans=history.filter(tx=>{
        const source=toSafeString(tx?.source||"").toUpperCase();
        return toNumber(tx?.quantity,0)>0 && (source===scannerName || source.includes("SCAN")) && !source.includes("UNDO");
    }).length;
    return {totalItems:items.length,completedItems,remainingItems,remainingUnits,overReceivedItems,manualItems,totalScans};
}
function recalculateStatistics(){
    AppState.statistics=Object.assign(AppState.statistics||{},calculateDashboardMetrics());
    return AppState.statistics;
}
