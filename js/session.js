"use strict";

/* =====================================================
   PHARMACY RECEIVING SYSTEM V3
   SESSION + ARCHIVE + INDEXEDDB ENGINE
===================================================== */


/* =====================================================
   SESSION ENGINE STATE
===================================================== */

const SessionEngine = {

    initialized:false,

    db:null,

    dbReady:false,

    dbPromise:null

};

/* Data-management receipts belong to the authenticated pharmacy/user scope.
   Never carry a destructive-operation result into a different account context. */
function clearDataManagementOperationReceipts(){
    const historicalReceipt=document.getElementById("historicalDeleteReceipt");
    if(historicalReceipt){
        historicalReceipt.textContent="";
        historicalReceipt.className="operationReceipt";
        historicalReceipt.hidden=true;
    }

    const sharedReceipt=document.getElementById("pharmflowOperationReceipt");
    if(sharedReceipt){
        sharedReceipt.textContent="";
        sharedReceipt.className="operationReceipt";
        sharedReceipt.hidden=true;
    }
}

window.addEventListener("auth:context-ready",event=>{
    if(event?.detail?.changed===true){
        clearDataManagementOperationReceipts();
    }
});


/* =====================================================
   INITIALIZE SESSION ENGINE
===================================================== */

function initializeSession(){

    if(SessionEngine.initialized){
        return;
    }


    SessionEngine.initialized = true;


    initializeArchiveDatabase()
        .then(()=>{

            // Startup reads the archive itself; join it instead of a 2nd read.
            restoreHistoricalArchive({ifNotLoaded:true});

        })
        .catch(error=>{

            Logger.error(
                "Archive database initialization failed",
                error
            );

            showToast(
                "Historical archive database unavailable",
                "warning"
            );

        });


    if(!AppState.session.id){

        AppState.session.id =
            createSessionId();

    }


    if(!AppState.session.createdAt){

        AppState.session.createdAt =
            nowISO();

    }


    ensureDeviceId();


    AppEvents.emit(
        "session:updated"
    );


    Logger.info(
        "Session module initialized"
    );

}


/* =====================================================
   CREATE RECEIVING SESSION
===================================================== */

function createReceivingSession(){

    AppState.session = {

        ...createEmptySession(),

        id:createSessionId(),

        deviceId:
            ensureDeviceId(),

        role:"LOCAL",

        createdAt:
            nowISO(),

        lastSave:
            null,

        pendingQueue:[]

    };


    saveWorkspaceSnapshot();


    AppEvents.emit(
        "session:updated"
    );


    showToast(
        "New session created",
        "success"
    );


    return AppState.session;

}


/* =====================================================
   INDEXEDDB INITIALIZATION
===================================================== */

function initializeArchiveDatabase(){

    if(SessionEngine.dbReady){

        return Promise.resolve(
            SessionEngine.db
        );

    }


    if(SessionEngine.dbPromise){

        return SessionEngine.dbPromise;

    }


    SessionEngine.dbPromise =
        new Promise(
            (
                resolve,
                reject
            )=>{

                if(
                    !("indexedDB" in window)
                ){

                    reject(
                        new Error(
                            "IndexedDB is not supported"
                        )
                    );

                    return;

                }


                const request =
                    indexedDB.open(
                        APP_CONFIG
                            .database
                            .name,

                        APP_CONFIG
                            .database
                            .version
                    );


                request.onupgradeneeded =
                    function(event){

                        const db =
                            event.target.result;


                        createArchiveStores(
                            db
                        );

                    };


                request.onsuccess =
                    function(event){

                        SessionEngine.db =
                            event.target.result;


                        SessionEngine.dbReady =
                            true;


                        SessionEngine.db
                            .onversionchange =
                            function(){

                                SessionEngine.db
                                    .close();

                                SessionEngine.dbReady =
                                    false;

                            };


                        resolve(
                            SessionEngine.db
                        );

                    };


                request.onerror =
                    function(){

                        reject(
                            request.error
                            ||
                            new Error(
                                "Unable to open IndexedDB"
                            )
                        );

                    };

            }
        );


    return SessionEngine.dbPromise;

}


/* =====================================================
   CREATE INDEXEDDB STORES
===================================================== */

function createArchiveStores(
    db
){

    const stores =
        APP_CONFIG
            .database
            .stores;


    if(
        !db.objectStoreNames
            .contains(
                stores.orders
            )
    ){

        const orderStore =
            db.createObjectStore(
                stores.orders,
                {
                    keyPath:"orderId"
                }
            );


        orderStore.createIndex(
            "closedAt",
            "closedAt",
            {
                unique:false
            }
        );

    }


    if(
        !db.objectStoreNames
            .contains(
                stores.transactions
            )
    ){

        const transactionStore =
            db.createObjectStore(
                stores.transactions,
                {
                    keyPath:"transactionId"
                }
            );


        transactionStore.createIndex(
            "itemCode",
            "itemCode",
            {
                unique:false
            }
        );


        transactionStore.createIndex(
            "dateTime",
            "dateTime",
            {
                unique:false
            }
        );


        transactionStore.createIndex(
            "orderId",
            "orderId",
            {
                unique:false
            }
        );

    }


    if(
        !db.objectStoreNames
            .contains(
                stores.sessions
            )
    ){

        db.createObjectStore(
            stores.sessions,
            {
                keyPath:"id"
            }
        );

    }


    if(
        !db.objectStoreNames
            .contains(
                stores.archive
            )
    ){

        db.createObjectStore(
            stores.archive,
            {
                keyPath:"id"
            }
        );

    }


    if(
        !db.objectStoreNames
            .contains(
                stores.metadata
            )
    ){

        db.createObjectStore(
            stores.metadata,
            {
                keyPath:"key"
            }
        );

    }

}


/* =====================================================
   DB TRANSACTION HELPER
===================================================== */

async function getDatabase(){

    if(
        SessionEngine.dbReady &&
        SessionEngine.db
    ){

        return SessionEngine.db;

    }


    return initializeArchiveDatabase();

}


/* =====================================================
   DB PUT
===================================================== */

async function dbPut(
    storeName,
    value
){

    const db =
        await getDatabase();


    return new Promise(
        (
            resolve,
            reject
        )=>{

            const transaction =
                db.transaction(
                    storeName,
                    "readwrite"
                );


            const store =
                transaction.objectStore(
                    storeName
                );


            const request =
                store.put(
                    deepClone(
                        value
                    )
                );


            request.onsuccess =
                function(){

                    resolve(
                        true
                    );

                };


            request.onerror =
                function(){

                    reject(
                        request.error
                    );

                };

        }
    );

}


/* =====================================================
   DB ADD MANY
===================================================== */

async function dbPutMany(
    storeName,
    values
){

    if(
        !Array.isArray(values) ||
        values.length === 0
    ){

        return true;

    }


    const db =
        await getDatabase();


    return new Promise(
        (
            resolve,
            reject
        )=>{

            const transaction =
                db.transaction(
                    storeName,
                    "readwrite"
                );


            const store =
                transaction.objectStore(
                    storeName
                );


            values.forEach(value=>{

                store.put(
                    deepClone(
                        value
                    )
                );

            });


            transaction.oncomplete =
                function(){

                    resolve(
                        true
                    );

                };


            transaction.onerror =
                function(){

                    reject(
                        transaction.error
                    );

                };

        }
    );

}


/* =====================================================
   DB GET ALL
===================================================== */

async function dbGetAll(
    storeName
){

    const db =
        await getDatabase();


    return new Promise(
        (
            resolve,
            reject
        )=>{

            const transaction =
                db.transaction(
                    storeName,
                    "readonly"
                );


            const store =
                transaction.objectStore(
                    storeName
                );


            const request =
                store.getAll();


            request.onsuccess =
                function(){

                    resolve(
                        request.result
                        ||
                        []
                    );

                };


            request.onerror =
                function(){

                    reject(
                        request.error
                    );

                };

        }
    );

}


/* =====================================================
   DB CLEAR STORE
===================================================== */

async function dbClearStore(
    storeName
){

    const db =
        await getDatabase();


    return new Promise(
        (
            resolve,
            reject
        )=>{

            const transaction =
                db.transaction(
                    storeName,
                    "readwrite"
                );


            const store =
                transaction.objectStore(
                    storeName
                );


            const request =
                store.clear();


            request.onsuccess =
                function(){

                    resolve(
                        true
                    );

                };


            request.onerror =
                function(){

                    reject(
                        request.error
                    );

                };

        }
    );

}


/* =====================================================
   ARCHIVE CURRENT ORDER
===================================================== */

async function closeAndArchiveAllCurrentOrders(orderNumbers,itemHistory){

    const workspace=AppState.workspace;
    const targets=[...new Set((Array.isArray(orderNumbers)?orderNumbers:[])
        .map(number=>normalizeOrderNumber(number))
        .filter(Boolean))];

    if(!workspace || !targets.length){
        return false;
    }

    const activeFiles=Array.isArray(workspace.orderFiles)?workspace.orderFiles:[];
    const missing=targets.filter(target=>!activeFiles.some(file=>
        normalizeOrderNumber(file.documentId||file.orderNumber||"")===target
    ));
    if(missing.length){
        throw new Error("Selected order is not present in the current workspace: "+missing.join(", "));
    }

    if(typeof authRpc!=="function" || !AuthState?.context?.pharmacy_id){
        throw new Error("Cloud pharmacy context is unavailable. Archive was not cleared.");
    }

    const closedAt=nowISO();
    const baseArchiveId=String(workspace.orderId||createOrderId());
    const discrepancySnapshot=window.__pfFinalizedDiscrepancyReport
        ? deepClone(window.__pfFinalizedDiscrepancyReport)
        : null;
    const discrepancyCount=Number(
        discrepancySnapshot?.totalDiscrepancies ||
        discrepancySnapshot?.rows?.length || 0
    );

    /* Receive All is one structural transition. Persist every independent
       archive first, with an order-scoped id, before clearing any local or
       server Current Workspace state. This prevents a partial archive/manifest
       cascade after the History RPC has atomically marked all Orders received. */
    for(const targetOrder of targets){
        const targetFile=activeFiles.find(file=>
            normalizeOrderNumber(file.documentId||file.orderNumber||"")===targetOrder
        );
        const archiveId=baseArchiveId+"::"+targetOrder;
        const archiveRecord={
            orderId:archiveId,
            orderName:targetOrder,
            orderNumber:targetOrder,
            createdAt:workspace.createdAt||closedAt,
            startedAt:workspace.startedAt||workspace.createdAt||closedAt,
            closedAt,
            totalItems:0,
            completedItems:0,
            remainingItems:0,
            overReceivedItems:0,
            manualItems:0,
            totalTransactions:0,
            totalReceivedUnits:0,
            orderFiles:[{
                documentId:targetOrder,
                orderNumber:targetOrder,
                orderDate:targetFile?.orderDate||targetFile?.order_date||targetFile?.documentDate||targetFile?.reportDate||"",
                fromWarehouse:targetFile?.fromWarehouse||targetFile?.from_warehouse||""
            }],
            mappingFiles:[],
            items:[],
            status:"Received",
            sessionId:AppState.session.id,
            deviceId:AppState.session.deviceId,
            discrepancyReport:discrepancyCount>0?discrepancySnapshot:null,
            itemReceivingHistory:itemHistory?.get(targetOrder),
            fullReceivingReport:null
        };

        await authRpc("save_pharmflow_finalized_archive",{
            p_pharmacy_id:AuthState.context.pharmacy_id,
            p_archive_id:archiveId,
            p_order_numbers:[targetOrder],
            p_closed_at:closedAt,
            p_archive_payload:archiveRecord
        });
        await dbPut(APP_CONFIG.database.stores.orders,archiveRecord);
    }

    await restoreHistoricalArchive();

    const deviceId=typeof ensureDeviceId==="function"
        ? ensureDeviceId()
        : AppState?.session?.deviceId;

    if(typeof clearCurrentWorkspace==="function"){
        clearCurrentWorkspace();
    }else{
        AppState.workspace=createEmptyWorkspace();
        resetStatistics?.();
        rebuildStateIndexes?.();
    }
    AppState.session=createEmptySession();
    if(deviceId){ AppState.session.deviceId=deviceId; }
    ensureDeviceId?.();
    deleteWorkspaceSnapshot?.();
    saveWorkspaceSnapshot?.();

    if(typeof clearActiveOrderManifest!=="function" ||
       await clearActiveOrderManifest()!==true){
        throw new Error("Orders were archived, but the Active Order cloud manifest could not be cleared.");
    }

    if(typeof syncCloudWorkspaceAfterFinalize!=="function" ||
       await syncCloudWorkspaceAfterFinalize("Current Workspace finalized and cleared")!==true){
        throw new Error("Orders were archived, but the finalized Current Workspace did not synchronize completely.");
    }

    if(typeof saveApplicationState==="function"){
        saveApplicationState(false);
    }else{
        saveWorkspaceSnapshot?.();
    }

    refreshEntireUI?.();
    AppEvents.emit("archive:updated");
    AppEvents.emit("workspace:cleared");
    navigateTo("dashboard");
    return true;
}

window.closeAndArchiveAllCurrentOrders=closeAndArchiveAllCurrentOrders;

async function closeAndArchiveCurrentOrder(targetOrderNumber,itemHistory){

    const workspace =
        AppState.workspace;

    const targetOrder = typeof normalizeOrderNumber==="function"
        ? normalizeOrderNumber(targetOrderNumber||"")
        : String(targetOrderNumber||"").trim();
    if(!targetOrder){
        showToast("Select one order before Complete Receiving","warning");
        return false;
    }
    const targetFile=(workspace.orderFiles||[]).find(file=>
        normalizeOrderNumber(file.documentId||file.orderNumber||"")===targetOrder
    );
    if(!targetFile){
        throw new Error("Selected order is not present in the current workspace: "+targetOrder);
    }
    const perOrderRows=typeof getPerOrderReceivingRows==="function"
        ? getPerOrderReceivingRows(targetOrder)
        : [];
    const targetItems=perOrderRows.map(row=>({
        itemCode:row["Item Number"]||"",
        itemName:row["Item Name"]||"",
        orderedQty:Number(row["Ordered Qty"]||0),
        receivedQty:Number(row["Received Qty"]||0),
        remainingQty:Math.max(0,Number(row["Ordered Qty"]||0)-Number(row["Received Qty"]||0)),
        category:row["Category"]||"",
        manual:row.issueKey==="manual",
        orderNumbers:[targetOrder]
    }));
    const targetTransactions=(workspace.receivingHistory||[]).filter(tx=>{
        const explicit=normalizeOrderNumber(tx?.selectedOrderNumber||tx?.orderNumber||tx?.orderId||"");
        return explicit===targetOrder;
    });


    if(
        !workspace ||
        workspace.orderData.length === 0
    ){

        showToast(
            "No current order to archive",
            "warning"
        );

        return false;

    }


    showLoading(
        "Closing and archiving current order..."
    );


    try{

        const closedAt =
            nowISO();


        const totalReceivedUnits =
            getCurrentOrderReceivedUnits();


        const minimalOrderFile={
            documentId:targetOrder,
            orderNumber:targetOrder,
            orderDate:targetFile?.orderDate||targetFile?.order_date||targetFile?.documentDate||targetFile?.reportDate||"",
            fromWarehouse:targetFile?.fromWarehouse||targetFile?.from_warehouse||""
        };

        const discrepancySnapshot=window.__pfFinalizedDiscrepancyReport
            ? deepClone(window.__pfFinalizedDiscrepancyReport)
            : null;
        const discrepancyCount=Number(discrepancySnapshot?.totalDiscrepancies||discrepancySnapshot?.rows?.length||0);

        /* B10 Clean 4 — minimal historical retention.
           Receiving completion keeps only operational identity/date plus a
           discrepancy snapshot when a difference exists. Source files,
           photos, per-item workspace rows and receiving transaction history
           are intentionally not retained in the finalized archive payload. */
        const archiveRecord = {
            orderId:workspace.orderId||createOrderId(),
            orderName:targetOrder,
            orderNumber:targetOrder,
            createdAt:workspace.createdAt||closedAt,
            startedAt:workspace.startedAt||workspace.createdAt||closedAt,
            closedAt,
            totalItems:0,
            completedItems:0,
            remainingItems:0,
            overReceivedItems:0,
            manualItems:0,
            totalTransactions:0,
            totalReceivedUnits:0,
            orderFiles:[minimalOrderFile],
            mappingFiles:[],
            items:[],
            status:"Received",
            sessionId:AppState.session.id,
            deviceId:AppState.session.deviceId,
            discrepancyReport:discrepancyCount>0?discrepancySnapshot:null,
            itemReceivingHistory:itemHistory,
            fullReceivingReport:null
        };

        /* Phase 2C.10.1: finalized archive is saved server-side BEFORE
           clearing this PC. This is the cross-PC authoritative copy. */
        if(
            typeof authRpc==="function" &&
            typeof AuthState!=="undefined" &&
            AuthState.context?.pharmacy_id
        ){
            const orderNumbers = Array.from(
                new Set(
                    [targetOrder]
                )
            );

            await authRpc("save_pharmflow_finalized_archive",{
                p_pharmacy_id:AuthState.context.pharmacy_id,
                p_archive_id:String(archiveRecord.orderId),
                p_order_numbers:orderNumbers,
                p_closed_at:closedAt,
                p_archive_payload:archiveRecord
            });
        }else{
            throw new Error("Cloud pharmacy context is unavailable. Archive was not cleared.");
        }


        await dbPut(
            APP_CONFIG.database.stores.orders,
            archiveRecord
        );

        await restoreHistoricalArchive();


        /* 2C.11.4.5 — Finalize is ORDER-SCOPED. Remove only the selected
           order from Current Workspace; other active orders must survive. */
        let sourceRows=[];
        if(typeof getOriginalUploadedOrderSnapshot==="function"){
            try{ sourceRows=await getOriginalUploadedOrderSnapshot(targetOrder)||[]; }catch(_){ sourceRows=[]; }
        }
        /* Remove only quantities transactionally attributed to the finalized order
           so they cannot leak/reallocate into another still-active order. */
        targetTransactions.forEach(tx=>{
            const code=normalizeItemCode(tx?.itemCode||"");
            const item=typeof getItemByCode==="function"?getItemByCode(code):null;
            if(!item)return;
            item.receivedQty=Math.max(0,Number(item.receivedQty||0)-Number(tx?.quantity||0));
            if(typeof updateItemCalculatedFields==="function")updateItemCalculatedFields(item);
        });

        sourceRows.forEach(row=>{
            const code=normalizeItemCode(row.item_code||row.itemCode||"");
            const item=typeof getItemByCode==="function"?getItemByCode(code):null;
            if(!item)return;
            item.orderedQty=Math.max(0,Number(item.orderedQty||0)-Number(row.ordered_qty??row.orderedQty??0));
            if(Array.isArray(item.orderNumbers)){
                item.orderNumbers=item.orderNumbers.filter(n=>normalizeOrderNumber(n)!==targetOrder);
            }
            if(typeof updateItemCalculatedFields==="function")updateItemCalculatedFields(item);
        });
        workspace.orderFiles=(workspace.orderFiles||[]).filter(file=>
            normalizeOrderNumber(file.documentId||file.orderNumber||"")!==targetOrder
        );
        workspace.receivingHistory=(workspace.receivingHistory||[]).filter(tx=>!targetTransactions.includes(tx));
        workspace.orderData=(workspace.orderData||[]).filter(item=>
            !(Number(item.orderedQty||0)<=0 && Number(item.receivedQty||0)<=0 && item.manual!==true)
        );
        const remainingOrders=workspace.orderFiles
            .map(file=>normalizeOrderNumber(file.documentId||file.orderNumber||""))
            .filter(Boolean);

        if(remainingOrders.length){
            workspace.selectedOrderNumbers=remainingOrders.slice();
            workspace.selectedOrderNumber=
                remainingOrders.length===1
                    ? remainingOrders[0]
                    : "ALL";
            workspace.orderName=
                remainingOrders.length===1
                    ? remainingOrders[0]
                    : remainingOrders.join(" + ");
            workspace.active=true;

            /*
               Cloud total scans is a CURRENT-workspace metric. Do not retain
               finalized-order scans after order-scoped finalize.
            */
            if(AppState?.session?.cloud===true){
                AppState.session.cloudTotalScans=
                    Array.isArray(workspace.receivingHistory)
                        ? workspace.receivingHistory.length
                        : 0;
            }

            if(typeof rebuildStateIndexes==="function")rebuildStateIndexes();
            if(typeof recalculateStatistics==="function")recalculateStatistics();
        }else{
            /*
               Last active Order finalized:
               reset only the CURRENT operational domain to a true empty state.
               Historical Archive, Global GTIN, Returns Archive and account
               context are untouched.
            */
            const deviceId=
                typeof ensureDeviceId==="function"
                    ? ensureDeviceId()
                    : AppState?.session?.deviceId;

            if(typeof clearCurrentWorkspace==="function"){
                clearCurrentWorkspace();
            }else{
                AppState.workspace=createEmptyWorkspace();
                resetStatistics?.();
                rebuildStateIndexes?.();
            }

            AppState.session=createEmptySession();

            if(deviceId){
                AppState.session.deviceId=deviceId;
            }

            ensureDeviceId?.();

            deleteWorkspaceSnapshot?.();
            saveWorkspaceSnapshot?.();
        }

        /*
           FINALIZE MUST UPDATE BOTH SERVER AUTHORITIES BEFORE SUCCESS:
           1) structural Active Order Manifest
           2) compatibility/full Cloud Workspace snapshot

           This is the root fix for finalized Orders/statistics surviving
           sign-in until Reset Current Workspace was performed.
        */
        if(remainingOrders.length){
            if(typeof saveActiveOrderManifest!=="function"){
                throw new Error(
                    "Order was archived, but Active Order cloud synchronization is unavailable."
                );
            }

            const manifestSaved=await saveActiveOrderManifest({silent:true});

            if(manifestSaved!==true){
                throw new Error(
                    "Order was archived, but the remaining Active Orders could not be synchronized."
                );
            }
        }else{
            if(typeof clearActiveOrderManifest!=="function"){
                throw new Error(
                    "Order was archived, but the Active Order cloud manifest could not be cleared."
                );
            }

            const manifestCleared=await clearActiveOrderManifest();

            if(manifestCleared!==true){
                throw new Error(
                    "Order was archived, but the finalized order could not be removed from the Active Order Manifest."
                );
            }
        }

        if(typeof syncCloudWorkspaceAfterFinalize!=="function"){
            throw new Error(
                "Order was archived, but finalized workspace persistence is unavailable."
            );
        }

        const fullWorkspaceSynced=
            await syncCloudWorkspaceAfterFinalize(
                remainingOrders.length
                    ? "Remaining Active Orders synchronized"
                    : "Current Workspace finalized and cleared"
            );

        if(fullWorkspaceSynced!==true){
            throw new Error(
                "Order was archived, but the finalized Current Workspace did not synchronize completely. Do not continue until refresh/recovery."
            );
        }

        /*
           Local persistence is written only AFTER both server authorities
           accepted the post-finalize state.
        */
        if(typeof saveApplicationState==="function"){
            saveApplicationState(false);
        }else{
            saveWorkspaceSnapshot?.();
        }

        refreshEntireUI?.();

        AppEvents.emit(
            "archive:updated"
        );


        AppEvents.emit(
            "workspace:cleared"
        );


        if(!(workspace.orderFiles||[]).length){
            navigateTo("dashboard");
        }


        showToast(
            targetOrder+" archived successfully",
            "success"
        );


        return true;

    }
    catch(error){

        Logger.error(
            "Archive failed",
            error
        );


        showToast(
            "Unable to archive current order",
            "error"
        );


        return false;

    }
    finally{

        hideLoading();


        focusScannerInput();

    }

}


/* =====================================================
   RESTORE HISTORICAL ARCHIVE
===================================================== */

/* One archive read at a time. A caller arriving during a read that changes
   data (finalize, delete, reset) gets one follow-up read after it, so it never
   receives a result fetched before its own change. Passive refreshers pass
   {ifNotLoaded:true} and do nothing once the cloud archive of the current
   pharmacy is loaded or loading. */
let historicalArchiveRestore=null;
let historicalArchiveRestoreAgain=null;

function historicalArchiveLoadedForCurrentPharmacy(){
    const pharmacy=typeof AuthState!=="undefined"?AuthState.context?.pharmacy_id:null;
    return !!pharmacy && AppState?.archive?.cloudLoadedPharmacyId===pharmacy;
}

function restoreHistoricalArchive(options={}){
    const pharmacy=typeof AuthState!=="undefined"?AuthState.context?.pharmacy_id||null:null;
    if(options?.ifNotLoaded===true){
        // Join a read already running for this pharmacy, or reuse the loaded
        // archive; a read started before sign-in (local cache) is not enough.
        if(historicalArchiveRestore && historicalArchiveRestore.pharmacy===pharmacy) return historicalArchiveRestore;
        if(!historicalArchiveRestore && historicalArchiveLoadedForCurrentPharmacy()) return Promise.resolve(true);
        if(historicalArchiveRestore) return historicalArchiveRestore.catch(()=>false).then(()=>restoreHistoricalArchive(options));
    }
    if(historicalArchiveRestore){
        if(!historicalArchiveRestoreAgain){
            historicalArchiveRestoreAgain=historicalArchiveRestore
                .catch(()=>false)
                .then(()=>{historicalArchiveRestoreAgain=null;return restoreHistoricalArchive();});
        }
        return historicalArchiveRestoreAgain;
    }
    const current=restoreHistoricalArchiveNow().finally(()=>{
        if(historicalArchiveRestore===current) historicalArchiveRestore=null;
    });
    current.pharmacy=pharmacy;
    historicalArchiveRestore=current;
    return current;
}

function historicalArchiveSignature(orders,transactions,source){
    return JSON.stringify([
        source,
        (orders||[]).map(order=>[order?.id||order?.archiveId||order?.orderNumber||"",order?.closedAt||order?.createdAt||"",(order?.discrepancyReport?.rows||[]).length]),
        (transactions||[]).length
    ]);
}

async function restoreHistoricalArchiveNow(){
    try{
        let cloudOrders = null;
        const requestedPharmacy=typeof AuthState!=="undefined"?AuthState.context?.pharmacy_id||null:null;

        if(
            navigator.onLine &&
            typeof authRpc==="function" &&
            typeof AuthState!=="undefined" &&
            AuthState.context?.pharmacy_id
        ){
            try{
                const rows=await authRpc("list_pharmflow_finalized_archives",{
                    p_pharmacy_id:AuthState.context.pharmacy_id
                });

                cloudOrders=(Array.isArray(rows)?rows:[])
                    .map(row=>row?.archive_payload)
                    .filter(Boolean);

                /* Once the cloud archive migration exists, it is authoritative.
                   Replace the browser's stale order store rather than merging it. */
                await dbClearStore(APP_CONFIG.database.stores.orders);

                for(const order of cloudOrders){
                    await dbPut(APP_CONFIG.database.stores.orders,order);
                }

            }catch(error){
                Logger.warn("Cloud finalized archive unavailable; using local cache",error);
                cloudOrders=null;
            }
        }

        const orders = cloudOrders !== null
            ? cloudOrders
            : await dbGetAll(APP_CONFIG.database.stores.orders);

        const transactions =
            await dbGetAll(
                APP_CONFIG.database.stores.transactions
            );

        AppState.archive.orders =
            (orders||[]).sort(
                (a,b)=>
                    new Date(b.closedAt||b.createdAt||0)
                    -
                    new Date(a.closedAt||a.createdAt||0)
            );

        AppState.archive.transactions =
            transactions.sort(
                (a,b)=>new Date(b.dateTime||0)-new Date(a.dateTime||0)
            );

        const source=cloudOrders!==null ? "cloud:"+requestedPharmacy : "local-cache";
        AppState.archive.cloudLoadedPharmacyId = cloudOrders!==null ? requestedPharmacy : null;
        AppState.archive.settledFor = requestedPharmacy||"local";
        const signature=historicalArchiveSignature(AppState.archive.orders,AppState.archive.transactions,source);
        const unchanged=AppState.archive.signature===signature;
        AppState.archive.signature=signature;

        // Re-reading an unchanged archive must not re-render every screen.
        if(!unchanged) AppEvents.emit("archive:updated");

        Logger.info("Historical archive restored",{
            orders:AppState.archive.orders.length,
            transactions:AppState.archive.transactions.length,
            source:cloudOrders!==null ? "cloud" : "local-cache"
        });

        return true;
    }
    catch(error){
        Logger.error("Unable to restore archive",error);
        const scope=(typeof AuthState!=="undefined"?AuthState.context?.pharmacy_id:null)||"local";
        if(AppState?.archive && AppState.archive.settledFor!==scope){
            AppState.archive.settledFor=scope;
            AppEvents.emit("archive:updated");
        }
        return false;
    }
}

/* =====================================================
   DELETE ALL HISTORY
===================================================== */

async function deleteAllHistoricalData(){

    const phrase=window.prompt(
        "Type DELETE to permanently remove all received order history for this pharmacy.\n\nCurrent Active Orders, Global GTIN Master, Returns Archive, and users are not affected.",
        ""
    );

    if(phrase===null){
        return false;
    }

    /* Root fix B10 Clean 5: the destructive phrase is semantically exact but
       case/extra whitespace is not meaningful.  Older code silently returned
       when the user typed e.g. "Delete All Historical Data", making it look
       like the delete succeeded while the lifecycle row correctly survived. */
    const normalizedConfirmation=String(phrase)
        .trim()
        .replace(/\s+/g," ")
        .toUpperCase();

    if(normalizedConfirmation!=="DELETE"){
        showToast(
            "Historical data was not deleted — confirmation phrase did not match.",
            "warning",
            9000
        );
        return false;
    }

    const pharmacyId=AuthState?.context?.pharmacy_id||"";
    if(!pharmacyId || typeof authRpc!=="function"){
        showToast(
            "Pharmacy cloud context is unavailable. Sign in again before deleting historical data.",
            "error",
            10000
        );
        return false;
    }

    showLoading("Deleting and verifying historical data on Supabase...");

    try{
        /* Phase 2C.10.4.6 — ONE tenant-scoped database transaction is the
           authority. Do not split Historical Orders and Finalized Archives
           into independent delete calls. */
        const rawReceipt=await authRpc(
            "delete_all_pharmflow_historical_data_v2",
            {
                p_pharmacy_id:pharmacyId,
                p_confirmation:"DELETE ALL HISTORICAL DATA"
            }
        );

        const receipt=Array.isArray(rawReceipt)
            ? (rawReceipt[0]||{})
            : (rawReceipt||{});

        if(receipt.success!==true){
            throw new Error("Supabase did not confirm Historical Data deletion");
        }

        if(
            Number(receipt.remaining_historical_orders||0)!==0 ||
            Number(receipt.remaining_finalized_archives||0)!==0
        ){
            throw new Error(
                "Historical deletion verification failed on Supabase"
            );
        }

        /* Independent read-back closes the lifecycle/duplicate-protection loop.
           A success UI is shown only after Supabase confirms no historical
           lifecycle/archive rows remain for this pharmacy. */
        const rawVerification=await authRpc(
            "verify_pharmflow_historical_state_v2",
            {p_pharmacy_id:pharmacyId}
        );
        const verification=Array.isArray(rawVerification)
            ? (rawVerification[0]||{})
            : (rawVerification||{});

        if(verification.historical_data_empty!==true){
            throw new Error(
                "Historical deletion read-back failed — historical order lock still exists"
            );
        }

        /* Clear only browser-side HISTORICAL stores after the server has
           committed and verified. Current workspace/order state is untouched. */
        await dbClearStore(APP_CONFIG.database.stores.orders);
        await dbClearStore(APP_CONFIG.database.stores.transactions);
        await dbClearStore(APP_CONFIG.database.stores.sessions);
        await dbClearStore(APP_CONFIG.database.stores.archive);

        AppState.archive.orders=[];
        AppState.archive.transactions=[];

        if(typeof OrderLifecycleEngine!=="undefined"){
            const lifecycleRows=await authRpc(
                "list_pharmflow_orders",
                {p_pharmacy_id:pharmacyId}
            );
            OrderLifecycleEngine.records=Array.isArray(lifecycleRows)
                ? lifecycleRows
                : [];
            renderOrderLifecycleRegistry?.();
        }

        AppEvents.emit("archive:updated");
        refreshEntireUI?.();
        refreshArchiveUI?.();
        refreshOpenOrderStatusReport?.();
        renderOrderLifecycleRegistry?.();
        hideLoading();

        const deletedOrders=Number(receipt.historical_orders_deleted||0);
        const deletedArchives=Number(receipt.finalized_archives_deleted||0);
        const preservedActive=Number(receipt.active_orders_preserved||0);

        const successMessage=
            "Historical Receiving Data deleted successfully · "+
            "Orders removed: "+deletedOrders+
            " · Reports removed: "+deletedArchives+
            " · Active orders preserved: "+preservedActive;

        const persistentReceipt=document.getElementById("historicalDeleteReceipt");
        if(persistentReceipt){
            persistentReceipt.textContent=successMessage;
            persistentReceipt.className="operationReceipt success";
            persistentReceipt.hidden=false;
        }

        showToast(successMessage,"success",12000);
        if(typeof showPharmFlowOperationReceipt==="function"){
            showPharmFlowOperationReceipt(successMessage,"success");
        }

        /* Non-critical UI/source refreshes occur only after the authoritative
           receipt is visible. They cannot change the deletion outcome. */
        Promise.resolve().then(async()=>{
            try{
                if(typeof refreshItemTransferOrderOptions==="function"){
                    await Promise.resolve(refreshItemTransferOrderOptions());
                }
            }catch(error){
                Logger.warn("Post-history-delete Item Transfer refresh failed",error);
            }

            try{
                if(typeof refreshMasterGTINUI==="function"){
                    refreshMasterGTINUI();
                }
            }catch(_){ }
        });

        return true;
    }
    catch(error){
        Logger.error("Historical data deletion failed",error);
        hideLoading();

        const failureMessage=error?.message||"Unable to delete historical data";
        const persistentReceipt=document.getElementById("historicalDeleteReceipt");
        if(persistentReceipt){
            persistentReceipt.textContent=failureMessage;
            persistentReceipt.className="operationReceipt error";
            persistentReceipt.hidden=false;
        }

        showToast(failureMessage,"error",12000);
        return false;
    }
}

/* =====================================================
   PREPARE ZEBRA WORK FILE

   The PC exports only the current order and the GTIN
   mappings required for that order. Receiving quantities
   and transaction history are intentionally reset so the
   Zebra records only its own work. The PC later merges
   those transactions by unique Transaction ID.
===================================================== */

function prepareZebraWorkFile(){

    const items =
        AppState.workspace.orderData;

    if(!Array.isArray(items) || items.length === 0){

        showToast(
            "Load an order before preparing a Zebra file",
            "warning"
        );

        return false;
    }

    const orderCodes =
        new Set(
            items
                .map(item=>
                    normalizeItemCode(item.itemCode)
                )
                .filter(Boolean)
        );

    const zebraItems =
        items.map(item=>{

            const clean = deepClone(item);

            clean.receivedQty = 0;
            clean.remainingQty =
                toNumber(clean.orderedQty,0);
            clean.status =
                APP_CONFIG.statuses.pending;

            return clean;
        });

    const zebraMappings =
        AppState.workspace.mappingData
            .filter(mapping=>
                orderCodes.has(
                    normalizeItemCode(mapping.itemCode)
                )
            )
            .map(mapping=>
                deepClone(mapping)
            );

    const workFileId =
        createUniqueId("ZWORK");

    const payload = {

        type:
            APP_CONFIG.session.workFileType,

        version:
            APP_CONFIG.session.fileVersion,

        workFileId:
            workFileId,

        preparedAt:
            nowISO(),

        parentSessionId:
            AppState.session.id,

        orderId:
            AppState.workspace.orderId,

        orderName:
            AppState.workspace.orderName,

        orderFiles:
            deepClone(
                AppState.workspace.orderFiles || []
            ),

        orderData:
            zebraItems,

        mappingData:
            zebraMappings,

        instructions:{
            mode:"ZEBRA_OFFLINE",
            mergeByTransactionId:true,
            defaultScanQty:1
        }
    };

    const safeOrder =
        toSafeString(
            AppState.workspace.orderName ||
            AppState.workspace.orderId ||
            "Order"
        )
        .replace(/[^A-Za-z0-9_-]+/g,"_")
        .slice(0,50);

    const fileName =
        APP_CONFIG.session.workFilePrefix +
        "_" + safeOrder +
        "_" + dateOnlyISO() +
        APP_CONFIG.session.fileExtension;

    downloadJSON(
        payload,
        fileName
    );

    showToast(
        "Zebra work file prepared — " +
        zebraItems.length +
        " items",
        "success"
    );

    return payload;
}


/* =====================================================
   ZEBRA WORK FILE SELECTION
===================================================== */

async function handleZebraWorkFileSelection(event){

    const input = event.target;
    const files = Array.from(input.files || []);

    input.value = "";

    if(files.length === 0){
        return;
    }

    if(
        AppState.workspace.receivingHistory.length > 0
    ){

        const continueImport =
            window.confirm(
                "This device already has receiving activity. " +
                "Export the current Zebra Session first if you need it. " +
                "Continue and replace this local workspace?"
            );

        if(!continueImport){
            return false;
        }
    }

    showLoading(
        "Loading Zebra work file..."
    );

    try{

        const payload =
            await readJSONFile(files[0]);

        const result =
            importZebraWorkFile(payload);

        showToast(
            "Zebra order loaded — ready to scan",
            "success"
        );

        return result;
    }
    catch(error){

        Logger.error(
            "Zebra work file import failed",
            error
        );

        showToast(
            error && error.message
            ? error.message
            : "Invalid Zebra work file",
            "error"
        );

        return false;
    }
    finally{

        hideLoading();
        focusScannerInput();
    }
}


/* =====================================================
   IMPORT ZEBRA WORK FILE
===================================================== */

function importZebraWorkFile(payload){

    if(
        !payload ||
        payload.type !==
            APP_CONFIG.session.workFileType ||
        !Array.isArray(payload.orderData) ||
        !Array.isArray(payload.mappingData)
    ){

        throw new Error(
            "This is not a valid Zebra work file"
        );
    }

    const localDeviceId =
        ensureDeviceId();

    const workspace =
        createEmptyWorkspace();

    workspace.orderId =
        toSafeString(payload.orderId) ||
        createOrderId();

    workspace.orderName =
        toSafeString(payload.orderName);

    workspace.createdAt =
        nowISO();

    workspace.startedAt =
        nowISO();

    workspace.active = true;

    workspace.orderFiles =
        deepClone(payload.orderFiles || []);

    workspace.mappingFiles = [];

    workspace.orderData =
        payload.orderData.map(item=>{

            const clean = deepClone(item);

            clean.receivedQty = 0;
            clean.remainingQty =
                toNumber(clean.orderedQty,0);
            clean.status =
                APP_CONFIG.statuses.pending;

            return clean;
        });

    workspace.mappingData =
        deepClone(payload.mappingData);

    workspace.receivingHistory = [];
    workspace.lastScan = null;

    AppState.workspace = workspace;

    AppState.session = {

        ...createEmptySession(),

        id:
            createSessionId(),

        deviceId:
            localDeviceId,

        role:
            "ZEBRA",

        parentSessionId:
            toSafeString(
                payload.parentSessionId
            ),

        workFileId:
            toSafeString(
                payload.workFileId
            ),

        createdAt:
            nowISO(),

        lastSave:null,
        pendingQueue:[]
    };

    rebuildStateIndexes();
    recalculateStatistics();
    saveWorkspaceSnapshot();

    AppEvents.emit(
        "state:restored"
    );

    AppEvents.emit(
        "session:updated"
    );

    if(
        typeof setZebraInterfaceMode ===
        "function"
    ){

        setZebraInterfaceMode(true);
    }

    if(
        typeof navigateTo ===
        "function"
    ){

        navigateTo(
            "dashboard",
            {
                save:false,
                closeSidebar:true,
                focusScanner:true
            }
        );
    }

    return {
        items:workspace.orderData.length,
        mappings:workspace.mappingData.length,
        orderId:workspace.orderId
    };
}


/* =====================================================
   ZEBRA SESSION SUMMARY
===================================================== */

function getZebraSessionSummary(){

    const history =
        AppState.workspace.receivingHistory || [];

    const units =
        history.reduce(
            (sum,transaction)=>
                sum + toNumber(transaction.quantity,0),
            0
        );

    return {
        transactions:history.length,
        units:units,
        role:AppState.session.role,
        orderId:AppState.workspace.orderId
    };
}


/* =====================================================
   EXPORT ZEBRA SESSION
===================================================== */

function exportZebraSession(){

    const transactions =
        AppState.workspace
            .receivingHistory;


    if(
        !transactions ||
        transactions.length === 0
    ){

        showToast(
            "No receiving transactions to export",
            "warning"
        );

        return false;

    }


    const payload = {

        type:
            APP_CONFIG.session.sessionFileType,

        version:
            APP_CONFIG
                .session
                .fileVersion,

        exportedAt:
            nowISO(),

        sessionId:
            AppState.session.id,

        deviceId:
            AppState.session.deviceId,

        orderId:
            AppState.workspace.orderId,

        orderName:
            AppState.workspace.orderName,

        parentSessionId:
            AppState.session.parentSessionId,

        workFileId:
            AppState.session.workFileId,

        role:
            AppState.session.role,

        transactions:
            deepClone(
                transactions
            )

    };


    const fileName =
        APP_CONFIG
            .session
            .exportPrefix
        +
        "_"
        +
        dateOnlyISO()
        +
        "_"
        +
        toSafeString(
            AppState.session
                .deviceId
        )
        .replace(
            /[^A-Za-z0-9_-]/g,
            ""
        )
        +
        APP_CONFIG
            .session
            .fileExtension;


    downloadJSON(
        payload,
        fileName
    );


    showToast(
        "Zebra session exported",
        "success"
    );


    return true;

}


/* =====================================================
   ZEBRA FILE SELECTION
===================================================== */

async function handleZebraSessionSelection(
    event
){

    const input =
        event.target;


    const files =
        Array.from(
            input.files || []
        );


    input.value = "";


    if(files.length === 0){
        return;
    }


    const file =
        files[0];


    showLoading(
        "Merging Zebra session..."
    );


    try{

        const payload =
            await readJSONFile(
                file
            );


        const result =
            mergeZebraSessionData(
                payload
            );


        showToast(

            "Merge completed — New: " +
            result.imported +
            ", Duplicates/Skipped: " +
            result.skipped +
            ", Items updated: " +
            result.itemsUpdated,

            "success"

        );


        return result;

    }
    catch(error){

        Logger.error(
            "Zebra session merge failed",
            error
        );


        showToast(
            "Invalid Zebra session file",
            "error"
        );


        return false;

    }
    finally{

        hideLoading();


        focusScannerInput();

    }

}


/* =====================================================
   READ JSON FILE
===================================================== */

function readJSONFile(
    file
){

    return new Promise(
        (
            resolve,
            reject
        )=>{

            const reader =
                new FileReader();


            reader.onload =
                function(event){

                    try{

                        resolve(
                            JSON.parse(
                                event.target.result
                            )
                        );

                    }
                    catch(error){

                        reject(
                            error
                        );

                    }

                };


            reader.onerror =
                function(){

                    reject(
                        new Error(
                            "Unable to read session file"
                        )
                    );

                };


            reader.readAsText(
                file
            );

        }
    );

}


/* =====================================================
   MERGE ZEBRA SESSION
===================================================== */

function mergeZebraSessionData(
    payload
){

    if(
        !payload ||
        (
            payload.type &&
            payload.type !==
                APP_CONFIG.session.sessionFileType
        ) ||
        !Array.isArray(
            payload.transactions
        )
    ){

        throw new Error(
            "Invalid Zebra session format"
        );

    }


    if(
        payload.orderId &&
        AppState.workspace.orderId &&
        payload.orderId !==
            AppState.workspace.orderId
    ){

        throw new Error(
            "This Zebra session belongs to a different order"
        );

    }


    let imported = 0;

    let skipped = 0;

    let missingItems = 0;

    const affectedItems =
        new Set();


    payload.transactions
        .forEach(transaction=>{

            const transactionId =
                transaction
                    .transactionId;


            if(
                transactionId &&
                AppState.indexes
                    .transactionIds
                    .has(
                        transactionId
                    )
            ){

                skipped++;

                return;

            }


            const item =
                getItemByCode(
                    transaction.itemCode
                );


            if(!item){

                missingItems++;

                skipped++;

                return;

            }


            const quantity =
                toNumber(
                    transaction.quantity,
                    0
                );


            if(
                !Number.isFinite(quantity) ||
                quantity === 0
            ){

                skipped++;

                return;

            }


            const previousReceived =
                toNumber(
                    item.receivedQty,
                    0
                );


            item.receivedQty =
                Math.max(
                    0,
                    previousReceived +
                    quantity
                );


            item.remainingQty =
                calculateRemainingQty(
                    item.orderedQty,
                    item.receivedQty
                );


            item.status =
                calculateItemStatus(
                    item
                );


            const mergedTransaction =
                addReceivingTransaction({

                    ...transaction,

                    transactionId:
                        transactionId
                        ||
                        createTransactionId(),

                    orderId:
                        AppState.workspace
                            .orderId,

                    source:
                        APP_CONFIG
                            .transactionSources
                            .zebraMerge,

                    deviceId:
                        transaction.deviceId
                        ||
                        payload.deviceId
                        ||
                        "ZEBRA"

                });


            if(!mergedTransaction){

                item.receivedQty =
                    previousReceived;


                item.remainingQty =
                    calculateRemainingQty(
                        item.orderedQty,
                        item.receivedQty
                    );


                item.status =
                    calculateItemStatus(
                        item
                    );


                skipped++;

                return;

            }


            imported++;

            affectedItems.add(
                normalizeItemCode(
                    transaction.itemCode
                )
            );

        });


    recalculateStatistics();


    AppEvents.emit(
        "receiving:updated"
    );


    AppEvents.emit(
        "session:updated"
    );


    saveWorkspaceSnapshot();


    if(missingItems > 0){

        Logger.warn(
            "Zebra merge skipped missing items:",
            missingItems
        );

    }


    return {

        imported:
            imported,

        skipped:
            skipped,

        missingItems:
            missingItems,

        itemsUpdated:
            affectedItems.size,

        sourceDevice:
            payload.deviceId || "ZEBRA",

        sourceSession:
            payload.sessionId || ""

    };

}


/* =====================================================
   HISTORICAL SEARCHABLE ITEMS
===================================================== */

function getHistoricalSearchableItems(searchText=""){

    const itemMap =
        new Map();


    /*
       Current order items
    */

    AppState.workspace
        .orderData
        .forEach(item=>{

            const code =
                normalizeItemCode(
                    item.itemCode
                );


            if(!code){
                return;
            }


            itemMap.set(
                code,
                {

                    itemCode:
                        code,

                    itemName:
                        toSafeString(
                            item.itemName
                        )

                }
            );

        });


    /*
       Historical transactions
    */

    AppState.archive
        .transactions
        .forEach(transaction=>{

            const code =
                normalizeItemCode(
                    transaction.itemCode
                );


            if(!code){
                return;
            }


            if(
                !itemMap.has(
                    code
                )
            ){

                itemMap.set(
                    code,
                    {

                        itemCode:
                            code,

                        itemName:
                            toSafeString(
                                transaction
                                    .itemName
                            )

                    }
                );

            }

        });


    return sortByItemName(
        Array.from(
            itemMap.values()
        ).filter(item=>!searchText || itemMatchesSearch(item,searchText))
    );

}


/* =====================================================
   SESSION SUMMARY
===================================================== */

function getSessionSummary(){

    return {

        sessionId:
            AppState.session.id,

        deviceId:
            AppState.session.deviceId,

        orderId:
            AppState.workspace.orderId,

        currentTransactions:
            AppState.workspace
                .receivingHistory
                .length,

        archivedOrders:
            AppState.archive
                .orders
                .length,

        archivedTransactions:
            AppState.archive
                .transactions
                .length

    };

}


/* =====================================================
   END SESSION ENGINE
===================================================== */

/* =====================================================
   PHASE 2C.5.3 — DELETE ONE ARCHIVED ORDER LOCALLY
===================================================== */
async function dbDeleteKey(storeName,key){
    const db=await getDatabase();
    return new Promise((resolve,reject)=>{
        const transaction=db.transaction(storeName,"readwrite");
        const store=transaction.objectStore(storeName);
        const request=store.delete(key);
        request.onsuccess=()=>resolve(true);
        request.onerror=()=>reject(request.error);
    });
}

async function dbDeleteWhere(storeName,predicate){
    const db=await getDatabase();
    return new Promise((resolve,reject)=>{
        const transaction=db.transaction(storeName,"readwrite");
        const store=transaction.objectStore(storeName);
        const request=store.openCursor();
        request.onsuccess=event=>{
            const cursor=event.target.result;
            if(!cursor){return;}
            try{
                if(predicate(cursor.value)){cursor.delete();}
                cursor.continue();
            }catch(error){reject(error);}
        };
        request.onerror=()=>reject(request.error);
        transaction.oncomplete=()=>resolve(true);
        transaction.onerror=()=>reject(transaction.error);
    });
}

async function deleteArchivedOrderLocalData(internalOrderId){
    const stores=APP_CONFIG.database.stores;
    await dbDeleteWhere(stores.transactions,row=>toSafeString(row&&row.orderId)===toSafeString(internalOrderId));
    await dbDeleteWhere(stores.sessions,row=>toSafeString(row&&row.orderId)===toSafeString(internalOrderId));
    await dbDeleteKey(stores.orders,internalOrderId);
    await restoreHistoricalArchive();
    AppEvents.emit("archive:updated");
    return true;
}
window.deleteArchivedOrderLocalData=deleteArchivedOrderLocalData;
