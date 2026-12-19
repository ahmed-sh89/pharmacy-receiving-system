"use strict";

/* =====================================================
   PHARMACY RECEIVING SYSTEM V3
   SMART UI ENGINE
===================================================== */

/* Startup render gate: while the protected workspace is booting (hidden
   behind workspaceBooting/authLocked), full-screen renders requested by
   archive, manifest, ledger and module events are recorded instead of
   executed. Startup renders once, after the authoritative state settles.
   Outside startup the gate is open and every render runs immediately. */
const PharmFlowRenderGate={
    depth:0,
    pending:false,
    suspend(){this.depth+=1;},
    resume(){
        this.depth=Math.max(0,this.depth-1);
        if(this.depth||!this.pending)return false;
        this.pending=false;
        return true;
    },
    defer(){
        if(!this.depth)return false;
        this.pending=true;
        return true;
    },
    // The single startup render: runs now and clears what it covers.
    renderNow(render){
        const depth=this.depth;
        this.depth=0;this.pending=false;
        try{return render?.();}finally{this.depth=depth;}
    },
    get suspended(){return this.depth>0;}
};
if(typeof window!=="undefined")window.PharmFlowRenderGate=PharmFlowRenderGate;

const UI = {

    initialized:false,

    elements:{},

    confirmCallback:null,
    confirmResolve:null,

    searchResults:[],

    reportSearchResults:[],

    receivingFilters:{
        issues:new Set(["not_received","partial","received_any","over","manual"]),
        category:"all",
        classification:{groups:[],categories:[],subCategories:[]},
        search:""
    },

    smartScan:{
        container:null,
        results:null,
        selectedItem:null,
        quantity:1
    }

};


/* =====================================================
   CACHE ELEMENTS
===================================================== */

function cacheUIElements(){

    UI.elements = {

        pageTitle:
            document.getElementById("pageTitle"),

        pageSubtitle:
            document.getElementById("pageSubtitle"),

        headerOrderId:
            document.getElementById("headerOrderId"),

        headerSessionId:
            document.getElementById("headerSessionId"),

        systemStatus:
            document.getElementById("systemStatus"),

        barcodeInput:
            document.getElementById("barcodeInput"),

        scanBox:
            document.getElementById("scanBox"),

        scanStatusBadge:
            document.getElementById("scanStatusBadge"),

        statTotalItems:
            document.getElementById("statTotalItems"),

        statCompleted:
            document.getElementById("statCompleted"),

        statRemainingItems:
            document.getElementById("statRemainingItems"),

        statRemaining:
            document.getElementById("statRemaining"),

        statOver:
            document.getElementById("statOver"),

        statManual:
            document.getElementById("statManual"),

        statScans:
            document.getElementById("statScans"),

        progressBar:
            document.getElementById("progressBar"),

        progressLabel:
            document.getElementById("progressLabel"),

        progressCompletedText:
            document.getElementById("progressCompletedText"),

        progressRemainingText:
            document.getElementById("progressRemainingText"),

        lastScanCard:
            document.getElementById("lastScanCard"),

        lastItemName:
            document.getElementById("lastItemName"),

        lastItemCode:
            document.getElementById("lastItemCode"),

        lastGTIN:
            document.getElementById("lastGTIN"),

        lastOrderedQty:
            document.getElementById("lastOrderedQty"),

        lastReceivedQty:
            document.getElementById("lastReceivedQty"),

        lastRemainingQty:
            document.getElementById("lastRemainingQty"),

        lastItemStatus:
            document.getElementById("lastItemStatus"),

        lastScanTime:
            document.getElementById("lastScanTime"),

        receivingTableBody:
            document.getElementById("receivingTableBody"),

        receivingIssueFilter:
            document.getElementById("receivingIssueFilter"),

        receivingCategoryFilter:
            document.getElementById("receivingCategoryFilter"),

        archiveTableBody:
            document.getElementById("archiveTableBody"),

        itemReportTableBody:
            document.getElementById("itemReportTableBody"),

        orderFilesList:
            document.getElementById("orderFilesList"),

        masterGTINStatus:
            document.getElementById("masterGTINStatus"),

        masterGTINItemCount:
            document.getElementById("masterGTINItemCount"),

        masterGTINMatchedCount:
            document.getElementById("masterGTINMatchedCount"),

        masterGTINUpdatedAt:
            document.getElementById("masterGTINUpdatedAt"),

        masterGTINNotice:
            document.getElementById("masterGTINNotice"),

        healthOrderItems:
            document.getElementById("healthOrderItems"),

        healthMappings:
            document.getElementById("healthMappings"),

        healthMissingBarcode:
            document.getElementById("healthMissingBarcode"),

        healthDuplicateGTIN:
            document.getElementById("healthDuplicateGTIN"),

        sessionPageId:
            document.getElementById("sessionPageId"),

        sessionDeviceId:
            document.getElementById("sessionDeviceId"),

        sessionQueueCount:
            document.getElementById("sessionQueueCount"),

        sessionLastSave:
            document.getElementById("sessionLastSave"),

        archiveOrderCount:
            document.getElementById("archiveOrderCount"),

        archiveTransactionCount:
            document.getElementById("archiveTransactionCount"),

        searchModal:
            document.getElementById("searchModal"),

        globalSearchInput:
            document.getElementById("globalSearchInput"),

        globalSearchResults:
            document.getElementById("globalSearchResults"),

        manualItemModal:
            document.getElementById("manualItemModal"),

        manualItemCode:
            document.getElementById("manualItemCode"),

        manualItemName:
            document.getElementById("manualItemName"),

        manualItemQuantity:
            document.getElementById("manualItemQuantity"),

        confirmModal:
            document.getElementById("confirmModal"),

        confirmTitle:
            document.getElementById("confirmTitle"),

        confirmMessage:
            document.getElementById("confirmMessage"),

        toastContainer:
            document.getElementById("toastContainer"),

        loadingOverlay:
            document.getElementById("loadingOverlay"),

        loadingText:
            document.getElementById("loadingText"),

        reportItemSearch:
            document.getElementById("reportItemSearch"),

        reportItemResults:
            document.getElementById("reportItemResults"),

        reportSelectedItem:
            document.getElementById("reportSelectedItem"),

        reportSelectedCode:
            document.getElementById("reportSelectedCode"),

        reportTotalReceived:
            document.getElementById("reportTotalReceived"),

        reportOrderCount:
            document.getElementById("reportOrderCount")

    };

}


/* =====================================================
   INITIALIZE UI
===================================================== */

function initializeUI(){

    if(UI.initialized){
        return;
    }

    cacheUIElements();

    createSmartScanSearchUI();

    initializeZebraInterface();

    moveLastScanBelowScanBox();

    createProfessionalLastScanLayout();

    createLastScanQuantityControls();

    bindDashboardStatDrilldowns();

    createOrderStatusReportButton();

    bindUIEvents();

    bindUIStateEvents();

    refreshEntireUI();

    UI.initialized = true;

    Logger.info(
        "Smart UI initialized"
    );

}


/* =====================================================
   CREATE SMART SCAN SEARCH AREA
===================================================== */

function createSmartScanSearchUI(){

    const scanPanel =
        document.querySelector(
            ".scanPanel"
        );

    const scanBox =
        UI.elements.scanBox;

    if(
        !scanPanel ||
        !scanBox
    ){
        return;
    }

    if(
        document.getElementById(
            "smartScanSearchArea"
        )
    ){
        return;
    }

    const wrapper =
        document.createElement(
            "div"
        );

    wrapper.id =
        "smartScanSearchArea";

    wrapper.className =
        "smartScanSearchArea";

    wrapper.innerHTML = `

        <div
            id="smartScanResults"
            class="smartScanResults"
        ></div>

        <div
            id="smartScanSelected"
            class="smartScanSelected hidden"
        >

            <div class="smartSelectedMain">

                <div>

                    <span class="sectionEyebrow">
                        SELECTED ITEM
                    </span>

                    <h3 id="smartSelectedName">
                        -
                    </h3>

                    <div class="smartSelectedCode">
                        Item Number:
                        <strong id="smartSelectedCode">
                            -
                        </strong>
                    </div>

                </div>

                <button
                    id="btnCloseSmartSelection"
                    type="button"
                    class="iconButton"
                >
                    ✕
                </button>

            </div>

            <div class="smartSelectedStats">

                <div>
                    <span>Ordered</span>
                    <strong id="smartSelectedOrdered">0</strong>
                </div>

                <div>
                    <span>Received</span>
                    <strong id="smartSelectedReceived">0</strong>
                </div>

                <div>
                    <span>Remaining</span>
                    <strong id="smartSelectedRemaining">0</strong>
                </div>

            </div>

            <div class="smartQuantityRow">

                <span class="smartQuantityLabel">
                    Quantity
                </span>

                <div class="smartQuantityControl">

                    <button
                        id="btnSmartQtyMinus"
                        type="button"
                        class="quantityButton"
                    >
                        −
                    </button>

                    <input
                        id="smartQuantityInput"
                        type="number"
                        inputmode="numeric"
                        pattern="[0-9]*"
                        min="1"
                        step="1"
                        value="1"
                    >

                    <button
                        id="btnSmartQtyPlus"
                        type="button"
                        class="quantityButton"
                    >
                        +
                    </button>

                </div>

                <button
                    id="btnAddSmartQuantity"
                    type="button"
                    class="primaryButton"
                >
                    Add Quantity
                </button>

            </div>

        </div>

    `;

    scanBox.insertAdjacentElement(
        "afterend",
        wrapper
    );

    UI.smartScan.container =
        wrapper;

    UI.smartScan.results =
        document.getElementById(
            "smartScanResults"
        );

    bindSmartScanSelectionControls();

}


/* =====================================================
   MOVE LAST SCAN
===================================================== */


let receivingAutoClearTimer=null;
let receivingAutoClearKey="";

function cancelReceivingAutoClear(){
    clearTimeout(receivingAutoClearTimer);
    receivingAutoClearTimer=null;
    receivingAutoClearKey="";
}

function receivingLastScanKey(scan){
    if(!scan) return "";

    return toSafeString(
        scan.transactionId ||
        [
            scan.itemCode,
            scan.dateTime,
            scan.receivedQty,
            scan.gtin
        ].join("|")
    );
}

function scheduleReceivingAutoClear(scan){
    if(!scan) return;

    const key=receivingLastScanKey(scan);

    /* Cloud/workspace refreshes may render Last Scan repeatedly. The timer is
       tied to the actual scan identity, so sync cannot postpone the 30-second
       operator inactivity boundary. */
    if(!key || key===receivingAutoClearKey) return;

    cancelReceivingAutoClear();
    receivingAutoClearKey=key;

    receivingAutoClearTimer=setTimeout(()=>{
        const current=AppState?.workspace?.lastScan;

        if(!current || receivingLastScanKey(current)!==key) return;

        let isHandheld=false;
        try{
            isHandheld=typeof isLikelyZebraDevice==="function" && isLikelyZebraDevice();
        }catch(_){}

        /* PC quantity editing is deliberate activity. Handheld has no modal
           dependency here, so its Last Scan always clears after 30 seconds. */
        if(!isHandheld){
            const quantityModal=document.getElementById("quantityAdjustmentModal");
            if(quantityModal?.classList?.contains("open")){
                receivingAutoClearKey="";
                scheduleReceivingAutoClear(current);
                return;
            }
        }

        /* UI/local-batch boundary only. Never reverse a receiving transaction
           or change cumulative Received/history. */
        if(typeof resetCurrentLocalBatch==="function") resetCurrentLocalBatch();

        AppState.workspace.lastScan=null;
        cancelReceivingAutoClear();
        refreshEntireUI?.();
        window.hhRefreshReadyState?.();

        try{ document.activeElement?.blur?.(); }catch(_){}
        setTimeout(()=>{
            focusScannerInput?.();
            if(isHandheld) window.hhRepairScannerFocus?.("last-scan-auto-clear");
        },30);
    },30000);
}


function ensurePcClearScreenButton(){
    if(typeof isLikelyZebraDevice==="function" && isLikelyZebraDevice()){
        return;
    }

    const card=document.getElementById("lastScanCard");
    if(!card) return;

    let button=document.getElementById("btnPcClearLastScan");

    if(!button){
        button=document.createElement("button");
        button.id="btnPcClearLastScan";
        button.type="button";
        button.className="pcClearLastScan";
        button.textContent="CLEAR SCREEN";

        const heading=card.querySelector(".cardHeader");
        if(heading){
            heading.appendChild(button);
        }else{
            card.appendChild(button);
        }
    }

    button.onclick=()=>{
        /*
           Visual-only clear. Does not modify receiving quantities/history.
        */
        cancelReceivingAutoClear();

        /* CLEAR SCREEN is UI-only for shared receiving data, but it is an
           explicit boundary for this PC's local current batch. */
        if(typeof resetCurrentLocalBatch === "function"){
            resetCurrentLocalBatch();
        }

        AppState.workspace.lastScan=null;
        refreshEntireUI?.();

        try{ document.activeElement?.blur?.(); }catch(_){}
        setTimeout(()=>focusScannerInput?.(),30);
    };
}

function moveLastScanBelowScanBox(){

    const lastScanCard =
        UI.elements.lastScanCard;

    const smartArea =
        document.getElementById(
            "smartScanSearchArea"
        );

    if(
        !lastScanCard ||
        !smartArea
    ){
        return;
    }

    smartArea.insertAdjacentElement(
        "afterend",
        lastScanCard
    );

}


/* =====================================================
   SMART SCAN CONTROLS
===================================================== */

function bindSmartScanSelectionControls(){

    document
        .getElementById(
            "btnCloseSmartSelection"
        )
        ?.addEventListener(
            "click",
            function(){

                closeSmartScanSearch(
                    true
                );

            }
        );


    document
        .getElementById(
            "btnSmartQtyMinus"
        )
        ?.addEventListener(
            "click",
            function(){

                const input =
                    document.getElementById(
                        "smartQuantityInput"
                    );

                if(!input){
                    return;
                }

                const current =
                    Math.max(
                        1,
                        toInteger(
                            input.value,
                            1
                        )
                    );

                input.value =
                    Math.max(
                        1,
                        current - 1
                    );

            }
        );


    document
        .getElementById(
            "btnSmartQtyPlus"
        )
        ?.addEventListener(
            "click",
            function(){

                const input =
                    document.getElementById(
                        "smartQuantityInput"
                    );

                if(!input){
                    return;
                }

                const current =
                    Math.max(
                        1,
                        toInteger(
                            input.value,
                            1
                        )
                    );

                input.value =
                    current + 1;

            }
        );


    document
        .getElementById(
            "btnAddSmartQuantity"
        )
        ?.addEventListener(
            "click",
            addSelectedSmartQuantity
        );

    document
        .getElementById(
            "smartQuantityInput"
        )
        ?.addEventListener(
            "keydown",
            function(event){
                let isHandheld=false;
                try{
                    isHandheld=typeof isLikelyZebraDevice === "function" && isLikelyZebraDevice();
                }catch(_){ }

                if(isHandheld || event.key !== "Enter" || event.repeat){
                    return;
                }

                event.preventDefault();
                event.stopPropagation();
                addSelectedSmartQuantity();
            }
        );

}


/* =====================================================
   SMART SEARCH INPUT
===================================================== */

function getReceivingSearchProjection(){
    return getReceivingOperationalItems();
}

function handleSmartScanSearchInput(
    searchText
){

    const query =
        normalizeText(
            searchText
        );

    if(!query){

        closeSmartScanSearch(
            false
        );

        return;
    }

    const results =
        searchItems(
            getReceivingSearchProjection(),
            query,
            APP_CONFIG
                .receiving
                .searchResultLimit
        );

    renderSmartScanSearchResults(
        results,
        query
    );

}


/* =====================================================
   SMART SEARCH RESULTS
===================================================== */

function renderSmartScanSearchResults(
    results,
    query = ""
){

    const container =
        UI.smartScan.results
        ||
        document.getElementById(
            "smartScanResults"
        );

    if(!container){
        return;
    }

    container.innerHTML =
        "";

    if(
        !Array.isArray(results) ||
        results.length === 0
    ){

        if(query){

            container.innerHTML = `

                <div class="smartSearchEmpty">

                    No matching item found for:

                    <strong>
                        ${escapeHTML(query)}
                    </strong>

                </div>

            `;

        }

        return;
    }

    const fragment =
        document.createDocumentFragment();

    results.forEach(item=>{

        const row = document.createElement("div");
        row.className = "smartSearchResultRow";
        row.style.display = "flex";
        row.style.alignItems = "stretch";
        row.style.gap = "6px";

        const button = document.createElement("button");
        button.type = "button";
        button.className = "smartSearchResult";
        button.style.flex = "1 1 auto";
        button.innerHTML = `
            <div class="smartSearchResultMain">
                <strong>${escapeHTML(item.itemName)}</strong>
                <span>${escapeHTML(item.itemCode)}</span>
            </div>
            <div class="smartSearchResultQty pfnSearchQtySplit">
                <span><small>ORDER</small><b>${toNumber(item.orderedQty,0)}</b></span>
                <span><small>RECEIVED</small><b>${toNumber(item.receivedQty,0)}</b></span>
            </div>`;

        button.addEventListener("click",function(){
            selectSmartScanItem(item);
        });
        row.appendChild(button);

        /* Phase 2C.7.6: the Dashboard inline search must expose the same
           historical review/correction workflow as the Receiving search. */
        if(item.manual===true && toNumber(item.receivedQty,0)===0){
            const remove=document.createElement("button");
            remove.type="button";
            remove.className="secondaryButton removeManualSearchButton";
            remove.textContent="Remove Extra Item";
            remove.style.flex="0 0 auto";
            remove.addEventListener("click",function(event){
                event.preventDefault();
                event.stopPropagation();
                if(typeof deleteManualItem==="function" && deleteManualItem(item.itemCode)){
                    renderSmartScanSearchResults(
                        searchItems(
                            getSearchableItems(),
                            query,
                            APP_CONFIG.receiving.searchResultLimit
                        ),
                        query
                    );
                }
            });
            row.appendChild(remove);
        }

        const review=document.createElement("button");
        review.type="button";
        review.className="secondaryButton smartSearchReviewButton";
        review.textContent="Review / Adjust";
        review.style.flex="0 0 132px";
        review.addEventListener("click",function(event){
            event.preventDefault();
            event.stopPropagation();
            closeSmartScanSearch(false);
            openSearchedItemReview(item);
        });
        row.appendChild(review);

        fragment.appendChild(row);

    });

    container.appendChild(
        fragment
    );

}


/* =====================================================
   SELECT SMART ITEM
===================================================== */

function selectSmartScanItem(item){

    if(!item){
        return;
    }

    UI.smartScan.selectedItem =
        item;

    const results =
        document.getElementById(
            "smartScanResults"
        );

    const selected =
        document.getElementById(
            "smartScanSelected"
        );

    if(results){

        results.innerHTML =
            "";

    }

    if(selected){

        selected.classList.remove(
            "hidden"
        );

    }

    setElementText(
        document.getElementById(
            "smartSelectedName"
        ),
        item.itemName
    );

    setElementText(
        document.getElementById(
            "smartSelectedCode"
        ),
        item.itemCode
    );

    setElementText(
        document.getElementById(
            "smartSelectedOrdered"
        ),
        toNumber(
            item.orderedQty,
            0
        )
    );

    setElementText(
        document.getElementById(
            "smartSelectedReceived"
        ),
        toNumber(
            item.receivedQty,
            0
        )
    );

    setElementText(
        document.getElementById(
            "smartSelectedRemaining"
        ),
        toNumber(
            item.remainingQty,
            0
        )
    );

    const quantityInput =
        document.getElementById(
            "smartQuantityInput"
        );

    if(quantityInput){

        quantityInput.value =
            "1";

        setTimeout(()=>{

            quantityInput.focus();

            quantityInput.select();

        },30);

    }

}


/* =====================================================
   ADD SELECTED SMART QUANTITY
===================================================== */

function addSelectedSmartQuantity(){

    const item =
        UI.smartScan.selectedItem;

    if(!item){

        showToast(
            "Select an item first",
            "warning"
        );

        return false;
    }

    const quantityInput =
        document.getElementById(
            "smartQuantityInput"
        );

    const quantity =
        quantityInput
        ?
        toNumber(
            quantityInput.value,
            0
        )
        :
        0;

    if(
        !Number.isFinite(quantity) ||
        quantity <= 0
    ){

        showToast(
            "Enter a valid quantity",
            "warning"
        );

        return false;
    }

    const transaction =
        addSearchItemQuantity(
            item.itemCode,
            quantity
        );

    if(transaction){

        const barcodeInput =
            UI.elements.barcodeInput;

        if(barcodeInput){

            barcodeInput.value =
                "";

        }

        closeSmartScanSearch(
            false
        );

        focusScannerInput();

    }

    return transaction;
}


/* =====================================================
   CLOSE SMART SEARCH
===================================================== */

function closeSmartScanSearch(
    clearInput = false
){

    const results =
        document.getElementById(
            "smartScanResults"
        );

    const selected =
        document.getElementById(
            "smartScanSelected"
        );

    if(results){

        results.innerHTML =
            "";

    }

    if(selected){

        selected.classList.add(
            "hidden"
        );

    }

    UI.smartScan.selectedItem =
        null;

    if(
        clearInput &&
        UI.elements.barcodeInput
    ){

        UI.elements
            .barcodeInput
            .value =
            "";

    }

    if(clearInput){

        focusScannerInput();

    }

}


/* =====================================================
   GLOBAL UI EVENTS
===================================================== */

function bindReceivingReportActionMenu(){
    const menu=document.querySelector(".pfnReportActionMenu");
    if(!menu)return;
    const close=()=>{ menu.open=false; };
    menu.querySelectorAll("button").forEach(button=>button.addEventListener("click",close));
    AppEvents.on("route:changed",close);
}

function bindUIEvents(){

    setupDashboardKpiInteractivity();
    setupPhase263ActionDelegation();
    refreshScanSafetyUI();

    bindReceivingReportActionMenu();
    document.getElementById("btnExportReceivingSummaryExcel")?.addEventListener("click",()=>{ if(typeof exportReceivingSummaryExcel==="function") exportReceivingSummaryExcel(); });
    document.getElementById("btnExportReceivingSummaryPDF")?.addEventListener("click",()=>{ if(typeof exportReceivingSummaryPDF==="function") exportReceivingSummaryPDF(); });
    document.getElementById("btnEmailReceivingDifferences")?.addEventListener("click",()=>{
        if(
            typeof buildEmailReportFromDisplayedReceiving!=="function" ||
            typeof openFinalizedDiscrepancyEmailPreview!=="function"
        ){
            showToast?.("Email report is unavailable","error");
            return;
        }

        const report=buildEmailReportFromDisplayedReceiving();

        if(!report.rows.length){
            showToast?.("No displayed rows to email","warning");
            return;
        }

        openFinalizedDiscrepancyEmailPreview(report,{
            fromArchive:false,
            liveReport:true,
            filteredView:true
        });
    });

    {
        const pickerButton=document.getElementById("headerOrderPickerButton");
        const pickerMenu=document.getElementById("headerOrderPickerMenu");

        pickerButton?.addEventListener("click",event=>{
            event.preventDefault();
            event.stopPropagation();

            const willOpen=pickerMenu?.hidden!==false;

            if(pickerMenu){
                pickerMenu.hidden=!willOpen;
            }

            pickerButton.setAttribute(
                "aria-expanded",
                willOpen ? "true" : "false"
            );
        });

        pickerMenu?.addEventListener("click",event=>{
            const action=event.target.closest("[data-order-picker-action]");
            const option=event.target.closest("[data-header-order]");

            if(action){
                event.preventDefault();
                const active=
                    typeof getActiveReceivingOrderNumbers==="function"
                        ? getActiveReceivingOrderNumbers()
                        : [];

                if(action.dataset.orderPickerAction==="all"){
                    pickerMenu
                        .querySelectorAll("[data-header-order]")
                        .forEach(el=>{ el.checked=true; });
                }
                else if(action.dataset.orderPickerAction==="clear"){
                    pickerMenu
                        .querySelectorAll("[data-header-order]")
                        .forEach(el=>{ el.checked=false; });
                }
                else if(action.dataset.orderPickerAction==="ok"){
                    const selected=[
                        ...pickerMenu.querySelectorAll(
                            "[data-header-order]:checked"
                        )
                    ].map(el=>el.dataset.headerOrder);

                    if(!selected.length){
                        showToast?.(
                            "Select at least one Order",
                            "warning"
                        );
                        return;
                    }

                    if(
                        typeof setSelectedReceivingOrderNumbers==="function" &&
                        setSelectedReceivingOrderNumbers(selected)
                    ){
                        window.PharmFlowOrderScope=
                            selected.length===active.length
                                ? "ALL"
                                : selected.join("|");

                        pickerMenu.hidden=true;
                        pickerButton?.setAttribute(
                            "aria-expanded",
                            "false"
                        );

                        refreshHeader();
                        refreshDashboard();
                        refreshProgress();
                        refreshReceivingTable();
                        refreshHealthSummary?.();
                        refreshOpenOrderStatusReport?.();
                        refreshNeedsReviewCounters?.();
                        /* Phase 2C.11.4.4 — Finalize selection-state sync.
                           The header picker updates the receiving order scope, but the
                           Finalize button is maintained by orders.js and is not rebuilt
                           by the normal Receiving UI refresh. Re-evaluate it immediately
                           so a persisted multi-order workspace can finalize the single
                           order the operator just selected. */
                        refreshFinalizeReceivingButton?.();

                        showToast?.(
                            selected.length===active.length
                                ? "Showing all active orders"
                                : selected.length===1
                                    ? "Selected order: "+selected[0]
                                    : selected.length+" Orders Selected",
                            "success"
                        );
                    }
                }
                return;
            }

            if(option){
                event.stopPropagation();
            }
        });

        document.addEventListener("click",event=>{
            if(
                pickerMenu &&
                !pickerMenu.hidden &&
                !event.target.closest("#headerOrderPicker")
            ){
                pickerMenu.hidden=true;
                pickerButton?.setAttribute("aria-expanded","false");
            }
        });
    }


    document
        .getElementById("btnQuickSearch")
        ?.addEventListener(
            "click",
            openItemSearchModal
        );



    document.querySelectorAll("[data-issue-card]").forEach(card=>{
        card.addEventListener("click",()=>{
            toggleReceivingIssueCard(card.dataset.issueCard||"");
        });
    });

    /* Operational selectors are mutually exclusive: opening one closes its sibling. */
    {
        const groupFilter=document.querySelector("#receivingClassificationFilters [data-class-filter=\"groups\"]");
        groupFilter?.addEventListener("toggle",()=>{ if(groupFilter.open) document.querySelectorAll(".pfnReportActionMenu[open]").forEach(menu=>menu.open=false); });
    }

    UI.elements.receivingCategoryFilter
        ?.addEventListener("change",function(event){
            UI.receivingFilters.category = event.target.value || "all";
            refreshReceivingTable();
        });

    document.getElementById("receivingInlineSearch")?.addEventListener("input",function(event){
        UI.receivingFilters.search=toSafeString(event.target.value||"").trim().toLowerCase();
        refreshReceivingTable();
    });

    document.getElementById("btnBackToReceivingDashboard")?.addEventListener("click",function(){
        if(typeof navigateTo==="function"){ navigateTo("dashboard"); return; }
        document.querySelector('.sidebarItem[data-page="dashboard"]')?.click();
    });


    document
        .getElementById("btnCloseSearch")
        ?.addEventListener(
            "click",
            closeItemSearchModal
        );


    UI.elements.globalSearchInput
        ?.addEventListener(
            "input",
            debounce(
                handleGlobalSearchInput,
                120
            )
        );


    document
        .getElementById("btnOpenManualAdd")
        ?.addEventListener(
            "click",
            openManualItemModal
        );


    document
        .getElementById("btnCloseManualItem")
        ?.addEventListener(
            "click",
            closeManualItemModal
        );


    document
        .getElementById("btnCancelManualItem")
        ?.addEventListener(
            "click",
            closeManualItemModal
        );


    document
        .getElementById("btnSaveManualItem")
        ?.addEventListener(
            "click",
            function(){

                if(
                    typeof saveManualReceivingItem ===
                    "function"
                ){

                    saveManualReceivingItem();

                }

            }
        );


    document
        .getElementById("btnConfirmCancel")
        ?.addEventListener(
            "click",
            cancelPharmFlowConfirm
        );


    document
        .getElementById("btnConfirmOK")
        ?.addEventListener(
            "click",
            handleConfirmOK
        );


    document.addEventListener(
        "keydown",
        function(event){

            if(event.key !== "Escape"){
                return;
            }

            closeSmartScanSearch(
                false
            );

            closeItemSearchModal();

            closeManualItemModal();

            closeConfirmModal();

        }
    );


    document.addEventListener(
        "keydown",
        function(event){

            if(
                (
                    event.ctrlKey ||
                    event.metaKey
                )
                &&
                event.key
                    .toLowerCase() ===
                    "k"
            ){

                event.preventDefault();

                openItemSearchModal();

            }

        }
    );


    [
        UI.elements.searchModal,
        UI.elements.manualItemModal,
        UI.elements.confirmModal

    ].forEach(modal=>{

        if(!modal){
            return;
        }

        modal.addEventListener(
            "click",
            function(event){

                if(event.target === modal){

                    modal.classList.remove(
                        "open"
                    );

                    modal.setAttribute(
                        "aria-hidden",
                        "true"
                    );

                    focusScannerInput();

                }

            }
        );

    });

}


/* =====================================================
   APP STATE EVENTS
===================================================== */

function bindUIStateEvents(){

    AppEvents.on(
        "workspace:created",
        refreshEntireUI
    );


    AppEvents.on(
        "workspace:cleared",
        refreshEntireUI
    );


    AppEvents.on(
        "workspace:saved",
        refreshSessionUI
    );


    AppEvents.on(
        "state:restored",
        refreshEntireUI
    );


    AppEvents.on(
        "receiving:updated",
        function(data){
            const itemLocal=!!(data?.itemCode && data?.transactionId);
            if(!itemLocal){
                refreshEntireUI();
                refreshSelectedSmartItem();
                refreshZebraInterface();
                return;
            }
            refreshLastScan();
            refreshReceivingRow(data);
            refreshDashboard();
            refreshOpenKpiPanel();
            refreshSelectedSmartItem();
            refreshZebraInterface();
        }
    );


    AppEvents.on(
        "receiving:item-highlight",
        function(data){

            if(
                data &&
                data.itemCode
            ){

                highlightReceivingRow(
                    data.itemCode
                );

            }

        }
    );


    AppEvents.on(
        "files:updated",
        function(){

            refreshFileLists();

            refreshHealthSummary();

            refreshDashboard();

        }
    );


    AppEvents.on(
        "masterGTIN:updated",
        refreshMasterGTINUI
    );


    AppEvents.on(
        "masterGTIN:order-applied",
        function(){
            refreshMasterGTINUI();
            refreshHealthSummary();
        }
    );


    AppEvents.on(
        "session:updated",
        refreshSessionUI
    );


    AppEvents.on(
        "archive:updated",
        ()=>{
            refreshArchiveUI();
            refreshDashboard();
            refreshReceivingTable();
        }
    );

}


/* =====================================================
   REFRESH ENTIRE UI
===================================================== */

function refreshEntireUI(){

    if(typeof PharmFlowRenderGate!=="undefined"&&PharmFlowRenderGate.defer()) return;

    if(typeof refreshSafeAccountIdentity === "function"){ refreshSafeAccountIdentity(); }

    refreshHeader();

    refreshDashboard();

    refreshProgress();

    refreshLastScan();

    refreshReceivingTable();

    refreshFileLists();

    refreshMasterGTINUI();

    refreshHealthSummary();

    refreshSessionUI();

    refreshArchiveUI();

    refreshOpenOrderStatusReport();

    ensurePcClearScreenButton?.();
}


/* =====================================================
   HEADER
===================================================== */

function refreshHeader(){

    // Global pharmacy identity belongs to the shell and is visible on every module.
    {
        const ctx = window.AuthState?.context || {};
        const pharmacyName = String(
            ctx.pharmacy_name ||
            document.getElementById("accountPharmacyName")?.textContent ||
            "Pharmacy"
        ).trim() || "Pharmacy";
        const pharmacyCode = String(
            ctx.pharmacy_code ||
            document.getElementById("settingsPharmacyCode")?.textContent ||
            "—"
        ).trim() || "—";

        setElementText(document.getElementById("topBarPharmacyName"), pharmacyName);
        setElementText(document.getElementById("topBarPharmacyCode"), pharmacyCode);
        setElementText(document.getElementById("accountPharmacyCode"), pharmacyCode);
    }

    // Pharmacy identity lives in the sidebar; the header identifies the route.
    const dashboardActive = document.getElementById("page-dashboard")?.classList.contains("active");
    if(dashboardActive){
        if(renderReceivingHydrationPlaceholder())return;
        setElementText(UI.elements.pageTitle, "Receiving");
        setElementText(UI.elements.pageSubtitle, "Scan, review and reconcile orders");
    }

    const hasActiveOrder = !!(
        AppState.workspace?.active === true &&
        (AppState.workspace?.orderData?.length || AppState.workspace?.orderFiles?.length)
    );
    const manageOrdersLabel=document.querySelector("#pfnManageOrders span");
    if(manageOrdersLabel){
        manageOrdersLabel.textContent="Manage Orders";
    }

    {
        const orderLabel=UI.elements.headerOrderId;
        const picker=document.getElementById("headerOrderPicker");
        const pickerLabel=document.getElementById("headerOrderPickerLabel");
        const pickerMenu=document.getElementById("headerOrderPickerMenu");

        const activeOrders=
            typeof getActiveReceivingOrderNumbers==="function"
                ? getActiveReceivingOrderNumbers()
                : [];

        const selectedOrders=
            typeof getSelectedReceivingOrderNumbers==="function"
                ? getSelectedReceivingOrderNumbers()
                : [];

        const selected=
            typeof getSelectedReceivingOrderNumber==="function"
                ? getSelectedReceivingOrderNumber()
                : "";

        if(hasActiveOrder && activeOrders.length && picker){
            if(orderLabel) orderLabel.hidden=true;
            picker.hidden=false;

            const allSelected=
                selectedOrders.length===activeOrders.length;

            if(pickerLabel){
                pickerLabel.textContent=
                    allSelected
                        ? "All Active Orders"
                        : selectedOrders.length===1
                            ? selectedOrders[0]
                            : selectedOrders.length+" Orders Selected";
            }

            if(pickerMenu){
                const signature=
                    activeOrders.join("|")+
                    "::"+
                    selectedOrders.join("|");

                if(pickerMenu.dataset.signature!==signature){
                    pickerMenu.innerHTML=`
                        <div class="headerOrderPickerOptions">
                            ${activeOrders.map(order=>`
                                <label class="headerOrderCheckOption">
                                    <input
                                        type="checkbox"
                                        data-header-order="${escapeHTML(order)}"
                                        ${selectedOrders.includes(order) ? "checked" : ""}
                                    >
                                    <span class="headerOrderCheckBox"></span>
                                    <span class="headerOrderCheckText">
                                        <strong>${escapeHTML(order)}</strong>
                                        <small>Include in Receiving</small>
                                    </span>
                                </label>
                            `).join("")}
                        </div>

                        <div class="headerOrderPickerActions">
                            <button
                                type="button"
                                data-order-picker-action="all"
                            >Select All</button>
                            <button
                                type="button"
                                data-order-picker-action="clear"
                            >Clear</button>
                            <button
                                type="button"
                                class="headerOrderPickerOk"
                                data-order-picker-action="ok"
                            >Apply</button>
                        </div>
                    `;

                    pickerMenu.dataset.signature=signature;
                }
            }
        }else{
            if(picker) picker.hidden=true;
            if(orderLabel) orderLabel.hidden=false;

            setElementText(
                orderLabel,
                hasActiveOrder
                    ? (
                        activeOrders[0] ||
                        AppState.workspace.orderName ||
                        "Active Order"
                    )
                    : "No Active Order"
            );
        }
    }


    setElementText(
        UI.elements.headerSessionId,
        hasActiveOrder
            ? (AppState.session.cloud === true ? "CONNECTED" : "LOCAL")
            : "INACTIVE"
    );

}


/* =====================================================
   DASHBOARD
===================================================== */

function getSelectedOrderDashboardMetrics(){
    const selected=
        typeof getSelectedReceivingOrderNumber==="function"
            ? getSelectedReceivingOrderNumber()
            : "";

    if(
        !selected ||
        typeof getPerOrderReceivingRows!=="function"
    ){
        return null;
    }

    const activeOrders=
        typeof getActiveReceivingOrderNumbers==="function"
            ? getActiveReceivingOrderNumbers()
            : [];

    const targetOrders=
        typeof getSelectedReceivingOrderNumbers==="function"
            ? getSelectedReceivingOrderNumbers()
            : (
                selected==="ALL"
                    ? activeOrders
                    : [selected]
            );

    if(!targetOrders.length){
        return null;
    }

    const localDevice=
        typeof ensureDeviceId==="function"
            ? ensureDeviceId()
            : AppState.session?.deviceId;

    let totalItems=0;
    let completedItems=0;
    let remainingUnits=0;
    let remainingItems=0;
    let overReceivedItems=0;
    let manualItems=0;
    getReceivingOperationalItems().forEach(item=>{
        const ordered=toNumber(item.orderedQty,0),received=toNumber(item.receivedQty,0);
        if(ordered>0){
            totalItems++;
            if(received===ordered) completedItems++;
            remainingUnits+=Math.max(0,ordered-received);
            if(received<ordered) remainingItems++;
            if(received>ordered) overReceivedItems++;
        }
    });

    const totalScans=(AppState.workspace?.receivingHistory||[])
        .filter(tx=>{
            const txOrder=normalizeOrderNumber(
                tx?.selectedOrderNumber ||
                tx?.orderId ||
                tx?.orderNumber ||
                ""
            );

            const inScope=
                targetOrders
                    .map(normalizeOrderNumber)
                    .includes(txOrder);

            return inScope;
        }).length;

    return {
        totalItems,
        completedItems,
        remainingUnits,
        remainingItems,
        overReceivedItems,
        manualItems:targetOrders.flatMap(order=>getPerOrderReceivingRows(order)).filter(row=>row.issueKey==="manual" && toNumber(row["Received Qty"],0)>0).length,
        totalScans
    };
}

function renderReceivingHydrationPlaceholder(){
    if(typeof getReceivingHydrationState!=="function") return false;
    const state=getReceivingHydrationState();
    const loading=state==="LOADING"||state==="ERROR";
    const page=document.getElementById("page-dashboard");
    if(page){page.dataset.receivingState=state.toLowerCase();page.setAttribute("aria-busy",String(state==="LOADING"));}
    const input=document.getElementById("barcodeInput");
    if(input){
        if(loading && !input.disabled){input.dataset.receivingHydrationDisabled="1";input.disabled=true;}
        else if(!loading && input.dataset.receivingHydrationDisabled==="1"){input.disabled=false;delete input.dataset.receivingHydrationDisabled;}
    }
    const previous=page?.dataset.receivingScanState;
    if(loading || previous!==state){
        if(typeof setScanBoxState==="function")setScanBoxState("ready");
        if(page)page.dataset.receivingScanState=state;
    }
    let retry=document.getElementById('btnRetryReceiving');
    if(state==='ERROR' && !retry){
        retry=document.createElement('button');retry.id='btnRetryReceiving';retry.className='secondaryButton receivingRecoveryButton';retry.type='button';retry.textContent='Retry Receiving';
        retry.onclick=async()=>{retry.disabled=true;try{if(await retryReceivingHydration()===true && typeof PharmacyApp!=="undefined" && !PharmacyApp.initialized)await startApplication();}finally{retry.disabled=false;}};
        document.getElementById('progressLabel')?.parentElement?.appendChild(retry);
    }
    if(retry)retry.hidden=state!=='ERROR';
    if(!loading)return false;
    const label=state==="ERROR"?"Receiving unavailable — retry synchronization":"Loading receiving data…";
    [UI.elements.statTotalItems,UI.elements.statCompleted,UI.elements.statRemainingItems,UI.elements.statRemaining,
     UI.elements.statOver,UI.elements.statManual,UI.elements.statScans].forEach(el=>setElementText(el,"—"));
    setElementText(document.getElementById("receivingNeedsReviewCount"),"—");
    setElementText(UI.elements.progressLabel,label);
    setElementText(UI.elements.progressCompletedText,label);
    setElementText(UI.elements.progressRemainingText,"");
    if(UI.elements.progressBar)UI.elements.progressBar.style.width="0%";
    const picker=document.getElementById("headerOrderPicker");if(picker)picker.hidden=true;
    const order=document.getElementById("headerOrderId");if(order)order.hidden=false;
    setElementText(order,label);
    setElementText(UI.elements.headerSessionId,state==="ERROR"?"ERROR":"LOADING");
    return true;
}

/* Receiving Activity is an operational counter: the same archive rule as
   Extra Items (archived orderless receipts are history) and only receipts of
   the current cycle of each active order. History stays in its own views. */
function getOperationalReceivingActivity(){
    const ledger=AppState.workspace?.receivingHistory||[];
    return typeof getOperationalReceivingLedger==="function"
        ? getOperationalReceivingLedger(ledger)
        : ledger;
}

function refreshDashboard(){
    if(typeof PharmFlowRenderGate!=="undefined"&&PharmFlowRenderGate.defer()) return;
    if(renderReceivingHydrationPlaceholder()) return;

    /* 2C.10.5.3 authority gate: no active Order means no operational metrics.
       Never render stale browser statistics when the manifest/workspace is empty. */
    const hasActiveOrder=!!(
        AppState.workspace?.active===true &&
        (AppState.workspace?.orderData?.length || AppState.workspace?.orderFiles?.length)
    );

    if(!hasActiveOrder){
        resetStatistics?.();
        [UI.elements.statTotalItems,UI.elements.statCompleted,UI.elements.statRemainingItems,UI.elements.statRemaining,
         UI.elements.statOver,UI.elements.statManual,UI.elements.statScans]
            .forEach(el=>setElementText(el,0));
        setElementText(document.getElementById("receivingNeedsReviewCount"),0);
        if(UI.elements.headerSessionId){
            setElementText(UI.elements.headerSessionId,"INACTIVE");
        }
        refreshProgress();
        return;
    }

    recalculateStatistics();

    const stats=AppState.statistics;
    const selectedMetrics=getSelectedOrderDashboardMetrics();

    let scoped;

    if(selectedMetrics){
        scoped=selectedMetrics;
    }else{
        const scopedItems=getScopedOrderItems();
        const scopeActive=getActiveOrderScope()!=="ALL";

        scoped=scopeActive ? {
            totalItems:scopedItems.length,
            completedItems:scopedItems.filter(i=>
                toNumber(i.orderedQty,0)>0 &&
                toNumber(i.receivedQty,0)===toNumber(i.orderedQty,0)
            ).length,
            remainingUnits:scopedItems.reduce(
                (n,i)=>n+Math.max(
                    0,
                    toNumber(i.orderedQty,0)-toNumber(i.receivedQty,0)
                ),
                0
            ),
            remainingItems:scopedItems.filter(i=>Math.max(0,toNumber(i.orderedQty,0)-toNumber(i.receivedQty,0))>0).length,
            overReceivedItems:scopedItems.filter(i=>
                toNumber(i.receivedQty,0)>toNumber(i.orderedQty,0)
            ).length,
            manualItems:scopedItems.filter(i=>i.manual===true).length,
            totalScans:getOperationalReceivingActivity().filter(tx=>{
                const item=getItemByCode?.(tx.itemCode);
                const localDevice=
                    typeof ensureDeviceId==="function"
                        ? ensureDeviceId()
                        : AppState.session?.deviceId;

                return (
                    (!item || itemBelongsToOrderScope(item)) &&
                    toSafeString(tx.deviceId||"")===
                        toSafeString(localDevice||"")
                );
            }).length
        } : {
            ...stats,
            remainingUnits:AppState.workspace.orderData.reduce((sum,item)=>sum+Math.max(0,toNumber(item.orderedQty,0)-toNumber(item.receivedQty,0)),0),
            totalScans:getOperationalReceivingActivity().filter(tx=>{
                const localDevice=
                    typeof ensureDeviceId==="function"
                        ? ensureDeviceId()
                        : AppState.session?.deviceId;

                return toSafeString(tx.deviceId||"")===
                    toSafeString(localDevice||"");
            }).length
        };
    }

    setElementText(UI.elements.statTotalItems,scoped.totalItems);
    setElementText(UI.elements.statCompleted,scoped.completedItems);
    setElementText(UI.elements.statRemainingItems,scoped.remainingItems);
    setElementText(
        UI.elements.statRemaining,
        Number.isFinite(scoped.remainingUnits)
            ? scoped.remainingUnits
            : stats.remainingItems
    );
    setElementText(UI.elements.statOver,scoped.overReceivedItems);
    // Both counters exclude archived history. Until the first archive read
    // settles they show a neutral placeholder, never a count that changes.
    const archiveScope=(typeof AuthState!=="undefined"?AuthState.context?.pharmacy_id:null)||"local";
    const archiveSettled=AppState.archive?.settledFor===archiveScope;
    setElementText(UI.elements.statManual,archiveSettled?getKpiPanelItems("manual").length:"…");
    setElementText(UI.elements.statScans,archiveSettled?scoped.totalScans:"…");

    refreshProgress();
}

/* =====================================================
   PROGRESS
===================================================== */

function refreshProgress(){
    if(typeof PharmFlowRenderGate!=="undefined"&&PharmFlowRenderGate.defer())return;
    if(renderReceivingHydrationPlaceholder())return;

    const selectedMetrics=
        typeof getSelectedOrderDashboardMetrics==="function"
            ? getSelectedOrderDashboardMetrics()
            : null;

    const total =
        selectedMetrics
            ? selectedMetrics.totalItems
            : AppState.statistics.totalItems;

    const completed =
        selectedMetrics
            ? selectedMetrics.completedItems
            : AppState.statistics.completedItems;

    let percent = 0;

    if(total > 0){

        percent =
            Math.round(
                completed /
                total *
                100
            );

    }

    percent =
        Math.max(
            0,
            Math.min(
                100,
                percent
            )
        );

    if(UI.elements.progressBar){

        UI.elements
            .progressBar
            .style
            .width =
            percent + "%";

    }

    setElementText(
        UI.elements.progressLabel,
        percent + "%"
    );

    setElementText(
        UI.elements.progressCompletedText,
        completed + " / " + total + " Items Completed"
    );

    setElementText(
        UI.elements.progressRemainingText,
        (selectedMetrics ? selectedMetrics.remainingItems : AppState.statistics.remainingItems) +
        " Remaining"
    );

}


/* =====================================================
   LAST SCAN
===================================================== */

function refreshLastScan(){

    const storedScan=AppState.workspace.lastScan;
    const metrics=storedScan?getReceivingOperationalItems().find(item=>normalizeItemCode(item.itemCode)===normalizeItemCode(storedScan.itemCode)):null;
    const scan=storedScan && metrics ? {...storedScan,orderedQty:metrics.orderedQty,receivedQty:metrics.receivedQty,remainingQty:metrics.remainingQty} : storedScan;

    UI.elements.lastScanCard?.classList.toggle("isEmpty",!scan);

    if(!scan){

        cancelReceivingAutoClear();
        clearLastScanUI();

        refreshProfessionalLastScan(
            null
        );

        refreshLastScanQuantityControl();
        window.ReceivingExpiryQuick?.render(null);

        return;
    }

    scheduleReceivingAutoClear(scan);

    /*
       Keep legacy elements updated for compatibility
       with the existing application structure.
    */

    setElementText(
        UI.elements.lastItemName,
        scan.itemName || "-"
    );

    setElementText(
        UI.elements.lastItemCode,
        scan.itemCode || "-"
    );

    setElementText(
        UI.elements.lastGTIN,
        scan.gtin || "-"
    );

    setElementText(
        UI.elements.lastOrderedQty,
        scan.orderedQty ?? "-"
    );

    setElementText(
        UI.elements.lastReceivedQty,
        scan.receivedQty ?? "-"
    );

    setElementText(
        UI.elements.lastRemainingQty,
        scan.remainingQty ?? "-"
    );

    setElementText(
        UI.elements.lastItemStatus,
        scan.status || "-"
    );

    setElementText(
        UI.elements.lastScanTime,
        formatDateTime(
            scan.scanTime
        )
    );

    refreshProfessionalLastScan(
        scan
    );

    refreshLastScanQuantityControl();

    /* Optional Expiry awareness. Presentation only; never alters Receiving. */
    window.ReceivingExpiryQuick?.render(scan);

}


/* =====================================================
   CLEAR LAST SCAN
===================================================== */

function clearLastScanUI(){

    [
        UI.elements.lastItemName,
        UI.elements.lastItemCode,
        UI.elements.lastGTIN,
        UI.elements.lastOrderedQty,
        UI.elements.lastReceivedQty,
        UI.elements.lastRemainingQty,
        UI.elements.lastItemStatus,
        UI.elements.lastScanTime

    ].forEach(element=>{

        setElementText(
            element,
            "-"
        );

    });

}


function getReceivingIssueKey(item){
    if(!item){ return ""; }
    const ordered=toNumber(item.orderedQty,0);
    const received=toNumber(item.receivedQty,0);
    if(item.manual===true && received>0){ return "manual"; }
    if(received>ordered){ return "over"; }
    if(ordered>0 && received<=0){ return "not_received"; }
    if(ordered>0 && received>0 && received<ordered){ return "partial"; }
    return "";
}

function refreshReceivingIssueFilterLabel(){
    const label=document.getElementById("receivingIssueFilterLabel");
    if(!label){ return; }
    const set=UI.receivingFilters.issues instanceof Set ? UI.receivingFilters.issues : new Set();
    const names={not_received:"Not Received",partial:"Partial Shortage",received_any:"Received Any Quantity",over:"Over Received",manual:"Extra Item"};
    const discrepancyKeys=["not_received","partial","over","manual"];
    const allDiscrepancies=discrepancyKeys.every(key=>set.has(key));
    if(set.size===5 && allDiscrepancies && set.has("received_any")){ label.textContent="All selected"; return; }
    if(set.size===4 && allDiscrepancies && !set.has("received_any")){ label.textContent="All discrepancies"; return; }
    if(set.size===0){ label.textContent="None selected"; return; }
    if(set.size===1){ label.textContent=names[Array.from(set)[0]]||"1 selected"; return; }
    label.textContent=set.size+" selected";
}

const RECEIVING_ISSUE_CARD_KEYS={
    all:["not_received","partial","received_any","over","manual"],
    shortage:["not_received","partial"],
    received:["received_any"],
    over:["over"],
    manual:["manual"],
    discrepancy:["not_received","partial","over","manual"]
};

function refreshReceivingIssueCards(){
    const selected=UI.receivingFilters.issues instanceof Set
        ? UI.receivingFilters.issues
        : new Set(RECEIVING_ISSUE_CARD_KEYS.all);
    const allKeys=RECEIVING_ISSUE_CARD_KEYS.all;
    const isAll=selected.size===allKeys.length&&allKeys.every(key=>selected.has(key));
    Object.entries(RECEIVING_ISSUE_CARD_KEYS).forEach(([card,keys])=>{
        const button=document.querySelector(`[data-issue-card="${card}"]`);
        if(!button) return;
        let active=false;
        if(card==="all") active=isAll;
        else if(card==="discrepancy"){
            active=!isAll&&keys.every(key=>selected.has(key));
        }else{
            /* Multi-select: a category is lit when its complete predicate is
               part of the current union. Received intentionally overlaps
               Partial/Over/Extra through Received Qty > 0. */
            active=!isAll&&keys.every(key=>selected.has(key));
        }
        button.classList.toggle("active",active);
        button.setAttribute("aria-pressed",active?"true":"false");
    });
}

function toggleReceivingIssueCard(card){
    const keys=RECEIVING_ISSUE_CARD_KEYS[card];
    if(!keys) return;
    const allKeys=RECEIVING_ISSUE_CARD_KEYS.all;
    if(card==="all"){
        UI.receivingFilters.issues=new Set(allKeys);
    }else if(card==="discrepancy"){
        UI.receivingFilters.issues=new Set(keys);
    }else{
        const current=UI.receivingFilters.issues instanceof Set
            ? new Set(UI.receivingFilters.issues)
            : new Set(allKeys);
        const isAll=current.size===allKeys.length&&allKeys.every(key=>current.has(key));
        if(isAll) current.clear();
        const fullySelected=keys.every(key=>current.has(key));
        keys.forEach(key=>fullySelected?current.delete(key):current.add(key));
        /* Never leave an accidental empty report: a cleared last KPI returns
           to the full All Items view. */
        UI.receivingFilters.issues=current.size?current:new Set(allKeys);
    }
    refreshReceivingIssueFilterLabel();
    refreshReceivingIssueCards();
    refreshReceivingTable();
}

function getVisibleReceivingItemsForExport(){
    return Array.isArray(UI.receivingVisibleItems) ? UI.receivingVisibleItems.slice() : [];
}

/* Presentation-only: the report shows the signed reconciliation result.
   Stored remaining quantities remain non-negative for receiving safeguards. */
function renderReceivingDifference(orderedQty,receivedQty){
    const difference=toNumber(receivedQty,0)-toNumber(orderedQty,0);
    const tone=difference<0 ? "isShort" : (difference>0 ? "isOver" : "isEven");
    const label=difference>0 ? "+"+difference : String(difference);
    return `<span class="pfnDifferenceValue ${tone}">${label}</span>`;
}

function refreshReceivingRow(data){
    const code=normalizeItemCode(data?.itemCode||"");
    const tbody=UI.elements.receivingTableBody;
    if(!code || !tbody) return;
    const existing=Array.from(tbody.querySelectorAll("tr[data-item-code]"))
        .filter(row=>normalizeItemCode(row.dataset.itemCode)===code);
    if(!existing.length){ refreshReceivingTable(); return; }
    const active=typeof getActiveReceivingOrderNumbers==="function"?getActiveReceivingOrderNumbers():[];
    const selected=typeof getSelectedReceivingOrderNumbers==="function"?getSelectedReceivingOrderNumbers():active;
    const receivedMap=typeof buildReceivedQuantityByOrder==="function"?buildReceivedQuantityByOrder():null;
    const workspaceByCode=new Map((AppState.workspace?.orderData||[]).map(item=>[normalizeItemCode(item?.itemCode||""),item]));
    const matches=[];
    (selected.length?selected:active.slice(0,1)).forEach(orderNumber=>{
        getPerOrderReceivingRows(orderNumber,{receivedMap,workspaceByCode}).forEach(row=>{
            if(normalizeItemCode(row["Item Number"])!==code) return;
            matches.push({orderNumber,itemCode:row["Item Number"],itemName:row["Item Name"],orderedQty:toNumber(row["Ordered Qty"],0),receivedQty:toNumber(row["Received Qty"],0),remainingQty:Math.max(0,toNumber(row["Ordered Qty"],0)-toNumber(row["Received Qty"],0)),status:row["Issue Type"]==="Received"?"Completed":row["Issue Type"],group_name:row["Group"]||"",category:row["Category"]||"",sub_category:row["Sub Category"]||"",manual:row.issueKey==="manual"});
        });
    });
    if(matches.length!==existing.length){ refreshReceivingTable(); return; }
    existing.forEach((row,index)=>{
        const replacement=createReceivingTableRow(matches[index],Math.max(0,toNumber(row.firstElementChild?.textContent,index+1)-1));
        replacement.dataset.orderNumber=matches[index].orderNumber||"";
        row.replaceWith(replacement);
    });
}

/* =====================================================
   RECEIVING TABLE
===================================================== */

function normalizeReceivingSearchText(value){
    return toSafeString(value||"")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g," ")
        .trim()
        .replace(/\s+/g," ");
}

function matchesReceivingSearch(item,query){
    const terms=normalizeReceivingSearchText(query).split(" ").filter(Boolean);
    if(!terms.length) return true;
    const haystack=normalizeReceivingSearchText(
        [item?.itemCode,item?.itemName].filter(Boolean).join(" ")
    );
    return terms.every(term=>haystack.includes(term));
}

function refreshReceivingTable(){
    if(typeof PharmFlowRenderGate!=="undefined"&&PharmFlowRenderGate.defer())return;
    const tbody=UI.elements.receivingTableBody;if(!tbody)return;refreshReceivingCategoryFilter();tbody.innerHTML="";
    const issues=UI.receivingFilters.issues instanceof Set?UI.receivingFilters.issues:new Set(["not_received","partial","received_any","over","manual"]);
    const searchFilter=normalizeReceivingSearchText(UI.receivingFilters.search||"");
    const active=typeof getActiveReceivingOrderNumbers==="function"?getActiveReceivingOrderNumbers():[];
    const selectedOrders=typeof getSelectedReceivingOrderNumbers==="function"?getSelectedReceivingOrderNumbers():active;
    let rows=[];
    if(typeof getPerOrderReceivingRows==="function"&&active.length){
        const orders=(typeof isLikelyZebraDevice==="function"&&isLikelyZebraDevice())?selectedOrders:(selectedOrders.length?selectedOrders:[active[0]].filter(Boolean));
        const receivedMap=typeof buildReceivedQuantityByOrder==="function"?buildReceivedQuantityByOrder():null;
        const workspaceByCode=new Map((AppState.workspace?.orderData||[]).map(item=>[normalizeItemCode(item?.itemCode||""),item]));
        orders.forEach(orderNumber=>getPerOrderReceivingRows(orderNumber,{receivedMap,workspaceByCode}).forEach(r=>{
            const received=toNumber(r["Received Qty"],0),ordered=toNumber(r["Ordered Qty"],0);
            /* Derive the live issue from authoritative quantities instead of
               trusting a cached presentation key. This keeps Discrepancy and
               Over Received consistent even when a row projection is stale. */
            const issue=r.issueKey==="manual"?"manual":
                received>ordered?"over":
                ordered>0&&received<=0?"not_received":
                ordered>0&&received<ordered?"partial":
                received>0?"received_any":"";
            const match=issues.has(issue)||(issues.has("received_any")&&received>0);
            if(match) rows.push({orderNumber,itemCode:r["Item Number"],itemName:r["Item Name"],orderedQty:ordered,receivedQty:received,remainingQty:Math.max(0,ordered-received),status:issue==="over"?"Over Received":issue==="not_received"?"Not Received":issue==="partial"?"Partial Shortage":issue==="manual"?"Extra Item":"Completed",group_name:r["Group"]||r.group_name||"",category:r["Category"]||"",sub_category:r["Sub Category"]||r.sub_category||"",manual:issue==="manual"});
        }));
    }else{
        rows=(AppState.workspace.orderData||[]).filter(item=>{
            if(selectedOrders.length&&!selectedOrders.some(order=>itemBelongsToOrderScope(item,order)))return false;
            const issue=getReceivingIssueKey(item),received=toNumber(item.receivedQty,0);
            return issues.has(issue)||(issues.has("received_any")&&received>0);
        });
    }
    if(typeof getUnassignedReceivingReportRows==='function'&&(issues.has('manual')||issues.has('received_any'))){
        rows.push(...getUnassignedReceivingReportRows().map(r=>({orderNumber:'',unassigned:true,receivedDate:r['Received Date'],itemCode:r['Item Number'],itemName:r['Item Name'],orderedQty:0,receivedQty:r['Received Qty'],remainingQty:0,status:'Extra Item',manual:true,group_name:r.Group,category:r.Category,sub_category:r['Sub Category']})));
    }
    if(window.PharmFlowClassificationFilters){
        const classification=UI.receivingFilters.classification||{};
        const selectedGroups=Array.isArray(classification.groups)?classification.groups:[];
        const scopedForChoices=(AppState.workspace.orderData||[]).filter(item=>!selectedOrders.length||selectedOrders.some(order=>itemBelongsToOrderScope(item,order)));
        const availableGroups=window.PharmFlowClassificationFilters.choices(scopedForChoices,classification)?.groups||[];
        const allGroupsSelected=!selectedGroups.length ||
            (availableGroups.length>0 && availableGroups.every(group=>selectedGroups.includes(group)));
        /* Select All is a true unfiltered view. This deliberately preserves
           unclassified Extra Items reconstructed from durable transactions. */
        if(!allGroupsSelected) rows=window.PharmFlowClassificationFilters.filter(rows,classification);
    }
    if(searchFilter) rows=rows.filter(item=>matchesReceivingSearch(item,searchFilter));
    UI.receivingVisibleItems=rows.slice();const d=document.getElementById("rsDisplayedItems");if(d)d.textContent=rows.length;refreshReceivingIssueCards();if(typeof refreshReceivingVerificationSummary==="function")refreshReceivingVerificationSummary();
    const inline=document.getElementById("receivingInlineResult");
    if(!(AppState.workspace.orderData||[]).length&&!rows.length){if(inline){inline.hidden=true;inline.innerHTML="";}tbody.innerHTML='<tr><td colspan="9" class="tableEmptyState">No order items loaded.</td></tr>';return;}
    if(!rows.length){if(inline){inline.hidden=true;inline.innerHTML="";}tbody.innerHTML='<tr><td colspan="9" class="tableEmptyState">No items match the selected filters.</td></tr>';return;}
    rows.forEach((item,index)=>{const tr=createReceivingTableRow(item,index);tr.dataset.orderNumber=item.orderNumber||"";tbody.appendChild(tr);});
    if(inline){ inline.hidden=true; inline.innerHTML=""; }

}
function refreshReceivingCategoryFilter(){
    const host=document.getElementById("receivingClassificationFilters");if(!host||!window.PharmFlowClassificationFilters)return;
    const active=typeof getActiveReceivingOrderNumbers==="function"?getActiveReceivingOrderNumbers():[];
    const selected=typeof getSelectedReceivingOrderNumbers==="function"?getSelectedReceivingOrderNumbers():active;
    const scoped=(AppState.workspace.orderData||[]).filter(item=>!selected.length||selected.some(order=>itemBelongsToOrderScope(item,order)));
    const state=UI.receivingFilters.classification||(UI.receivingFilters.classification={groups:[],categories:[],subCategories:[]});
    const choices=window.PharmFlowClassificationFilters.choices(scoped,state);
    const labels={groups:"GROUPS"};
    ["groups"].forEach(key=>{
        const details=host.querySelector('[data-class-filter="'+key+'"]'),menu=details?.querySelector(".pfrFilterMenu");if(!menu)return;
        const allowed=new Set(choices[key]);state[key]=(state[key]||[]).filter(v=>allowed.has(v));
        /* Empty group state means the default unfiltered view. Reflect that
           truthfully in the selector by checking every available Group. */
        if(key==="groups" && state[key].length===0 && choices[key].length) state[key]=choices[key].slice();
        const sig=choices[key].join("|")+"::"+state[key].join("|");if(menu.dataset.signature===sig)return;menu.dataset.signature=sig;
        menu.innerHTML=`<div class="pfrFilterOptions">${choices[key].length?choices[key].map(v=>`<label><input type="checkbox" value="${escapeHTML(v)}" ${state[key].includes(v)?"checked":""}><span>${escapeHTML(window.PharmFlowClassificationFilters.displayGroup(v))}</span></label>`).join(""):'<span class="tableEmptyState">No groups</span>'}</div><div class="pfrFilterActions"><button type="button" data-group-action="all">Select All</button><button type="button" data-group-action="clear">Clear</button><button type="button" data-group-action="ok">OK</button></div>`;
        const groupLabel=details.querySelector("#receivingGroupFilterLabel")||details.querySelector("summary strong");
        const groupText=!state[key].length||state[key].length===choices[key].length?"Group":state[key].length===1?window.PharmFlowClassificationFilters.displayGroup(state[key][0]):state[key].length+" groups";
        if(groupLabel) groupLabel.textContent=groupText;
    });
    if(host.dataset.bound!=="1"){
        host.dataset.bound="1";
        host.addEventListener("change",event=>{const details=event.target.closest("[data-class-filter]");if(!details)return;const key=details.dataset.classFilter;state[key]=[...details.querySelectorAll('input:checked')].map(x=>x.value);if(key==="groups"){state.categories=[];state.subCategories=[];}if(key==="categories")state.subCategories=[];refreshReceivingTable();});
        host.addEventListener("click",event=>{const action=event.target.closest('[data-group-action]')?.dataset.groupAction;if(!action)return;event.preventDefault();const details=event.target.closest('details'),boxes=[...details.querySelectorAll('input[type="checkbox"]')];if(action==="all")boxes.forEach(box=>box.checked=true);if(action==="clear")boxes.forEach(box=>box.checked=false);if(action==="ok")details.open=false;state.groups=boxes.filter(box=>box.checked).map(box=>box.value);state.categories=[];state.subCategories=[];refreshReceivingTable();});
    }
}

/* =====================================================
   RECEIVING TABLE ROW
===================================================== */

function createReceivingTableRow(
    item,
    index
){

    const row =
        document.createElement(
            "tr"
        );

    row.className =
        getReceivingRowClass(
            item.status
        );

    row.dataset.itemCode =
        item.itemCode;

    row.innerHTML = `

        <td>
            ${index + 1}
        </td>

        <td class="receivingOrderCell">
            ${escapeHTML(toSafeString(item.orderNumber || (Array.isArray(item.orderNumbers) ? item.orderNumbers[0] : "") || "—"))}
        </td>

        <td>
            ${escapeHTML(
                item.itemCode
            )}
        </td>

        <td>

            ${escapeHTML(
                item.itemName
            )}
            ${item.unassigned?`<small class="receivingExtraDate">Received: ${escapeHTML(item.receivedDate||"—")}</small>`:""}

            ${
                item.manual
                ?
                '<span class="manualBadge">MANUAL</span>'
                :
                ""
            }

        </td>

        <td class="receivingCategoryCell">
            ${escapeHTML(toSafeString((window.PharmFlowClassificationFilters?.displayGroup(window.PharmFlowClassificationFilters?.normalizeReceiving(item)?.group) || "—")))}
        </td>

        <td>
            ${toNumber(
                item.orderedQty,
                0
            )}
        </td>

        <td>

            ${item.unassigned?`<span class="tableQtyValue">${toNumber(item.receivedQty,0)}</span>`:`<div class="tableQtyControl">

                <button
                    type="button"
                    class="tableQtyButton"
                    data-action="minus"
                >
                    −
                </button>

                <button
                    type="button"
                    class="tableQtyValue"
                    data-action="edit"
                >
                    ${toNumber(
                        item.receivedQty,
                        0
                    )}
                </button>

                <button
                    type="button"
                    class="tableQtyButton"
                    data-action="plus"
                >
                    +
                </button>

            </div>`}

        </td>

        <td>${renderReceivingDifference(item.orderedQty,item.receivedQty)}</td>

        <td>
            ${renderStatusBadge(
                item.status
            )}
        </td>

    `;


    row
        .querySelector(
            '[data-action="plus"]'
        )
        ?.addEventListener(
            "click",
            function(event){

                event.stopPropagation();

                if(item.orderNumber){AppState.workspace.selectedOrderNumber=item.orderNumber;AppState.workspace.orderName=item.orderNumber;}
                increaseItemQuantity(item.itemCode,1,item.orderNumber||"");

            }
        );


    row
        .querySelector(
            '[data-action="minus"]'
        )
        ?.addEventListener(
            "click",
            function(event){

                event.stopPropagation();

                if(item.orderNumber){AppState.workspace.selectedOrderNumber=item.orderNumber;AppState.workspace.orderName=item.orderNumber;}
                decreaseItemQuantity(item.itemCode,1,item.orderNumber||"");

            }
        );


    row
        .querySelector(
            '[data-action="edit"]'
        )
        ?.addEventListener(
            "click",
            function(event){

                event.stopPropagation();

                if(item.orderNumber){AppState.workspace.selectedOrderNumber=item.orderNumber;AppState.workspace.orderName=item.orderNumber;}
                openQuantityEditPrompt(getItemByCode?.(item.itemCode)||item);

            }
        );


    return row;

}


/* =====================================================
   DEVICE-LOCAL QUANTITY HELPERS
   Phase 2C.7.3
===================================================== */

function getCurrentDeviceId(){
    try{
        if(typeof ensureDeviceId === "function"){
            return toSafeString(ensureDeviceId());
        }
    }catch(_){ }

    return toSafeString(AppState?.session?.deviceId || "");
}

function getDeviceItemReceivedQuantity(itemCode){
    const code = normalizeItemCode(itemCode);
    const deviceId = getCurrentDeviceId();

    if(!code || !deviceId){
        return 0;
    }

    const history = Array.isArray(AppState?.workspace?.receivingHistory)
        ? AppState.workspace.receivingHistory
        : [];

    const net = history.reduce((sum, tx)=>{
        if(normalizeItemCode(tx?.itemCode) !== code){
            return sum;
        }

        if(toSafeString(tx?.deviceId || "") !== deviceId){
            return sum;
        }

        return sum + toNumber(tx?.quantity, 0);
    }, 0);

    return Math.max(0, net);
}

/*
   Current batch = the uninterrupted run of actions for the item on THIS device.
   As soon as this device works on another item, the next scan of the original
   item starts a fresh batch at 1. Other devices never reset this local batch.
*/
const HANDHELD_BATCH_BOUNDARY_KEY="PRS_HH_BATCH_BOUNDARIES_V1";

function readHandheldBatchBoundaries(){
    try{
        const parsed=JSON.parse(localStorage.getItem(HANDHELD_BATCH_BOUNDARY_KEY)||"{}");
        return parsed && typeof parsed==="object" ? parsed : {};
    }catch(_){
        return {};
    }
}

function writeHandheldBatchBoundaries(value){
    try{
        localStorage.setItem(
            HANDHELD_BATCH_BOUNDARY_KEY,
            JSON.stringify(value||{})
        );
    }catch(_){}
}

function setHandheldBatchBoundary(itemCode,at=nowISO()){
    const code=normalizeItemCode(itemCode);
    if(!code) return;

    const map=readHandheldBatchBoundaries();
    map[code]=String(at||nowISO());
    writeHandheldBatchBoundaries(map);
}

function getHandheldBatchBoundaryTime(itemCode){
    const code=normalizeItemCode(itemCode);
    if(!code) return 0;

    let boundary=0;

    /* Explicit local Clear/Cancel starts a new worker batch without deleting
       receiving transactions. */
    try{
        const local=readHandheldBatchBoundaries()[code];
        const localTime=new Date(local||0).getTime();
        if(Number.isFinite(localTime)){
            boundary=Math.max(boundary,localTime);
        }
    }catch(_){}

    /* A direct quantity edit on ANOTHER device is an authoritative
       reconciliation boundary. Example: pharmacist sets Received to zero on PC.
       Old Handheld batch UI must not continue showing the pre-correction batch. */
    const deviceId=getCurrentDeviceId();
    const history=Array.isArray(AppState?.workspace?.receivingHistory)
        ? AppState.workspace.receivingHistory
        : [];

    history.forEach(tx=>{
        if(normalizeItemCode(tx?.itemCode)!==code) return;
        if(toSafeString(tx?.deviceId||"")===deviceId) return;

        const source=toSafeString(tx?.source||"").toUpperCase();
        if(
            source!==String(ReceivingEngine?.adjustmentSources?.editIncrease||"MANUAL_EDIT_INCREASE").toUpperCase() &&
            source!==String(ReceivingEngine?.adjustmentSources?.editDecrease||"MANUAL_EDIT_DECREASE").toUpperCase()
        ){
            return;
        }

        const time=new Date(tx?.dateTime||0).getTime();
        if(Number.isFinite(time)){
            boundary=Math.max(boundary,time);
        }
    });

    return boundary;
}

function getCurrentBatchQuantity(itemCode){
    const code=normalizeItemCode(itemCode);
    const currentDeviceId=getCurrentDeviceId();
    if(!code) return 0;

    const boundaryTime=getHandheldBatchBoundaryTime(code);
    const history=Array.isArray(AppState?.workspace?.receivingHistory)
        ? AppState.workspace.receivingHistory : [];
    const lastScan=AppState?.workspace?.lastScan;
    const lastScanMatches=normalizeItemCode(lastScan?.itemCode)===code;

    let anchoredDeviceId=currentDeviceId;
    if(lastScanMatches && lastScan?.transactionId){
        const anchorTx=history.find(tx=>
            toSafeString(tx?.transactionId||"")===toSafeString(lastScan.transactionId||"")
        );
        if(anchorTx?.deviceId) anchoredDeviceId=toSafeString(anchorTx.deviceId);
    }

    if(!anchoredDeviceId){
        return lastScanMatches ? Math.max(0,toNumber(lastScan?.quantity,0)) : 0;
    }

    const local=history.map((tx,index)=>({tx,index})).filter(row=>{
        if(toSafeString(row.tx?.deviceId||"")!==anchoredDeviceId) return false;
        const time=new Date(row.tx?.dateTime||0).getTime();
        return !Number.isFinite(boundaryTime) || time>boundaryTime;
    }).sort((a,b)=>{
        const ta=new Date(a.tx?.dateTime||0).getTime();
        const tb=new Date(b.tx?.dateTime||0).getTime();
        return ta===tb ? a.index-b.index : ta-tb;
    });

    if(!local.length){
        return lastScanMatches ? Math.max(0,toNumber(lastScan?.quantity,0)) : 0;
    }

    let endIndex=local.length-1;
    if(lastScanMatches && lastScan?.transactionId){
        const wanted=toSafeString(lastScan.transactionId);
        const found=local.findIndex(row=>toSafeString(row.tx?.transactionId||"")===wanted);
        if(found>=0) endIndex=found;
    }

    if(normalizeItemCode(local[endIndex]?.tx?.itemCode)!==code){
        return lastScanMatches ? Math.max(0,toNumber(lastScan?.quantity,0)) : 0;
    }

    let qty=0;
    for(let i=endIndex;i>=0;i--){
        const txCode=normalizeItemCode(local[i]?.tx?.itemCode);
        if(txCode!==code) break;
        qty+=toNumber(local[i]?.tx?.quantity,0);
    }
    if(qty===0 && lastScanMatches) return Math.max(0,toNumber(lastScan?.quantity,0));
    return Math.max(0,qty);
}

function getDeviceLastItemActionQuantity(itemCode){
    const code = normalizeItemCode(itemCode);
    const deviceId = getCurrentDeviceId();
    const history = Array.isArray(AppState?.workspace?.receivingHistory)
        ? AppState.workspace.receivingHistory
        : [];

    const row = history
        .filter(tx=>normalizeItemCode(tx?.itemCode)===code && toSafeString(tx?.deviceId||"")===deviceId)
        .sort((a,b)=>new Date(b?.dateTime||0)-new Date(a?.dateTime||0))[0];

    return row ? toNumber(row.quantity,0) : 0;
}

/* =====================================================
   EDIT QUANTITY
===================================================== */

function openQuantityEditPrompt(item){

    if(!item){
        return;
    }

    if(typeof isLikelyZebraDevice==="function" && isLikelyZebraDevice()){
        let handheldModal=document.getElementById("handheldBatchAddModal");

        if(!handheldModal){
            handheldModal=document.createElement("div");
            handheldModal.id="handheldBatchAddModal";
            handheldModal.className="quantityAdjustmentModal handheldReceivedEditModal";

            handheldModal.innerHTML=`
              <div class="quantityAdjustmentCard handheldReceivedEditCard">
                <div class="quantityAdjustmentHeader">
                  <div>
                    <span class="sectionEyebrow">ADD REMAINING PACKS</span>
                    <h3 id="handheldBatchAddName">-</h3>
                  </div>
                  <button type="button" id="btnCloseHandheldBatchAdd" class="iconButton" aria-label="Close">✕</button>
                </div>

                <div class="handheldScanAcknowledgement">
                  <span>✓ FIRST PACK ALREADY SCANNED</span>
                  <strong id="handheldBatchCurrentQty">1</strong>
                </div>

                <label class="quantityAdjustmentLabel" for="handheldBatchAddInput">
                  Add remaining packs
                </label>

                <input id="handheldBatchAddInput" class="quantityAdjustmentInput"
                       type="number" min="1" step="1" inputmode="numeric" value="">

                <button type="button" id="btnAddHandheldBatchQty" class="primaryButton">
                  ADD REMAINING
                </button>
              </div>`;

            document.body.appendChild(handheldModal);

            const close=()=>{
                try{ document.activeElement?.blur?.(); }catch(_){}
                handheldModal.classList.remove("open");
                setTimeout(()=>window.hhRefreshReadyState?.(),20);
            };

            document.getElementById("btnCloseHandheldBatchAdd")?.addEventListener("click",close);
            handheldModal.addEventListener("click",event=>{
                if(event.target===handheldModal) close();
            });

            document.getElementById("handheldBatchAddInput")?.addEventListener("keydown",event=>{
                if(event.key==="Enter"){
                    event.preventDefault();
                    try{ event.target.blur(); }catch(_){}
                    document.getElementById("btnAddHandheldBatchQty")?.click();
                }
            });

            document.getElementById("btnAddHandheldBatchQty")?.addEventListener("click",()=>{
                try{ document.activeElement?.blur?.(); }catch(_){}

                const code=handheldModal.dataset.itemCode;
                const input=document.getElementById("handheldBatchAddInput");
                const additional=toNumber(input?.value,0);

                if(additional<=0){
                    showToast("Enter additional packs","warning");
                    return;
                }

                const tx=addItemReceivedQuantity(code,additional,"HANDHELD_BATCH_ADD");
                if(tx){
                    handheldModal.classList.remove("open");
                    refreshEntireUI?.();
                    setTimeout(()=>window.hhRefreshReadyState?.(),20);
                }
            });
        }

        handheldModal.dataset.itemCode=item.itemCode;

        setElementText(
            document.getElementById("handheldBatchAddName"),
            item.itemName||item.itemCode
        );

        setElementText(
            document.getElementById("handheldBatchCurrentQty"),
            getCurrentBatchQuantity(item.itemCode)
        );

        const input=document.getElementById("handheldBatchAddInput");
        if(input){ input.value=""; }

        handheldModal.classList.add("open");

        setTimeout(()=>{
            try{
                input?.focus();
                input?.select();
            }catch(_){}
        },20);

        return;
    }

    let modal =
        document.getElementById(
            "quantityAdjustmentModal"
        );

    if(!modal){

        modal = document.createElement("div");
        modal.id = "quantityAdjustmentModal";
        modal.className = "quantityAdjustmentModal";

        modal.innerHTML = `
            <div class="quantityAdjustmentCard">
                <div class="quantityAdjustmentHeader">
                    <div>
                        <span class="sectionEyebrow">QUANTITY</span>
                        <h3 id="quantityAdjustmentItemName">-</h3>
                    </div>
                    <button type="button" id="btnCloseQuantityAdjustment" class="iconButton" aria-label="Close">✕</button>
                </div>

                <div class="quantityCurrentTotal">
                    <span>Received — All Devices</span>
                    <strong id="quantityAdjustmentCurrent">0</strong>
                </div>

                <div class="quantityCurrentTotal" style="margin-top:8px;">
                    <span>Current Batch Qty</span>
                    <strong id="quantityAdjustmentDeviceCurrent">0</strong>
                </div>

                <div id="quantityAddMode">
                    <label class="quantityAdjustmentLabel" for="quantityAdjustmentInput">
                        Additional quantity from this batch
                    </label>

                    <input
                        id="quantityAdjustmentInput"
                        class="quantityAdjustmentInput"
                        type="number"
                        min="0"
                        step="1"
                        value="1"
                        inputmode="numeric"
                    >

                    <div class="quantityCurrentTotal" style="margin-top:8px;">
                        <span>New Batch Qty</span>
                        <strong id="quantityAdjustmentPreview">0</strong>
                    </div>

                    <p class="quantityAdjustmentHelp">
                        Enter only the <strong>additional</strong> packs in front of you after the scanned pack(s).
                        Press <strong>Enter</strong> to add them and return to scanning.
                    </p>

                    <div class="quantityAdjustmentActions">
                        <button type="button" id="btnQuantityAdd" class="primaryButton">+ Add 1</button>
                    </div>

                    <button type="button" id="btnShowQuantityCorrection" class="authSecondaryLink" style="margin-top:8px;">
                        Correct received total
                    </button>
                </div>

                <div id="quantityCorrectionMode" hidden>
                    <label class="quantityAdjustmentLabel" for="quantityCorrectionInput">
                        Replace all-device received total with
                    </label>
                    <input
                        id="quantityCorrectionInput"
                        class="quantityAdjustmentInput"
                        type="number"
                        min="0"
                        step="1"
                        value="0"
                        inputmode="numeric"
                    >
                    <p class="quantityAdjustmentHelp">
                        This is a correction to the <strong>shared total across all devices</strong>. Use only when the current received total is wrong.
                    </p>
                    <div class="quantityAdjustmentActions">
                        <button type="button" id="btnQuantitySetTotal" class="secondaryButton">Confirm Correct Total</button>
                        <button type="button" id="btnCancelQuantityCorrection" class="secondaryButton">Back</button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        document
            .getElementById("btnCloseQuantityAdjustment")
            ?.addEventListener("click", closeQuantityAdjustmentModal);

        modal.addEventListener("click", function(event){
            if(event.target === modal){
                closeQuantityAdjustmentModal();
            }
        });

        modal.addEventListener("keydown", function(event){
            if(event.key === "Escape"){
                event.preventDefault();
                closeQuantityAdjustmentModal();
                return;
            }

            if(event.key !== "Enter"){
                return;
            }

            const correctionMode = !document.getElementById("quantityCorrectionMode")?.hidden;
            event.preventDefault();

            /* Close Android numeric keyboard deterministically before saving. */
            try{ document.activeElement?.blur?.(); }catch(_){ }

            if(correctionMode){
                document.getElementById("btnQuantitySetTotal")?.click();
            }else{
                document.getElementById("btnQuantityAdd")?.click();
            }
        });
    }

    modal.dataset.itemCode = item.itemCode;

    setElementText(
        document.getElementById("quantityAdjustmentItemName"),
        item.itemName
    );

    const allDevicesQty = toNumber(item.receivedQty, 0);
    const thisDeviceQty = getOperationalCurrentBatchQuantity(item.itemCode);

    setElementText(document.getElementById("quantityAdjustmentCurrent"), allDevicesQty);
    setElementText(document.getElementById("quantityAdjustmentDeviceCurrent"), thisDeviceQty);

    const input = document.getElementById("quantityAdjustmentInput");
    const correctionInput = document.getElementById("quantityCorrectionInput");
    const addMode = document.getElementById("quantityAddMode");
    const correctionMode = document.getElementById("quantityCorrectionMode");
    const addButton = document.getElementById("btnQuantityAdd");
    const setButton = document.getElementById("btnQuantitySetTotal");
    const preview = document.getElementById("quantityAdjustmentPreview");

    if(addMode){ addMode.hidden = false; }
    if(correctionMode){ correctionMode.hidden = true; }
    if(input){ input.value = "1"; }
    if(correctionInput){ correctionInput.value = String(allDevicesQty); }

    function refreshAddPreview(){
        const additional = Math.max(0, toNumber(input?.value, 0));
        if(preview){ preview.textContent = String(thisDeviceQty + additional); }
        if(addButton){ addButton.textContent = `+ Add ${additional}`; }
    }

    input?.addEventListener("input", refreshAddPreview, {once:false});
    refreshAddPreview();

    document.getElementById("btnShowQuantityCorrection").onclick = function(){
        if(addMode){ addMode.hidden = true; }
        if(correctionMode){ correctionMode.hidden = false; }
        if(correctionInput){
            correctionInput.value = String(toNumber(getItemByCode(modal.dataset.itemCode)?.receivedQty, allDevicesQty));
            setTimeout(()=>{ correctionInput.focus(); correctionInput.select(); }, 20);
        }
    };

    document.getElementById("btnCancelQuantityCorrection").onclick = function(){
        if(correctionMode){ correctionMode.hidden = true; }
        if(addMode){ addMode.hidden = false; }
        setTimeout(()=>{ input?.focus(); input?.select(); }, 20);
    };

    addButton.onclick = function(){
        try{ document.activeElement?.blur?.(); }catch(_){ }
        const code = modal.dataset.itemCode;
        const quantity = toNumber(input?.value, 0);

        if(quantity <= 0){
            showToast("Enter the additional quantity to add", "warning");
            return;
        }

        const transaction = addItemReceivedQuantity(code, quantity, "MANUAL_ADD");
        if(transaction){
            closeQuantityAdjustmentModal();
        }
    };

    setButton.onclick = function(){
        try{ document.activeElement?.blur?.(); }catch(_){ }
        const code = modal.dataset.itemCode;
        const total = toNumber(correctionInput?.value, -1);

        if(total < 0){
            showToast("Enter a valid total quantity", "warning");
            return;
        }

        const transaction = setItemReceivedQuantity(code, total);
        if(transaction){
            closeQuantityAdjustmentModal();
        }
    };

    modal.classList.add("open");

    setTimeout(()=>{
        input?.focus();
        input?.select();
    },30);
}


function closeQuantityAdjustmentModal(){

    document
        .getElementById(
            "quantityAdjustmentModal"
        )
        ?.classList
        .remove(
            "open"
        );

    focusScannerInput();
}



/* =====================================================
   ROW HIGHLIGHT
===================================================== */

function highlightReceivingRow(
    itemCode
){

    const code =
        normalizeItemCode(
            itemCode
        );

    const rows =
        document.querySelectorAll(
            "#receivingTableBody tr[data-item-code]"
        );

    let found =
        null;

    rows.forEach(row=>{

        row.classList.remove(
            "recentlyUpdated"
        );

        if(
            normalizeItemCode(
                row.dataset.itemCode
            )
            ===
            code
        ){

            found =
                row;

        }

    });

    if(!found){
        return;
    }

    found.classList.add(
        "recentlyUpdated"
    );

    setTimeout(()=>{

        found.classList.remove(
            "recentlyUpdated"
        );

    },1800);

}


/* =====================================================
   REFRESH SMART SELECTED ITEM
===================================================== */

function refreshSelectedSmartItem(){

    const selected =
        UI.smartScan.selectedItem;

    if(!selected){
        return;
    }

    const current =
        getItemByCode(
            selected.itemCode
        );

    if(!current){
        return;
    }

    UI.smartScan.selectedItem =
        current;

    setElementText(
        document.getElementById(
            "smartSelectedReceived"
        ),
        current.receivedQty
    );

    setElementText(
        document.getElementById(
            "smartSelectedRemaining"
        ),
        current.remainingQty
    );

}


/* =====================================================
   ROW CLASS
===================================================== */

function getReceivingRowClass(status){

    switch(status){

        case APP_CONFIG.statuses.receiving:
            return "rowReceiving";

        case APP_CONFIG.statuses.completed:
            return "rowCompleted";

        case APP_CONFIG.statuses.over:
            return "rowOver";

        case APP_CONFIG.statuses.manual:
            return "rowManual";

        default:
            return "rowPending";

    }

}


/* =====================================================
   STATUS BADGE
===================================================== */

function renderStatusBadge(status){

    let className =
        "statusPending";

    switch(status){

        case APP_CONFIG.statuses.receiving:

            className =
                "statusReceiving";

            break;


        case APP_CONFIG.statuses.completed:

            className =
                "statusCompleted";

            break;


        case APP_CONFIG.statuses.over:

            className =
                "statusOver";

            break;


        case APP_CONFIG.statuses.manual:

            className =
                "statusManual";

            break;

    }

    return `

        <span
            class="statusBadge ${className}"
        >
            ${escapeHTML(
                status || "Pending"
            )}
        </span>

    `;

}


/* =====================================================
   FILE LISTS
===================================================== */

function refreshFileLists(){
    // The open modal owns its loading/authority projection, including cached UI references.
    if(document.getElementById('pfnOrdersOverlay') && typeof window.refreshOpenManageOrders==='function'){
        window.refreshOpenManageOrders();
        return;
    }

    renderFileList(
        UI.elements.orderFilesList,
        AppState.workspace.orderFiles,
        "No order files loaded."
    );

}


function renderFileList(
    container,
    files,
    emptyText
){

    if(!container){
        return;
    }

    container.innerHTML =
        "";

    if(
        !Array.isArray(files) ||
        files.length === 0
    ){

        container.innerHTML = `

            <div class="emptyState">
                ${escapeHTML(
                    emptyText
                )}
            </div>

        `;

        return;
    }

    files.forEach(file=>{

        const element =
            document.createElement(
                "div"
            );

        element.className =
            "fileItem";

        element.innerHTML = `

            <div>

                <strong>
                    ${escapeHTML(
                        file.name || "File"
                    )}
                </strong>

                <br>

                <small>
                    ${escapeHTML(
                        file.importedAt
                        ?
                        formatDateTime(
                            file.importedAt
                        )
                        :
                        ""
                    )}
                </small>

            </div>

            <div class="fileItemActions">
                <small>${toInteger(file.rows,0)} rows</small>
                ${container===UI.elements.orderFilesList ? `<button type="button" class="removeActiveOrderButton" data-remove-order-file="${escapeHTML(file.id||"")}" title="Close this order and remove it from Active Receiving">Close Order</button>` : ""}
            </div>

        `;

        container.appendChild(element);
        if(typeof decorateReceivingRecoveryControls==="function")decorateReceivingRecoveryControls();
        const removeBtn=element.querySelector("[data-remove-order-file]");
        if(removeBtn){ removeBtn.addEventListener("click",event=>{ event.stopPropagation(); requestRemoveActiveOrderFile(removeBtn.dataset.removeOrderFile); }); }

    });

}


/* =====================================================
   MASTER GTIN STATUS
===================================================== */

function refreshMasterGTINUI(){

    const status =
        typeof getMasterGTINStatus === "function"
        ? getMasterGTINStatus()
        : null;

    const headerMaster=document.getElementById("headerMasterGTINStatus");

    if(!status || status.installed !== true || status.apiVersion!==2){

        if(headerMaster){
            headerMaster.textContent=navigator.onLine ? "UNAVAILABLE" : "OFFLINE";
            headerMaster.title=navigator.onLine
                ? "Global GTIN Master data has not been loaded in this environment"
                : "Global GTIN Master is unavailable while offline";
        }

        setElementText(
            UI.elements.masterGTINMatchedCount,
            "0"
        );

        if(UI.elements.masterGTINNotice){
            UI.elements.masterGTINNotice.textContent =
                "System Global GTIN data is not loaded in this environment. Cloud mapping remains unavailable until the approved dataset is provided.";
            UI.elements.masterGTINNotice.className =
                "masterGTINNotice warning";
        }

        const ordersMasterStatus=document.getElementById("ordersMasterStatus");
        const ordersMasterCount=document.getElementById("ordersMasterItemCount");
        const ordersMasterUpdated=document.getElementById("ordersMasterUpdatedAt");
        const ordersMasterCard=document.getElementById("ordersGlobalMasterCard");

        if(ordersMasterStatus){
            ordersMasterStatus.textContent=navigator.onLine ? "UNAVAILABLE" : "OFFLINE";
        }
        if(ordersMasterCount) ordersMasterCount.textContent="0";
        setElementText(document.getElementById("ordersMasterIdentifierCount"),"0");
        if(ordersMasterUpdated) ordersMasterUpdated.textContent="-";
        if(ordersMasterCard){
            ordersMasterCard.classList.remove("isActive","isSyncing");
        }

        return;
    }

    if(headerMaster){
        const count=toInteger(status.itemCount,0);
        headerMaster.textContent=navigator.onLine ? "ACTIVE · "+count.toLocaleString() : "CACHED · "+count.toLocaleString();
        headerMaster.title="Global GTIN Master — "+count.toLocaleString()+" items";
    }

    setElementText(
        UI.elements.masterGTINMatchedCount,
        toInteger(
            status.currentOrder?.matchedItems,
            0
        ).toLocaleString()
    );

    /* Orders page uses the same Global Master status object as Settings
       and the header. It is a database status card, not a local file. */
    {
        const ordersMasterStatus=document.getElementById("ordersMasterStatus");
        const ordersMasterCount=document.getElementById("ordersMasterItemCount");
        const ordersMasterUpdated=document.getElementById("ordersMasterUpdatedAt");
        const ordersMasterCard=document.getElementById("ordersGlobalMasterCard");
        const count=toInteger(status.itemCount,0);
        setElementText(document.getElementById("ordersMasterIdentifierCount"),toInteger(status.identifierCount,0).toLocaleString());

        if(ordersMasterStatus){
            ordersMasterStatus.textContent=navigator.onLine ? "ACTIVE" : "CACHED";
        }
        if(ordersMasterCount){
            ordersMasterCount.textContent=count.toLocaleString();
        }
        if(ordersMasterUpdated){
            ordersMasterUpdated.textContent=status.updatedAt
                ? formatDateTime(status.updatedAt)
                : "-";
        }
        if(ordersMasterCard){
            ordersMasterCard.classList.remove("isSyncing");
            ordersMasterCard.classList.add("isActive");
        }
    }

    if(UI.elements.masterGTINNotice){

        const conflicts =
            toInteger(
                status.currentOrder?.conflictGTINs,
                0
            );

        const missing =
            toInteger(
                status.currentOrder?.missingItems,
                0
            );

        if(conflicts > 0){

            UI.elements.masterGTINNotice.textContent =
                conflicts +
                " GTIN conflict(s) found in the current order. Those ambiguous barcodes are blocked; use Item Number/Name search or fallback Mapping for them.";

            UI.elements.masterGTINNotice.className =
                "masterGTINNotice warning";

        }
        else if(missing > 0){

            UI.elements.masterGTINNotice.textContent =
                missing +
                " order item(s) have no usable Master GTIN. They can still be received by Item Number/Name or manual entry.";

            UI.elements.masterGTINNotice.className =
                "masterGTINNotice warning";

        }
        else{

            UI.elements.masterGTINNotice.textContent =
                "System Global GTIN is active for the current order. Mapping file is not required.";

            UI.elements.masterGTINNotice.className =
                "masterGTINNotice success";

        }

    }
}


/* =====================================================
   HEALTH
===================================================== */

function refreshHealthSummary(){

    const orders =
        AppState.workspace.orderData;

    const mappings =
        AppState.workspace.mappingData;

    setElementText(
        UI.elements.healthOrderItems,
        orders.length
    );

    /* Data Health is order-scoped. mappingData also contains the cached
       Global Master projection, so its raw length must never be shown when
       there are no active order items. Count only mappings owned by the
       current order item set. */
    const activeOrderCodes=new Set(
        (orders||[])
            .map(item=>normalizeItemCode(item?.itemCode||""))
            .filter(Boolean)
    );
    const matchedOrderCodes=new Set(
        (mappings||[])
            .map(mapping=>normalizeItemCode(mapping?.itemCode||""))
            .filter(code=>code && activeOrderCodes.has(code))
    );

    const identifierStatus=document.getElementById('pfnOrdersOverlay')?.dataset.identifiersStatus;
    if(identifierStatus==='loading'||identifierStatus==='error'){
        const value=identifierStatus==='loading'?'Checking…':'Unavailable';
        setElementText(UI.elements.healthMappings,value);
        setElementText(UI.elements.healthMissingBarcode,value);
        setElementText(UI.elements.healthDuplicateGTIN,typeof getDuplicateGTINs==='function'?getDuplicateGTINs().length:0);
        return;
    }
    const authoritativeProjection=window.IdentifierService?.currentWorkspaceProjection();
    setElementText(
        UI.elements.healthMappings,
        authoritativeProjection?authoritativeProjection.filter(row=>!row.conflict&&row.identifiers.length>0).length:matchedOrderCodes.size
    );

    const missingMappings =
        typeof getItemsWithoutMapping ===
        "function"
        ?
        getItemsWithoutMapping()
        :
        [];

    setElementText(
        UI.elements.healthMissingBarcode,
        missingMappings.length
    );

    const duplicateGTINs =
        typeof getDuplicateGTINs ===
        "function"
        ?
        getDuplicateGTINs()
        :
        [];

    setElementText(
        UI.elements.healthDuplicateGTIN,
        duplicateGTINs.length
    );

}


/* =====================================================
   SESSION UI
===================================================== */

function refreshSessionUI(){

    const session =
        AppState.session;

    const hasActiveOrder=!!(
        AppState.workspace?.active===true &&
        (AppState.workspace?.orderData?.length || AppState.workspace?.orderFiles?.length)
    );

    setElementText(
        UI.elements.sessionPageId,
        !hasActiveOrder
            ? "INACTIVE"
            : (session.cloud === true ? "CONNECTED" : "LOCAL")
    );

    setElementText(
        UI.elements.sessionDeviceId,
        session.deviceId || "-"
    );

    setElementText(
        UI.elements.sessionQueueCount,
        Array.isArray(
            session.pendingQueue
        )
        ?
        session.pendingQueue.length
        :
        0
    );

    setElementText(
        UI.elements.sessionLastSave,
        session.lastSave
        ?
        formatDateTime(
            session.lastSave
        )
        :
        "-"
    );

    refreshHeader();

    refreshZebraInterface();

}


/* =====================================================
   ARCHIVE
===================================================== */

function refreshArchiveUI(){

    if(typeof PharmFlowRenderGate!=="undefined"&&PharmFlowRenderGate.defer()) return;

    const orders =
        AppState.archive.orders
        ||
        [];

    const transactions =
        AppState.archive.transactions
        ||
        [];

    setElementText(
        UI.elements.archiveOrderCount,
        orders.length
    );

    setElementText(
        UI.elements.archiveTransactionCount,
        transactions.length
    );

    renderArchiveTable(
        orders
    );

}


function getArchiveOrderNumbers(order){
    const values=[];
    const seen=new Set();
    const files=Array.isArray(order && order.orderFiles)?order.orderFiles:[];
    files.forEach(file=>{
        const raw=toSafeString(file && (file.documentId||file.orderNumber||file.order_number)).trim();
        const value=typeof normalizeOrderNumber==="function"?normalizeOrderNumber(raw):raw.toUpperCase().replace(/\s+/g,"");
        if(value && !seen.has(value)){seen.add(value);values.push(value);}
    });
    if(!values.length && order && order.orderNumber){
        const raw=toSafeString(order.orderNumber).trim();
        if(raw)values.push(raw);
    }
    return values;
}

function getArchiveOrderDate(order){
    const files=Array.isArray(order && order.orderFiles)?order.orderFiles:[];
    for(const file of files){
        const value=file && (file.orderDate||file.order_date||file.documentDate||file.reportDate);
        if(value){return formatDate(value);}
    }
    return "-";
}

async function requestDeleteArchivedOrder(internalOrderId,orderNumber){
    if(typeof isPharmacyAdmin==="function" && !isPharmacyAdmin()){
        showToast("Admin permission is required to delete a received order","warning");
        return false;
    }
    const safeOrder=toSafeString(orderNumber).trim();
    if(!safeOrder){showToast("Order Number is unavailable for this archive record","error");return false;}
    if(!await pharmFlowConfirm({title:"Delete Received Order?",message:"Delete "+safeOrder+" and its related Receiving data? This does NOT delete the Global GTIN Master or other orders.",confirmText:"Continue",tone:"danger"}))return false;
    const typed=window.prompt("Type the Order Number exactly to continue:\n\n"+safeOrder,"");
    if(toSafeString(typed).trim().toUpperCase()!==safeOrder.toUpperCase()){
        showToast("Order Number confirmation did not match","warning");
        return false;
    }
    if(!await pharmFlowConfirm({title:"Final Confirmation",message:"Permanently delete "+safeOrder+"?",confirmText:"Delete Order",tone:"danger"}))return false;
    showLoading("Deleting "+safeOrder+"...");
    try{
        if(typeof authRpc==="function" && typeof AuthState!=="undefined" && AuthState.context && AuthState.context.pharmacy_id){
            try{
                await authRpc("delete_pharmflow_order_complete",{
                    p_pharmacy_id:AuthState.context.pharmacy_id,
                    p_order_number:safeOrder,
                    p_confirmation:safeOrder
                });
            }catch(error){
                Logger.warn("Cloud order delete RPC unavailable or failed",error);
                throw new Error("Cloud order deletion failed. No local archive data was removed. "+(error.message||""));
            }
        }
        if(typeof deleteArchivedOrderLocalData!=="function")throw new Error("Local archive delete helper is unavailable");
        await deleteArchivedOrderLocalData(internalOrderId);

        /* Cloud is authoritative: reload Archive and lifecycle after deletion,
           then verify before ever showing a success toast. */
        if(typeof restoreHistoricalArchive==="function"){
            await restoreHistoricalArchive();
        }
        if(typeof refreshOrderLifecycleRegistry==="function"){
            await refreshOrderLifecycleRegistry();
        }
        if(typeof refreshItemTransferOrderOptions==="function"){
            refreshItemTransferOrderOptions();
        }

        if(
            typeof ReportsEngine!=="undefined" &&
            ReportsEngine.itemTransfer &&
            typeof normalizeOrderNumber==="function" &&
            normalizeOrderNumber(ReportsEngine.itemTransfer.orderNumber)===normalizeOrderNumber(safeOrder)
        ){
            ReportsEngine.itemTransfer={orderNumber:"",orderMeta:null,rows:[]};
            if(typeof renderItemTransferReport==="function")renderItemTransferReport();
        }

        const stillInArchive=(AppState.archive.orders||[]).some(order=>
            getArchiveOrderNumbers(order).some(number=>
                normalizeOrderNumber(number)===normalizeOrderNumber(safeOrder)
            )
        );

        const stillInRegistry=(
            typeof OrderLifecycleEngine!=="undefined" &&
            Array.isArray(OrderLifecycleEngine.records)
        ) ? OrderLifecycleEngine.records.some(row=>
            normalizeOrderNumber(row.order_number)===normalizeOrderNumber(safeOrder)
        ) : false;

        if(stillInArchive || stillInRegistry){
            throw new Error("Deletion was not confirmed by the cloud. The order remains protected.");
        }

        showToast("Order "+safeOrder+" permanently deleted","success");
        return true;
    }catch(error){
        Logger.error("Delete archived order failed",error);
        showToast(error.message||"Unable to delete order","error");
        return false;
    }finally{hideLoading();}
}
window.requestDeleteArchivedOrder=requestDeleteArchivedOrder;


function openArchivedDiscrepancyReport(internalOrderId){
    const order=(AppState.archive.orders||[]).find(
        row=>String(row?.orderId||"")===String(internalOrderId||"")
    );

    if(!order){
        showToast("Archived order could not be found","error");
        return false;
    }

    const fullReport=order.fullReceivingReport;
    const emailReport=order.discrepancyReport;

    if(fullReport && Array.isArray(fullReport.rows)){
        if(typeof openOrderStatusReportFromSnapshot==="function"){
            openOrderStatusReportFromSnapshot(
                JSON.parse(JSON.stringify(fullReport))
            );
            return true;
        }

        if(typeof printLiveReceivingReport==="function"){
            printLiveReceivingReport(
                JSON.parse(JSON.stringify(fullReport))
            );
            return true;
        }
    }

    /* Compatibility for reports finalized by 2C.10.2.2. */
    if(emailReport && Array.isArray(emailReport.rows)){
        openFinalizedDiscrepancyEmailPreview?.(
            JSON.parse(JSON.stringify(emailReport)),
            {fromArchive:true}
        );
        return true;
    }

    showToast(
        "No saved report is available for this older archive record",
        "warning"
    );
    return false;
}

window.openArchivedDiscrepancyReport=openArchivedDiscrepancyReport;


function renderArchiveTable(orders){
    const tbody=UI.elements.archiveTableBody;
    if(!tbody){return;}
    tbody.innerHTML="";
    if(!orders || orders.length===0){
        tbody.innerHTML=`<tr><td colspan="7" class="tableEmptyState">No archived orders yet.</td></tr>`;
        return;
    }
    orders.forEach(order=>{
        const numbers=getArchiveOrderNumbers(order);
        const displayNumber=numbers.length?numbers.join(", "):"Unavailable";
        const row=document.createElement("tr");
        row.innerHTML=`
            <td><strong>${escapeHTML(displayNumber)}</strong></td>
            <td>${escapeHTML(getArchiveOrderDate(order))}</td>
            <td>${escapeHTML(formatDate(order.closedAt||order.createdAt))}</td>
            <td>${toInteger(order.totalItems,0)}</td>
            <td>${toNumber(order.totalReceivedUnits,0)}</td>
            <td><span class="archiveStatus completed">${escapeHTML(order.status||"Received")}</span></td>
            <td>
              <div class="archiveRowActions">
                ${order.discrepancyReport && Array.isArray(order.discrepancyReport.rows)
                    ? `<button type="button" class="archiveViewReportButton" data-view-archive-report="${escapeHTML(order.orderId)}">View Report</button>`
                    : `<span class="archiveActionNote">No saved report</span>`}
                ${numbers.length===1
                    ? `<button type="button" class="archiveDeleteOrderButton" data-delete-archive-order="${escapeHTML(order.orderId)}" data-order-number="${escapeHTML(numbers[0])}">Delete Order</button>`
                    : `<span class="archiveActionNote">${numbers.length>1?"Batch record":"Order number unavailable"}</span>`}
              </div>
            </td>`;
        tbody.appendChild(row);
    });
    tbody.querySelectorAll("[data-view-archive-report]").forEach(button=>{
        button.addEventListener(
            "click",
            ()=>openArchivedDiscrepancyReport(button.dataset.viewArchiveReport)
        );
    });

    tbody.querySelectorAll("[data-delete-archive-order]").forEach(button=>{
        button.addEventListener("click",()=>requestDeleteArchivedOrder(button.dataset.deleteArchiveOrder,button.dataset.orderNumber));
    });
}



/* =====================================================
   OLD SEARCH MODAL
===================================================== */

function openItemSearchModal(
    defaultText = ""
){

    const modal =
        UI.elements.searchModal;

    const input =
        UI.elements.globalSearchInput;

    if(
        !modal ||
        !input
    ){
        return;
    }

    modal.classList.add(
        "open"
    );

    modal.setAttribute(
        "aria-hidden",
        "false"
    );

    input.value =
        defaultText;

    renderGlobalSearchResults(
        defaultText
    );

    setTimeout(()=>{

        input.focus();

        input.select();

    },50);

}


function closeItemSearchModal(){

    const modal =
        UI.elements.searchModal;

    if(!modal){
        return;
    }

    modal.classList.remove(
        "open"
    );

    modal.setAttribute(
        "aria-hidden",
        "true"
    );

    if(
        UI.elements.globalSearchInput
    ){

        UI.elements
            .globalSearchInput
            .value =
            "";

    }

    if(
        UI.elements.globalSearchResults
    ){

        UI.elements
            .globalSearchResults
            .innerHTML =
            "";

    }

    focusScannerInput();

}


function handleGlobalSearchInput(event){

    renderGlobalSearchResults(
        event.target.value
    );

}


function renderGlobalSearchResults(searchText){

    const container =
        UI.elements.globalSearchResults;

    if(!container){
        return;
    }

    container.innerHTML =
        "";

    const query =
        normalizeText(
            searchText
        );

    if(!query){
        return;
    }

    const results =
        searchItems(
            getSearchableItems(),
            query,
            APP_CONFIG
                .receiving
                .searchResultLimit
        );

    if(results.length === 0){

        container.innerHTML = `

            <div class="emptyState">
                No matching item found.
            </div>

        `;

        return;
    }

    results.forEach(item=>{

        const button =
            document.createElement(
                "button"
            );

        button.type =
            "button";

        button.className =
            "searchResultItem";

        button.innerHTML = `

            <div class="searchResultMain">

                <strong>
                    ${escapeHTML(
                        item.itemName
                    )}
                </strong>

                <span>
                    ${escapeHTML(
                        item.itemCode
                    )}
                </span>

            </div>

            <div class="searchResultMeta">

                ${toNumber(
                    item.receivedQty,
                    0
                )}

                /

                ${toNumber(
                    item.orderedQty,
                    0
                )}

            </div>

        `;

        button.addEventListener(
            "click",
            function(event){

                if(event.target?.closest?.("[data-review-item]")){
                    event.preventDefault();
                    event.stopPropagation();
                    openSearchedItemReview(item);
                    return;
                }

                selectSmartScanItem(
                    item
                );

                closeItemSearchModal();

            }
        );

        if(item.manual===true && toNumber(item.receivedQty,0)===0){
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "secondaryButton removeManualSearchButton";
            remove.style.marginLeft = "10px";
            remove.style.padding = "7px 10px";
            remove.textContent = "Remove Extra Item";
            remove.addEventListener("click", function(event){
                event.preventDefault();
                event.stopPropagation();

                if(typeof deleteManualItem==="function" && deleteManualItem(item.itemCode)){
                    renderGlobalSearchResults(
                        UI.elements.globalSearchInput?.value || ""
                    );
                }
            });
            button.appendChild(remove);
        }

        if(toNumber(item.receivedQty,0) > 0){
            const review = document.createElement("button");
            review.type = "button";
            review.className = "secondaryButton";
            review.setAttribute("data-review-item", item.itemCode);
            review.style.marginLeft = "10px";
            review.style.padding = "7px 10px";
            review.textContent = "Review / Adjust";
            review.addEventListener("click", function(event){
                event.preventDefault();
                event.stopPropagation();
                openSearchedItemReview(item);
            });
            button.appendChild(review);
        }

        container.appendChild(
            button
        );

    });

}


/* =====================================================
   PHASE 2C.7.5 - SEARCHED ITEM REVIEW / CORRECTION
===================================================== */
function openSearchedItemReview(item){
    if(!item) return;

    closeItemSearchModal();

    let modal=document.getElementById("searchedItemReviewModal");
    if(!modal){
        modal=document.createElement("div");
        modal.id="searchedItemReviewModal";
        modal.className="quantityAdjustmentModal";
        modal.innerHTML=`
          <div class="quantityAdjustmentCard" style="max-width:680px;">
            <div class="quantityAdjustmentHeader">
              <div><span class="sectionEyebrow">ITEM REVIEW</span><h3 id="searchedReviewName">-</h3></div>
              <button type="button" id="btnCloseSearchedReview" class="iconButton" aria-label="Close">✕</button>
            </div>
            <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:10px 0;">
              <div class="quantityCurrentTotal"><span>Ordered</span><strong id="searchedReviewOrdered">0</strong></div>
              <div class="quantityCurrentTotal"><span>Received — All Devices</span><strong id="searchedReviewReceived">0</strong></div>
              <div class="quantityCurrentTotal"><span>Remaining</span><strong id="searchedReviewRemaining">0</strong></div>
            </div>
            <div class="quantityCurrentTotal" style="margin-bottom:10px;">
              <span>Last Update</span><strong id="searchedReviewLastUpdate">-</strong>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
              <button type="button" id="btnSearchedAdjust" class="primaryButton">Adjust Received Qty</button>
              <button type="button" id="btnSearchedActivity" class="secondaryButton">View Activity</button>
              <button type="button" id="btnSearchedRemoveManual" class="dangerButton" hidden>Remove Extra Item</button>
            </div>
            <div id="searchedReviewCorrection" hidden>
              <label class="quantityAdjustmentLabel" for="searchedReviewCorrectionInput">Correct total received to</label>
              <input id="searchedReviewCorrectionInput" class="quantityAdjustmentInput" type="number" min="0" step="1" inputmode="numeric">
              <p class="quantityAdjustmentHelp">This changes the shared total for this item. PharmFlow records only the difference as a correction, so the audit history remains intact.</p>
              <div class="quantityAdjustmentActions">
                <button type="button" id="btnApplySearchedCorrection" class="primaryButton">Apply Correction</button>
                <button type="button" id="btnCancelSearchedCorrection" class="secondaryButton">Cancel</button>
              </div>
            </div>
            <div id="searchedReviewActivity" hidden style="margin-top:10px;"></div>
          </div>`;
        document.body.appendChild(modal);
        document.getElementById("btnCloseSearchedReview")?.addEventListener("click",closeSearchedItemReview);
        modal.addEventListener("click",e=>{if(e.target===modal)closeSearchedItemReview();});
        modal.addEventListener("keydown",e=>{
            if(e.key==="Escape"){e.preventDefault();closeSearchedItemReview();return;}
            if(e.key==="Enter" && !document.getElementById("searchedReviewCorrection")?.hidden){
                e.preventDefault(); document.getElementById("btnApplySearchedCorrection")?.click();
            }
        });
    }

    modal.dataset.itemCode=item.itemCode;
    setElementText(document.getElementById("searchedReviewName"),item.itemName||item.itemCode);
    setElementText(document.getElementById("searchedReviewOrdered"),toNumber(item.orderedQty,0));
    setElementText(document.getElementById("searchedReviewReceived"),toNumber(item.receivedQty,0));
    setElementText(document.getElementById("searchedReviewRemaining"),Math.max(0,toNumber(item.orderedQty,0)-toNumber(item.receivedQty,0)));

    const history=(Array.isArray(AppState?.workspace?.receivingHistory)?AppState.workspace.receivingHistory:[])
      .filter(tx=>normalizeItemCode(tx?.itemCode)===normalizeItemCode(item.itemCode))
      .sort((a,b)=>new Date(b?.dateTime||0)-new Date(a?.dateTime||0));
    const last=history[0];
    setElementText(document.getElementById("searchedReviewLastUpdate"),last?.dateTime?(typeof formatDateTime==="function"?formatDateTime(last.dateTime):last.dateTime):"No activity yet");

    const correction=document.getElementById("searchedReviewCorrection");
    const activity=document.getElementById("searchedReviewActivity");
    const removeManualButton=document.getElementById("btnSearchedRemoveManual");
    if(removeManualButton){
        removeManualButton.hidden = !(
            item.manual===true &&
            toNumber(item.receivedQty,0)===0
        );
        removeManualButton.onclick=()=>{
            const current=getItemByCode(modal.dataset.itemCode);
            if(!current || current.manual!==true || toNumber(current.receivedQty,0)!==0){
                showToast("Set the extra item quantity to zero first","warning");
                return;
            }
            showConfirmModal(
                "Remove Extra Item",
                "Remove this extra item from the current receiving workspace? It will no longer appear in Search or reports.",
                ()=>{
                    if(deleteManualItem(current.itemCode)){
                        closeSearchedItemReview();
                    }
                }
            );
        };
    }
    if(correction) correction.hidden=true;
    if(activity){activity.hidden=true;activity.innerHTML="";}

    document.getElementById("btnSearchedAdjust").onclick=()=>{
        if(activity) activity.hidden=true;
        if(correction) correction.hidden=false;
        const current=getItemByCode(modal.dataset.itemCode);
        const input=document.getElementById("searchedReviewCorrectionInput");
        if(input){input.value=String(toNumber(current?.receivedQty,item.receivedQty));setTimeout(()=>{input.focus();input.select();},20);}
    };

    document.getElementById("btnCancelSearchedCorrection").onclick=()=>{if(correction) correction.hidden=true;};

    document.getElementById("btnApplySearchedCorrection").onclick=()=>{
        const input=document.getElementById("searchedReviewCorrectionInput");
        const total=toNumber(input?.value,-1);
        if(total<0){showToast("Enter a valid received total","warning");return;}
        const tx=setItemReceivedQuantity(modal.dataset.itemCode,total);
        if(!tx) return;
        const current=getItemByCode(modal.dataset.itemCode);
        setElementText(document.getElementById("searchedReviewReceived"),toNumber(current?.receivedQty,total));
        setElementText(document.getElementById("searchedReviewRemaining"),Math.max(0,toNumber(current?.orderedQty,0)-toNumber(current?.receivedQty,total)));
        if(correction) correction.hidden=true;

        if(removeManualButton){
            removeManualButton.hidden = !(
                current?.manual===true &&
                toNumber(current?.receivedQty,0)===0
            );
        }

        showToast("Received quantity corrected. History preserved.","success");
    };

    document.getElementById("btnSearchedActivity").onclick=()=>{
        if(correction) correction.hidden=true;
        if(!activity) return;
        const rows=(typeof getReceivingActivityRows==="function"?getReceivingActivityRows():[])
          .filter(row=>normalizeItemCode(row?.itemCode)===normalizeItemCode(modal.dataset.itemCode))
          .sort((a,b)=>new Date(b?.dateTime||0)-new Date(a?.dateTime||0));
        activity.hidden=false;
        activity.innerHTML=rows.length?`<div class="phase263TableWrap" style="max-height:260px;"><table class="quickKpiTable phase263Table"><thead><tr><th>Time</th><th>Device</th><th>Source</th><th>Qty Change</th><th>Total After</th></tr></thead><tbody>${rows.map(row=>{const q=toNumber(row.qtyChange,0);return `<tr><td>${escapeHTML(typeof formatDateTime==="function"?formatDateTime(row.dateTime):toSafeString(row.dateTime))}</td><td>${escapeHTML(toSafeString(row.deviceId||"Unknown"))}</td><td>${escapeHTML(typeof getActivitySourceLabel==="function"?getActivitySourceLabel(row.source):toSafeString(row.source))}</td><td>${q>0?"+":""}${escapeHTML(q)}</td><td><b>${escapeHTML(toNumber(row.totalAfterAction,0))}</b></td></tr>`;}).join("")}</tbody></table></div>`:'<div class="tableEmptyState">No receiving activity for this item.</div>';
    };

    modal.classList.add("open");
    modal.setAttribute("aria-hidden","false");
}

function closeSearchedItemReview(){
    const modal=document.getElementById("searchedItemReviewModal");
    modal?.classList.remove("open");
    modal?.setAttribute("aria-hidden","true");
    focusScannerInput();
}
window.openSearchedItemReview=openSearchedItemReview;


/* =====================================================
   MANUAL ITEM
===================================================== */

function openManualItemModal(){

    closeItemSearchModal();

    const modal =
        UI.elements.manualItemModal;

    if(!modal){
        return;
    }

    modal.classList.add(
        "open"
    );

    modal.setAttribute(
        "aria-hidden",
        "false"
    );

    if(UI.elements.manualItemCode){
        UI.elements.manualItemCode.value = "";
    }

    if(UI.elements.manualItemName){
        UI.elements.manualItemName.value = "";
    }

    if(UI.elements.manualItemQuantity){
        UI.elements.manualItemQuantity.value = "1";
    }

    setTimeout(()=>{

        UI.elements
            .manualItemCode
            ?.focus();

    },50);

}


function closeManualItemModal(){

    const modal =
        UI.elements.manualItemModal;

    if(!modal){
        return;
    }

    modal.classList.remove(
        "open"
    );

    modal.setAttribute(
        "aria-hidden",
        "true"
    );

    focusScannerInput();

}


/* =====================================================
   CONFIRM MODAL
===================================================== */

function showConfirmModal(
    title,
    message,
    onConfirm
){

    const modal =
        UI.elements.confirmModal;

    if(!modal){
        return;
    }

    setElementText(
        UI.elements.confirmTitle,
        title || "Confirm"
    );

    setElementText(
        UI.elements.confirmMessage,
        message || "Are you sure?"
    );

    UI.confirmCallback =
        typeof onConfirm ===
        "function"
        ?
        onConfirm
        :
        null;

    modal.classList.add(
        "open"
    );

    modal.setAttribute(
        "aria-hidden",
        "false"
    );

}


function closeConfirmModal(){

    const modal =
        UI.elements.confirmModal;

    if(!modal){
        return;
    }

    modal.classList.remove(
        "open"
    );

    modal.setAttribute(
        "aria-hidden",
        "true"
    );

    UI.confirmCallback =
        null;

    focusScannerInput();

}


function pharmFlowConfirm(options={}){
    const modal=UI.elements.confirmModal||document.getElementById("confirmModal");
    if(!modal) return Promise.resolve(false);
    const button=document.getElementById("btnConfirmOK");
    setElementText(UI.elements.confirmTitle||document.getElementById("confirmTitle"),options.title||"Confirm");
    setElementText(UI.elements.confirmMessage||document.getElementById("confirmMessage"),options.message||"Are you sure?");
    if(button){button.textContent=options.confirmText||"Confirm";button.className=(options.tone==="danger"?"dangerButton":"primaryButton");}
    return new Promise(resolve=>{UI.confirmResolve=resolve;UI.confirmCallback=()=>{const done=UI.confirmResolve;UI.confirmResolve=null;done?.(true);};modal.classList.add("open");modal.setAttribute("aria-hidden","false");});
}
window.pharmFlowConfirm=pharmFlowConfirm;
function cancelPharmFlowConfirm(){const done=UI.confirmResolve;UI.confirmResolve=null;closeConfirmModal();done?.(false);}

async function handleConfirmOK(){

    /* Phase 2C.10.4.3 — confirmation actions that perform Supabase work must
       be single-flight and awaited. This prevents a long destructive action
       from being detached from its UI lifecycle and losing its final receipt. */
    if(UI.confirmInProgress){
        return;
    }

    const callback = UI.confirmCallback;

    if(!callback){
        closeConfirmModal();
        return;
    }

    UI.confirmInProgress = true;

    const confirmButton = document.getElementById("btnConfirmOK");
    if(confirmButton){
        confirmButton.disabled = true;
    }

    const confirmModal=UI.elements.confirmModal;
    confirmModal?.classList.remove("open");
    confirmModal?.setAttribute("aria-hidden","true");

    try{
        await Promise.resolve(callback());
        UI.confirmCallback=null;
    }
    catch(error){
        Logger.error("Confirmed action failed",error);
        showToast(
            error?.message || "Unable to complete the requested action",
            "error"
        );
    }
    finally{
        UI.confirmInProgress = false;
        if(confirmButton){
            confirmButton.disabled = false;
        }
    }

}


/* =====================================================
   TOAST
===================================================== */

function showToast(
    message,
    type = "info",
    duration =
        APP_CONFIG
            .ui
            .toastDurationMs
){

    /* Phase 2C.10.4.4 — always resolve the live toast host from the DOM.
       Long async operations can outlive a cached UI reference after a view
       refresh. Reset worked because it emits immediately; Historical Delete
       can finish after several server/UI refreshes. */
    let container =
        document.getElementById("toastContainer");

    if(!container || !container.isConnected){
        container = UI.elements.toastContainer;
    }

    if(!container || !container.isConnected){

        Logger.info(
            "Toast:",
            message
        );

        return;
    }

    UI.elements.toastContainer = container;

    const toast =
        document.createElement(
            "div"
        );

    toast.className =
        "toastMessage";

    if(
        type === "success" ||
        type === "warning" ||
        type === "error"
    ){

        toast.classList.add(
            type
        );

    }

    toast.textContent =
        toSafeString(
            message
        );

    container.appendChild(
        toast
    );

    setTimeout(()=>{

        toast.remove();

    },duration);

}


/* =====================================================
   LOADING
===================================================== */

function showLoading(
    message = "Loading..."
){

    const overlay =
        UI.elements.loadingOverlay;

    if(!overlay){
        return;
    }

    setElementText(
        UI.elements.loadingText,
        message
    );

    overlay.classList.add(
        "show"
    );

    AppState.ui.loading =
        true;

}


function hideLoading(){

    const overlay =
        UI.elements.loadingOverlay;

    if(!overlay){
        return;
    }

    overlay.classList.remove(
        "show"
    );

    AppState.ui.loading =
        false;

}


/* =====================================================
   SYSTEM STATUS
===================================================== */

function setSystemStatus(
    text,
    type = "ready"
){

    const status =
        UI.elements.systemStatus;

    if(!status){
        return;
    }

    status.textContent =
        toSafeString(
            text
        );

    status.className =
        "systemStatus " +
        type;

}


/* =====================================================
   SCANNER FOCUS
===================================================== */

function focusScannerInput(){

    if(
        !AppState.settings
            .autofocusScanner
    ){
        return;
    }

    const input =
        UI.elements.barcodeInput;

    if(!input){
        return;
    }

    if(document.querySelector(".modalOverlay.open, .gtinResolutionShell.open")){
        return;
    }

    /*
       Do not steal focus while user is entering the
       selected search quantity.
    */

    const active =
        document.activeElement;

    if(
        active &&
        active.id ===
        "smartQuantityInput"
    ){
        return;
    }

    setTimeout(()=>{

        input.focus();

    },
    APP_CONFIG
        .receiving
        .scannerFocusDelayMs);

}


/* =====================================================
   SCAN BOX STATE
===================================================== */

function triggerScanFieldFlash(kind="success"){

    const scanBox = UI.elements.scanBox || document.getElementById("scanBox");
    if(!scanBox){ return; }

    let layer = scanBox.querySelector(":scope > .pfnScanFlashLayer");
    if(!layer){
        layer = document.createElement("span");
        layer.className = "pfnScanFlashLayer";
        layer.setAttribute("aria-hidden","true");
        scanBox.appendChild(layer);
    }

    const flashClass = kind === "error"
        ? "pfnScanFlashLayerError"
        : "pfnScanFlashLayerSuccess";

    layer.classList.remove(
        "pfnScanFlashLayerSuccess",
        "pfnScanFlashLayerError",
        "pfnScanFlashLayerActive"
    );

    /* Restart the transition even for two consecutive scans with the same
       result.  The layer is a real element above the input/icon backgrounds,
       so the whole Scan/Search field receives one continuous tint. */
    void layer.offsetWidth;
    layer.classList.add(flashClass,"pfnScanFlashLayerActive");

    clearTimeout(scanBox._pfnFullFieldFlashTimer);
    scanBox._pfnFullFieldFlashTimer=setTimeout(()=>{
        layer.classList.remove("pfnScanFlashLayerActive");
    },760);
}

window.triggerScanFieldFlash=triggerScanFieldFlash;

function setScanBoxState(
    state = "ready"
){

    const scanBox =
        UI.elements.scanBox;

    const badge =
        UI.elements.scanStatusBadge;

    const readiness=typeof getReceivingHydrationState==='function'?getReceivingHydrationState():'READY';
    if(readiness!=='READY'){
        if(badge){badge.className='scanStatusBadge '+(readiness==='ERROR'?'error':'action');badge.textContent=readiness==='ERROR'?'RECEIVING UNAVAILABLE':readiness==='EMPTY'?'UNASSIGNED ONLY':'LOADING RECEIVING';}
        return;
    }

    if(!scanBox){
        return;
    }

    scanBox.classList.remove(
        "success",
        "error",
        "flashSuccess",
        "flashError",
        "action"
    );

    if(state === "success"){

        scanBox.classList.add(
            "success",
            "flashSuccess"
        );

        triggerScanFieldFlash("success");

        if(badge){

            badge.className =
                "scanStatusBadge ready";

            badge.innerHTML = `

                <span class="scanPulse"></span>

                RECEIVED

            `;

        }

        setTimeout(()=>{

            setScanBoxState(
                "ready"
            );

        },600);

        return;
    }

    if(state === "action") {
        scanBox.classList.add("action");
        if(badge){
            badge.className="scanStatusBadge action";
            badge.innerHTML=`<span class="scanPulse"></span>ACTION REQUIRED`;
        }
        return;
    }

    if(state === "error"){

        scanBox.classList.add(
            "error",
            "flashError"
        );

        triggerScanFieldFlash("error");

        if(badge){

            badge.className =
                "scanStatusBadge error";

            badge.innerHTML = `

                <span class="scanPulse"></span>

                NOT FOUND

            `;

        }

        setTimeout(()=>{

            setScanBoxState(
                "ready"
            );

        },900);

        return;
    }

    if(badge){

        badge.className =
            "scanStatusBadge ready";

        badge.innerHTML = `

            <span class="scanPulse"></span>

            READY TO SCAN

        `;

    }

}


/* =====================================================
   LAST SCAN FLASH
===================================================== */

function flashLastScanCard(
    success = true
){

    const card =
        UI.elements.lastScanCard;

    if(!card){
        return;
    }

    card.classList.remove(
        "scanSuccess",
        "scanError"
    );

    void card.offsetWidth;

    card.classList.add(
        success
        ?
        "scanSuccess"
        :
        "scanError"
    );

    /*
       Keep the successful Last Scan visually green until the
       next scan replaces it.  An error is temporary because
       the previous successful item is still the last received item.
    */
    if(!success){
        setTimeout(()=>{
            card.classList.remove("scanError");
        },1400);
    }

}


/* =====================================================
   REPORT SEARCH
===================================================== */

function renderReportItemSearchResults(results){

    const container =
        UI.elements.reportItemResults;

    if(!container){
        return;
    }

    container.innerHTML =
        "";

    UI.reportSearchResults =
        results;

    results.forEach(item=>{

        const button =
            document.createElement(
                "button"
            );

        button.type =
            "button";

        button.className =
            "dropdownItem";

        button.innerHTML = `

            <strong>
                ${escapeHTML(
                    item.itemName
                )}
            </strong>

            <br>

            <small>
                ${escapeHTML(
                    item.itemCode
                )}
            </small>

        `;

        button.addEventListener(
            "click",
            function(){

                AppState.ui
                    .selectedReportItem =
                    {
                        itemCode:
                            item.itemCode,

                        itemName:
                            item.itemName
                    };

                if(
                    UI.elements.reportItemSearch
                ){

                    UI.elements
                        .reportItemSearch
                        .value =
                        item.itemName +
                        " — " +
                        item.itemCode;

                }

                setElementText(
                    UI.elements.reportSelectedItem,
                    item.itemName
                );

                setElementText(
                    UI.elements.reportSelectedCode,
                    item.itemCode
                );

                container.innerHTML =
                    "";

            }
        );

        container.appendChild(
            button
        );

    });

}


function resetItemReportUI(){

    AppState.ui.selectedReportItem =
        null;

    setElementText(
        UI.elements.reportSelectedItem,
        "-"
    );

    setElementText(
        UI.elements.reportSelectedCode,
        "-"
    );

    setElementText(
        UI.elements.reportTotalReceived,
        "0"
    );

    setElementText(
        UI.elements.reportOrderCount,
        "0"
    );

    if(
        UI.elements.itemReportTableBody
    ){

        UI.elements
            .itemReportTableBody
            .innerHTML =
            "";

    }

}


/* =====================================================
   GENERIC TEXT SETTER
===================================================== */

function setElementText(
    element,
    value
){

    if(!element){
        return;
    }

    element.textContent =
        value === null ||
        value === undefined ||
        value === ""
        ?
        "-"
        :
        String(value);

}

/* =====================================================
   PROFESSIONAL LAST SCAN LAYOUT
===================================================== */

function createProfessionalLastScanLayout(){

    const card =
        UI.elements.lastScanCard;

    if(!card){
        return;
    }

    if(
        document.getElementById(
            "professionalLastScanLayout"
        )
    ){
        return;
    }

    /*
       Hide the old equal-width information grid.
       It remains in the DOM so older code stays compatible.
    */

    const legacyGrid =
        card.querySelector(
            ".lastScanGrid"
        );

    if(legacyGrid){

        legacyGrid.classList.add(
            "legacyLastScanGrid"
        );

    }

    const layout =
        document.createElement(
            "div"
        );

    layout.id =
        "professionalLastScanLayout";

    layout.className =
        "professionalLastScanLayout";

    layout.innerHTML = `

        <div class="lastScanHero">

            <div
                id="lastScanHeroName"
                class="lastScanHeroName"
            >
                -
            </div>

            <div class="lastScanMetaRow">

                <div class="lastScanMetaItem">

                    <span>
                        Item Number
                    </span>

                    <strong
                        id="lastScanHeroCode"
                    >
                        -
                    </strong>

                </div>

                <div class="lastScanMetaItem lastScanMetaGTIN">

                    <span>
                        GTIN
                    </span>

                    <strong
                        id="lastScanHeroGTIN"
                    >
                        -
                    </strong>

                </div>

                <div class="lastScanMetaItem lastScanMetaTime">

                    <span>
                        Last Update
                    </span>

                    <strong
                        id="lastScanHeroTime"
                    >
                        -
                    </strong>

                </div>

            </div>

        </div>

        <div class="lastScanMetrics">

            <div class="lastScanMetric">

                <span>
                    Ordered
                </span>

                <strong
                    id="lastScanHeroOrdered"
                >
                    -
                </strong>

            </div>

            <div class="lastScanMetric lastScanMetricReceived">

                <span>
                    Received
                </span>

                <strong
                    id="lastScanHeroReceived"
                >
                    -
                </strong>

            </div>

            <div class="lastScanMetric lastScanMetricRemaining">

                <span>
                    Remaining
                </span>

                <strong
                    id="lastScanHeroRemaining"
                >
                    -
                </strong>

            </div>

            <div class="lastScanMetric lastScanMetricStatus">

                <span
                    id="lastScanHeroStatusLabel"
                >
                    Status
                </span>

                <div
                    id="lastScanHeroStatus"
                    class="lastScanHeroStatus"
                >
                    -
                </div>

            </div>

        </div>

    `;

    const header =
        card.querySelector(
            ".cardHeader"
        );

    if(header){

        header.insertAdjacentElement(
            "afterend",
            layout
        );

    }
    else{

        card.prepend(
            layout
        );

    }

}


/* =====================================================
   REFRESH PROFESSIONAL LAST SCAN
===================================================== */

function refreshProfessionalLastScan(
    scan
){

    const name =
        document.getElementById(
            "lastScanHeroName"
        );

    const code =
        document.getElementById(
            "lastScanHeroCode"
        );

    const gtin =
        document.getElementById(
            "lastScanHeroGTIN"
        );

    const time =
        document.getElementById(
            "lastScanHeroTime"
        );

    const ordered =
        document.getElementById(
            "lastScanHeroOrdered"
        );

    const received =
        document.getElementById(
            "lastScanHeroReceived"
        );

    const remaining =
        document.getElementById(
            "lastScanHeroRemaining"
        );

    const status =
        document.getElementById(
            "lastScanHeroStatus"
        );

    const statusLabel =
        document.getElementById(
            "lastScanHeroStatusLabel"
        );

    if(!scan){

        setElementText(
            name,
            "-"
        );

        setElementText(
            code,
            "-"
        );

        setElementText(
            gtin,
            "-"
        );

        setElementText(
            time,
            "-"
        );

        setElementText(
            ordered,
            "-"
        );

        setElementText(
            received,
            "-"
        );

        setElementText(
            remaining,
            "-"
        );

        if(status){

            status.textContent =
                "-";

        }

        if(statusLabel){

            statusLabel.textContent =
                "Status";

        }

        return;
    }

    setElementText(
        name,
        scan.itemName || "-"
    );

    setElementText(
        code,
        scan.itemCode || "-"
    );

    setElementText(
        gtin,
        scan.gtin || "-"
    );

    setElementText(
        time,
        formatDateTime(
            scan.scanTime
        )
    );

    setElementText(
        ordered,
        scan.orderedQty ?? "-"
    );

    setElementText(
        received,
        scan.receivedQty ?? "-"
    );

    setElementText(
        remaining,
        scan.remainingQty ?? "-"
    );

    if(status){

        const orderedQty =
            toNumber(
                scan.orderedQty,
                0
            );

        const receivedQty =
            toNumber(
                scan.receivedQty,
                0
            );

        const overQty =
            Math.max(
                0,
                receivedQty - orderedQty
            );

        const isOver =
            overQty > 0 ||
            scan.status ===
                APP_CONFIG.statuses.over;

        if(isOver){

            if(statusLabel){

                statusLabel.textContent =
                    "Over Qty";

            }

            status.innerHTML = `
                <strong class="lastScanOverQuantity">
                    +${overQty}
                </strong>
            `;

        }
        else{

            if(statusLabel){

                statusLabel.textContent =
                    "Status";

            }

            status.innerHTML =
                renderStatusBadge(
                    scan.status ||
                    APP_CONFIG.statuses.pending
                );

        }

    }

}


/* =====================================================
   LAST SCAN QUANTITY CONTROLS
===================================================== */

function createLastScanQuantityControls(){

  const card =
      UI.elements.lastScanCard;

  if(!card){
      return;
  }

  if(
      document.getElementById(
          "lastScanQuantityControls"
      )
  ){
      return;
  }

  const controls =
      document.createElement(
          "div"
      );

  controls.id =
      "lastScanQuantityControls";

  controls.className =
      "lastScanQuantityControls";

  controls.innerHTML = `

      <div class="lastScanQtyTitle">

          BATCH QTY

      </div>

      <div class="handheldScanContext" aria-live="polite">
          <div>
              <span>LAST ACTION</span>
              <strong id="handheldThisScan">+0</strong>
          </div>
          <div>
              <span>ALL DEVICES</span>
              <strong id="handheldTotalReceived">0</strong>
          </div>
      </div>

      <div class="lastScanQtyActions">

          <button
              type="button"
              id="btnLastScanMinus"
              class="lastScanQtyButton"
          >
              −
          </button>

          <button
              type="button"
              id="btnLastScanEdit"
              class="lastScanQtyValue"
              aria-label="Add Quantity"
              title="Add Quantity"
          >
              0
          </button>

          <button
              type="button"
              id="btnLastScanPlus"
              class="lastScanQtyButton"
          >
              +
          </button>

      </div>

      <div id="handheldScanSavedAck" class="handheldScanSavedAck">
          ✓ SCANNED +1 · PACK SAVED
      </div>

      <div class="lastScanQtyHint">

          Current local batch only. Scanning another item starts a new batch.

      </div>

      <button
          type="button"
          id="btnHandheldClearLastScan"
          class="handheldClearLastScan"
      >
          CLEAR SCREEN
      </button>

  `;

  const isHandheld=
      typeof isLikelyZebraDevice === "function" &&
      isLikelyZebraDevice();

  const professionalLayout=
      document.getElementById(
          "professionalLastScanLayout"
      );

  const metrics=
      professionalLayout?.querySelector(
          ".lastScanMetrics"
      );

  /* Keep the Handheld identity, batch quantity and operational totals in one
     expanding Last Scan surface. Desktop retains its established placement. */
  if(isHandheld && professionalLayout && metrics){
      professionalLayout.insertBefore(
          controls,
          metrics
      );
  }
  else{
      card.appendChild(
          controls
      );
  }


  document
      .getElementById(
          "btnLastScanPlus"
      )
      ?.addEventListener(
          "click",
          function(){

              const item =
                  getCurrentLastScanItem();

              if(!item){

                  showToast(
                      "No last scanned item",
                      "warning"
                  );

                  return;
              }

              increaseItemQuantity(
                  item.itemCode,
                  1
              );

          }
      );


  document
      .getElementById(
          "btnLastScanMinus"
      )
      ?.addEventListener(
          "click",
          function(){

              const item =
                  getCurrentLastScanItem();

              if(!item){

                  showToast(
                      "No last scanned item",
                      "warning"
                  );

                  return;
              }

              if(isHandheld){
                  /* The authoritative Handheld correction boundary is the
                     in-memory operational batch used by the quantity display.
                     Historical device rows include earlier saved batches and
                     must never authorize another decrement. */
                  const adjustable=Math.max(0,getOperationalCurrentBatchQuantity(item.itemCode));
                  if(adjustable<=0){
                      showToast("Current batch quantity is already zero","warning");
                      return;
                  }
              }

              decreaseItemQuantity(
                  item.itemCode,
                  1
              );

          }
      );


  document
      .getElementById(
          "btnLastScanEdit"
      )
      ?.addEventListener(
          "click",
          function(){

              const item =
                  getCurrentLastScanItem();

              if(!item){

                  showToast(
                      "No last scanned item",
                      "warning"
                  );

                  return;
              }

              openQuantityEditPrompt(
                  item
              );

          }
      );

  document
      .getElementById("btnHandheldClearLastScan")
      ?.addEventListener("click",function(){

          /* CLEAR is data-safe: it never reverses a transaction or changes
             Received/history. It does end the worker's visible local batch, so
             the next scan of the same item correctly starts again at 1. */
          if(typeof resetCurrentLocalBatch==="function"){
              resetCurrentLocalBatch();
          }
          cancelReceivingAutoClear();
          AppState.workspace.lastScan=null;

          refreshEntireUI?.();
          window.hhRefreshReadyState?.();

          try{ document.activeElement?.blur?.(); }catch(_){}

          setTimeout(()=>{
              focusScannerInput?.();
              window.hhRepairScannerFocus?.("clear-screen");
          },40);
      });

}


/* =====================================================
 GET CURRENT LAST SCAN ITEM
===================================================== */

function getCurrentLastScanItem(){

  const scan =
      AppState.workspace.lastScan;

  if(
      !scan ||
      !scan.itemCode
  ){
      return null;
  }

  return getItemByCode(
      scan.itemCode
  );

}


/* =====================================================
 REFRESH LAST SCAN QUANTITY CONTROL
===================================================== */

function getPcLegacyCurrentBatchQuantity(itemCode){
    const code=normalizeItemCode(itemCode);
    const deviceId=getCurrentDeviceId();
    if(!code || !deviceId) return 0;

    const history=Array.isArray(AppState?.workspace?.receivingHistory)
        ? AppState.workspace.receivingHistory : [];

    const local=history.map((tx,index)=>({tx,index})).filter(row=>
        toSafeString(row.tx?.deviceId||"")===deviceId
    ).sort((a,b)=>{
        const ta=new Date(a.tx?.dateTime||0).getTime();
        const tb=new Date(b.tx?.dateTime||0).getTime();
        return ta===tb ? a.index-b.index : ta-tb;
    });

    if(!local.length) return 0;
    if(normalizeItemCode(local[local.length-1]?.tx?.itemCode)!==code) return 0;

    let qty=0;
    for(let i=local.length-1;i>=0;i--){
        if(normalizeItemCode(local[i]?.tx?.itemCode)!==code) break;
        qty+=toNumber(local[i]?.tx?.quantity,0);
    }
    return Math.max(0,qty);
}

function getOperationalCurrentBatchQuantity(itemCode){
    /*
       2C.11.4.0
       Batch Qty is the packs handled by THIS browser/device in the current
       operational batch. It must update immediately and must not depend on
       Supabase/history hydration.
    */
    if(typeof getLocalRuntimeBatchQuantity==="function"){
        return getLocalRuntimeBatchQuantity(itemCode);
    }

    return 0;
}

function refreshLastScanQuantityControl(){

  const button =
      document.getElementById(
          "btnLastScanEdit"
      );

  const thisScanElement =
      document.getElementById(
          "handheldThisScan"
      );

  const totalReceivedElement =
      document.getElementById(
          "handheldTotalReceived"
      );

  if(!button){
      return;
  }

  const item =
      getCurrentLastScanItem();

  const scan =
      AppState.workspace.lastScan;

  if(!item){

      button.textContent = "0";
      if(thisScanElement){ thisScanElement.textContent = "+0"; }
      if(totalReceivedElement){ totalReceivedElement.textContent = "0"; }
      document.getElementById("handheldScanSavedAck")?.setAttribute("hidden","");

      return;
  }

  const totalReceived =
      toNumber(
          item.receivedQty,
          0
      );

  /* 2C.11.1.3 — Handheld primary quantity is the worker's CURRENT LOCAL
     BATCH on this device. Shared totals remain informational below. */
  const localBatchQty=getOperationalCurrentBatchQuantity(item.itemCode);

  button.textContent =
      String(localBatchQty);

  if(totalReceivedElement){
      totalReceivedElement.textContent =
          String(totalReceived);
  }

  if(thisScanElement){
      const localDelta =
          scan && scan.itemCode === item.itemCode
              ? toNumber(scan.quantity,0)
              : 0;

      thisScanElement.textContent =
          (localDelta > 0 ? "+" : "") +
          String(localDelta);
  }

  const savedAck=document.getElementById("handheldScanSavedAck");
  if(savedAck){
      const localDelta=
          scan && normalizeItemCode(scan.itemCode)===normalizeItemCode(item.itemCode)
              ? toNumber(scan.quantity,0)
              : 0;

      if(localDelta>0){
          savedAck.textContent=
              `✓ SCANNED +${localDelta} · ${localDelta===1 ? "PACK" : "PACKS"} SAVED`;
          savedAck.hidden=false;
      }else{
          savedAck.hidden=true;
      }
  }

}


/* =====================================================
 DASHBOARD STAT CARD DRILLDOWN
===================================================== */

function bindDashboardStatDrilldowns(){

  bindStatisticDrilldown(
      UI.elements.statRemaining,
      "remaining"
  );

  bindStatisticDrilldown(
      UI.elements.statOver,
      "over"
  );

}


/* =====================================================
 BIND SINGLE STATISTIC
===================================================== */

function bindStatisticDrilldown(
  valueElement,
  type
){

  if(!valueElement){
      return;
  }

  const card =
      valueElement.closest(
          ".statCard"
      );

  if(!card){
      return;
  }

  card.classList.add(
      "clickableStatCard"
  );

  card.setAttribute(
      "role",
      "button"
  );

  card.setAttribute(
      "tabindex",
      "0"
  );


  card.addEventListener(
      "click",
      function(){

          openStatisticItemsModal(
              type
          );

      }
  );


  card.addEventListener(
      "keydown",
      function(event){

          if(
              event.key === "Enter" ||
              event.key === " "
          ){

              event.preventDefault();

              openStatisticItemsModal(
                  type
              );

          }

      }
  );

}


/* =====================================================
 OPEN STATISTIC CONTENT
===================================================== */

function openStatisticItemsModal(
  type
){

  let items = [];

  let title = "";


  if(type === "remaining"){

      title =
          "Remaining Items";

      items =
          AppState.workspace
              .orderData
              .filter(
                  item=>

                      toNumber(
                          item.remainingQty,
                          0
                      ) > 0
              )
              .sort(
                  (
                      a,
                      b
                  )=>

                      toNumber(
                          b.remainingQty,
                          0
                      )
                      -
                      toNumber(
                          a.remainingQty,
                          0
                      )
              );

  }


  if(type === "over"){

      title =
          "Over Received Items";

      items =
          AppState.workspace
              .orderData
              .filter(
                  item=>

                      item.status ===
                      APP_CONFIG
                          .statuses
                          .over
              )
              .sort(
                  (
                      a,
                      b
                  )=>

                      (
                          toNumber(
                              b.receivedQty,
                              0
                          )
                          -
                          toNumber(
                              b.orderedQty,
                              0
                          )
                      )
                      -
                      (
                          toNumber(
                              a.receivedQty,
                              0
                          )
                          -
                          toNumber(
                              a.orderedQty,
                              0
                          )
                      )
              );

  }


  showStatisticItemsModal(
      title,
      items,
      type
  );

}


/* =====================================================
 CREATE STATISTIC MODAL
===================================================== */

function showStatisticItemsModal(
  title,
  items,
  type
){

  let modal =
      document.getElementById(
          "statItemsModal"
      );


  if(!modal){

      modal =
          document.createElement(
              "div"
          );

      modal.id =
          "statItemsModal";

      modal.className =
          "statItemsModal";

      modal.innerHTML = `

          <div class="statItemsModalCard">

              <div class="statItemsModalHeader">

                  <div>

                      <span>
                          ORDER DETAILS
                      </span>

                      <h2 id="statItemsModalTitle"></h2>

                  </div>

                  <button
                      type="button"
                      id="btnCloseStatItems"
                      class="statItemsClose"
                  >
                      ✕
                  </button>

              </div>

              <div
                  id="statItemsModalSummary"
                  class="statItemsModalSummary"
              ></div>

              <div class="statItemsTableWrap">

                  <table class="dataTable statItemsDataTable">

                      <thead>

                          <tr>

                              <th>Item Number</th>
                              <th>Item Name</th>
                              <th>Ordered</th>
                              <th>Received</th>
                              <th id="statItemsQtyHeading">Remaining</th>
                              <th>Status</th>

                          </tr>

                      </thead>

                      <tbody id="statItemsModalBody"></tbody>

                  </table>

              </div>

          </div>

      `;


      document.body.appendChild(
          modal
      );


      document
          .getElementById(
              "btnCloseStatItems"
          )
          ?.addEventListener(
              "click",
              closeStatisticItemsModal
          );


      modal.addEventListener(
          "click",
          function(event){

              if(event.target === modal){

                  closeStatisticItemsModal();

              }

          }
      );

  }


  setElementText(
      document.getElementById(
          "statItemsModalTitle"
      ),
      title
  );


  const qtyHeading =
      document.getElementById(
          "statItemsQtyHeading"
      );

  if(qtyHeading){

      qtyHeading.textContent =
          type === "over"
          ?
          "Over Qty"
          :
          "Remaining";

  }


  const summary =
      document.getElementById(
          "statItemsModalSummary"
      );


  if(summary){

      let totalQuantity = 0;

      if(type === "over"){

          totalQuantity =
              items.reduce(
                  (sum,item)=>
                      sum + Math.max(
                          0,
                          toNumber(item.receivedQty,0)
                          -
                          toNumber(item.orderedQty,0)
                      ),
                  0
              );

      }
      else{

          totalQuantity =
              items.reduce(
                  (sum,item)=>
                      sum + Math.max(
                          0,
                          toNumber(item.remainingQty,0)
                      ),
                  0
              );

      }

      summary.innerHTML = `

          <div class="statSummaryBlock">
              <strong>${items.length}</strong>
              <span>item(s)</span>
          </div>

          <div class="statSummaryBlock statSummaryQuantity">
              <strong>${totalQuantity}</strong>
              <span>${type === "over" ? "total extra units" : "total remaining units"}</span>
          </div>

      `;

  }


  const tbody =
      document.getElementById(
          "statItemsModalBody"
      );


  if(tbody){

      tbody.innerHTML =
          "";


      if(items.length === 0){

          tbody.innerHTML = `

              <tr>

                  <td
                      colspan="6"
                      class="tableEmptyState"
                  >
                      No items found.
                  </td>

              </tr>

          `;

      }
      else{

          items.forEach(item=>{

              const row =
                  document.createElement(
                      "tr"
                  );

              const ordered =
                  toNumber(
                      item.orderedQty,
                      0
                  );

              const received =
                  toNumber(
                      item.receivedQty,
                      0
                  );

              const overQty =
                  Math.max(
                      0,
                      received - ordered
                  );

              const quantityCell =
                  type === "over"
                  ?
                  `<strong class="overQtyBadge">+${overQty}</strong>`
                  :
                  String(
                      toNumber(
                          item.remainingQty,
                          0
                      )
                  );


              if(type === "over"){

                  row.classList.add(
                      "rowOver"
                  );

              }


              row.innerHTML = `

                  <td>${escapeHTML(item.itemCode)}</td>

                  <td>${escapeHTML(item.itemName)}</td>

                  <td>${ordered}</td>

                  <td>${received}</td>

                  <td>${quantityCell}</td>

                  <td>
                      ${renderStatusBadge(item.status)}
                  </td>

              `;


              tbody.appendChild(
                  row
              );

          });

      }

  }


  modal.classList.add(
      "open"
  );

}


/* =====================================================
 CLOSE STATISTIC MODAL
===================================================== */

function closeStatisticItemsModal(){

  document
      .getElementById(
          "statItemsModal"
      )
      ?.classList
      .remove(
          "open"
      );

  focusScannerInput();

}



/* =====================================================
   DASHBOARD ORDER STATUS REPORT
===================================================== */

function createOrderStatusReportButton(){

    if(
        document.getElementById(
            "btnOrderStatusReport"
        )
    ){
        return;
    }

    const searchButton =
        document.getElementById(
            "btnQuickSearch"
        );

    if(!searchButton){
        return;
    }

    const button =
        document.createElement(
            "button"
        );

    button.type =
        "button";

    button.id =
        "btnOrderStatusReport";

    button.className =
        (
            searchButton.className ||
            ""
        )
        +
        " orderStatusReportButton";

    button.innerHTML =
        "📋 Receiving Report";

    button.addEventListener(
        "click",
        function(){

            openOrderStatusReport(
                "all"
            );

        }
    );

    searchButton.insertAdjacentElement(
        "afterend",
        button
    );

}


function getOrderStatusReportRows(filter = "all"){

    const rows =
        AppState.workspace
            .orderData
            .map(item=>{

                const ordered =
                    toNumber(
                        item.orderedQty,
                        0
                    );

                const received =
                    toNumber(
                        item.receivedQty,
                        0
                    );

                const difference =
                    received - ordered;

                let reportStatus =
                    "complete";

                if(item.manual===true || ordered===0){
                    reportStatus = received>0 ? "unordered" : "complete";
                }
                else if(received===0 && ordered>0){
                    reportStatus = "not_received";
                }
                else if(difference < 0){
                    reportStatus = "shortage";
                }
                else if(difference > 0){
                    reportStatus = "over";
                }

                return {
                    item:item,
                    ordered:ordered,
                    received:received,
                    difference:difference,
                    reportStatus:reportStatus
                };

            });

    if(filter === "shortage"){

        return rows
            .filter(
                row=>
                    row.difference < 0
            )
            .sort(
                (a,b)=>
                    a.difference -
                    b.difference
            );

    }

    if(filter === "over"){

        return rows
            .filter(
                row=>
                    row.difference > 0
            )
            .sort(
                (a,b)=>
                    b.difference -
                    a.difference
            );

    }

    if(filter === "complete"){

        return rows
            .filter(
                row=>
                    row.difference === 0
            );

    }

    return rows;

}


function openOrderStatusReport(
    filter = "all"
){

    let modal =
        document.getElementById(
            "orderStatusReportModal"
        );

    if(!modal){

        modal =
            document.createElement(
                "div"
            );

        modal.id =
            "orderStatusReportModal";

        modal.className =
            "orderStatusReportModal";

        modal.innerHTML = `

            <div class="orderStatusReportCard">

                <div class="orderStatusReportHeader">

                    <div>
                        <span>LIVE ORDER REPORT</span>
                        <h2>Receiving Report</h2>
                        <p>
                            Live snapshot of the current receiving progress. Available before Finalize.
                        </p>
                    </div>

                    <button
                        id="btnCloseOrderStatusReport"
                        type="button"
                        class="statItemsClose"
                    >
                        ✕
                    </button>

                </div>

                <div class="orderStatusReportToolbar">

                    <div class="orderStatusFilters">

                        <button
                            type="button"
                            data-report-filter="all"
                        >
                            All
                        </button>

                        <button
                            type="button"
                            data-report-filter="shortage"
                        >
                            Shortage
                        </button>

                        <button
                            type="button"
                            data-report-filter="over"
                        >
                            Over
                        </button>

                        <button
                            type="button"
                            data-report-filter="complete"
                        >
                            Complete
                        </button>

                    </div>

                    <div
                        id="orderStatusReportSummary"
                        class="orderStatusReportSummary"
                    ></div>

                    <div class="liveReceivingReportActions">
                        <button id="btnPrintLiveReceivingReport" type="button" class="secondaryButton">
                            Print / Save PDF
                        </button>

                        <button id="btnEmailLiveReceivingDifferences" type="button" class="primaryButton">
                            Email Differences
                        </button>
                    </div>

                </div>

                <div class="orderStatusReportTableWrap">

                    <table class="dataTable orderStatusReportTable">

                        <thead>
                            <tr>
                                <th>Item Number</th>
                                <th>Item Name</th>
                                <th>Ordered</th>
                                <th>Received</th>
                                <th>Difference</th>
                                <th>Status</th>
                            </tr>
                        </thead>

                        <tbody id="orderStatusReportBody"></tbody>

                    </table>

                </div>

            </div>

        `;

        document.body.appendChild(
            modal
        );

        document
            .getElementById(
                "btnCloseOrderStatusReport"
            )
            ?.addEventListener(
                "click",
                closeOrderStatusReport
            );

        modal.addEventListener(
            "click",
            function(event){

                if(event.target === modal){
                    closeOrderStatusReport();
                }

            }
        );

        modal
            .querySelectorAll(
                "[data-report-filter]"
            )
            .forEach(button=>{

                button.addEventListener(
                    "click",
                    function(){

                        renderOrderStatusReport(
                            this.dataset.reportFilter
                        );

                    }
                );

            });


        document.getElementById("btnPrintLiveReceivingReport")
            ?.addEventListener("click",()=>{
                if(typeof buildLiveReceivingReport==="function" && typeof printLiveReceivingReport==="function"){
                    printLiveReceivingReport(buildLiveReceivingReport());
                }
            });

        document.getElementById("btnEmailLiveReceivingDifferences")
            ?.addEventListener("click",()=>{
                if(
                    typeof buildLiveReceivingReport!=="function" ||
                    typeof buildReceivingEmailDifferencesReport!=="function" ||
                    typeof openFinalizedDiscrepancyEmailPreview!=="function"
                ){
                    showToast?.("Email report is unavailable","error");
                    return;
                }

                const live=buildLiveReceivingReport();
                const emailReport=buildReceivingEmailDifferencesReport(live);

                if(!emailReport.rows.length){
                    showToast?.("All items are Completed. There are no differences to email.","success");
                    return;
                }

                openFinalizedDiscrepancyEmailPreview(
                    emailReport,
                    {
                        fromArchive:false,
                        liveReport:true
                    }
                );
            });

    }

    modal.classList.add(
        "open"
    );

    renderOrderStatusReport(
        filter
    );

}


function renderOrderStatusReport(
    filter = "all"
){

    const modal =
        document.getElementById(
            "orderStatusReportModal"
        );

    if(!modal){
        return;
    }

    modal.dataset.activeFilter =
        filter;

    modal
        .querySelectorAll(
            "[data-report-filter]"
        )
        .forEach(button=>{

            button.classList.toggle(
                "active",
                button.dataset.reportFilter ===
                    filter
            );

        });

    const allRows =
        getOrderStatusReportRows(
            "all"
        );

    const rows =
        getOrderStatusReportRows(
            filter
        );

    const shortageItems =
        allRows.filter(
            row=>
                row.difference < 0
        );

    const overItems =
        allRows.filter(
            row=>
                row.difference > 0
        );

    const totalShortage =
        shortageItems.reduce(
            (sum,row)=>
                sum + Math.abs(
                    row.difference
                ),
            0
        );

    const totalOver =
        overItems.reduce(
            (sum,row)=>
                sum + row.difference,
            0
        );

    const summary =
        document.getElementById(
            "orderStatusReportSummary"
        );

    if(summary){

        summary.innerHTML = `

            <div>
                <strong>${shortageItems.length}</strong>
                <span>Shortage Items</span>
            </div>

            <div class="shortageValue">
                <strong>-${totalShortage}</strong>
                <span>Shortage Units</span>
            </div>

            <div>
                <strong>${overItems.length}</strong>
                <span>Over Items</span>
            </div>

            <div class="overValue">
                <strong>+${totalOver}</strong>
                <span>Extra Units</span>
            </div>

        `;

    }

    const tbody =
        document.getElementById(
            "orderStatusReportBody"
        );

    if(!tbody){
        return;
    }

    tbody.innerHTML =
        "";

    if(rows.length === 0){

        tbody.innerHTML = `

            <tr>
                <td
                    colspan="6"
                    class="tableEmptyState"
                >
                    No items found for this filter.
                </td>
            </tr>

        `;

        return;

    }

    rows.forEach(rowData=>{

        const tr =
            document.createElement(
                "tr"
            );

        if(rowData.reportStatus === "over"){
            tr.classList.add("rowOver");
        }
        else if(["shortage","not_received"].includes(rowData.reportStatus)){
            tr.classList.add("orderStatusShortageRow");
        }
        else if(rowData.reportStatus === "unordered"){
            tr.classList.add("orderStatusUnorderedRow");
        }
        else{
            tr.classList.add("rowCompleted");
        }

        let differenceHTML =
            '<strong class="differenceComplete">0</strong>';

        let statusHTML =
            '<span class="statusBadge statusCompleted">Complete</span>';

        if(rowData.reportStatus==="not_received"){
            differenceHTML=`<span class="differenceShortage">${rowData.difference}</span>`;
            statusHTML=`<span class="statusBadge statusShortage">Not Received</span>`;
        }
        else if(rowData.reportStatus==="shortage"){
            differenceHTML=`<span class="differenceShortage">${rowData.difference}</span>`;
            statusHTML=`<span class="statusBadge statusShortage">Shortage ${Math.abs(rowData.difference)}</span>`;
        }
        else if(rowData.reportStatus==="over"){
            differenceHTML=`<span class="differenceOver">+${rowData.difference}</span>`;
            statusHTML=`<span class="statusBadge statusOver">Over +${rowData.difference}</span>`;
        }
        else if(rowData.reportStatus==="unordered"){
            differenceHTML=`<span class="differenceOver">+${rowData.received}</span>`;
            statusHTML=`<span class="statusBadge statusUnordered">Unordered</span>`;
        }

        tr.innerHTML = `

            <td>${escapeHTML(rowData.item.itemCode)}</td>

            <td>${escapeHTML(rowData.item.itemName)}</td>

            <td>${rowData.ordered}</td>

            <td>${rowData.received}</td>

            <td>${differenceHTML}</td>

            <td>${statusHTML}</td>

        `;

        tbody.appendChild(
            tr
        );

    });

}



function openOrderStatusReportFromSnapshot(report){
    if(!report || !Array.isArray(report.rows)){
        showToast?.("Saved report is unavailable","warning");
        return false;
    }

    document.getElementById("archivedReceivingReportOverlay")?.remove();

    const esc=v=>typeof escapeHTML==="function"
        ? escapeHTML(String(v??""))
        : String(v??"");

    const orders=Array.isArray(report.orders)?report.orders:[];
    const orderLabel=orders.map(o=>o.orderNumber).filter(Boolean).join(" + ") || report.orderId || "-";
    const orderDate=orders.map(o=>o.orderDate).filter(Boolean)[0] || "-";

    const overlay=document.createElement("div");
    overlay.id="archivedReceivingReportOverlay";
    overlay.className="orderStatusReportModal open";

    overlay.innerHTML=`
      <div class="orderStatusReportCard archivedReceivingReportCard">
        <div class="orderStatusReportHeader">
          <div>
            <span>SAVED RECEIVING REPORT</span>
            <h2>Receiving Report</h2>
            <p>${esc(orderLabel)} · ${esc(orderDate)} · Finalized snapshot</p>
          </div>
          <button type="button" class="statItemsClose" data-close>✕</button>
        </div>

        <div class="archivedReportSummary">
          <div><span>Total Items</span><strong>${report.counts?.total||report.rows.length}</strong></div>
          <div><span>Completed</span><strong>${report.counts?.COMPLETED||0}</strong></div>
          <div><span>Requires Review</span><strong>${report.counts?.requiresReview||0}</strong></div>
          <div><span>Generated</span><strong>${esc(report.generatedAt ? new Date(report.generatedAt).toLocaleString() : "-")}</strong></div>
        </div>

        <div class="liveReceivingReportActions archiveLiveReportActions">
          <button type="button" class="secondaryButton" id="btnPrintArchivedReceivingReport">Print / Save PDF</button>
          <button type="button" class="primaryButton" id="btnEmailArchivedDifferences">Email Differences</button>
        </div>

        <div class="orderStatusReportTableWrap">
          <table class="dataTable orderStatusReportTable">
            <thead><tr>
              <th>Order Number</th><th>Item Number</th><th>Item Name</th><th>Ordered</th>
              <th>Received</th><th>Difference</th><th>Status</th>
            </tr></thead>
            <tbody>
              ${report.rows.map(row=>{
                  const diff=Number(row["Difference"]||0);
                  return `<tr>
                    <td>${esc(row.orderNumber||row["Order Number"]||"")}</td>
                    <td>${esc(row["Item Number"])}</td>
                    <td>${esc(row["Item Name"])}</td>
                    <td>${row["Ordered Qty"]}</td>
                    <td>${row["Received Qty"]}</td>
                    <td>${diff>0?"+":""}${diff}</td>
                    <td><span class="statusBadge">${esc(row["Assignment Status"]||row.Status)}</span></td>
                  </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>`;

    document.body.appendChild(overlay);

    overlay.querySelectorAll("[data-close]").forEach(button=>{
        button.onclick=()=>overlay.remove();
    });

    document.getElementById("btnPrintArchivedReceivingReport")?.addEventListener("click",()=>{
        printLiveReceivingReport?.(report);
    });

    document.getElementById("btnEmailArchivedDifferences")?.addEventListener("click",()=>{
        const emailReport=buildReceivingEmailDifferencesReport?.(report);
        if(!emailReport?.rows?.length){
            showToast?.("All items are Completed. There are no differences to email.","success");
            return;
        }
        openFinalizedDiscrepancyEmailPreview?.(
            emailReport,
            {fromArchive:true}
        );
    });

    return true;
}

window.openOrderStatusReportFromSnapshot=openOrderStatusReportFromSnapshot;


function refreshOpenOrderStatusReport(){

    const modal =
        document.getElementById(
            "orderStatusReportModal"
        );

    if(
        !modal ||
        !modal.classList.contains(
            "open"
        )
    ){
        return;
    }

    renderOrderStatusReport(
        modal.dataset.activeFilter ||
        "all"
    );

}


function closeOrderStatusReport(){

    document
        .getElementById(
            "orderStatusReportModal"
        )
        ?.classList
        .remove(
            "open"
        );

    focusScannerInput();

}


/* =====================================================
   ZEBRA TWO-MODE EXPERIENCE
   - Live Receiving linked to PC cloud session
   - Expiry Capture (workflow implemented in its dedicated phase)
===================================================== */

function isLikelyZebraDevice(){
    return window.PharmFlowDeviceMode?.isHandheld() === true;
}

function backupLegacyZebraWorkspace(reason){
    try{
        const hasOrder = Array.isArray(AppState?.workspace?.orderData) && AppState.workspace.orderData.length > 0;
        const hasHistory = Array.isArray(AppState?.workspace?.receivingHistory) && AppState.workspace.receivingHistory.length > 0;
        if(!hasOrder && !hasHistory){ return null; }
        const key = "PRS_V3_ZEBRA_RECOVERY_" + Date.now();
        localStorage.setItem(key, JSON.stringify({
            reason: reason || "legacy-zebra-cleanup",
            savedAt: nowISO(),
            snapshot: typeof serializeCurrentWorkspace === "function" ? serializeCurrentWorkspace() : null
        }));
        return key;
    }catch(error){
        Logger.warn("Unable to create Handheld recovery backup", error);
        return null;
    }
}

function resetZebraWorkingState(reason, options = {}){
    const pending = Array.isArray(AppState?.session?.pendingQueue) ? AppState.session.pendingQueue.length : 0;
    if(pending > 0 && options.force !== true){
        Logger.warn("Handheld cleanup postponed because unsynced transactions remain", pending);
        return false;
    }

    backupLegacyZebraWorkspace(reason);
    if(typeof stopCloudPolling === "function"){ stopCloudPolling(); }
    if(typeof clearCurrentWorkspace === "function"){ clearCurrentWorkspace(); }
    /* Zebra idle state must have NO order at all. startNewWorkspace() creates
       a fresh order id, so it is intentionally not used here. */
    AppState.workspace = typeof createEmptyWorkspace === "function"
        ? createEmptyWorkspace()
        : {orderId:null,orderName:"",active:false,orderFiles:[],mappingFiles:[],orderData:[],mappingData:[],receivingHistory:[],lastScan:null};
    if(typeof resetStatistics === "function"){ resetStatistics(); }
    if(typeof rebuildStateIndexes === "function"){ rebuildStateIndexes(); }
    if(typeof deleteWorkspaceSnapshot === "function"){ deleteWorkspaceSnapshot(); }

    AppState.session = {
        ...createEmptySession(),
        id:createSessionId(),
        deviceId:ensureDeviceId(),
        role:"ZEBRA_IDLE",
        cloud:false,
        createdAt:nowISO(),
        pendingQueue:[]
    };

    if(typeof saveWorkspaceSnapshot === "function"){ saveWorkspaceSnapshot(); }
    AppEvents.emit("session:updated");
    /* Handheld detach/idle cleanup is device-local. It must never masquerade
       as a pharmacy-wide Current Workspace reset. */
    AppEvents.emit("receiving:updated",{source:"handheld-local-reset"});
    return true;
}

function initializeZebraInterface(){
    if(!isLikelyZebraDevice()){
        document.body.classList.remove(
            "zebraDevice",
            "zebraHomeActive",
            "zebraJoinActive",
            "zebraReceivingActive",
            "zebraExpiryActive",
            "zebraMode"
        );
        return;
    }

    document.body.classList.add("zebraDevice");

    /* Keep the Zebra hardware scanner focused without summoning the Android
       soft keyboard. Manual search inputs remain normal text inputs. */
    const barcodeInput = document.getElementById("barcodeInput");
    if(barcodeInput){
        barcodeInput.setAttribute("inputmode","none");
        barcodeInput.setAttribute("autocomplete","off");
    }

    /* =========================================================
       PHASE 2C.11.0 — UNIFIED PHARMACY WORKSPACE
       The Handheld is now a first-class client of the authenticated pharmacy
       workspace. It MUST NOT clear a valid Active Order merely because there is
       no legacy Create/Join cloud session. Active Order Manifest + receiving
       ledger are the same server authorities already used by PC2/PC3.
       ========================================================= */
    AppState.session = {
        ...createEmptySession(),
        id:null,
        secret:null,
        deviceId:ensureDeviceId(),
        role:"HANDHELD_WORKSPACE",
        cloud:false,
        createdAt:nowISO(),
        pendingQueue:[]
    };
    AppEvents.emit("session:updated",{source:"unified-pharmacy-workspace"});

    if(!document.getElementById("zebraHome")){
        const home = document.createElement("section");
        home.id = "zebraHome";
        home.className = "zebraHome";
        home.innerHTML = `
            <div class="zebraBrandRow">
                <div class="zebraBrandLockup">
                    <span class="zebraBrandMark" aria-hidden="true"><svg viewBox="0 0 64 64" focusable="false"><g class="pfMarkP"><rect x="7" y="8" width="3" height="48" rx="1.5"/><rect x="12" y="8" width="2.4" height="48" rx="1.2"/><rect x="17" y="8" width="4" height="48" rx="1.5"/><rect x="23" y="8" width="2.5" height="48" rx="1.2"/><path d="M28 8h11.5C50.8 8 57 14.4 57 24.3 57 34.2 50.6 41 39.3 41H34v15h-6V8zm6 7v19h5c7.4 0 11.6-3.4 11.6-9.6C50.6 18.2 46.6 15 39 15h-5z"/></g><g transform="translate(44.8 24.6) rotate(-38) scale(.98)"><rect x="-7.8" y="-3.6" width="15.6" height="7.2" rx="3.6" class="pfMarkCapsule"/><path d="M-7.4-3.15h7.5v6.3h-7.5a3.15 3.15 0 0 1 0-6.3z" class="pfMarkCapsuleBlue"/><path d="M.1-3.15v6.3" class="pfMarkCapsuleSplit"/></g></svg></span>
                    <div><strong>PharmFlow</strong><span>Handheld Workspace</span></div>
                </div>
            </div>
            <div class="zebraModeIntro">
                <h1>Choose your workspace</h1>
            </div>
            <div class="zebraModeCards">
                <button id="btnZebraReceivingMode" class="zebraModeCard zebraModeReceiving" type="button">
                    <span class="zebraModeIcon" aria-hidden="true">▥</span>
                    <div><strong>Receiving</strong></div>
                    <span class="zebraModeArrow" aria-hidden="true">›</span>
                </button>
                <button id="btnZebraExpiryMode" class="zebraModeCard zebraModeExpiry" type="button" aria-label="Open Near Expiry">
                    <span class="zebraModeIcon" aria-hidden="true">◷</span>
                    <div><strong>Near Expiry</strong></div>
                    <span class="zebraModeArrow" aria-hidden="true">›</span>
                </button>
            </div>
            <button id="btnZebraSignOut" class="zebraSignOut" type="button">Sign Out</button>
        `;
        document.querySelector(".mainContent")?.prepend(home);

        document.getElementById("btnZebraReceivingMode")?.addEventListener("click", async function(){
            await openUnifiedHandheldReceiving();
        });
        document.getElementById("btnZebraExpiryMode")?.addEventListener("click", function(){
            setZebraExpiryMode();
        });
        document.getElementById("btnZebraSignOut")?.addEventListener("click", function(){
            const pending = Array.isArray(AppState?.session?.pendingQueue) ? AppState.session.pendingQueue.length : 0;
            if(pending > 0){
                showToast("Sync pending Handheld work before signing out","warning");
                return;
            }
            /* Unified Workspace has no user-created Handheld session to detach. */
            document.getElementById("btnLogout")?.click();
        });
    }


    if(!document.getElementById("zebraJoinHeader")){
        const hero = document.querySelector("#page-sessions .cloudSessionHero");
        if(hero){
            const joinHeader = document.createElement("div");
            joinHeader.id = "zebraJoinHeader";
            joinHeader.className = "zebraJoinHeader";
            joinHeader.innerHTML = `
                <button id="btnZebraJoinBack" type="button">‹ Modes</button>
                <div><span>RECEIVING</span><strong>Join PC Session</strong></div>
            `;
            hero.prepend(joinHeader);
            document.getElementById("btnZebraJoinBack")?.addEventListener("click", setZebraHomeMode);
        }
    }

    if(!document.getElementById("zebraQuickHeader")){
        const page = document.getElementById("page-dashboard");
        if(page){
            const header = document.createElement("section");
            header.id = "zebraQuickHeader";
            header.className = "zebraQuickHeader";
            header.innerHTML = `
                <div class="zebraQuickHeaderMain">
                    <div>
                        <span class="zebraModeEyebrow">LIVE RECEIVING</span>
                        <strong id="zebraQuickOrder">No active order</strong>
                    </div>
                    <button id="btnZebraModes" class="zebraModesButton" type="button">Modes</button>
                </div>
            `;
            page.insertBefore(header,page.firstChild);
            document.getElementById("btnZebraModes")?.addEventListener("click", setZebraHomeMode);
        }
    }

    /* Near Expiry is now a permanent appPage in index.html.
       PC and Zebra share the exact same capture markup and data logic. */

    /* Unified Workspace starts at Modes. Receiving pulls the authoritative
       Active Order Manifest directly; no Join Code / QR / session validation. */
    setZebraHomeMode();
    setTimeout(()=>refreshUnifiedHandheldWorkspace({silent:true}),120);
}

/* ============================================================
   B11 — HANDHELD WORKER PERMISSION BOUNDARY
   Handheld workers receive operational scan/history controls only.
   Desktop administrative controls are disabled at the DOM boundary,
   not merely covered by visual CSS.
============================================================ */
function setHandheldWorkerSurface(active){
    if(!isLikelyZebraDevice()) return;

    const selectors=[
        "#page-dashboard .scanPanelFooter.pfnActionBar",
        "#pfnManageOrders",
        "#btnReceivingNeedsReview",
        "#btnAdjustReceiving",
        "#btnReceivingReportAction",
        ".pfnOrderControlGroup",
        ".pfnSessionStatus"
    ];

    selectors.forEach(selector=>{
        document.querySelectorAll(selector).forEach(el=>{
            if(active){
                el.dataset.handheldWorkerHidden="1";
                el.hidden=true;
                el.setAttribute("aria-hidden","true");
                try{ el.inert=true; }catch(_){}
            }else if(el.dataset.handheldWorkerHidden==="1"){
                el.hidden=false;
                el.removeAttribute("aria-hidden");
                try{ el.inert=false; }catch(_){}
                delete el.dataset.handheldWorkerHidden;
            }
        });
    });
}
window.setHandheldWorkerSurface=setHandheldWorkerSurface;

function clearZebraModeClasses(){
    document.body.classList.remove("zebraHomeActive","zebraJoinActive","zebraReceivingActive","zebraExpiryActive","zebraMode");
}
function setZebraHomeMode(){
    if(!isLikelyZebraDevice()){ return; }
    setHandheldWorkerSurface(false);

    /*
       Strict mode isolation:
       before showing Home, deactivate every app page and every operational
       Zebra surface so no previous Receiving / Join / Expiry markup can remain
       visible underneath Mode Selection.
    */
    clearZebraModeClasses();

    document.querySelectorAll(".appPage").forEach(page=>{
        page.classList.remove("active");
    });

    [
        "zebraExpiryShell",
        "zebraJoinPanel",
        "page-dashboard",
        "page-receiving",
        "page-files",
        "page-reports",
        "page-sessions",
        "page-archive",
        "page-returnsArchive",
        "page-settings"
    ].forEach(id=>{
        const el = document.getElementById(id);
        if(el){
            el.classList.remove("active");
        }
    });

    document.body.classList.add("zebraDevice","zebraHomeActive");

    try{ document.activeElement?.blur?.(); }catch(_){}

    [
        "authEmail",
        "authPassword",
        "barcodeInput",
        "cloudSessionCodeInput",
        "expiryBarcodeInput",
        "searchInput",
        "smartScanSearchInput"
    ].forEach(id=>{
        const el = document.getElementById(id);
        if(el && typeof el.blur === "function"){
            try{ el.blur(); }catch(_){}
        }
    });

    try{
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        window.scrollTo(0,0);
    }catch(_){}
}
function setZebraJoinMode(){
    if(!isLikelyZebraDevice()){ return; }

    clearZebraModeClasses();
    document.body.classList.add("zebraDevice","zebraJoinActive");

    document.querySelectorAll(".appPage").forEach(page=>{
        page.classList.remove("active");
    });

    document.getElementById("zebraExpiryShell")?.classList.remove("active");
    document.getElementById("page-dashboard")?.classList.remove("active");

    try{ document.activeElement?.blur?.(); }catch(_){}
    try{
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        window.scrollTo(0,0);
    }catch(_){}

    const code = document.getElementById("cloudSessionCodeInput");
    if(code){
        code.setAttribute("inputmode","numeric");
        code.setAttribute("autocomplete","off");
    }
}
async function refreshUnifiedHandheldWorkspace(options={}){
    if(!isLikelyZebraDevice()) return false;
    if(typeof AuthState==="undefined" || !AuthState?.context?.pharmacy_id) return false;
    if(typeof pullActiveOrderManifest!=="function") return false;

    /* Background reconciliation must never replace the worker surface. The
       shared cloud scheduler already owns normal syncing; this indicator is
       reserved for the initial route entry before the scan panel is shown. */
    const blocking=options?.blocking===true;
    if(blocking){
        document.body.dataset.hhWorkspaceLoading="1";
        window.hhRefreshReadyState?.();
    }
    try{
        await pullActiveOrderManifest({clearIfMissing:true});
        if(typeof pullCloudWorkspaceTransactions==="function"){
            await pullCloudWorkspaceTransactions();
        }
        rebuildStateIndexes?.();
        recalculateStatistics?.();
        refreshZebraInterface();
        window.hhRefreshReadyState?.();

        /* Receiving on the Handheld is explicitly assigned from Manage Orders.
           Pharmacy Active Orders may hydrate for shared identity/history, but
           they are not worker scope until the PC assignment says so. */
        const assigned=typeof getSelectedReceivingOrderNumbers==="function"
            ? getSelectedReceivingOrderNumbers()
            : [];
        return !!(
            Array.isArray(assigned) &&
            assigned.length>0 &&
            Array.isArray(AppState?.workspace?.orderData) &&
            AppState.workspace.orderData.length>0
        );
    }catch(error){
        Logger?.warn?.("Unified Handheld workspace refresh failed",error);
        if(options?.silent!==true){
            showToast(error?.message||"Unable to load pharmacy Active Orders","error");
        }
        return false;
    }finally{
        if(blocking) delete document.body.dataset.hhWorkspaceLoading;
        window.hhRefreshReadyState?.();
        refreshHandheldWorkspaceStatus?.();
    }
}

async function openUnifiedHandheldReceiving(){
    if(!isLikelyZebraDevice()) return false;

    /* Keep the worker on Mode Selection while assignment authority hydrates.
       Do not expose the Receiving page or its stale/current Order label during
       the blocking manifest read. */
    setZebraHomeMode();
    document.body.dataset.hhWorkspaceLoading="1";
    window.hhRefreshReadyState?.();

    const ready=await refreshUnifiedHandheldWorkspace({silent:true,blocking:true});

    if(ready){
        setZebraReceivingMode();
    }else{
        setZebraHomeMode();
        showToast("No Order is assigned to this Handheld yet","warning");
    }
    return ready;
}

window.refreshUnifiedHandheldWorkspace=refreshUnifiedHandheldWorkspace;
window.openUnifiedHandheldReceiving=openUnifiedHandheldReceiving;

function setZebraReceivingMode(){
    if(window.PharmFlowPermissions && !window.PharmFlowPermissions.allowed("RECEIVING"))return;
    if(!isLikelyZebraDevice()){ return; }
    clearZebraModeClasses();
    setHandheldWorkerSurface(true);
    document.body.classList.add("zebraDevice","zebraReceivingActive","zebraMode");
    try{ window.scrollTo(0,0); }catch(_){}
    refreshZebraInterface();
    if(typeof ensureHandheldReceivingTools === "function"){
        ensureHandheldReceivingTools();
    }
    setTimeout(()=>focusScannerInput(),80);
}
function setZebraExpiryMode(){
    if(window.PharmFlowPermissions && !window.PharmFlowPermissions.allowed("EXPIRY"))return;
    if(!isLikelyZebraDevice()){ return; }

    setHandheldWorkerSurface(false);
    clearZebraModeClasses();
    document.body.classList.add("zebraDevice","zebraExpiryActive");

    document.querySelectorAll(".appPage").forEach(page=>{
        page.classList.remove("active");
    });

    document.getElementById("zebraJoinPanel")?.classList.remove("active");
    document.getElementById("page-dashboard")?.classList.remove("active");
    document.getElementById("page-receiving")?.classList.remove("active");

    const expiryPage = document.getElementById("zebraExpiryShell");
    expiryPage?.classList.add("active");

    try{ document.activeElement?.blur?.(); }catch(_){}
    try{
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        window.scrollTo(0,0);
    }catch(_){}

    if(typeof activateExpiryCapture === "function"){
        setTimeout(()=>activateExpiryCapture(),40);
    }
}


function getFriendlyReceivingDeviceLabel(row,options={}){
    const ownDeviceId=toSafeString(
        options.ownDeviceId ||
        (typeof ensureDeviceId==="function" ? ensureDeviceId() : AppState?.session?.deviceId) ||
        ""
    );

    const rowDeviceId=toSafeString(row?.deviceId||"");
    const type=toSafeString(row?.deviceType||"").toUpperCase();

    if(type==="HANDHELD"){
        return "Handheld";
    }

    if(type==="PC"){
        return rowDeviceId && rowDeviceId===ownDeviceId
            ? "This PC"
            : "PC";
    }

    /* Legacy transactions may predate deviceType. Never expose UUIDs.
       We can still identify the current browser safely. */
    if(rowDeviceId && rowDeviceId===ownDeviceId){
        try{
            return typeof isLikelyZebraDevice==="function" && isLikelyZebraDevice()
                ? "Handheld"
                : "This PC";
        }catch(_){
            return "This Device";
        }
    }

    return "Other Device";
}


function getHandheldDeviceReceivingRows(){
    const history=Array.isArray(AppState?.workspace?.receivingHistory)
        ? AppState.workspace.receivingHistory
        : [];
    const deviceId=typeof ensureDeviceId==="function"
        ? ensureDeviceId()
        : AppState?.session?.deviceId;

    return history
        .filter(tx=>{
            if(deviceId && String(tx?.deviceId||"")!==String(deviceId||"")) return false;
            const quantity=Number(tx?.quantity||0);
            return Number.isFinite(quantity) && quantity!==0;
        })
        .slice()
        .sort((a,b)=>String(a?.dateTime||"").localeCompare(String(b?.dateTime||"")));
}

function getHandheldDeviceScannerRows(){
    /*
       Recent Actions is projected from the immutable receiving ledger.
       Scanner rows remain independently actionable; a SCAN_UNDO cancels the
       matching scan in this projection without deleting either ledger row.
    */
    const ownRows=getHandheldDeviceReceivingRows();
    const activeScans=[];
    const scannerSource=String(APP_CONFIG?.transactionSources?.scanner||"SCANNER").toUpperCase();

    ownRows.forEach(tx=>{
        const source=String(tx?.source||"").toUpperCase();
        const quantity=Number(tx?.quantity||0);
        const isScan=source===scannerSource || (source.includes("SCAN") && source!=="SCAN_UNDO");

        if(isScan && quantity>0){
            activeScans.push(tx);
            return;
        }

        if(source!=="SCAN_UNDO" || quantity>=0) return;

        let remaining=Math.abs(quantity);
        for(let i=activeScans.length-1;i>=0 && remaining>0;i--){
            const scan=activeScans[i];
            if(String(scan?.itemCode||"")!==String(tx?.itemCode||"")) continue;
            const scanOrder=String(scan?.orderNumber||scan?.order_number||"");
            const undoOrder=String(tx?.orderNumber||tx?.order_number||"");
            if(scanOrder && undoOrder && scanOrder!==undoOrder) continue;
            const scanQty=Math.max(0,Number(scan?.quantity||0));
            if(remaining>=scanQty){
                remaining-=scanQty;
                activeScans.splice(i,1);
            }
        }
    });

    return activeScans;
}

function getAllWorkspaceScannerRows(){
    const history=Array.isArray(AppState?.workspace?.receivingHistory)
        ? AppState.workspace.receivingHistory
        : [];

    return history.filter(tx=>{
        const source=String(tx?.source||"").toUpperCase();
        const isScan=source===String(APP_CONFIG?.transactionSources?.scanner||"SCANNER").toUpperCase()
            || source.includes("SCAN");
        return isScan && Number(tx?.quantity||0)>0;
    });
}

function getHandheldTotalScans(){
    return getHandheldDeviceScannerRows().length;
}


function refreshHandheldWorkspaceStatus(){
    if(!isLikelyZebraDevice()) return;
    const state=document.getElementById("handheldWorkspaceStatus");
    if(!state) return;
    const activeOrders=typeof getActiveReceivingOrderNumbers==="function"
        ? getActiveReceivingOrderNumbers()
        : [];
    const selectedOrders=typeof getSelectedReceivingOrderNumbers==="function"
        ? getSelectedReceivingOrderNumbers()
        : activeOrders;
    const authenticated=!!AuthState?.context?.pharmacy_id;
    const loading=document.body.dataset.hhWorkspaceLoading==="1";
    const online=navigator.onLine!==false;

    const assignedButton=document.getElementById("btnHandheldAssignedOrders");
    const setStatus=connection=>{
        state.replaceChildren();
        const connectionEl=document.createElement("span");
        connectionEl.className="handheldConnectionState";
        connectionEl.textContent=connection;
        state.appendChild(connectionEl);
    };
    const setAssignedOrders=()=>{
        if(!assignedButton) return;
        const count=selectedOrders.length;
        const label=document.getElementById("handheldAssignedOrdersCount");
        if(label)label.textContent=count===1 ? "1 order" : `${count} orders`;
        assignedButton.title=count
            ? "View orders assigned from the computer"
            : "No orders assigned from the computer";
    };
    state.classList.remove("isSyncing","isOffline","isEmpty");
    if(loading){
        setStatus("RECONNECTING");
        state.classList.add("isSyncing");
    }else if(!online){
        setStatus("OFFLINE");
        state.classList.add("isOffline");
    }else if(!authenticated){
        setStatus("NOT CONNECTED");
        state.classList.add("isOffline");
    }else if(activeOrders.length>0){
        setStatus("ONLINE");
    }else{
        setStatus("ONLINE");
        state.classList.add("isEmpty");
    }
    setAssignedOrders();
}
window.refreshHandheldWorkspaceStatus=refreshHandheldWorkspaceStatus;

function ensureHandheldReceivingTools(){
    if(!isLikelyZebraDevice()) return;

    const page = document.getElementById("page-dashboard");
    if(!page) return;

    let header = document.getElementById("zebraQuickHeader");

    if(!header){
        header=document.createElement("section");
        header.id="zebraQuickHeader";
        header.className="zebraQuickHeader";
        page.insertBefore(header,page.firstChild);
    }

    let finalHeader=header.querySelector(".zebraFinalHeader");
    if(!finalHeader){
        header.innerHTML=`
            <div class="zebraFinalHeader">
                <div class="hhReceivingTitleRow">
                    <button id="btnZebraModes" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 5-7 7 7 7M5 12h15"/></svg>Back</button>
                    <strong>Receiving</strong>
                    <button id="btnHandheldTotalScans" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 3 8M3 4v7h7m2-4v5l3 2"/></svg>History</button>
                </div>
                <div class="hhReceivingOrders">
                    <button id="btnHandheldAssignedOrders" type="button" aria-expanded="false" aria-controls="handheldAssignedOrdersOverlay"><span id="handheldWorkspaceStatus" aria-live="polite">SYNCING…</span><span id="handheldAssignedOrdersCount">0 orders</span><span aria-hidden="true">⌄</span></button>
                </div>
            </div>
        `;
        finalHeader=header.querySelector(".zebraFinalHeader");
    }else{
        refreshHandheldWorkspaceStatus();
    }

    document.getElementById("btnZebraModes").onclick=setZebraHomeMode;
    document.getElementById("btnHandheldTotalScans").onclick=openHandheldScansPanel;
    document.getElementById("btnHandheldAssignedOrders").onclick=openHandheldAssignedOrdersPanel;

    /* Assignment is read-only here and is managed on the computer, so staff
       cannot broaden their own scope. Needs Review is an exception workflow:
       it always retains the case's original Order rather than changing scope. */
    document.getElementById("btnHandheldMonitoring")?.remove();
    refreshHandheldWorkspaceStatus();
    refreshHandheldReceivingTools();
}

function refreshHandheldReceivingTools(){
    const value = document.getElementById("handheldTotalScansValue");
    if(value) value.textContent = String(getHandheldTotalScans());
}

/* Receiving dialogs suspend the existing scanner transport; no new sync loop. */
function bindHandheldReceivingDialog(overlay,trigger){
    const scope=String(AuthState?.context?.pharmacy_id||"");
    const close=()=>{
        document.removeEventListener("keydown",key);
        window.removeEventListener("auth:context-ready",changed);
        overlay.onDialogClose?.();
        overlay.remove();
        trigger?.setAttribute("aria-expanded","false");
        if(scope===String(AuthState?.context?.pharmacy_id||"")){
            trigger?.focus({preventScroll:true});
            setTimeout(()=>window.hhRepairScannerFocus?.("receiving-dialog-close"),30);
        }
    };
    const changed=()=>{if(scope!==String(AuthState?.context?.pharmacy_id||""))close();};
    const key=event=>{
        // A confirmation/review dialog above this one owns its own keyboard.
        if(document.getElementById("needsReviewOverlay") || document.querySelector("#confirmModal.open"))return;
        if(event.key==="Escape"){event.preventDefault();close();return;}
        if(event.key!=="Tab")return;
        const nodes=[...overlay.querySelectorAll('button:not(:disabled),summary,[tabindex="0"]')].filter(el=>el.getClientRects().length);
        const first=nodes[0],last=nodes[nodes.length-1];
        if(event.shiftKey && document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}
    };
    document.addEventListener("keydown",key);
    window.addEventListener("auth:context-ready",changed);
    overlay.addEventListener("click",event=>{if(event.target===overlay || event.target.closest("[data-close]"))close();});
    overlay.disposeDialog=close;
    overlay.querySelector("[data-close]")?.focus({preventScroll:true});
    return close;
}

function openHandheldAssignedOrdersPanel(){
    const existing=document.getElementById("handheldAssignedOrdersOverlay");
    if(existing){existing.disposeDialog?.();return;}
    const trigger=document.getElementById("btnHandheldAssignedOrders");
    const assigned=typeof getSelectedReceivingOrderNumbers==="function"?getSelectedReceivingOrderNumbers():[];
    const overlay=document.createElement("div");
    overlay.id="handheldAssignedOrdersOverlay";
    overlay.className="hhReceivingOrdersOverlay";
    const panel=document.createElement("section");
    panel.className="hhReceivingOrdersPanel";panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");panel.setAttribute("aria-label","Assigned orders");
    panel.innerHTML='<header><strong>Assigned orders</strong><button type="button" data-close aria-label="Close orders">✕</button></header><div class="hhReceivingOrderList"></div><footer>Selected by the computer. All listed orders are in your current work scope.</footer>';
    const list=panel.querySelector(".hhReceivingOrderList");
    if(!assigned.length)list.textContent="No orders assigned from the computer.";
    for(const order of assigned){
        const row=document.createElement("div");row.className="hhReceivingAssignedOrder";
        const name=document.createElement("strong"),status=document.createElement("span");
        name.textContent=order;status.textContent="✓ Selected";row.append(name,status);list.append(row);
    }
    overlay.append(panel);document.body.append(overlay);trigger?.setAttribute("aria-expanded","true");
    bindHandheldReceivingDialog(overlay,trigger);
}

function getHandheldHistoryOrderNumbers(row){
    const captured=Array.isArray(row?.work_scope_order_numbers)?row.work_scope_order_numbers:[];
    const single=row?.order_number||row?.orderNumber||row?.selectedOrderNumber||row?.orderId||"";
    return [...new Set([...captured,single].map(value=>String(value||"").trim().toUpperCase().replace(/\s/g,"")).filter(Boolean))];
}

function handheldHistoryTime(value){
    const ms=Date.parse(value),fraction=String(value||"").match(/\.(\d+)/)?.[1]||"";
    return Number.isFinite(ms)?ms*1000+Number(fraction.padEnd(6,"0").slice(3,6)):NaN;
}

function getHandheldReceivingHistoryRows(reviewRows=[],assignedOrders=[]){
    const device=String(ensureDeviceId()||""),assigned=new Set(assignedOrders);
    if(!device || !assigned.size)return [];
    const rows=getHandheldDeviceReceivingRows().map(tx=>({kind:"ledger",id:String(tx.transactionId||""),time:tx.dateTime,record:tx,orders:getHandheldHistoryOrderNumbers(tx)}));
    const seen=new Set();
    for(const review of reviewRows){
        if(!review.review_id || String(review.device_id||"")!==device || seen.has(review.review_id))continue;
        seen.add(review.review_id);
        rows.push({kind:"review",id:String(review.review_id),time:review.created_at,record:review,orders:getHandheldHistoryOrderNumbers(review)});
    }
    // Filter every source before the shared final limit. Missing scope is never guessed.
    return rows.filter(row=>row.orders.some(order=>assigned.has(order)) && Number.isFinite(handheldHistoryTime(row.time)))
        .sort((a,b)=>handheldHistoryTime(b.time)-handheldHistoryTime(a.time)||(b.kind+":"+b.id).localeCompare(a.kind+":"+a.id)).slice(0,10);
}

function canUndoHandheldHistoryAction(row){
    if(row.kind!=="ledger" || !row.id || !document.body.classList.contains("zebraReceivingActive"))return false;
    if(window.PharmFlowPermissions && !window.PharmFlowPermissions.allowed("RECEIVING",true))return false;
    const assigned=getSelectedReceivingOrderNumbers();
    const tx=row.record,order=String(tx.orderNumber||tx.order_number||"");
    // Existing undo is item-based; never guess allocation across multiple orders.
    if(assigned.length!==1 || order!==String(assigned[0]))return false;
    const latest=getHandheldDeviceScannerRows().slice().reverse()[0];
    return String(latest?.transactionId||"")===row.id && !!getItemByCode(tx.itemCode);
}

async function openHandheldScansPanel(){
    document.getElementById("handheldScansOverlay")?.disposeDialog?.();
    const scope=String(AuthState?.context?.pharmacy_id||"");
    if(!scope)return;
    const overlay=document.createElement("div");overlay.id="handheldScansOverlay";overlay.className="hhReceivingHistoryOverlay";
    overlay.innerHTML='<section class="hhReceivingHistoryPanel" role="dialog" aria-modal="true" aria-label="Receiving History"><header><strong>History</strong><button type="button" data-close aria-label="Close History">✕</button></header><div class="hhReceivingHistoryList"></div><p class="hhReceivingHistoryMessage" role="status">Loading…</p><footer><span>Latest 10 attributable actions / review cases in assigned orders.</span><button type="button" data-close>Done</button></footer></section>';
    document.body.append(overlay);
    const close=bindHandheldReceivingDialog(overlay,document.getElementById("btnHandheldTotalScans"));
    const list=overlay.querySelector(".hhReceivingHistoryList"),message=overlay.querySelector('[role="status"]');
    let reviews=[],assignedOrders=[],indeterminate=0,loading=false,verified=false,loadSerial=0;
    const current=()=>overlay.isConnected && scope===String(AuthState?.context?.pharmacy_id||"");
    const clientScope=()=>JSON.stringify(getSelectedReceivingOrderNumbers().slice().sort());
    let observedScope=clientScope();
    const render=(restoreState=null)=>{
        if(!current()){close();return;}
        if(!verified)return;
        const expanded=restoreState?.expanded||new Set([...list.querySelectorAll("details[open]")].map(el=>el.dataset.historyId));
        const scroll=restoreState?.scroll??list.scrollTop;
        list.replaceChildren();
        const rows=getHandheldReceivingHistoryRows(reviews,assignedOrders);
        const notices=[];
        if(!assignedOrders.length)notices.push("No orders are assigned from the computer.");
        else if(!rows.length)notices.push("No saved actions in the currently assigned orders on this Handheld.");
        if(indeterminate)notices.push(`${indeterminate} legacy review case(s) have indeterminate order scope and are not included.`);
        message.textContent=notices.join(" ");
        for(const action of rows){
            const row=action.record,review=action.kind==="review",details=document.createElement("details");
            details.className="hhReceivingHistoryRow";
            details.dataset.historyId=action.kind+":"+action.id;details.open=expanded.has(details.dataset.historyId);
            const summary=document.createElement("summary"),main=document.createElement("div"),name=document.createElement("strong"),meta=document.createElement("span"),status=document.createElement("span"),arrow=document.createElement("span");
            main.className="hhReceivingHistoryMain";
            name.textContent=review?(row.master_item_name_hint||"Unknown Barcode"):(row.itemName||row.itemCode||"Item");
            const identifier=review?(row.identifier_display||row.gtin||row.raw_barcode):(row.itemCode||row.gtin);
            const quantity=review?row.pending_quantity:row.quantity;
            const time=new Date(action.time).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
            meta.textContent=`${identifier||"Identifier unavailable"} · Qty ${quantity??"—"} · ${time} · Order ${action.orders.join(", ")}`;
            const reviewState=String(row.status||"").toUpperCase();
            main.append(name,meta);status.className="hhReceivingHistoryStatus "+(!review?"recognized":reviewState==="PENDING"?"review":reviewState==="RESOLVED"?"resolved":"deleted");
            status.textContent=!review?"Recognized":reviewState==="RESOLVED"?"Resolved Review":reviewState==="DELETED"?"Deleted Review":reviewState==="PENDING"?"Needs Review":`Review · ${reviewState||"Unknown status"}`;
            arrow.className="hhReceivingHistoryChevron";arrow.textContent="⌄";arrow.setAttribute("aria-hidden","true");summary.append(main,status,arrow);details.append(summary);
            const body=document.createElement("div");body.className="hhReceivingHistoryDetails";
            const fields=[["Identifier",identifier],["Item Code",review?row.master_item_code_hint:row.itemCode],["Captured orders",action.orders.join(", ")],["Quantity",quantity],["Recorded",new Date(action.time).toLocaleString()],["Action",review?"Review case captured":row.source],["Reason",row.review_reason],["Original barcode",row.raw_barcode],["Resolved item",row.resolved_item_name||row.resolved_item_code],["Status",review?row.status:null]];
            for(const [label,value] of fields){
                if(value===undefined||value===null||value==="")continue;
                const field=document.createElement("div"),key=document.createElement("span"),valueEl=document.createElement("strong");
                field.className="hhReceivingHistoryField";key.textContent=label;valueEl.textContent=String(value);field.append(key,valueEl);body.append(field);
            }
            const note=document.createElement("small");
            note.textContent=review?"Case quantity/status may include later review changes. Individual scan revisions are unavailable. Use the existing review workflow for corrections.":"Saved audit actions cannot be edited. Use the main quantity controls for a new adjustment. Undo is available only for the latest active scan in a single assigned order.";
            body.append(note);
            if(review && (!row.status||row.status==="PENDING")){
                const button=document.createElement("button");button.type="button";button.textContent="Review details";
                button.onclick=async()=>{
                    if(!current())return;
                    button.disabled=true;
                    try{
                        await openNeedsReviewPanel("RECEIVING",{reviewId:row.review_id});
                        const reviewPanel=document.getElementById("needsReviewOverlay");
                        if(!reviewPanel)return;
                        // Reuse the approved focused resolution workflow, not a second History list.
                        overlay.hidden=true;
                        const observer=new MutationObserver(()=>{
                            if(reviewPanel.isConnected)return;
                            observer.disconnect();
                            if(current()){overlay.hidden=false;void loadHistory();}else close();
                        });
                        observer.observe(document.body,{childList:true});
                    }finally{button.disabled=false;}
                };body.append(button);
            }
            if(canUndoHandheldHistoryAction(action)){
                const undo=document.createElement("button");undo.type="button";undo.className="hhReceivingHistoryUndo";undo.textContent="Undo last scan";
                undo.onclick=async()=>{
                    undo.disabled=true;
                    try{
                        if(!current() || !canUndoHandheldHistoryAction(action))return;
                        if(!await pharmFlowConfirm({title:"Undo last scan?",message:"A compensating quantity adjustment will be saved. The original action remains in history.",confirmText:"Undo scan",tone:"danger"}))return;
                        const order=typeof getOrderLifecycleRecord==="function"
                            ? await getOrderLifecycleRecord(row.orderNumber||row.order_number)
                            : null;
                        if(!current())return;
                        if(String(order?.status||"").toLowerCase()!=="uploaded"){
                            message.textContent="This order is completed or unavailable. History is view only.";
                            return;
                        }
                        if(canUndoHandheldHistoryAction(action))undoRecentScannerTransaction(action.id);
                        render();
                    }catch(_){message.textContent="Unable to verify the active order. No correction was made. Reopen History to retry.";}
                    finally{undo.disabled=false;}
                };
                body.append(undo);
            }
            details.append(body);list.append(details);
        }
        list.scrollTop=scroll;
    };
    const loadHistory=async()=>{
        const restoreState={expanded:new Set([...list.querySelectorAll("details[open]")].map(el=>el.dataset.historyId)),scroll:list.scrollTop,orders:JSON.stringify(assignedOrders)};
        const serial=++loadSerial;loading=true;verified=false;
        list.replaceChildren();message.textContent="Loading assigned-order history…";
        try{
            const result=await authRpc("list_pharmflow_handheld_receiving_history_v1",{p_pharmacy_id:scope,p_device_id:ensureDeviceId(),p_limit:10});
            if(!current() || serial!==loadSerial)return;
            if(!Array.isArray(result?.rows)||!Array.isArray(result?.assigned_orders)||result.rows.length>10||!Number.isSafeInteger(Number(result.indeterminate_count)))throw new Error("Invalid history response");
            const orders=result.assigned_orders;
            // Reuse the sole ledger synchronizer, including its in-flight join and pagination.
            if(orders.length && (typeof pullCloudWorkspaceTransactions!=="function" || !await pullCloudWorkspaceTransactions()))throw new Error("Receiving history synchronization incomplete");
            if(!current() || serial!==loadSerial)return;
            reviews=result.rows;assignedOrders=orders;indeterminate=Number(result.indeterminate_count);verified=true;
            render(restoreState.orders===JSON.stringify(assignedOrders)?restoreState:null);
        }catch(_){
            if(current() && serial===loadSerial){list.replaceChildren();message.textContent="History unavailable: the complete assigned-order result could not be verified. Reopen History to retry.";}
        }finally{if(serial===loadSerial)loading=false;}
    };
    const updated=()=>{
        if(!current()){close();return;}
        const next=clientScope();
        if(next!==observedScope){observedScope=next;void loadHistory();}
        else if(!loading)render();
    };
    const unsubscribe=typeof AppEvents!=="undefined"&&AppEvents?.on
        ? [AppEvents.on("files:updated",updated),AppEvents.on("receiving:updated",updated)] : [];
    overlay.onDialogClose=()=>{loadSerial++;unsubscribe.forEach(dispose=>dispose?.());};
    await loadHistory();
}


if(typeof AppEvents !== "undefined" && AppEvents?.on){
    AppEvents.on("receiving:updated", () => {
        if(typeof refreshHandheldReceivingTools === "function"){
            setTimeout(refreshHandheldReceivingTools,0);
        }
    });
}

function setZebraInterfaceMode(enabled){
    initializeZebraInterface();
    if(enabled === true){ setZebraReceivingMode(); }
    else{ setZebraHomeMode(); }
}
function refreshZebraInterface(){
    if(!isLikelyZebraDevice()){ return; }

    setElementText(
        document.getElementById("zebraQuickOrder"),
        AppState.workspace.orderName || AppState.workspace.orderId || "Active order"
    );
}



/* =====================================================
   PHASE 2C.6 FINAL - CLICKABLE KPI CONTENT
===================================================== */
let activeKpiKey=null;
let kpiPriorityOnly=false;

function setupDashboardKpiInteractivity(){
    if(document.documentElement.dataset.kpiCaptureBound==="1") return;
    document.documentElement.dataset.kpiCaptureBound="1";
    document.addEventListener("click",event=>{
        const card=event.target.closest?.(".dashboardKpiCard[data-kpi]");
        if(!card) return;
        event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
        openDashboardKpiPanel(card.dataset.kpi);
    },true);
    document.addEventListener("keydown",event=>{
        const card=event.target.closest?.(".dashboardKpiCard[data-kpi]");
        if(card && (event.key==="Enter"||event.key===" ")){event.preventDefault();openDashboardKpiPanel(card.dataset.kpi);}
    },true);
    const missing=document.querySelector('[data-health-metric="missing"]');
    if(missing && missing.dataset.bound!=="1"){
        missing.dataset.bound="1";
        missing.addEventListener("click",openCurrentMissingGTINPanel);
        missing.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openCurrentMissingGTINPanel();}});
    }
}

function getActiveOrderScope(){
    const selected=
        typeof getSelectedReceivingOrderNumber==="function"
            ? getSelectedReceivingOrderNumber()
            : "";

    return toSafeString(
        selected ||
        window.PharmFlowOrderScope ||
        "ALL"
    );
}

function itemBelongsToOrderScope(item, scope=getActiveOrderScope()){
    if(!scope || scope==="ALL") return true;
    const list=Array.isArray(item?.orderNumbers)?item.orderNumbers:[];
    if(list.length) return list.map(normalizeOrderNumber).includes(normalizeOrderNumber(scope));
    /* Legacy workspaces created before 2C.7 have no per-item membership.
       Keep them visible rather than hiding valid stock. */
    return true;
}

function getScopedOrderItems(){
    const items=Array.isArray(AppState.workspace?.orderData)?AppState.workspace.orderData:[];
    const selected=typeof getSelectedReceivingOrderNumbers==="function"
        ? getSelectedReceivingOrderNumbers()
        : [];
    return selected.length
        ? items.filter(item=>selected.some(order=>itemBelongsToOrderScope(item,order)))
        : items;
}

function getKpiPanelItems(key){
    if(key==="manual" && typeof getExtraCorrectionItems==="function")return getExtraCorrectionItems();
    const selectedOrders=typeof getSelectedReceivingOrderNumbers==="function" ? getSelectedReceivingOrderNumbers() : [];
    const orderDetails=["total","completed","remaining","remainingItems","over"].includes(key);
    if(!selectedOrders.length || typeof getPerOrderReceivingRows!=="function"){
        if(key==="total") return getScopedOrderItems().filter(item=>toNumber(item.orderedQty,0)>0);
        if(key==="manual" && typeof getPerOrderReceivingRows!=="function"){
            return getScopedOrderItems().filter(item=>item.manual===true && toNumber(item.receivedQty,0)>0);
        }
        return [];
    }

    if(!orderDetails && key!=="manual") return [];

    const receivedMap=typeof buildReceivedQuantityByOrder==="function"?buildReceivedQuantityByOrder():null;
    const workspaceByCode=new Map((AppState.workspace?.orderData||[]).map(item=>[normalizeItemCode(item?.itemCode||""),item]));
    const perOrderRows=selectedOrders.flatMap(order=>getPerOrderReceivingRows(order,{receivedMap,workspaceByCode}).map(row=>{
        const itemCode=row["Item Number"];
        const item={
            orderNumber:order, itemCode, itemName:row["Item Name"],
            orderedQty:toNumber(row["Ordered Qty"],0),
            receivedQty:toNumber(row["Received Qty"],0),
            status:row["Issue Type"], manual:row.issueKey==="manual"
        };
        if(key==="total"){
            // Persisted SHORT/NEW state belongs to the workspace item.
            const workspaceItem=getItemByCode?.(itemCode);
            Object.assign(item,{
                orderNumbers:[order], remainingQty:Math.max(0,item.orderedQty-item.receivedQty),
                group_name:row["Group"]||"",
                category:row["Category"]||"", sub_category:row["Sub Category"]||"",
                priorityType:toSafeString(workspaceItem?.priorityType||""),
                highPriority:!!workspaceItem?.highPriority
            });
        }
        return item;
    }));
    if(key==="manual") return perOrderRows.filter(item=>item.manual && item.receivedQty>0);
    return perOrderRows.filter(({orderedQty,receivedQty})=>{
        if(orderedQty<=0) return false;
        if(key==="completed") return receivedQty===orderedQty;
        if(key==="over") return receivedQty>orderedQty;
        if(key==="remaining"||key==="remainingItems") return receivedQty<orderedQty;
        return true;
    });
}

function kpiTitle(key){
    return ({
        total:"Order Items",
        completed:"Completed Items",
        remaining:"Remaining Units",
        remainingItems:"Remaining Items",
        over:"Over Received",
        manual:"Extra Items",
        scans:"Receiving Activity History",
        received:"Received Items — Any Quantity"
    })[key]||"Dashboard Details";
}

function openDashboardKpiPanel(key){
    activeKpiKey=key;
    document.getElementById("dashboardKpiOverlay")?.remove();
    const overlay=document.createElement("div");
    overlay.id="dashboardKpiOverlay";
    overlay.className="quickKpiOverlay";
    overlay.innerHTML=`<div class="quickKpiPanel phase263Panel"><div class="quickKpiHeader"><h3>${kpiTitle(key)}</h3><button type="button" class="quickKpiClose" data-close>✕</button></div><div data-body></div></div>`;
    document.body.appendChild(overlay);
    window.PharmFlowModalStack?.open(overlay);
    overlay.querySelector("[data-close]").onclick=closeDashboardKpiPanel;
    overlay.addEventListener("click",event=>{if(event.target===overlay) closeDashboardKpiPanel();});
    const body=overlay.querySelector("[data-body]");
    const cloudReady=
        window.PharmFlowCloudWorkspace?.startupAuthorityReady!==false;
    if(
        key==="total" && !cloudReady &&
        typeof ensureStartupCloudAuthority==="function"
    ){
        body.innerHTML='<div class="tableEmptyState">Loading current order items…</div>';
        Promise.resolve(ensureStartupCloudAuthority()).finally(()=>{
            if(document.body.contains(overlay)){
                renderDashboardKpiPanel(key,body);
            }
        });
    }else{
        body.innerHTML='<div class="tableEmptyState">Loading items…</div>';
        requestAnimationFrame(()=>{ if(document.body.contains(overlay)) renderDashboardKpiPanel(key,body); });
    }
}

function closeDashboardKpiPanel(){
    const overlay=document.getElementById("dashboardKpiOverlay");
    window.PharmFlowModalStack?.close(overlay);
    overlay?.remove();
    activeKpiKey=null;
    focusScannerInput?.();
}

function refreshOpenKpiPanel(){
    if(!activeKpiKey) return;
    const body=document.querySelector("#dashboardKpiOverlay [data-body]");
    if(body) renderDashboardKpiPanel(activeKpiKey,body);
}

function getReceivingActivityRows(){
    const history=Array.isArray(AppState?.workspace?.receivingHistory)?AppState.workspace.receivingHistory:[];
    const totals=new Map();
    const selectedOrders=typeof getSelectedReceivingOrderNumbers==="function" ? getSelectedReceivingOrderNumbers().map(normalizeOrderNumber) : [];
    const scopedHistory=history.filter(tx=>!selectedOrders.length||selectedOrders.includes(normalizeOrderNumber(tx?.selectedOrderNumber||tx?.orderId||tx?.orderNumber||"")));

    /* Always calculate totals in true chronological order.
       The stored history may be newest-first or oldest-first depending on
       the source/device, so array position must never decide the result. */
    const chronological=scopedHistory.slice().sort((a,b)=>{
        const ta=new Date(a?.dateTime||a?.date||a?.timestamp||0).getTime()||0;
        const tb=new Date(b?.dateTime||b?.date||b?.timestamp||0).getTime()||0;
        return ta-tb;
    });

    const rows=chronological.map(tx=>{
        const code=toSafeString(tx?.itemCode||"");
        const change=toNumber(tx?.quantity,0);
        const total=Math.max(0,toNumber(totals.get(code),0)+change);
        totals.set(code,total);
        return {...tx,qtyChange:change,totalAfterAction:total};
    });

    /* Review screen requirement: newest activity is always first. */
    return rows.sort((a,b)=>{
        const ta=new Date(a?.dateTime||a?.date||a?.timestamp||0).getTime()||0;
        const tb=new Date(b?.dateTime||b?.date||b?.timestamp||0).getTime()||0;
        return tb-ta;
    });
}

function addReceivingActivityFinalTotals(rows){
    const totals=new Map();

    /* Running totals must be calculated oldest -> newest, but this is a
       presentation helper for Receiving Activity History. Never leak that
       calculation order back into the review screen. */
    const chronological=(rows||[]).slice().sort((a,b)=>{
        const ta=new Date(a?.dateTime||a?.date||a?.timestamp||0).getTime()||0;
        const tb=new Date(b?.dateTime||b?.date||b?.timestamp||0).getTime()||0;
        return ta-tb;
    });

    const withTotals=chronological.map(row=>{
        const key=normalizeItemCode(row?.itemCode||"")+"|"+normalizeOrderNumber(row?.selectedOrderNumber||row?.orderId||row?.orderNumber||"");
        const finalReceived=Math.max(0,toNumber(totals.get(key),0)+toNumber(row?.qtyChange??row?.quantity,0));
        totals.set(key,finalReceived);
        return {...row,finalReceived};
    });

    return withTotals.sort((a,b)=>{
        const ta=new Date(a?.dateTime||a?.date||a?.timestamp||0).getTime()||0;
        const tb=new Date(b?.dateTime||b?.date||b?.timestamp||0).getTime()||0;
        return tb-ta;
    });
}

function getGroupedReceivingActivityRows(){
    const rows=getReceivingActivityRows();
    const chronological=rows.slice().sort((a,b)=>(new Date(a?.dateTime||0).getTime()||0)-(new Date(b?.dateTime||0).getTime()||0));
    const grouped=[];
    for(const row of chronological){
        const source=toSafeString(row?.source||"").toUpperCase();
        const isScanner=source.includes("SCAN")&&!source.includes("CORRECTION");
        const order=normalizeOrderNumber(row?.selectedOrderNumber||row?.orderId||row?.orderNumber||"");
        const previous=grouped[grouped.length-1];
        if(isScanner&&previous?.__scannerGroup===true&&normalizeItemCode(previous.itemCode)===normalizeItemCode(row.itemCode)&&normalizeOrderNumber(previous.selectedOrderNumber||previous.orderId||"")===order&&toSafeString(previous.deviceId||"")===toSafeString(row.deviceId||"")){
            previous.quantity=toNumber(previous.quantity,0)+toNumber(row.quantity,0);
            previous.qtyChange=previous.quantity;
            previous.transactionIds.push(row.transactionId);
            previous.dateTime=row.dateTime||previous.dateTime;
        }else{
            grouped.push({...row,__scannerGroup:isScanner,transactionIds:[row.transactionId],quantity:toNumber(row.quantity,0),qtyChange:toNumber(row.quantity,0)});
        }
    }
    return grouped.sort((a,b)=>(new Date(b?.dateTime||0).getTime()||0)-(new Date(a?.dateTime||0).getTime()||0));
}

function getActivitySourceLabel(source){
    const value=toSafeString(source||"").toUpperCase();
    if(value.includes("UNDO")||value.includes("CORRECTION")) return "Correction";
    if(value.includes("MANUAL_ITEM")||value.includes("MANUAL_EXTRA")||value.includes("EXTRA_ITEM")) return "Extra Item";
    if(value.includes("SCAN")) return "Scanner";
    if(value.includes("SEARCH")) return "Manual Quantity";
    if(value.includes("MANUAL")||value.includes("EDIT")||value.includes("ADJUST")) return "Manual Quantity";
    return source||"Receiving";
}

function getReceivingActivitySource(row){
    const source=toSafeString(row?.source||"").toUpperCase();
    if(source.includes("UNDO")||source.includes("CORRECTION")) return "Correction";
    if(source.includes("MANUAL")||source.includes("SEARCH")||source.includes("EDIT")||source.includes("ADJUST")) return "Manual";
    if(source.includes("SCAN")) return toSafeString(row?.deviceType||"").toUpperCase()==="HANDHELD" ? "Handheld" : "PC Scan";
    return toSafeString(row?.deviceType||"").toUpperCase()==="HANDHELD" ? "Handheld" : "Receiving";
}

function getActivityEffectiveQuantity(row,allRows){
    return toNumber(row?.quantity,0)+(allRows||[]).filter(tx=>toSafeString(tx?.correctsTransactionId||"")===toSafeString(row?.transactionId||"")).reduce((sum,tx)=>sum+toNumber(tx?.quantity,0),0);
}

function openReceivingActivityEditor(row,allRows){
    const current=getActivityEffectiveQuantity(row,allRows);
    const order=normalizeOrderNumber(row?.selectedOrderNumber||row?.orderId||row?.orderNumber||"");
    let item=getItemByCode?.(row?.itemCode);
    const isExtra=!item;
    if(isExtra){
        item={itemCode:normalizeItemCode(row?.itemCode||""),itemName:toSafeString(row?.itemName||"Extra Item"),orderedQty:0,receivedQty:Math.max(0,current),remainingQty:0,status:"EXTRA",manual:true,orderNumbers:order?[order]:[],orderNumber:order};
    }
    if(!item?.itemCode||current<0){showToast?.("This activity cannot be edited","warning");return;}
    const esc=value=>escapeHTML(toSafeString(value));
    const modal=document.createElement("div");
    modal.className="quickKpiOverlay pfnActivityEditOverlay";
    modal.innerHTML=`<form class="pfnActivityEdit" aria-label="Edit receiving activity"><h3>Edit Receiving Activity</h3><p><b>${esc(row.itemName||item.itemName)}</b><br>Item ${esc(row.itemCode)} · Order ${esc(order||"Current")}</p><label>Current transaction quantity<input value="${esc(current)}" disabled></label><label>Correct quantity<input data-corrected type="number" min="0" step="1" value="${esc(current)}" required></label><div><button type="button" data-cancel>Cancel</button><button type="button" class="dangerButton" data-delete-entry>${isExtra?"Remove Extra Item":"Delete Entry"}</button><button type="submit">Save Correction</button></div></form>`;
    document.body.appendChild(modal);
    window.PharmFlowModalStack?.open(modal);
    const close=()=>{window.PharmFlowModalStack?.close(modal);modal.remove();};
    modal.querySelector("[data-cancel]").onclick=close;
    modal.querySelector("[data-delete-entry]").onclick=async()=>{
        if(!await pharmFlowConfirm({title:isExtra?"Remove Extra Item?":"Delete Receiving Entry?",message:isExtra?`${item.itemName} · Received ${getActivityEffectiveQuantity(row,allRows)}. This records a correction and preserves Receiving history.`:"This receiving contribution will be cancelled. The item and order will not be deleted.",confirmText:isExtra?"Remove Extra Item":"Delete Entry",tone:"danger"})) return;
        const effective=getActivityEffectiveQuantity(row,allRows);
        if(effective<=0){showToast?.("This entry is already cancelled","warning");return;}
        const tx=applyQuantityAdjustment({item,difference:-effective,targetOrder:order,source:"RECEIVING_CORRECTION",correctionReason:isExtra?"Extra Item removed":"Receiving activity deleted",correctsTransactionId:row.transactionId});
        if(!tx)return;
        close();refreshDashboard?.();refreshOpenKpiPanel();showToast?.(isExtra?"Extra Item removed from Receiving":"Receiving entry cancelled","success");
    };
    modal.addEventListener("click",event=>{if(event.target===modal) close();});
    modal.querySelector("form").addEventListener("submit",event=>{
        event.preventDefault();
        const corrected=Number(modal.querySelector("[data-corrected]").value);
        if(!Number.isInteger(corrected)||corrected<0){showToast?.("Enter a whole quantity of zero or more","warning");return;}
        const difference=corrected-current;
        if(difference===0){showToast?.("The corrected quantity is unchanged","warning");return;}
        const tx=applyQuantityAdjustment({item,difference,targetOrder:order,source:"RECEIVING_CORRECTION",correctionReason:"Receiving activity edit",correctsTransactionId:row.transactionId});
        if(!tx) return;
        close(); refreshDashboard?.(); refreshOpenKpiPanel();
        showToast?.(`${item.itemName} correction recorded (${difference>0?"+":""}${difference})`,"success");
    });
    modal.querySelector("[data-corrected]").focus();
}

const itemPriorityPendingSelections=new Map();
let itemPriorityBatchTimer=null;
let itemPriorityBatchPromise=null;
let itemPriorityBatchVersion=0;
let itemPriorityRetryCount=0;

function applyPendingItemPrioritySelections(){
    itemPriorityPendingSelections.forEach((entry,itemCode)=>{
        const current=getItemByCode?.(itemCode);
        if(current){
            current.priorityType=entry.priorityType;
            current.highPriority=!!entry.priorityType;
        }
    });
}
window.applyPendingItemPrioritySelections=applyPendingItemPrioritySelections;

function getEffectiveItemPriority(item){
    const itemCode=toSafeString(item?.itemCode||item?.itemNumber||"");
    return itemPriorityPendingSelections.has(itemCode)
        ? itemPriorityPendingSelections.get(itemCode).priorityType
        : toSafeString(item?.priorityType||"");
}

function savePriorityApplicationState(){
    const nextUi=window.PharmFlowNext;
    const previousSuppression=nextUi?.suppressPriorityToast===true;
    try{
        if(nextUi) nextUi.suppressPriorityToast=true;
        saveApplicationState?.(false);
    }finally{
        if(nextUi) nextUi.suppressPriorityToast=previousSuppression;
    }
}

async function persistItemPriorityBatch(batch){
    const patched=await patchActiveOrderPriorities?.(batch)===true;
    if(patched) return true;

    /* Production can legitimately be on an older priority-patch RPC while
       still exposing the current revision-fenced Active Order Manifest save.
       Do not leave an operational priority only in browser memory: persist
       the already-updated manifest through that existing authority instead. */
    return await saveActiveOrderManifest?.({silent:true})===true;
}

function queueItemPrioritySelection(item,priorityType){
    const itemCode=toSafeString(item?.itemCode||item?.itemNumber||"");
    if(!itemCode) return Promise.resolve(false);

    const nextType=toSafeString(priorityType||"");
    const version=++itemPriorityBatchVersion;
    itemPriorityPendingSelections.set(itemCode,{priorityType:nextType,version});
    item.priorityType=nextType;
    item.highPriority=!!nextType;
    applyPendingItemPrioritySelections();
    itemPriorityRetryCount=0;

    clearTimeout(itemPriorityBatchTimer);
    itemPriorityBatchTimer=setTimeout(flushItemPriorityBatch,220);
    return Promise.resolve(true);
}

async function flushItemPriorityBatch(){
    if(itemPriorityBatchPromise) return itemPriorityBatchPromise;

    const batch=Array.from(itemPriorityPendingSelections.entries()).map(
        ([itemCode,entry])=>({itemCode,...entry})
    );
    if(!batch.length) return true;

    /* Persist the complete optimistic batch once. Saving the whole workspace
       on every rapid click made older pharmacy PCs appear unresponsive. */
    applyPendingItemPrioritySelections();
    savePriorityApplicationState();

    itemPriorityBatchPromise=(async()=>{
        let saved=false;
        for(let attempt=1;attempt<=2&&!saved;attempt++){
            saved=await persistItemPriorityBatch(
                batch.map(({itemCode,priorityType})=>({itemCode,priorityType}))
            );
            if(!saved) applyPendingItemPrioritySelections();
        }

        if(saved){
            itemPriorityRetryCount=0;
            batch.forEach(entry=>{
                const pending=itemPriorityPendingSelections.get(entry.itemCode);
                if(pending?.version===entry.version){
                    itemPriorityPendingSelections.delete(entry.itemCode);
                }
            });
            savePriorityApplicationState();
        }

        applyPendingItemPrioritySelections();
        return saved;
    })().finally(()=>{
        itemPriorityBatchPromise=null;
        if(itemPriorityPendingSelections.size&&itemPriorityRetryCount<2){
            itemPriorityRetryCount+=1;
            clearTimeout(itemPriorityBatchTimer);
            itemPriorityBatchTimer=setTimeout(flushItemPriorityBatch,2000);
        }
    });

    return itemPriorityBatchPromise;
}

function queueClearVisiblePriorities(items){
    items.forEach(item=>queueItemPrioritySelection(item,""));
    clearTimeout(itemPriorityBatchTimer);
    itemPriorityBatchTimer=setTimeout(flushItemPriorityBatch,0);
    return Promise.resolve(true);
}

function renderItemBrowser(body, rows, options={}){
    // Reuse the scoped, ambiguity-rejecting server projection; never classify orders.
    const refreshGroups=()=>{if(body.isConnected){draw();}else window.removeEventListener("receiving:groups-ready",refreshGroups);};
    if(body._receivingGroupsListener)window.removeEventListener("receiving:groups-ready",body._receivingGroupsListener);
    body._receivingGroupsListener=refreshGroups;
    window.addEventListener("receiving:groups-ready",refreshGroups);
    window.PharmFlowReceivingGroups?.refresh(rows,typeof MasterGTINEngine!=="undefined"?String(MasterGTINEngine.metadata.cloudVersion||""):"")
        .then(refreshGroups).catch(error=>Logger.warn("Receiving Group display unavailable",error));
    const esc=value=>typeof escapeHtml==="function"?escapeHtml(toSafeString(value)):toSafeString(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
    const orderMode=options.showPriority===true;
    const receivedMode=options.receivedMode===true;
    const orderNumbers=Array.from(new Set(rows.flatMap(item=>Array.isArray(item?.orderNumbers)?item.orderNumbers:[]).map(normalizeOrderNumber).filter(Boolean)));
    const browserPanel=body.closest(".quickKpiPanel");
    const browserTitle=browserPanel?.querySelector("h3");
    const browserClose=browserPanel?.querySelector("[data-close]");
    body.innerHTML=`
      <div class="pfnBrowserControls ${orderMode?'pfrOrderToolbar':''}">
        ${orderMode?`<div class="pfrOrderToolbarFilters"><label><span>Order</span><details data-order-filter class="pfnSingleSelector pfnUnifiedMultiSelect"><summary><strong>All Orders</strong></summary><div class="pfrFilterMenu pfnUnifiedMultiSelectMenu"><div class="pfrFilterOptions"><button type="button" data-value="ALL" class="active">All Orders</button>${orderNumbers.map(o=>`<button type="button" data-value="${esc(o)}">${esc(o)}</button>`).join('')}</div></div></details></label><label><span>Quantity</span><details data-qty-sort class="pfnSingleSelector pfnUnifiedMultiSelect"><summary><strong>Highest → Lowest</strong></summary><div class="pfrFilterMenu pfnUnifiedMultiSelectMenu"><div class="pfrFilterOptions"><button type="button" data-value="desc" class="active">Highest → Lowest</button><button type="button" data-value="asc">Lowest → Highest</button><button type="button" data-value="default">Default / Order Sequence</button></div></div></details></label></div>`:''}
        <div class="pfrOrderToolbarActions"><label class="pfnBrowserSearchField"><span>Search</span><input class="phase263Search pfnWideSearch" type="search" placeholder="Search by Item Name or Item Number" aria-label="Search items"></label>${orderMode?`<div class="pfrOrderPriorityActions"><button type="button" class="pfnHighPriorityFilter" data-priority-filter>High Priority</button><button type="button" class="pfnHighPriorityFilter" data-print-priority hidden>Print</button><button type="button" class="pfnHighPriorityFilter" data-clear-priority hidden>Clear High Priority</button></div>`:''}</div>
      </div>
      ${orderMode?'<div class="phase263Summary" data-order-item-count role="status"></div>':''}
      ${receivedMode?`<div class="phase263Summary"><b>Received Items: ${rows.length}</b></div>`:''}
      <div class="phase263TableWrap pfnCleanWorklist"><table class="quickKpiTable phase263Table"><thead><tr>${orderMode?'<th>Item Code</th><th>Item Name</th><th>Priority</th><th>Group</th><th>Quantity</th><th>Order No.</th>':'<th>Item Code</th><th>Item Name</th><th>Ordered</th>'}${receivedMode?'<th>Received</th>':''}</tr></thead><tbody data-rows></tbody></table></div>`;
    if(orderMode){
        const panel=body.closest(".quickKpiPanel");
        panel?.classList.add("pfrOrderItemsPanel");
        const header=panel?.querySelector(".quickKpiHeader");
        const filters=body.querySelector(".pfrOrderToolbarFilters");
        const title=browserTitle;
        const close=browserClose;
        // Move existing controls, preserving their close handler and title identity.
        if(title)filters.prepend(title);
        if(close)filters.append(close);
        if(header)header.hidden=true;
    }
    const input=body.querySelector('.phase263Search');
    const tbody=body.querySelector('[data-rows]');
    const orderFilter=body.querySelector('[data-order-filter]');
    const qtySort=body.querySelector('[data-qty-sort]');
    const BROWSER_PAGE_SIZE=200;
    let visibleLimit=BROWSER_PAGE_SIZE;
    const priorityFilter=body.querySelector('[data-priority-filter]');
    const printPriority=body.querySelector('[data-print-priority]');
    const clearPriority=body.querySelector('[data-clear-priority]');
    let priorityOnly=false;
    let visibleRows=[];
    let selectedRowKey="";
    const rowKey=item=>`${toSafeString(item?.itemCode)}|${(Array.isArray(item?.orderNumbers)?item.orderNumbers:[]).map(normalizeOrderNumber).filter(Boolean).join(",")}`;
    const rowHtml=item=>{
        const orders=(Array.isArray(item?.orderNumbers)?item.orderNumbers:[]).map(normalizeOrderNumber).filter(Boolean).join(', ')||'—';
        const pt=getEffectiveItemPriority(item);
        const key=rowKey(item);
        const selected=key===selectedRowKey;
        const rowAttributes=`class="pfnMobileItemCard${selected?' pfnBrowserRowSelected':''}" data-row-key="${esc(key)}" tabindex="0" aria-selected="${selected?'true':'false'}"`;
        if(orderMode)return `<tr ${rowAttributes}><td class="pfnItemCode" data-label="Item Number"><span class="pfnItemCodeValue">${esc(item.itemCode)}</span><button type="button" class="pfnCopyItemCode" data-copy-code="${esc(item.itemCode)}" title="Copy item code" aria-label="Copy item code"><span>⧉</span></button></td><td class="pfnItemName" data-label="Item Name">${esc(item.itemName)}</td><td class="pfnPriorityCell" data-label="Priority"><div class="pfnPrioritySegment"><button type="button" class="pfnPriorityMark ${pt==='SHORT'?'active short':''}" data-mark="SHORT" data-code="${esc(item.itemCode)}">SHORT</button><button type="button" class="pfnPriorityMark ${pt==='NEW'?'active new':''}" data-mark="NEW" data-code="${esc(item.itemCode)}">NEW</button></div></td><td class="pfnCategoryCell" data-label="Group">${esc((()=>{const x=window.PharmFlowClassificationFilters?.normalizeReceiving(item)||{};return window.PharmFlowClassificationFilters.displayGroup(x.group)||"—";})())}</td><td class="pfnOrderedQty" data-label="Quantity">${esc(toNumber(item.orderedQty,0))}</td><td class="pfnOrderNo" data-label="Order No.">${esc(orders)}</td></tr>`;
        return `<tr ${rowAttributes}><td class="pfnItemCode" data-label="Item Number">${esc(item.itemCode)}</td><td class="pfnItemName" data-label="Item Name"><b>${esc(item.itemName)}</b></td><td class="pfnOrderedQty" data-label="Ordered">${esc(toNumber(item.orderedQty,0))}</td>${receivedMode?`<td data-label="Received">${esc(toNumber(item.receivedQty,0))}</td>`:''}</tr>`;
    };
    const draw=()=>{
        const q=typeof normalizeReceivingSearchText==="function"
            ? normalizeReceivingSearchText(input?.value||"")
            : toSafeString(input?.value||"").trim().toLowerCase();
        const currentRows=orderMode?getKpiPanelItems("total"):rows;
        applyPendingItemPrioritySelections();
        let visible=currentRows.filter(item=>!q||(
            typeof matchesReceivingSearch==="function"
                ? matchesReceivingSearch(item,q)
                : toSafeString(item.itemName).toLowerCase().includes(q)||toSafeString(item.itemCode).toLowerCase().includes(q)
        ));
        const selectedOrder=orderFilter?.dataset.value||'ALL';
        if(orderMode&&selectedOrder!=='ALL') visible=visible.filter(item=>(Array.isArray(item?.orderNumbers)?item.orderNumbers:[]).map(normalizeOrderNumber).includes(selectedOrder));

        if(orderMode&&priorityOnly) visible=visible.filter(item=>['NEW','SHORT'].includes(getEffectiveItemPriority(item)));
        const sort=qtySort?.dataset.value||'desc';
        if(sort==='desc') visible=visible.slice().sort((a,b)=>toNumber(b.orderedQty,0)-toNumber(a.orderedQty,0));
        if(sort==='asc') visible=visible.slice().sort((a,b)=>toNumber(a.orderedQty,0)-toNumber(b.orderedQty,0));
        visibleRows=visible;
        if(orderMode)body.querySelector("[data-order-item-count]").textContent=`${new Set(visible.map(item=>normalizeItemCode(item.itemCode))).size} unique items · ${visible.length} order rows`;
        if(orderMode&&priorityOnly){
            const groups=[['SHORT',visible.filter(i=>getEffectiveItemPriority(i)==='SHORT')],['NEW',visible.filter(i=>getEffectiveItemPriority(i)==='NEW')]];
            tbody.innerHTML=groups.map(([name,list])=>list.length?`<tr class="pfnPriorityGroup"><td colspan="6"><strong>${name}</strong><span>${list.length} items</span></td></tr>${list.map(rowHtml).join('')}`:'').join('')||`<tr><td colspan="6" class="tableEmptyState">No high priority items.</td></tr>`;
        }else{
            const colspan=orderMode?6:(receivedMode?4:3);
            const rendered=visible.slice(0,visibleLimit);
            tbody.innerHTML=rendered.length?rendered.map(rowHtml).join(''):`<tr><td colspan="${colspan}" class="tableEmptyState">No matching items.</td></tr>`;
            if(rendered.length<visible.length){
                const more=document.createElement('tr');
                more.className='pfnBrowserLoadMore';
                more.innerHTML=`<td colspan="${colspan}"><button type="button" data-load-more>Show next ${Math.min(BROWSER_PAGE_SIZE,visible.length-rendered.length)} ${orderMode?'order rows':'items'} <span>${rendered.length} / ${visible.length}</span></button></td>`;
                tbody.appendChild(more);
                more.querySelector('[data-load-more]')?.addEventListener('click',()=>{visibleLimit+=BROWSER_PAGE_SIZE;draw();});
            }
        }
        tbody.querySelectorAll('[data-copy-code]').forEach(btn=>btn.onclick=async event=>{
            event.preventDefault();event.stopPropagation();
            const code=toSafeString(btn.dataset.copyCode||"").trim();if(!code)return;
            try{await navigator.clipboard.writeText(code);const icon=btn.querySelector('span');btn.classList.add('copied');if(icon)icon.textContent='✓';setTimeout(()=>{if(!btn.isConnected)return;btn.classList.remove('copied');if(icon)icon.textContent='⧉';},1400);}catch(error){console.warn('Item code copy failed',error);}
        });
        tbody.querySelectorAll('[data-mark]').forEach(btn=>btn.onclick=async()=>{
            const item=typeof getItemByCode==='function'?getItemByCode(btn.dataset.code):null;if(!item)return;
            const previousType=getEffectiveItemPriority(item);
            const nextType=previousType===btn.dataset.mark?'':btn.dataset.mark;
            item.priorityType=nextType;
            item.highPriority=!!nextType;
            const segment=btn.closest('.pfnPrioritySegment');
            segment?.querySelectorAll('[data-mark]').forEach(mark=>{
                const active=mark.dataset.mark===nextType;
                mark.classList.toggle('active',active);
                mark.classList.toggle('short',active&&nextType==='SHORT');
                mark.classList.toggle('new',active&&nextType==='NEW');
            });
            const wrap=body.querySelector('.phase263TableWrap'),top=wrap?.scrollTop||0;
            queueItemPrioritySelection(item,nextType);
            /* The button state above is the immediate UI authority. Persistence is queued
               independently, so a network/save round-trip never delays the first-click feedback. */
            if(priorityOnly&& !nextType){
                draw();
                const finalWrap=body.querySelector('.phase263TableWrap');
                if(finalWrap) finalWrap.scrollTop=top;
            }
        });
    };
    const selectBrowserRow=row=>{
        if(!row?.dataset.rowKey)return;
        selectedRowKey=row.dataset.rowKey;
        tbody.querySelectorAll('.pfnBrowserRowSelected').forEach(candidate=>{
            candidate.classList.remove('pfnBrowserRowSelected');
            candidate.setAttribute('aria-selected','false');
        });
        row.classList.add('pfnBrowserRowSelected');
        row.setAttribute('aria-selected','true');
    };
    tbody?.addEventListener('click',event=>{
        if(event.target.closest('button,a,input,select,summary,label'))return;
        selectBrowserRow(event.target.closest('tr.pfnMobileItemCard'));
    });
    tbody?.addEventListener('keydown',event=>{
        if((event.key!=="Enter"&&event.key!==" ")||event.target.closest('button,a,input,select,summary,label'))return;
        const row=event.target.closest('tr.pfnMobileItemCard');
        if(!row)return;
        event.preventDefault();
        selectBrowserRow(row);
    });
    const resetAndDraw=()=>{visibleLimit=BROWSER_PAGE_SIZE;draw();};
    input?.addEventListener('input',resetAndDraw);
    const bindSingleFilter=(details,defaultValue)=>{
        if(!details)return;
        details.dataset.value=defaultValue;
        details.addEventListener('click',event=>{
            const option=event.target.closest('button[data-value]');if(!option)return;
            event.preventDefault();
            details.dataset.value=option.dataset.value||defaultValue;
            details.querySelectorAll('button[data-value]').forEach(button=>button.classList.toggle('active',button===option));
            const label=details.querySelector('summary strong');if(label)label.textContent=option.textContent.trim();
            details.open=false;resetAndDraw();
        });
    };
    bindSingleFilter(orderFilter,'ALL');bindSingleFilter(qtySort,'desc');
    priorityFilter?.addEventListener('click',()=>{priorityOnly=!priorityOnly;priorityFilter.classList.toggle('active',priorityOnly);if(printPriority)printPriority.hidden=!priorityOnly;if(clearPriority)clearPriority.hidden=!priorityOnly;resetAndDraw();});
    clearPriority?.addEventListener('click',async()=>{
        const targets=visibleRows.filter(item=>['NEW','SHORT'].includes(getEffectiveItemPriority(item)));
        if(!targets.length) return;
        if(!await pharmFlowConfirm({title:"Clear High Priority?",message:`Clear High Priority from ${targets.length} visible item(s)?`,confirmText:"Clear Priority",tone:"warning"})) return;
        const top=body.querySelector('.phase263TableWrap')?.scrollTop||0;
        const clearRequest=queueClearVisiblePriorities(targets);
        draw();
        let finalWrap=body.querySelector('.phase263TableWrap');
        if(finalWrap) finalWrap.scrollTop=top;
        const cleared=await clearRequest;
        if(!cleared){
            draw();
            finalWrap=body.querySelector('.phase263TableWrap');
            if(finalWrap) finalWrap.scrollTop=top;
        }
    });
    printPriority?.addEventListener('click',()=>{
        const printable=visibleRows.filter(item=>['NEW','SHORT'].includes(getEffectiveItemPriority(item)));
        if(!printable.length) return;

        const selectedOrder=orderFilter?.dataset.value||'ALL';
        const receipt=document.createElement('iframe');
        receipt.setAttribute('aria-hidden','true');
        receipt.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
        document.body.appendChild(receipt);

        const receiptDocument=receipt.contentDocument;
        receiptDocument.open();
        receiptDocument.write(`<!doctype html><html><head><meta charset="utf-8"><title>High Priority Items</title><style>
          @page{margin:0}
          *{box-sizing:border-box}
          html,body{margin:0;padding:0;background:#fff;color:#000;font-family:Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
          .highPriorityReceipt{width:80mm;max-width:100%;margin:0;padding:.5mm 1.5mm 1.5mm}
          header{margin:0 0 1mm;padding:0 0 .8mm;border-bottom:.35mm solid #000;text-align:center}
          h1{margin:0;font-size:13pt;line-height:1.05;font-weight:800}
          .meta{margin-top:.55mm;font-size:9pt;line-height:1.05;font-weight:700}
          table{width:100%;border:.35mm solid #000;border-collapse:collapse;table-layout:fixed}
          th,td{border-right:.35mm solid #000;border-bottom:.25mm solid #000;vertical-align:middle;color:#000}
          th:last-child,td:last-child{border-right:0}
          th{padding:.7mm 1mm;background:#fff;font-size:9pt;line-height:1;text-align:left;font-weight:800}
          td{padding:.65mm 1mm;font-size:10pt;line-height:1.05;white-space:nowrap;font-weight:600}
          th.name,td.name{padding-left:.6mm;padding-right:.6mm}
          td.name{overflow:hidden;text-overflow:ellipsis}
          th.qty,td.qty{width:13mm;padding-left:.25mm;padding-right:.25mm;text-align:center}
          th.qty{font-size:9pt;font-weight:800}
          td.qty{font-size:11pt;font-weight:700}
          tr.group td{padding:.55mm 1mm;background:#fff;font-size:9pt;font-weight:900;border-top:.5mm solid #000;border-bottom:.5mm solid #000}
          tr:last-child td{border-bottom:0}
        </style></head><body><main class="highPriorityReceipt"><header><h1>HIGH PRIORITY ITEMS</h1><div class="meta">${selectedOrder==='ALL'?'All Orders':`Order: ${esc(selectedOrder)}`}</div></header><table><thead><tr><th class="name">ITEM NAME</th><th class="qty">QTY</th></tr></thead><tbody>${['SHORT','NEW'].map(type=>{
            const group=printable.filter(item=>getEffectiveItemPriority(item)===type);
            if(!group.length) return '';
            return `<tr class="group"><td colspan="2">${type}</td></tr>${group.map(item=>{
                const name=toSafeString(item.itemName||item.itemCode||'—');
                const fontSize=name.length>64?'7.75pt':name.length>48?'8.25pt':'9.25pt';
                return `<tr><td class="name" style="font-size:${fontSize}">${esc(name)}</td><td class="qty">${esc(toNumber(item.orderedQty,0))}</td></tr>`;
            }).join('')}`;
        }).join('')}</tbody></table></main></body></html>`);
        receiptDocument.close();

        const removeReceipt=()=>setTimeout(()=>receipt.remove(),500);
        receipt.contentWindow.addEventListener('afterprint',removeReceipt,{once:true});
        setTimeout(()=>{
            receipt.contentWindow.focus();
            receipt.contentWindow.print();
        },100);
        setTimeout(removeReceipt,60000);
    });
    draw();
}

async function removeCurrentExtraItem(item){
 const code=normalizeItemCode(item?.itemCode||""); const order=normalizeOrderNumber(item?.orderNumber||item?.orderId||""); const received=Math.max(0,toNumber(item?.receivedQty,0));
 if(!code||!order||received<=0){showToast?.("This Extra Item is already cleared","warning");return false;}
 const confirmed=await pharmFlowConfirm({title:"Remove Extra Item?",message:(item.itemName||code)+" - Received "+received+". This records a correction and preserves Receiving history.",confirmText:"Remove Extra Item",tone:"danger"}); if(!confirmed)return false;
 const correctionItem={itemCode:code,itemName:toSafeString(item?.itemName||"Extra Item"),orderedQty:0,receivedQty:received,remainingQty:0,status:"EXTRA",manual:true,orderNumbers:[order],orderNumber:order};
 const tx=applyQuantityAdjustment({item:correctionItem,difference:-received,targetOrder:order,source:"RECEIVING_CORRECTION",correctionReason:"Extra Item removed"}); if(!tx)return false;
 refreshDashboard?.();refreshOpenKpiPanel?.();showToast?.("Extra Item removed from Receiving","success");return true;
}

function renderDashboardKpiPanel(key,body){
    if(!body) return;
    if(key==='manual' && typeof renderExtraReceivingCorrection==='function'){renderExtraReceivingCorrection(body);return;}
    const esc=value=>typeof escapeHtml==="function"?escapeHtml(toSafeString(value)):toSafeString(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
    if(key==="scans"){
        const allRows=addReceivingActivityFinalTotals(getGroupedReceivingActivityRows());
        if(!allRows.length){body.innerHTML='<div class="tableEmptyState">No receiving activity in the current workspace yet.</div>';return;}
        const localDevice=toSafeString(typeof ensureDeviceId==="function"?ensureDeviceId():AppState?.session?.deviceId||"");
        const deviceIds=[...new Set(allRows.map(row=>toSafeString(row?.deviceId||"")).filter(Boolean))];
        const deviceLabel=(row)=>{
            const type=toSafeString(row?.deviceType||"").toUpperCase()==="HANDHELD"?"Handheld":"PC";
            const id=toSafeString(row?.deviceId||"");
            if(id&&id===localDevice) return `${type} · This Device`;
            const ordinal=Math.max(0,deviceIds.indexOf(id))+1;
            return id?`${type} · Device ${ordinal}`:type;
        };
        body.innerHTML=`<div class="pfnActivityToolbar">
          <label class="pfnActivitySearch"><span>Search Activity</span><input id="pfnActivitySearch" autocomplete="off" spellcheck="false" placeholder="Item Name, Item Code or scan Barcode / GTIN"></label>
          <label><span>Source</span><select id="pfnActivitySourceFilter"><option value="All">All Sources</option><option value="Handheld">Handheld</option><option value="PC Scan">PC Scan</option><option value="Manual">Extra Item / Manual</option><option value="Correction">Correction</option></select></label>
          <label><span>Device</span><select id="pfnActivityDeviceFilter"><option value="All">All Devices</option><option value="This">This Device</option>${deviceIds.filter(id=>id!==localDevice).map((id,index)=>`<option value="${esc(id)}">Device ${index+2}</option>`).join("")}</select></label>
        </div><div id="pfnActivitySummary" class="pfnActivitySummary" hidden></div><div class="phase263TableWrap pfnActivityWorklist"><table class="quickKpiTable phase263Table pfnActivityTable"><colgroup><col class="pfnColDate"><col class="pfnColItem"><col class="pfnColCode"><col class="pfnColGtin"><col class="pfnColAction"><col class="pfnColAfter"><col class="pfnColSource"><col class="pfnColDevice"><col class="pfnColOrder"></colgroup><thead><tr><th>Date</th><th>Item</th><th>Code</th><th>GTIN</th><th>Action</th><th>After</th><th>Source</th><th>Device</th><th>Order</th></tr></thead><tbody data-activity-rows></tbody></table></div>`;
        const tbody=body.querySelector("[data-activity-rows]");
        const sourceFilter=body.querySelector("#pfnActivitySourceFilter");
        const deviceFilter=body.querySelector("#pfnActivityDeviceFilter");
        const searchInput=body.querySelector("#pfnActivitySearch");
        const summary=body.querySelector("#pfnActivitySummary");
        const draw=()=>{
            const source=sourceFilter.value,device=deviceFilter.value,q=toSafeString(searchInput.value).trim().toUpperCase();
            const rows=allRows.filter(row=>{
                if(source!=="All"&&getReceivingActivitySource(row)!==source)return false;
                const rowDevice=toSafeString(row?.deviceId||"");
                if(device==="This"&&rowDevice!==localDevice)return false;
                if(device!=="All"&&device!=="This"&&rowDevice!==device)return false;
                if(q){
                    const hay=[row.itemName,row.itemCode,row.gtin,row.selectedOrderNumber,row.orderId].map(v=>toSafeString(v).toUpperCase()).join(" ");
                    if(!hay.includes(q))return false;
                }
                return true;
            });
            const itemCodes=[...new Set(rows.map(row=>normalizeItemCode(row?.itemCode||"")).filter(Boolean))];
            if(q&&itemCodes.length===1){
                const code=itemCodes[0];
                const scoped=(typeof getScopedOrderItems==="function"?getScopedOrderItems():[]).filter(item=>normalizeItemCode(item?.itemCode||"")===code);
                const current=scoped.reduce((acc,item)=>({ordered:acc.ordered+toNumber(item?.orderedQty,0),received:acc.received+toNumber(item?.receivedQty,0),remaining:acc.remaining+Math.max(0,toNumber(item?.remainingQty,0)),name:acc.name||toSafeString(item?.itemName||"")}),{ordered:0,received:0,remaining:0,name:""});
                const extraRows=typeof getKpiPanelItems==="function"?getKpiPanelItems("manual").filter(item=>normalizeItemCode(item?.itemCode||"")===code):[];
                if(!scoped.length&&extraRows.length){
                    current.name=toSafeString(extraRows[0]?.itemName||rows[0]?.itemName||"");
                    current.received=extraRows.reduce((sum,item)=>sum+toNumber(item?.receivedQty,0),0);
                    current.ordered=0;current.remaining=0;
                }
                const status=current.ordered===0&&current.received>0?"Extra Item":current.received>current.ordered?"Over Received":current.remaining>0?"Remaining":"Complete";
                summary.hidden=false;
                summary.innerHTML=`<div class="pfnActivitySummaryIdentity"><b>${esc(current.name||rows[0]?.itemName||"Unknown item")}</b><span>${esc(code)}</span></div><div class="pfnActivitySummaryMetrics"><span><small>Ordered</small><b>${esc(current.ordered)}</b></span><span><small>Received</small><b>${esc(current.received)}</b></span><span><small>Remaining</small><b>${esc(current.remaining)}</b></span><span><small>Status</small><b>${esc(status)}</b></span></div>`;
            }else{
                summary.hidden=true;summary.innerHTML="";
            }
            tbody.innerHTML=rows.length?rows.map(row=>{const qv=toNumber(row.qtyChange,0);const correction=toSafeString(row.source).toUpperCase().includes("CORRECTION");return `<tr><td>${esc(typeof formatDateTime==="function"?formatDateTime(row.dateTime):row.dateTime)}</td><td class="pfnActivityItemName" title="${esc(row.itemName||getItemByCode?.(row.itemCode)?.itemName||"Unknown item")}">${esc(row.itemName||getItemByCode?.(row.itemCode)?.itemName||"Unknown item")}</td><td>${esc(row.itemCode)}</td><td>${esc(row.gtin||"—")}</td><td class="${qv<0?'phase263Negative':'phase263Positive'}">${correction?'Correction':'Received'} ${qv>0?'+':''}${esc(qv)}</td><td><b>${esc(toNumber(row.finalReceived,0))}</b></td><td>${esc(getReceivingActivitySource(row))}</td><td>${esc(deviceLabel(row))}</td><td>${esc(row.selectedOrderNumber||row.orderId||row.orderNumber||"—")}</td></tr>`;}).join(''):'<tr><td colspan="9" class="tableEmptyState">No matching receiving activity.</td></tr>';
        };
        sourceFilter.addEventListener("change",draw);deviceFilter.addEventListener("change",draw);searchInput.addEventListener("input",draw);
        draw();searchInput.focus();
        return;
    }
    if(key==="received"){
        const rows=getScopedOrderItems().filter(i=>toNumber(i.receivedQty,0)>0);
        renderItemBrowser(body,rows,{receivedMode:true});
        return;
    }
    if(key==="total"){
        renderItemBrowser(body,getKpiPanelItems("total"),{showPriority:true});
        return;
    }
    const rows=getKpiPanelItems(key);
    if(!rows.length){body.innerHTML='<div class="tableEmptyState">No items in this category.</div>';return;}
    if(["completed","remaining","remainingItems","over"].includes(key)){
        body.closest(".quickKpiPanel")?.classList.add("pfrOrderItemsPanel");
        body.innerHTML=`<div class="phase263TableWrap pfnCleanWorklist pfrKpiOrderDetails">
            <table class="quickKpiTable phase263Table">
                <thead><tr><th>Item Code</th><th>Item Name</th><th>Ordered</th><th>Received</th><th>Remaining</th><th>Status</th><th>Order No.</th></tr></thead>
                <tbody>${rows.map(item=>{
                    const difference=item.receivedQty-item.orderedQty;
                    const tone=difference===0?"matched":difference<0?"shortage":"surplus";
                    return `<tr class="pfnMobileItemCard">
                        <td class="pfnItemCode" data-label="Item Number">${esc(item.itemCode)}</td>
                        <td class="pfnItemName" data-label="Item Name" title="${esc(item.itemName)}">${esc(item.itemName)}</td>
                        <td class="pfnOrderedQty" data-label="Ordered">${esc(item.orderedQty)}</td>
                        <td class="pfnOrderedQty" data-label="Received">${esc(item.receivedQty)}</td>
                        <td class="pfnOrderedQty" data-label="Remaining"><span class="pfrKpiDifference" data-tone="${tone}">${difference>0?"+":""}${esc(difference)}</span></td>
                        <td data-label="Status">${esc(key==="completed"?"Completed":item.status)}</td>
                        <td class="pfnOrderNo" data-label="Order No." title="${esc(item.orderNumber)}">${esc(item.orderNumber)}</td>
                    </tr>`;
                }).join("")}</tbody>
            </table>
        </div>`;
        return;
    }
    const quantityHeading=key==="over"?"Over Qty":"Remaining";
    body.innerHTML=`<div class="phase263TableWrap"><table class="quickKpiTable phase263Table"><thead><tr><th>Item Code</th><th>Item Name</th>${key==="manual"?"<th>Order</th>":""}<th>Ordered</th><th>Received</th><th>${quantityHeading}</th><th>Status</th>${key==="manual"?"<th>Action</th>":""}</tr></thead><tbody>${rows.map((item,index)=>{const quantityValue=key==="over"?`+${Math.max(0,toNumber(item.receivedQty,0)-toNumber(item.orderedQty,0))}`:String(toNumber(item.remainingQty,0));return `<tr class="pfnMobileItemCard"><td data-label="Item Number">${esc(item.itemCode)}</td><td data-label="Item Name"><b>${esc(item.itemName)}</b></td>${key==="manual"?`<td data-label="Order">${esc(item.orderNumber||item.orderId||"—")}</td>`:""}<td data-label="Ordered">${esc(toNumber(item.orderedQty,0))}</td><td data-label="Received">${esc(toNumber(item.receivedQty,0))}</td><td data-label="${quantityHeading}">${esc(quantityValue)}</td><td data-label="Status">${esc(item.status||"")}</td>${key==="manual"?`<td data-label="Action"><button type="button" class="dangerButton pfnExtraRemoveButton" data-remove-extra="${index}">Remove Extra Item</button></td>`:""}</tr>`}).join("")}</tbody></table></div>`;
    if(key==="manual"){
        body.querySelectorAll("[data-remove-extra]").forEach(btn=>btn.onclick=()=>removeCurrentExtraItem(rows[Number(btn.dataset.removeExtra)]));
    }
}

/* =====================================================
   PHASE 2C.6 FINAL - ONE-TAP ACCIDENTAL SCAN CORRECTION
===================================================== */
function refreshScanSafetyUI(){
    document.querySelector("#lastScanCard .scanSafetyBar")?.remove();
    ensureNeedsReviewButtons();
}



function getNeedsReviewPharmacyId(){
    if(typeof getCurrentPharmacyId === "function"){
        const id = getCurrentPharmacyId();
        if(id) return id;
    }

    if(typeof AuthState !== "undefined"){
        return (
            AuthState?.context?.pharmacy_id ||
            AuthState?.profile?.pharmacy_id ||
            AuthState?.pharmacyId ||
            null
        );
    }

    return null;
}


async function loadNeedsReviewRows(workflow,orderNumber=null){
    if(typeof nrV2List!=="function") return [];
    return await nrV2List(workflow||"RECEIVING",orderNumber||null);
}

function getPcNeedsReviewOrderScope(){
    if(typeof isLikelyZebraDevice==="function"&&isLikelyZebraDevice()) return null;
    const selected=typeof getSelectedReceivingOrderNumbers==="function" ? getSelectedReceivingOrderNumbers() : [];
    return new Set(selected.map(normalizeOrderNumber).filter(Boolean));
}
function filterNeedsReviewRowsToPcScope(rows){
    const scope=getPcNeedsReviewOrderScope();
    if(scope===null) return rows||[];
    return (rows||[]).filter(row=>{const assigned=normalizeOrderNumber(row?.order_number||"");if(assigned)return scope.has(assigned);const captured=(Array.isArray(row?.work_scope_order_numbers)?row.work_scope_order_numbers:[]).map(normalizeOrderNumber).filter(Boolean);return captured.some(order=>scope.has(order));});
}

let needsReviewCountersRead=null;
function needsReviewCountersScopeKey(){
    const scope=getPcNeedsReviewOrderScope();
    return JSON.stringify([
        typeof AuthState!=="undefined"?AuthState?.user?.id:null,
        typeof AuthState!=="undefined"?AuthState?.context?.pharmacy_id:null,
        scope===null?null:[...scope].sort()
    ]);
}
async function refreshNeedsReviewCounters(){
    if(typeof isLikelyZebraDevice==="function"&&isLikelyZebraDevice()) return;
    if(window.PharmFlowIdleSleep?.active) return;
    // This badge and its selected-order scope belong to Receiving only.
    // Expiry uses its own authoritative Expiry review contract/counter.
    if(typeof AppRouter!=="undefined" && AppRouter.currentRoute==="expiry") return;
    const key=needsReviewCountersScopeKey(),scope=getPcNeedsReviewOrderScope();
    if(needsReviewCountersRead?.key===key)return needsReviewCountersRead.promise;
    const promise=(async()=>{
        try{
            // An empty selected-order set always projects to zero under the
            // existing display rule; fetching pharmacy-wide rows cannot change it.
            const receiving=scope?.size===0?[]:filterNeedsReviewRowsToPcScope(await loadNeedsReviewRows("RECEIVING",null));
            if(key!==needsReviewCountersScopeKey())return;
            const grouped=groupNeedsReviewRows(receiving);
            const rc=document.getElementById("receivingNeedsReviewCount");
            if(rc)rc.textContent=String(grouped.length);
            document.getElementById("btnReceivingNeedsReview")?.classList.toggle("hasItems",grouped.length>0);
        }catch(error){
            console.warn("Needs Review V2 count failed",error);
        }
    })();
    needsReviewCountersRead={key,promise};
    try{return await promise;}
    finally{if(needsReviewCountersRead?.promise===promise)needsReviewCountersRead=null;}
}

function ensureNeedsReviewButtons(){
    if(typeof isLikelyZebraDevice==="function"&&isLikelyZebraDevice()) return;
    const button=document.getElementById("btnReceivingNeedsReview");
    if(button && button.dataset.bound!=="1"){button.dataset.bound="1";button.onclick=()=>openNeedsReviewPanel("RECEIVING");}
    refreshNeedsReviewCounters();
}


function nrV2BuildSearchIndex(workScopeOrderNumbers=[]){
    return buildReceivingResolverSearchIndex(workScopeOrderNumbers);
}
function nrV2FindOrderMatches(query,searchIndex=[]){
    return findReceivingResolverMatches(query,searchIndex,8);
}
async function nrV2HydratePhoto(img,path){
    if(!img || !path) return;

    try{
        const url=await nrV2PhotoObjectUrl(path);
        if(url){
            img.src=url;
            img.hidden=false;
        }
    }catch(_){}
}

function groupNeedsReviewRows(rows){
    const groups=new Map();
    (rows||[]).forEach(row=>{
        /* V3 preserves the captured operational identifier.  `gtin` remains
           only as a compatibility read for pre-V3 cases. */
        const gtin=toSafeString(row?.identifier_display||row?.gtin||"").trim();
        const order=toSafeString(row?.order_number||"").trim();
        const reason=toSafeString(row?.review_reason||"UNKNOWN_GTIN").trim();
        const capturedScope=[...new Set((Array.isArray(row?.work_scope_order_numbers)?row.work_scope_order_numbers:[]).map(normalizeOrderNumber).filter(Boolean))].sort();
        if(order&&!capturedScope.includes(normalizeOrderNumber(order))) capturedScope.push(normalizeOrderNumber(order));
        const key=[row?.pharmacy_id||"",gtin,reason,order,capturedScope.join("+")].join("|");
        if(!groups.has(key)){
            groups.set(key,{
                key,
                gtin,
                order_number:order,
                review_reason:reason,
                source:row?.source||"",
                rows:[],
                total_quantity:0,
                photos:[],
                master_item_name_hint:row?.master_item_name_hint||"",
                master_item_code_hint:row?.master_item_code_hint||"",
                work_scope_order_numbers:[...new Set((Array.isArray(row?.work_scope_order_numbers)?row.work_scope_order_numbers:[]).map(normalizeOrderNumber).filter(Boolean))]
            });
        }
        const group=groups.get(key);
        group.rows.push(row);
        group.total_quantity+=Math.max(0,Number(row?.pending_quantity||0)||0);
        if(row?.photo_path) group.photos.push(row.photo_path);
        if(!group.master_item_name_hint && row?.master_item_name_hint) group.master_item_name_hint=row.master_item_name_hint;
        if(!group.master_item_code_hint && row?.master_item_code_hint) group.master_item_code_hint=row.master_item_code_hint;
        (Array.isArray(row?.work_scope_order_numbers)?row.work_scope_order_numbers:[]).map(normalizeOrderNumber).filter(Boolean).forEach(order=>{if(!group.work_scope_order_numbers.includes(order))group.work_scope_order_numbers.push(order);});
    });
    return Array.from(groups.values()).map(group=>({
        ...group,
        total_quantity:Math.max(1,group.total_quantity||0),
        rows:group.rows.slice().sort((a,b)=>String(a?.created_at||a?.date_time||"").localeCompare(String(b?.created_at||b?.date_time||"")))
    }));
}

function nrV2GroupTransactionId(group){
    const safe=value=>toSafeString(value||"").replace(/[^a-z0-9]+/gi,"_").replace(/^_+|_+$/g,"").slice(0,42);
    return `NEEDS_REVIEW_GROUP_${safe(group?.gtin||"UNKNOWN")}`;
}

function nrV2HasTransactionId(transactionId){
    return (AppState?.workspace?.receivingHistory||[]).some(tx=>toSafeString(tx?.transactionId||"")===transactionId);
}

function nrV2AllocationScope(group){
    // A display allocation is not original capture evidence. Keep every row's
    // recorded scope intact; reject conflicting provenance before any mutation.
    const rows=group?.rows?.length?group.rows:[group];
    const scopes=rows.map(row=>{
        const captured=[...new Set((row?.work_scope_order_numbers||[]).map(normalizeOrderNumber).filter(Boolean))];
        const original=normalizeOrderNumber(row?.order_number||"");
        if(original && captured.length && !captured.includes(original)) throw new Error("Conflicting original Order provenance. Ask the pharmacy admin to review this case.");
        if(original) return [original];
        if(captured.length) return captured;
        throw new Error("Original captured Order provenance is unavailable. Ask the pharmacy admin to review this case.");
    });
    const first=scopes[0];
    if(scopes.some(scope=>scope.length!==first.length||scope.some(order=>!first.includes(order)))) throw new Error("Review entries have different original Orders. Reopen them separately.");
    return first;
}

function nrV2ResolutionScope(group,item){
    const scope=nrV2AllocationScope(group);
    const active=getActiveReceivingOrderNumbers();
    const candidates=getReceivingAutoAllocationCandidates(item,scope).filter(order=>active.includes(order));
    if(!candidates.length) throw new Error("Item is not in an active original captured Order. Refresh Orders, select the correct item or ask the pharmacy admin to review the provenance.");
    // Only relevant Orders need selection. A unique proven Order needs none.
    if(candidates.length>1 && !candidates.every(order=>getSelectedReceivingOrderNumbers().includes(order))) throw new Error("Select the original captured Orders before resolving this review.");
    return candidates;
}

function nrV2AllocationPreview(group,item){
    const plan=buildReceivingAutoAllocationPlan(item,Math.max(1,Number(group?.total_quantity||1)||1),nrV2ResolutionScope(group,item));
    return {plan,orderCount:new Set(plan.map(row=>row.orderNumber)).size};
}

async function nrV2ResolveGroupToOrderItem(group,item){
    const pharmacyId=IdentifierService.pharmacyId();
    if(group.rows.some(row=>row.pharmacy_id && row.pharmacy_id!==pharmacyId)) throw new Error("Review belongs to a different pharmacy.");
    const scope=nrV2ResolutionScope(group,item);
    const identifier=toSafeString(group?.rows?.[0]?.identifier_display||group?.rows?.[0]?.gtin||group?.gtin).trim();
    const hasPinned=group.rows.some(row=>{
        try{return !!sessionStorage.getItem(`pharmflow.receiving.resolve:${pharmacyId}:${row.review_id}`);}catch(_){return false;}
    });
    if(!hasPinned) buildReceivingAutoAllocationPlan(item,group.total_quantity,scope);
    const globalItem=await IdentifierService.findGlobalItemByCode(item.itemCode);
    if(!globalItem) throw new Error("Select an existing Global Master item.");
    if(pharmacyId!==IdentifierService.pharmacyId()) throw new Error("Pharmacy changed. Reopen Needs Review.");
    let pharmacyMapping=null;
    if(typeof isPharmacyAdmin==="function"&&isPharmacyAdmin()&&identifier){
        const mappingResult=await IdentifierService.learnExistingIdentifier(nrV2OperationId(),identifier,globalItem,"Needs Review resolution");
        pharmacyMapping=Array.isArray(mappingResult)?mappingResult[0]:mappingResult;
    }
    if(pharmacyId!==IdentifierService.pharmacyId()) throw new Error("Pharmacy changed. Reopen Needs Review.");
    const resolution=pharmacyMapping?IdentifierService.receivingProvenance(pharmacyMapping):null;
    const intents=[];
    for(const row of group.rows){
        const quantity=Math.max(1,Number(row?.pending_quantity||1)||1);
        const baseId=typeof nrV2ResolutionTransactionId==="function"?nrV2ResolutionTransactionId(row.review_id):`NEEDS_REVIEW_V2:${row.review_id}`;
        // Pin retry allocations across refresh. Server intent equality remains
        // authoritative across PCs; conflicting retries fail without a receipt.
        const storageKey=`pharmflow.receiving.resolve:${pharmacyId}:${row.review_id}`;
        let pinned;
        try{pinned=JSON.parse(sessionStorage.getItem(storageKey));}catch(_){}
        if(pinned && (pinned.itemCode!==item.itemCode||pinned.quantity!==quantity||pinned.scope.join("|")!==scope.join("|"))) throw new Error("Retry the original item and Orders to confirm the pending resolution.");
        const plan=pinned?.plan||buildReceivingAutoAllocationPlan(item,quantity,scope);
        const allocations=plan.map((allocation,index)=>({
            orderNumber:allocation.orderNumber,quantity:allocation.quantity,
            transactionId:plan.length===1?baseId:`${baseId}:A${index+1}`
        }));
        try{sessionStorage.setItem(storageKey,JSON.stringify({itemCode:item.itemCode,quantity,scope,plan}));}catch(_){}
        const requested=await nrV2RequestResolution(row,item,baseId,allocations);
        const intent=Array.isArray(requested)?requested[0]:requested;
        if(!intent || !["PENDING","RESOLVED"].includes(intent.status)) throw new Error(intent?.detail||intent?.message||intent?.code||"Needs Review allocation was blocked.");
        if(pharmacyId!==IdentifierService.pharmacyId()) throw new Error("Pharmacy changed. Reopen Needs Review.");
        intents.push(intent);
        if(intent.status==="RESOLVED") continue;
        receiveAutoAllocatedItem({
            item,quantity,plan,transactionId:baseId,gtin:identifier,reviewScope:scope,
            source:APP_CONFIG.transactionSources.scanner,identifierPreserveExact:true,gtinResolution:resolution
        });
    }
    return {pending:intents.some(result=>result?.status!=="RESOLVED"),transactionId:nrV2GroupTransactionId(group)};
}
function nrV2ItemMetrics(item){
    const ordered=toNumber(item?.orderedQty,0);
    const received=toNumber(item?.receivedQty,0);
    return {ordered,received,remaining:Math.max(0,toNumber(item?.remainingQty,ordered-received))};
}

function nrV2ItemSummary(item,esc){
    const metrics=nrV2ItemMetrics(item);
    return `<span><small>Item Name</small><strong>${esc(item.itemName)}</strong><small>Item Code <b>${esc(item.itemCode)}</b></small></span><span class="needsReviewResultQty"><small>Ordered <b>${metrics.ordered}</b></small><small>Received <b>${metrics.received}</b></small><small>Remaining <b>${metrics.remaining}</b></small></span>`;
}

function closeNeedsReviewPhotoViewer(){
    document.getElementById("needsReviewPhotoViewer")?.remove();
}

function openNeedsReviewPhotoViewer(url){
    closeNeedsReviewPhotoViewer();
    const viewer=document.createElement("div");
    viewer.id="needsReviewPhotoViewer";
    viewer.className="needsReviewPhotoViewer";
    viewer.setAttribute("role","dialog");
    viewer.setAttribute("aria-modal","true");
    viewer.setAttribute("aria-label","Temporary product photo");
    viewer.innerHTML=`<button class="needsReviewPhotoScrim" type="button" data-photo-close aria-label="Close photo"></button><section><img src="${url}" alt="Temporary product review photo"><button type="button" data-photo-close>Close photo</button></section>`;
    document.body.appendChild(viewer);
    viewer.querySelectorAll("[data-photo-close]").forEach(button=>button.addEventListener("click",closeNeedsReviewPhotoViewer));
}

function nrV2OperationId(){
    if(!globalThis.crypto?.randomUUID) throw new Error("This browser cannot create a secure operation ID");
    return globalThis.crypto.randomUUID();
}

/* One manual Global Master administration renderer.  It uses the same V2
   service as Receiving and Needs Review; it deliberately has no scanner
   listener or legacy learned-mapping fallback. */
function renderV2IdentifierAdministration(overlay,esc=value=>escapeHTML(toSafeString(value))){
    const searchInput=overlay.querySelector("[data-admin-search]");
    const searchButton=overlay.querySelector("[data-admin-search-button]");
    const workspace=overlay.querySelector("[data-admin-workspace]");
    const clear=overlay.querySelector("[data-admin-clear]");
    if(!searchInput||!searchButton||!workspace) return;
    if(searchButton.dataset.identifierAdminBound==="1") return;
    searchButton.dataset.identifierAdminBound="1";

    const isGlobalOwner=()=>typeof isSystemOwner==="function"&&isSystemOwner();
    const isCurrentPharmacyAdmin=()=>typeof isPharmacyAdmin==="function"&&isPharmacyAdmin();
    const isPharmacyMappingAdmin=()=>window.PharmFlowPermissions?.allowed("DATA",true)===true;
    const canWriteGlobal=()=>window.PharmFlowPermissions?.allowed("GLOBAL",true)===true;
    const auditReason=action=>`SETTINGS_${action}`;
    let selectedItem=null,searchSuggestTimer=null,searchSuggestToken=0;
    /* Settings has two explicit intents:
       - SCAN: hardware-originated input resolves an exact identifier and may
         open New Item automatically.
       - MANUAL: typed/pasted Search never auto-creates.
       Keep this detector local to Barcode Control so Receiving scanner state
       is not reused or mutated. */
    const adminScan={
        lastKeyAt:0,
        intervals:[],
        atomic:false,
        settleTimer:null
    };
    const resetAdminScan=()=>{
        adminScan.lastKeyAt=0;
        adminScan.intervals=[];
        adminScan.atomic=false;
        clearTimeout(adminScan.settleTimer);
    };
    const isFastAdminScan=()=>{
        if(adminScan.atomic) return true;
        if(adminScan.intervals.length<3) return false;
        const recent=adminScan.intervals.slice(-12);
        return recent.reduce((sum,value)=>sum+value,0)/recent.length<=45;
    };

    const parseSearch=value=>{
        const raw=toSafeString(value).trim();
        if(!raw) return {raw:"",query:"",isBarcode:false,isPlainGtin:false,isStrongGs1:false};
        const isPlainGtin=/^\d{8,14}$/.test(raw);
        const isStrongGs1=typeof looksLikeStrongBarcode==="function"&&looksLikeStrongBarcode(raw);
        if((isPlainGtin||isStrongGs1)&&typeof parseGS1Barcode==="function"){
            try{
                const parsed=parseGS1Barcode(raw);
                const gtin=toSafeString(parsed?.gtin).trim();
                /* The shared parser has a permissive FALLBACK mode for
                   recovering likely GTINs from scanner payloads. That mode
                   must not rewrite arbitrary long alphanumeric identifiers
                   (for example TESTPFPREFILL20261017) into a numeric tail.
                   Settings accepts only an authoritative GS1 parse, or a
                   plain numeric GTIN that was already recognized above. */
                const authoritativeParse=parsed?.format==="GS1"||(isPlainGtin&&parsed?.format==="LINEAR");
                if(gtin&&parsed?.parsed&&authoritativeParse) return {raw,query:gtin,isBarcode:true,isPlainGtin,isStrongGs1};
            }catch(_error){}
        }

        /* Settings must still recover the authoritative AI (01) GTIN when a
           scanner supplies a valid GS1 DataMatrix whose trailing application
           identifiers are malformed or unsupported by the strict parser.
           Only the fixed 14 digits immediately following AI 01 are accepted;
           the remaining payload is never stored as the product identifier. */
        /* Recover AI (01) from the scanner formats PharmFlow actually
           receives. cleanScannerInput() is the shared transport normalizer:
           it removes AIM prefixes (]C1 / ]d2 / ]Q3) and converts visible
           separator variants such as "~" to GS. Settings must use the same
           normalized boundary instead of parsing the raw UI string itself. */
        const gs1Payload=typeof cleanScannerInput==="function"
            ? cleanScannerInput(raw)
            : raw.replace(/^\](?:C1|d2|Q3)/i,"").replace(/\\?~+/g,"\x1D");
        const ai01Match=gs1Payload.match(/^01(\d{14})/);
        if(isStrongGs1&&ai01Match) return {raw,query:ai01Match[1],isBarcode:true,isPlainGtin,isStrongGs1};

        return {raw,query:raw,isBarcode:false,isPlainGtin,isStrongGs1};
    };
    const itemCodeOf=item=>toSafeString(item?.item_code||item?.itemCode).trim();
    const itemNameOf=item=>toSafeString(item?.item_name||item?.itemName||"Unnamed item").trim();
    const newItemAction=()=>canWriteGlobal()?'<section class="barcodeNewItemAction"><div><span class="barcodeSectionLabel">NEW ITEM</span><strong>Add New Item</strong><small>Add an item manually using Item Code, Item Name and Barcode.</small></div><button type="button" class="secondaryButton" data-add-new-item>+ Add New Item</button></section>':"";
    const bindNewItemAction=prefill=>workspace.querySelector("[data-add-new-item]")?.addEventListener("click",()=>renderNewItemForm(prefill));
    const renderDefault=()=>{selectedItem=null;workspace.innerHTML=`<div class="barcodeControlWelcome"><strong>Ready to search</strong><span>Scan a barcode or enter an item code or item name.</span></div>${newItemAction()}`;bindNewItemAction("");};
    const itemSummary=item=>{
        const normalizedGroup=window.PharmFlowClassificationFilters?.normalizeReceiving(item||{}).group||"";
        const group=normalizedGroup?window.PharmFlowClassificationFilters.displayGroup(normalizedGroup):"—";
        return `<section class="barcodeItemCard"><span class="barcodeSectionLabel">SELECTED ITEM</span><div class="barcodeItemIdentity"><div class="barcodeItemIdentityField"><span>Item Code</span><strong>${esc(itemCodeOf(item)||"—")}</strong></div><div class="barcodeItemIdentityField"><span>Item Name</span><b>${esc(itemNameOf(item))}</b></div><div class="barcodeItemIdentityField"><span>Group</span><strong>${esc(group)}</strong></div></div></section>`;
    };

    // Inline workspace: no launcher, modal state or competing search renderer.
    const closeControl=()=>{clearTimeout(searchSuggestTimer);searchInput.value="";};
    renderDefault();
    if(typeof AppEvents!=="undefined") AppEvents.on("auth:context-ready",()=>{searchInput.value="";renderDefault();});

    const loadBarcodeRows=async item=>{
        const itemCode=itemCodeOf(item);
        const [globalRows,pharmacyRows]=await Promise.all([
            IdentifierService.listItemIdentifiers(itemCode),
            IdentifierService.listPharmacyItemIdentifiers(itemCode)
        ]);
        const pharmacyKeys=new Set(pharmacyRows.map(row=>toSafeString(row.identifier_key||row.identifier_display).trim().toUpperCase()));
        return [
            ...pharmacyRows.map(row=>({...row,mappingScope:"PHARMACY",removable:isPharmacyMappingAdmin(),correctable:isPharmacyMappingAdmin(),resolutionPriority:"PHARMACY"})),
            ...globalRows.map(row=>{
                const shadowed=pharmacyKeys.has(toSafeString(row.identifier_key||row.identifier_display).trim().toUpperCase());
                return {...row,mappingScope:"GLOBAL",removable:canWriteGlobal(),correctable:canWriteGlobal(),resolutionPriority:shadowed?"FALLBACK":"GLOBAL"};
            })
        ];
    };
    const renderBarcodeList=rows=>{
        if(!rows.length)return '<section class="barcodeListCard"><div class="barcodeSectionHeading"><span class="barcodeSectionLabel">BARCODES</span><strong>No barcodes linked</strong></div><div class="barcodeControlEmpty compact"><span>This item currently has no barcode mappings.</span></div></section>';
        return `<section class="barcodeListCard"><div class="barcodeSectionHeading"><span class="barcodeSectionLabel">BARCODES</span><strong>${rows.length} linked</strong></div><div class="barcodeRows">${rows.map((row,index)=>`
            <div class="barcodeManagementRow">
                <strong>${esc(row.identifier_display)}</strong>
                <span class="barcodeRowMeta ${row.mappingScope==="PHARMACY"?"isLocal":"isGlobal"}">${row.mappingScope==="PHARMACY"?"THIS PHARMACY · RESOLVES FIRST":(row.resolutionPriority==="FALLBACK"?"DATABASE · LOWER PRIORITY":"DATABASE · USED FOR RESOLUTION")}</span>
                ${(row.correctable||row.removable)?`<span class="barcodeRowActions">${row.correctable?`<button type="button" class="barcodeCorrectButton" data-correct-barcode="${index}">Correct Mapping</button>`:""}${row.removable?`<button type="button" class="barcodeRemoveButton" data-remove-barcode="${index}">Remove Barcode</button>`:""}</span>`:""}
                <div class="barcodeCorrectionHost" data-correction-host="${index}"></div>
            </div>`).join("")}</div></section>`;
    };

    const showItem=async item=>{
        const itemCode=itemCodeOf(item);if(!itemCode)return;
        selectedItem=item;
        const rows=await loadBarcodeRows(item);
        const canAdd=isPharmacyMappingAdmin();
        workspace.innerHTML=`
            ${itemSummary(item)}
            ${renderBarcodeList(rows)}
            ${canAdd?`<section class="barcodeAddCard"><div class="barcodeActionHeading"><span class="barcodeSectionLabel">ADD BARCODE</span><strong>Link another barcode</strong></div><div class="barcodeAddRow"><input data-new-identifier autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Scan or enter barcode"><button type="button" class="primaryButton" data-add-barcode>+ Add Barcode</button></div></section>`:""}
            ${canWriteGlobal()?`<div class="barcodeDeleteItemZone"><div><span class="barcodeSectionLabel">DANGER ZONE</span><small>Delete only an unused Database item created by mistake.</small></div><button type="button" class="dangerButton" data-delete-item>Delete Item</button></div>`:""}
            ${!canWriteGlobal()&&isPharmacyMappingAdmin()?'<p class="barcodeScopeNotice">This pharmacy can add and remove its own barcode mappings. Database mappings remain read only.</p>':""}
        `;
        workspace.querySelector("[data-add-barcode]")?.addEventListener("click",async event=>{
            const button=event.currentTarget;
            const input=workspace.querySelector("[data-new-identifier]");
            const value=toSafeString(input?.value).trim();
            if(!value){showToast?.("Enter a barcode","warning");input?.focus();return;}

            const identifierKey=toSafeString(value).trim().toUpperCase();
            const existingRow=rows.find(row=>
                toSafeString(row?.identifier_key||row?.identifier_display).trim().toUpperCase()===identifierKey
            );
            if(existingRow){
                showToast?.("Barcode already linked to this item","warning");
                input?.focus();
                return;
            }

            button.disabled=true;
            try{
                /* Resolve before writing so Settings can distinguish an
                   idempotent same-item add from a real cross-item conflict.
                   The RPC remains the authoritative write guard. */
                const resolved=await IdentifierService.resolve(value);
                const resolvedCode=toSafeString(resolved?.itemCode||resolved?.item_code).trim();
                if(resolved?.found===true && resolvedCode){
                    if(resolvedCode===itemCode){
                        showToast?.("Barcode already linked to this item","warning");
                    }else{
                        showToast?.(`Barcode is already linked to Item Code ${resolvedCode}`,"error");
                    }
                    return;
                }

                if(canWriteGlobal())await IdentifierService.addIdentifier(nrV2OperationId(),value,itemCode,auditReason("ADD_BARCODE"));
                else await IdentifierService.addPharmacyIdentifier(nrV2OperationId(),value,item,auditReason("ADD_BARCODE"));
                await showItem(item);
                showToast?.("Barcode added","success");
            }catch(error){
                const message=toSafeString(error?.message||"Unable to add barcode");
                const conflict=message.match(/already mapped this identifier to Item Code\s+([^\s]+)/i);
                showToast?.(conflict?`Barcode is already linked to Item Code ${conflict[1]}`:message,"error");
            }finally{
                /* showItem() replaces this button after a successful add, so
                   isConnected protects the new renderer while every failure
                   path reliably restores the current control. */
                if(button.isConnected) button.disabled=false;
            }
        });
        workspace.querySelector("[data-new-identifier]")?.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();workspace.querySelector("[data-add-barcode]")?.click();}});
        workspace.querySelectorAll("[data-remove-barcode]").forEach(button=>button.addEventListener("click",async()=>{
            const row=rows[Number(button.dataset.removeBarcode)];if(!row||!row.removable)return;
            const ok=await pharmFlowConfirm({title:"Remove Barcode Mapping?",message:`Remove only the ${row.mappingScope==="PHARMACY"?"current-pharmacy":"Database"} mapping for ${toSafeString(row.identifier_display)}? Any mapping in the other scope and the item itself will remain.`,confirmText:"Remove Mapping",tone:"danger"});
            if(!ok)return;button.disabled=true;
            try{
                if(row.mappingScope==="PHARMACY")await IdentifierService.removePharmacyIdentifier(nrV2OperationId(),row.identifier_id,row.mapping_revision,auditReason("REMOVE_BARCODE"));
                else await IdentifierService.removeIdentifier(nrV2OperationId(),row.identifier_id,row.mapping_revision,auditReason("REMOVE_BARCODE"));
                await showItem(item);showToast?.("Barcode removed","success");
            }catch(error){button.disabled=false;showToast?.(error?.message||"Unable to remove barcode","error");}
        }));
        workspace.querySelectorAll("[data-correct-barcode]").forEach(button=>button.addEventListener("click",()=>{
            const row=rows[Number(button.dataset.correctBarcode)];if(!row||!row.correctable)return;
            const index=Number(button.dataset.correctBarcode);
            const host=workspace.querySelector(`[data-correction-host="${index}"]`);
            if(!host)return;
            host.innerHTML=`<div class="barcodeCorrectionForm"><label>Search target item<input type="search" data-correction-query autocomplete="off" placeholder="Item Code or item name"></label><div class="barcodeCorrectionActions"><button type="button" class="secondaryButton" data-find-correction-target>Find Item</button><button type="button" class="secondaryButton" data-cancel-correction>Cancel</button></div><div class="barcodeCorrectionResults" data-correction-results></div></div>`;
            const query=host.querySelector("[data-correction-query]");
            const results=host.querySelector("[data-correction-results]");
            host.querySelector("[data-cancel-correction]")?.addEventListener("click",()=>{host.innerHTML="";});
            const findTarget=async()=>{
                const value=toSafeString(query?.value).trim();if(!value){showToast?.("Enter a target Item Code or item name","warning");query?.focus();return;}
                const findButton=host.querySelector("[data-find-correction-target]");findButton.disabled=true;
                try{
                    const targets=await IdentifierService.searchItems(value,12);
                    results.innerHTML=targets.length?targets.map((target,targetIndex)=>`<button type="button" class="barcodeCorrectionTarget" data-correction-target="${targetIndex}"><strong>${esc(itemCodeOf(target))}</strong><span>${esc(itemNameOf(target))}</span></button>`).join(""):'<span class="barcodeCorrectionEmpty">No matching Database item found.</span>';
                    results.querySelectorAll("[data-correction-target]").forEach(targetButton=>targetButton.addEventListener("click",async()=>{
                        const target=targets[Number(targetButton.dataset.correctionTarget)];if(!target)return;
                        if(itemCodeOf(target)===itemCode){showToast?.("Choose a different target item","warning");return;}
                        const targetCode=itemCodeOf(target),targetName=itemNameOf(target);
                        const confirmed=await pharmFlowConfirm({title:"Confirm Barcode Correction",message:`Correct ${toSafeString(row.identifier_display)} in ${row.mappingScope} scope to ${targetCode} — ${targetName}? Only this mapping will change. Confirm the physical package identifier before continuing.`,confirmText:`Correct to ${targetCode}`,tone:"warning"});
                        if(!confirmed)return;
                        targetButton.disabled=true;
                        try{
                            if(row.mappingScope==="PHARMACY")await IdentifierService.correctPharmacyIdentifier(nrV2OperationId(),row.identifier_id,row.mapping_revision,target,auditReason("CORRECT_BARCODE"));
                            else await IdentifierService.correctIdentifier(nrV2OperationId(),row.identifier_id,row.mapping_revision,targetCode,auditReason("CORRECT_BARCODE"));
                            await showItem(item);showToast?.("Barcode mapping corrected","success");
                        }catch(error){targetButton.disabled=false;showToast?.(error?.message||"Unable to correct barcode mapping","error");}
                    }));
                }catch(error){showToast?.(error?.message||"Unable to search target items","error");}
                finally{if(findButton.isConnected)findButton.disabled=false;}
            };
            host.querySelector("[data-find-correction-target]")?.addEventListener("click",findTarget);
            query?.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();findTarget();}});
            query?.focus();
        }));
        workspace.querySelector("[data-delete-item]")?.addEventListener("click",async event=>{
            const button=event.currentTarget;
            if(!await pharmFlowConfirm({title:"Delete Item?",message:`Delete ${itemNameOf(item)} (${itemCode})? This is allowed only when the item has no operational or historical use.`,confirmText:"Delete Item",tone:"danger"}))return;
            button.disabled=true;
            try{await IdentifierService.deleteUnusedItem(nrV2OperationId(),itemCode,auditReason("DELETE_ITEM"));searchInput.value="";renderDefault();searchInput.focus();showToast?.("Item deleted","success");}
            catch(error){button.disabled=false;const message=String(error?.message||"");showToast?.(/operational\/history/i.test(message)?"This item has operational history and cannot be deleted.":message||"Unable to delete item","error");}
        });
    };

    const renderNewItemForm=(prefill={})=>{
        if(!canWriteGlobal()){workspace.innerHTML='<div class="barcodeControlEmpty"><strong>No results</strong><span>No matching item was found.</span></div>';return;}
        selectedItem=null;
        workspace.innerHTML=`<section class="barcodeNewItemCard">
            <div class="barcodeNewItemHeader"><div><span class="barcodeSectionLabel">NEW ITEM</span><strong>Add New Item</strong><small>Create a new Database item with its first barcode.</small></div></div>
            <div class="barcodeNewItemForm">
                <label class="barcodeNewItemCode">Item Code<input data-new-item-code autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Item Code" value="${esc(prefill.itemCode||"")}"></label>
                <label class="barcodeNewItemName">Item Name<input data-new-item-name autocomplete="off" placeholder="Item Name"></label>
                <label class="barcodeNewItemBarcode">Barcode<input data-new-item-barcode autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Scan or enter barcode" value="${esc(prefill.barcode||"")}"></label>
                <label class="barcodeNewItemGroup"><span>Group <b>*</b></span><select data-new-item-group required><option value="">Select Group</option><option value="Beauty">Beauty</option><option value="FMCG">FMCG</option><option value="HomeHealth">Home Health</option><option value="Medicine">Medicine</option><option value="Mom &amp; Baby">Mom &amp; Baby</option><option value="Supplement">Supplement</option></select></label>
                <div class="barcodeNewItemActions"><button type="button" class="secondaryButton" data-cancel-new-item>Cancel</button><button type="button" class="primaryButton" data-create-item>Add Item</button></div>
            </div>
        </section>`;
        workspace.querySelector("[data-cancel-new-item]")?.addEventListener("click",renderDefault);
        workspace.querySelector("[data-create-item]")?.addEventListener("click",async event=>{
            const button=event.currentTarget;
            const itemCode=toSafeString(workspace.querySelector("[data-new-item-code]")?.value).trim(),itemName=toSafeString(workspace.querySelector("[data-new-item-name]")?.value).trim(),identifierDisplay=toSafeString(workspace.querySelector("[data-new-item-barcode]")?.value).trim();
            if(!itemCode||!itemName||!identifierDisplay){showToast?.("Item Code, Item Name and Barcode are required","warning");return;}
            let existingGlobal;
            try{existingGlobal=await IdentifierService.findGlobalItemByCode(itemCode);}catch(error){showToast?.(error?.message||"Unable to check Database","error");return;}
            if(existingGlobal){
                searchInput.value=itemCode;
                try{await showItem(existingGlobal);}
                catch(error){closeControl();showToast?.("Item already exists in Database. No duplicate was created, but its details could not be loaded.","warning");}
                return;
            }
            const groupField=workspace.querySelector("[data-new-item-group]");
            const groupName=toSafeString(groupField.value).trim();
            if(!["Beauty","FMCG","HomeHealth","Medicine","Mom & Baby","Supplement"].includes(groupName)){showToast?.("Select one of the six approved Groups","warning");groupField.focus();return;}
            let existingIdentifier;
            try{existingIdentifier=await IdentifierService.resolve(identifierDisplay);}
            catch(error){showToast?.(error?.message||"Unable to check barcode mapping","error");return;}
            if(existingIdentifier?.found){
                const mappedCode=toSafeString(existingIdentifier.itemCode||existingIdentifier.item_code).trim();
                showToast?.(mappedCode?(`Barcode is already linked to Item Code ${mappedCode}. No duplicate was created.`):"Barcode is already mapped. No duplicate was created.","error");
                return;
            }
            button.disabled=true;
            try{await IdentifierService.createItem(nrV2OperationId(),{itemCode,itemName,groupName,identifierDisplay,reason:auditReason("ADD_ITEM")});}
            catch(error){button.disabled=false;showToast?.(error?.message||"Unable to add item","error");return;}
            try{await showItem({item_code:itemCode,item_name:itemName,group_name:groupName});}
            catch(refreshError){if(typeof Logger!=="undefined")Logger.warn("Global Master item created but detail refresh failed",refreshError);}
            closeControl();
            showToast?.("Item added to Database","success");
        });
    };
    const newItemPrefillForNoResult=(search,{barcodeConfirmed=false}={})=>{
        const confirmedBarcode=!!search?.isStrongGs1||(barcodeConfirmed&&!!search?.isBarcode);
        return confirmedBarcode?{barcode:search.query}:{itemCode:search?.raw||search?.query||""};
    };
    const renderNoResults=(search,options={})=>{
        selectedItem=null;
        workspace.innerHTML=`<div class="barcodeControlEmpty"><strong>Item Not Found</strong><span>No matching item was found.</span></div>${newItemAction()}`;
        bindNewItemAction(newItemPrefillForNoResult(search,options));
    };
    const renderItemResults=items=>{
        selectedItem=null;
        if(!items.length){renderNoResults(parseSearch(searchInput.value));return;}
        workspace.innerHTML=`<div class="barcodeResultsHeader"><strong>Select an item</strong><span>${items.length} results</span></div><div class="barcodeSearchResults">${items.map((item,index)=>`<button type="button" data-global-item="${index}"><span class="barcodeSuggestionIdentity"><strong class="barcodeSuggestionCode">${esc(item.item_code)}</strong><span class="barcodeSuggestionName">${esc(item.item_name||"Unnamed item")}</span></span></button>`).join("")}</div>`;
        workspace.querySelectorAll("[data-global-item]").forEach(button=>button.addEventListener("click",async()=>{const item=items[Number(button.dataset.globalItem)]||null;if(item)try{await showItem(item);}catch(error){showToast?.(error?.message||"Unable to load item","error");}}));
    };
    const runSearch=async({intent="MANUAL"}={})=>{
        const scanned=intent==="SCAN";
        const rawInput=toSafeString(searchInput.value).trim();
        const parsed=parseSearch(rawInput);
        /* For a real scan, every non-GS1 value is an exact identifier.
           GS1 remains special: parseSearch reduces it to authoritative AI01
           GTIN. Manual searches keep their existing text-search semantics. */
        const search=scanned
            ? {...parsed,query:parsed.isBarcode?parsed.query:rawInput,isBarcode:true}
            : parsed;
        if(!search.query){renderDefault();searchInput.focus();return;}
        searchButton.disabled=true;
        try{
            const resolved=await IdentifierService.resolve(search.query);
            if(resolved?.found){
                if(search.isBarcode)searchInput.value=search.query;
                /* The identifier resolver may return only identity fields, especially
                   for pharmacy-scoped mappings. Fetch the canonical Global Master
                   row so Settings displays its stored Group without changing data. */
                const masterItem=await IdentifierService.findGlobalItemByCode(resolved.itemCode);
                await showItem(masterItem||{item_code:resolved.itemCode,item_name:resolved.itemName});
                return;
            }

            /* Auto-create is a SCANNER behavior only. A manual search for the
               exact same text must remain a normal Find Item operation. */
            if(scanned&&search.isBarcode&&canWriteGlobal()){
                searchInput.value=search.query;
                renderNewItemForm({barcode:search.query});
                workspace.querySelector("[data-new-item-code]")?.focus();
                return;
            }

            const items=await IdentifierService.searchItems(search.query,12);
            if(!items.length){renderNoResults(search,{barcodeConfirmed:scanned});return;}
            renderItemResults(items);
        }catch(error){renderDefault();showToast?.(error?.message||"Unable to search items","error");}
        finally{searchButton.disabled=false;}
    };
    const renderSuggestions=items=>{
        if(!items.length)return;selectedItem=null;
        workspace.innerHTML=`<div class="barcodeSearchResults">${items.map((item,index)=>`<button type="button" data-global-item="${index}"><span class="barcodeSuggestionIdentity"><strong class="barcodeSuggestionCode">${esc(item.item_code)}</strong><span class="barcodeSuggestionName">${esc(item.item_name||"Unnamed item")}</span></span></button>`).join("")}</div>`;
        workspace.querySelectorAll("[data-global-item]").forEach(button=>button.addEventListener("click",async()=>{const item=items[Number(button.dataset.globalItem)]||null;if(!item)return;searchInput.value=item.item_code||"";try{await showItem(item);}catch(error){showToast?.(error?.message||"Unable to load item","error");}}));
    };
    const queueSuggestions=()=>{
        clearTimeout(searchSuggestTimer);const typed=toSafeString(searchInput.value).trim();
        if(!typed){renderDefault();return;}
        /* Never infer Scan intent from barcode shape. GS1/GTIN typed by hand
           is still a manual search. */
        const token=++searchSuggestToken;
        searchSuggestTimer=setTimeout(async()=>{try{const items=await IdentifierService.searchItems(typed,8);if(token===searchSuggestToken&&toSafeString(searchInput.value).trim()===typed)renderSuggestions(items);}catch(_error){}},220);
    };
    const runDetectedScan=()=>{
        clearTimeout(searchSuggestTimer);
        clearTimeout(adminScan.settleTimer);
        runSearch({intent:"SCAN"}).finally(resetAdminScan);
    };
    searchButton.addEventListener("click",()=>{resetAdminScan();runSearch({intent:"MANUAL"});});
    searchInput.addEventListener("beforeinput",event=>{
        /* DataWedge-style scanners can insert the complete payload in one
           insertText event with no usable per-character keydown stream. Paste
           is deliberately excluded: paste remains manual. */
        if(event.inputType==="insertText"&&toSafeString(event.data).length>1){
            adminScan.atomic=true;
        }
    });
    searchInput.addEventListener("input",event=>{
        queueSuggestions();
        clearTimeout(adminScan.settleTimer);
        if(adminScan.atomic){
            adminScan.settleTimer=setTimeout(runDetectedScan,35);
        }else if(isFastAdminScan()){
            /* Keyboard-wedge scanners may be configured without Enter. A
               short settle window gives GN 001 / T0011 the same scan path. */
            adminScan.settleTimer=setTimeout(runDetectedScan,80);
        }
    });
    searchInput.addEventListener("paste",()=>resetAdminScan());
    searchInput.addEventListener("keydown",event=>{
        const now=performance.now();
        if(event.key.length===1){
            if(adminScan.lastKeyAt>0) adminScan.intervals.push(now-adminScan.lastKeyAt);
            if(adminScan.intervals.length>25) adminScan.intervals.shift();
            adminScan.lastKeyAt=now;
            return;
        }
        if(event.key==="Enter"){
            event.preventDefault();
            clearTimeout(searchSuggestTimer);
            clearTimeout(adminScan.settleTimer);
            if(isFastAdminScan()) runDetectedScan();
            else {resetAdminScan();runSearch({intent:"MANUAL"});}
        }
    });
    clear?.addEventListener("click",()=>{resetAdminScan();searchInput.value="";renderDefault();searchInput.focus();});
}
setTimeout(()=>{
    const settingsMaster=document.getElementById("globalIdentifierMasterAdmin");
    if(settingsMaster) renderV2IdentifierAdministration(settingsMaster);
},600);

function refreshReceivingReviewPanelTotals(overlay,groups){
    const remaining=[...overlay.querySelectorAll('.needsReviewRow[data-i]')];
    const count=remaining.length;
    const units=remaining.reduce((sum,node)=>sum+Math.max(0,Number(groups[Number(node.dataset.i)]?.total_quantity||0)),0);
    const countNode=overlay.querySelector('.pfnReviewCount');
    if(countNode)countNode.textContent=String(count);
    const totals=overlay.querySelector('.pfnReviewTotals');
    if(totals)totals.innerHTML=`<span><b>${count}</b> Items</span><span><b>${units}</b> Units</span>`;
    return count;
}

async function openNeedsReviewPanel(workflow="RECEIVING",options={}){
    if(String(workflow).toUpperCase()==="EXPIRY") return openExpiryNeedsReviewPanel();
    const openingPharmacy=typeof AuthState!=="undefined"?AuthState?.context?.pharmacy_id:null;
    const handheld=typeof isLikelyZebraDevice==="function"&&isLikelyZebraDevice();
    closeNeedsReviewPhotoViewer();
    const previousPanel=document.getElementById("needsReviewOverlay");
    previousPanel?.disposeFocus?.();
    previousPanel?.remove();

    let rawRows=[];
    try{ rawRows=await loadNeedsReviewRows(workflow,null); if(!handheld) rawRows=filterNeedsReviewRowsToPcScope(rawRows); }
    catch(error){ showToast?.(error?.message||"Unable to load Needs Review","error"); return; }

    if(handheld && options.reviewId){
        if(openingPharmacy!==AuthState?.context?.pharmacy_id)return;
        rawRows=rawRows.filter(row=>String(row.review_id)===String(options.reviewId));
    }
    const groups=groupNeedsReviewRows(rawRows);
    const esc=value=>escapeHTML(toSafeString(value));
    const admin=typeof isPharmacyAdmin==="function"&&isPharmacyAdmin() && (!window.PharmFlowPermissions || window.PharmFlowPermissions.allowed("RECEIVING",true)&&window.PharmFlowPermissions.allowed("DATA",true));
    const overlay=document.createElement("div");
    overlay.id="needsReviewOverlay";
    overlay.className="needsReviewOverlay";
    overlay.setAttribute("role","dialog");
    overlay.setAttribute("aria-modal","true");
    overlay.setAttribute("aria-labelledby","needsReviewTitle");
    overlay.innerHTML=`
      <button class="needsReviewScrim" data-review-close aria-label="Close Needs Review"></button>
      <section class="needsReviewPanel">
        <header>
          <div><span class="needsReviewKicker">${handheld?"REVIEW QUEUE":"RECEIVING EXCEPTIONS"}</span><h2 id="needsReviewTitle">Needs Review <b class="pfnReviewCount">${groups.length}</b></h2><div class="pfnReviewTotals"><span><b>${groups.length}</b> Items</span><span><b>${groups.reduce((sum,group)=>sum+Math.max(0,Number(group.total_quantity||0)||0),0)}</b> Units</span></div>${handheld?"":`<p>Find the item once. PharmFlow will allocate the quantity to the correct active Orders automatically.</p>`}</div>
          <div class="needsReviewHeaderActions"><button type="button" data-review-back hidden>← Back</button>${handheld?"":`<button type="button" data-review-history>History</button>`}<button class="needsReviewClose" type="button" data-review-close aria-label="Close Needs Review">Close</button></div>
        </header>
        <div class="needsReviewList" data-review-list>
          ${groups.length?groups.map((group,index)=>`
            <section class="needsReviewRow" data-i="${index}">
              <button type="button" class="needsReviewRowSummary" data-review-detail="${index}" aria-expanded="false" aria-controls="needsReviewCase-${index}">
                <strong>${esc(group.gtin||"Identifier unavailable")}</strong>${handheld?"":`<span>${group.work_scope_order_numbers.length} Active Order${group.work_scope_order_numbers.length===1?"":"s"}</span>`}<b>Qty ${esc(group.total_quantity)}</b><span>Pending</span><i aria-hidden="true">›</i>
              </button>
              <div class="needsReviewCaseDetail" id="needsReviewCase-${index}" data-review-case-detail="${index}" hidden>
              <div class="needsReviewInfo">
                <span class="pfnReviewReason">${group.review_reason==="KNOWN_NOT_IN_ORDER"?"KNOWN ITEM · NOT IN ORDER":"ITEM NOT RECOGNISED"}</span>
                <div class="capturedIdentifier"><span class="pfnReviewLabel">CAPTURED IDENTIFIER</span><strong class="pfnReviewGTIN">${esc(group.gtin)}</strong><button type="button" data-copy-identifier="${index}">Copy</button></div>
                <div class="pfnReviewMeta">
                  <div class="important"><span>Quantity</span><b>${group.total_quantity}</b></div>
                  <div class="important"><span>Entries</span><b>${group.rows.length}</b></div>
                  <div><span>Source</span><b>${esc(group.source||"Unknown")}</b></div>
                  <div><span>Captured Scope</span><b>${esc(group.work_scope_order_numbers.length||1)} Order${group.work_scope_order_numbers.length===1?"":"s"}</b></div>
                </div>
                ${group.photos.length?`<div class="pfnReviewPhotoGrid">${group.photos.map((path,pidx)=>`<button type="button" data-photo-open="${index}:${pidx}"><img data-photo="${index}:${pidx}" alt="Temporary product photo" hidden><span>View temporary photo</span></button>`).join("")}</div>`:""}
              </div>
              ${handheld
                ? `<div class="needsReviewHandheldReadOnly"><strong>Pending pharmacist review</strong><span>Linking and item resolution are available on the computer only.</span><button class="needsReviewCancel" type="button" data-cancel-review="${index}">Delete Review</button></div>`
                : `<div class="needsReviewResolve">
                    <div class="pfnResolverTabs" data-review-modes="${index}"><button type="button" class="isActive" data-existing-mode>Find Existing Item</button><button type="button" data-order-mode ${window.PharmFlowPermissions.allowed('GLOBAL',true)?'':'disabled'}>Find in Order — Quick Add</button></div>
                    <div class="needsReviewSearchRow">
                      <label>Find Item<input type="search" data-search="${index}" placeholder="Search by Item Code or Item Name" autocomplete="off" spellcheck="false"></label>
                      <button class="needsReviewClear" type="button" data-clear-review="${index}">Clear</button>
                    </div>
                    <div class="needsReviewMatches" data-matches="${index}"></div>
                    <div class="needsReviewSelection" data-selection="${index}" hidden></div>
                    <button class="needsReviewCancel" type="button" data-cancel-review="${index}">Delete Review</button>
                  </div>`}
              </div>
            </section>`).join(""):`<div class="needsReviewEmpty">Nothing needs review.</div>`}
        </div>
      </section>`;
    document.body.appendChild(overlay);

    const focusLifecycle=new AbortController();
    let pendingSearchFocus=null;
    overlay.disposeFocus=()=>{pendingSearchFocus=null;focusLifecycle.abort();};
    const restoreSearchFocus=()=>{
        if(document.hidden||!pendingSearchFocus?.isConnected||overlay.dataset.busy==="1")return;
        pendingSearchFocus.focus({preventScroll:true});
        pendingSearchFocus=null;
    };
    window.addEventListener("focus",restoreSearchFocus,{signal:focusLifecycle.signal});
    document.addEventListener("visibilitychange",restoreSearchFocus,{signal:focusLifecycle.signal});

    const closePanel=()=>{
        if(overlay.dataset.busy==="1"||overlay.dataset.confirming==="1") return;
        closeNeedsReviewPhotoViewer();
        overlay.disposeFocus();
        overlay.remove();
        if(handheld) focusScannerInput?.();
    };
    overlay.querySelectorAll("[data-review-close]").forEach(button=>button.addEventListener("click",closePanel));
    const historyButton=overlay.querySelector("[data-review-history]");
    const backButton=overlay.querySelector("[data-review-back]");
    backButton?.addEventListener("click",()=>{ closePanel(); openNeedsReviewPanel(workflow); });
    historyButton?.addEventListener("click",async()=>{
        pendingSearchFocus=null;
        const list=overlay.querySelector("[data-review-list]");if(!list)return;
        try{
            const history=await nrV3ListHistory?.(workflow,null)||[];
            if(backButton) backButton.hidden=false;
            if(historyButton) historyButton.hidden=true;
            list.innerHTML=history.length?`<div class="phase263TableWrap"><table class="quickKpiTable phase263Table"><thead><tr><th>Status</th><th>Updated</th><th>Identifier</th><th>Order</th><th>Quantity</th><th>Photo</th></tr></thead><tbody>${history.slice().sort((a,b)=>String(b.updated_at||b.created_at||"").localeCompare(String(a.updated_at||a.created_at||""))).map(row=>`<tr><td><b>${esc(row.status||"PENDING")}</b></td><td>${esc(typeof formatDateTime==="function"?formatDateTime(row.updated_at||row.created_at):row.updated_at||row.created_at||"—")}</td><td>${esc(row.identifier_display||row.gtin||"—")}</td><td>${esc(row.order_number||"—")}</td><td>${esc(row.pending_quantity||1)}</td><td>${row.photo_path?"Photo reference":"—"}</td></tr>`).join("")}</tbody></table></div>`:'<div class="needsReviewEmpty">No Needs Review history.</div>';
        }catch(error){showToast?.(error?.message||"Unable to load Needs Review history","error");}
    });

    groups.forEach((group,index)=>{
        const section=overlay.querySelector(`[data-i="${index}"]`);
        const detail=section.querySelector("[data-review-case-detail]");
        const summary=section.querySelector("[data-review-detail]");
        summary.addEventListener("click",()=>{
            detail.hidden=!detail.hidden;
            summary.setAttribute("aria-expanded",String(!detail.hidden));
        });
        const search=overlay.querySelector(`[data-search="${index}"]`);
        const matches=overlay.querySelector(`[data-matches="${index}"]`);
        const selection=overlay.querySelector(`[data-selection="${index}"]`);
        const cancelReview=overlay.querySelector(`[data-cancel-review="${index}"]`);
        const clearReview=overlay.querySelector(`[data-clear-review="${index}"]`);
        let selectedItem=null,reviewMode='existing',quickMaster=null;
        const openedPharmacy=IdentifierService.pharmacyId(),openedEpoch=AuthState.identityEpoch;
        const quickScope=group.rows.map(row=>row.review_id).sort().join(',');
        const modes=section.querySelector('[data-review-modes]');
        const switchMode=mode=>{
            if(overlay.dataset.busy==='1'||IdentifierService.pendingAdminRequest('REVIEW',quickScope))return;
            reviewMode=mode;selectedItem=null;quickMaster=null;search.value='';matches.innerHTML='';searchGeneration++;
            modes.querySelector('[data-existing-mode]').classList.toggle('isActive',mode==='existing');
            modes.querySelector('[data-order-mode]').classList.toggle('isActive',mode==='order');
            search.placeholder=mode==='order'?'Search captured Order by Item Code or Item Name':'Search by Item Code or Item Name';
            drawSelection();search.focus();
        };
        modes?.querySelector('[data-existing-mode]').addEventListener('click',()=>switchMode('existing'));
        modes?.querySelector('[data-order-mode]').addEventListener('click',()=>switchMode('order'));
        overlay.querySelector(`[data-copy-identifier="${index}"]`)?.addEventListener("click",async event=>{
            try{
                if(!navigator.clipboard?.writeText)throw new Error("Clipboard unavailable");
                await navigator.clipboard.writeText(group.gtin);
                showToast?.("Identifier copied","success");
                pendingSearchFocus=search;
                search?.focus();
            }catch(_){showToast?.("Copy is unavailable; select the identifier and copy it manually.","warning");}
        });

        cancelReview?.addEventListener("click",async()=>{
            if(!await pharmFlowConfirm({title:"Delete Review?",message:`This will delete the selected review (${group.rows.length} ${group.rows.length===1?"entry":"entries"}) and schedule its associated photos for permanent deletion. Existing received quantities will not be changed.`,confirmText:"Delete Review",tone:"danger"})) return;
            /* Handheld cancellation is an operational wrong-scan cleanup.
               Do not invoke browser prompt(): Zebra kiosk/focus handling can
               suppress it and workers should not type free-form reasons.
               Desktop retains the existing audited reason requirement. */
            const reason=handheld
                ? "Wrong Scan — Handheld"
                : toSafeString(window.prompt("Reason required: Wrong Scan, Test Entry, Review No Longer Needed, or Other")||"").trim();
            if(!reason){showToast?.("A deletion reason is required","warning");return;}
            cancelReview.disabled=true; overlay.dataset.busy="1";
            try{
                // Delete only constituent records from this selected visible review.
                // The database transition atomically queues its photos for cleanup.
                for(const row of group.rows){
                    if(!await nrV2Delete(row.review_id)) throw new Error("Review changed; refresh Needs Review before retrying.");
                }
                section.remove(); await refreshNeedsReviewCounters();
                const count=refreshReceivingReviewPanelTotals(overlay,groups);
                if(count===0) overlay.querySelector("[data-review-list]").innerHTML='<div class="needsReviewEmpty">Nothing needs review.</div>';
                showToast?.(`Review deleted — photos queued for cleanup`,"success");
            }catch(error){cancelReview.disabled=false;showToast?.(error?.message||"Unable to delete review","error");}
            finally{overlay.dataset.busy="";}
        });

        group.photos.forEach((path,pidx)=>nrV2HydratePhoto(overlay.querySelector(`[data-photo="${index}:${pidx}"]`),path));
        group.photos.forEach((path,pidx)=>overlay.querySelector(`[data-photo-open="${index}:${pidx}"]`)?.addEventListener("click",async()=>{
            try{
                const url=await nrV2PhotoObjectUrl(path);
                if(!url) throw new Error("Photo is unavailable");
                openNeedsReviewPhotoViewer(url);
            }catch(error){ showToast?.(error?.message||"Unable to open review photo","error"); }
        }));

        let searchFrame=0,searchGeneration=0;
        const setResolveMode=active=>{
            section.classList.toggle("hasSelectedReviewItem",active);
            if(search) search.hidden=active;
            matches.hidden=active;
            if(clearReview) clearReview.hidden=active;
        };
        const drawSelection=()=>{
            if(!selectedItem){selection.hidden=true;selection.innerHTML="";setResolveMode(false);return;}
            let model;
            try{model=buildReceivingResolverSelectionModel(selectedItem,group.total_quantity,nrV2ResolutionScope(group,selectedItem));}
            catch(error){selection.hidden=false;selection.textContent=error.message;setResolveMode(false);return;}
            setResolveMode(true);selection.hidden=false;
            selection.innerHTML=renderReceivingResolverSelectedCard(model,esc,"data-change-review-item")+(reviewMode==='order'?`<label class="pfnCreateGroup"><span>Group${quickMaster?'':' *'}</span><select data-review-group aria-label="Group" ${quickMaster?'disabled':''}>${renderReceivingGroupOptions(quickMaster?.group_name)}</select></label><small>${quickMaster?'Existing approved Group is preserved.':'Select Group for the new Global Master item.'}</small>`:'')+`<button type="button" class="gtinPrimaryAction" data-resolve>${reviewMode==='order'?'Create, Link &amp; Resolve':'Resolve Review'}</button>`;
            selection.querySelector("[data-change-review-item]")?.addEventListener("click",()=>{selectedItem=null;drawSelection();if(search){search.value="";search.focus();}});
            selection.querySelector("[data-resolve]").addEventListener("click",async event=>{
                if(overlay.dataset.busy==='1')return;
                const button=event.currentTarget;button.disabled=true;overlay.dataset.busy="1";
                section.querySelectorAll('[data-change-review-item],[data-review-group],[data-existing-mode],[data-order-mode]').forEach(node=>node.disabled=true);
                try{
                    if(openedPharmacy!==IdentifierService.pharmacyId()||openedEpoch!==AuthState.identityEpoch)throw new Error('Account or pharmacy changed. Reopen Needs Review.');
                    let outcome;
                    if(reviewMode==='order'){
                        const groupName=selection.querySelector('[data-review-group]').value;
                        const pending=IdentifierService.pendingAdminRequest('REVIEW',quickScope);
                        if(!pending&&!quickMaster&&!groupName)throw new Error('Select Group for the new item.');
                        const requestRows=pending?.rows||buildSavedReviewQuickAddRows(group,selectedItem,groupName);
                        const reply=await IdentifierService.runAdminOperation('REVIEW',quickScope,requestRows);
                        mergeCloudReceivingLedger(reply.receipts);rebuildStateIndexes();recalculateStatistics();saveWorkspaceSnapshot();
                        AppEvents.emit('receiving:updated',{source:'saved-review-quick-add',synchronized:true});
                        outcome={pending:false};
                    }else outcome=await nrV2ResolveGroupToOrderItem(group,selectedItem);
                    if(outcome.pending){
                        button.textContent="Processing…";
                        const reviewIds=new Set(group.rows.map(row=>toSafeString(row?.review_id||"")).filter(Boolean));
                        let resolved=false;
                        for(let attempt=0;attempt<6;attempt++){
                            await new Promise(resolve=>setTimeout(resolve,500));
                            const pendingRows=await nrV2List(workflow,null);
                            if(!pendingRows.some(row=>reviewIds.has(toSafeString(row?.review_id||"")))){resolved=true;break;}
                        }
                        if(!resolved){button.textContent="Processing — Close & reopen to refresh";showToast?.("Receipt is still processing. Do not press Resolve Review again.","warning");return;}
                    }
                    section.remove();await refreshNeedsReviewCounters();
                    const count=refreshReceivingReviewPanelTotals(overlay,groups);
                    if(count===0) overlay.querySelector("[data-review-list]").innerHTML='<div class="needsReviewEmpty">Nothing needs review.</div>';
                    showToast?.(`Linked & received — ${group.total_quantity} units`,"success");
                }catch(error){
                    button.disabled=false;
                    const uncertain=reviewMode==='order'&&IdentifierService.pendingAdminRequest('REVIEW',quickScope);
                    if(uncertain)button.textContent='Confirm Create, Link & Resolve';
                    else section.querySelectorAll('[data-change-review-item],[data-review-group],[data-existing-mode],[data-order-mode]').forEach(node=>node.disabled=node.matches('[data-review-group]')&&!!quickMaster||node.matches('[data-order-mode]')&&!window.PharmFlowPermissions.allowed('GLOBAL',true));
                    showToast?.((uncertain?'Uncertain confirmation — retry the original selection. ':'')+(error?.message||"Unable to resolve review"),"error");
                }
                finally{overlay.dataset.busy="";}
            });
        };
        const drawMatches=async()=>{
            const generation=++searchGeneration;
            const q=toSafeString(search?.value||"").trim();
            if(selectedItem){selectedItem=null;drawSelection();}
            if(!q){matches.innerHTML="";return;}
            matches.textContent=reviewMode==='order'?'Searching captured Orders…':'Searching Global Master…';
            try{
                if(reviewMode==='order'){
                    const items=findReceivingQuickAddOrderMatches(q,nrV2AllocationScope(group));
                    matches.innerHTML=items.length?items.map((item,n)=>`<button type="button" data-order-match="${n}"><span><strong>${esc(item.itemName)}</strong><small>Item Code ${esc(item.itemCode)} · Order ${esc(item.sourceOrder)}</small></span><b>Select</b></button>`).join(''):'<div class="needsReviewNoMatches">No matching item in the original captured Orders.</div>';
                    matches.querySelectorAll('[data-order-match]').forEach(button=>button.addEventListener('click',async()=>{
                        const item=items[Number(button.dataset.orderMatch)],selectionGeneration=++searchGeneration;
                        try{
                            const master=await IdentifierService.findGlobalItemByCode(item.itemCode);
                            if(selectionGeneration!==searchGeneration||reviewMode!=='order'||!section.isConnected)return;
                            quickMaster=master;
                            const workspaceItem=getItemByCode(item.itemCode);
                            if(!workspaceItem)throw new Error('Order item unavailable. Refresh Orders.');
                            selectedItem={...workspaceItem,sourceOrder:item.sourceOrder,itemName:item.itemName};drawSelection();
                        }catch(error){matches.textContent=error.message;}
                    }));return;
                }
                const items=await searchReceivingMasterItems(q,nrV2AllocationScope(group));
                if(generation!==searchGeneration||search.value.trim()!==q||!section.isConnected)return;
                matches.innerHTML=items.length?items.map((item,itemIndex)=>`<button type="button" data-match="${itemIndex}" ${item.inActiveOrder?"":"disabled"}><span><strong>${esc(item.itemName)}</strong><small>Item Code ${esc(item.itemCode)} · Group ${esc(item.groupName||"—")}</small><small>${item.inActiveOrder?"In captured Active Orders":"Not in Active Order — this review cannot yet be resolved as an Extra Item"}</small></span></button>`).join(""):`<div class="needsReviewNoMatches">No matching Global Master item.</div>`;
                matches.querySelectorAll("[data-match]").forEach(button=>button.addEventListener("click",()=>{selectedItem=items[Number(button.dataset.match)]?.receivingItem||null;drawSelection();}));
            }catch(error){if(generation===searchGeneration)matches.textContent=error?.message||"Unable to search Global Master.";}
        };
        search?.addEventListener("input",()=>{searchGeneration++;matches.innerHTML="";if(searchFrame)clearTimeout(searchFrame);searchFrame=setTimeout(drawMatches,250);});
        clearReview?.addEventListener("click",()=>{searchGeneration++;if(searchFrame)clearTimeout(searchFrame);if(search)search.value="";selectedItem=null;matches.innerHTML="";drawSelection();search?.focus();});
        const pendingQuick=IdentifierService.pendingAdminRequest('REVIEW',quickScope);
        if(pendingQuick&&search){
            const captured=pendingQuick.rows[0],workspaceItem=getItemByCode(captured.itemCode);
            if(workspaceItem){
                reviewMode='order';quickMaster={group_name:captured.groupName};
                selectedItem={...workspaceItem,itemName:captured.itemName,sourceOrder:captured.sourceOrder};drawSelection();
                selection.querySelector('[data-resolve]').textContent='Confirm Create, Link & Resolve';
                selection.querySelector('[data-change-review-item]').disabled=true;
                modes.querySelectorAll('button').forEach(button=>button.disabled=true);
            }
        }

    });

    if(!handheld) overlay.querySelector("[data-review-detail=\"0\"]")?.focus();


    overlay.addEventListener("keydown",event=>{
        if(event.key!=="Escape"||overlay.dataset.busy==="1") return;
        if(document.getElementById("needsReviewPhotoViewer")){closeNeedsReviewPhotoViewer();event.stopPropagation();return;}
        closePanel();
    });
}

/* Expiry case list reuses Receiving's established overlay, row, photo viewer,
   and selection presentation. Its data and write contract stay Expiry-specific. */
function expiryGlobalMasterSummary(item,esc){
    const name=item?.itemName||item?.item_name||'Unnamed Global Master item';
    const code=item?.itemCode||item?.item_code||'—';
    const raw=item?.identifiers||item?.identifierValues||item?.identifier_values||[];
    const ids=(Array.isArray(raw)?raw.map(x=>typeof x==='string'?x:(x?.identifierDisplay||x?.identifier_display||x?.value||x?.gtin)):[])
        .concat([item?.identifierDisplay,item?.identifier_display,item?.gtin].filter(Boolean));
    const identifiers=[...new Set(ids.map(x=>toSafeString(x).trim()).filter(Boolean))];
    return `<span class="expiryGlobalMasterIdentity"><strong>${esc(name)}</strong><span>Item Code <b>${esc(code)}</b></span>${identifiers.length?`<span>Identifiers ${esc(identifiers.join(' · '))}</span>`:''}</span>`;
}

/* One resolution experience for saved cases and Desktop Resolve Now. */
function mountExpiryReviewResolver(section,row,index,{canCreate,overlay,onResolved}){
    const esc=value=>escapeHTML(toSafeString(value));
    const input=section.querySelector(`[data-master-search="${index}"]`);
    const matches=section.querySelector(`[data-master-matches="${index}"]`);
    const selection=section.querySelector(`[data-master-selection="${index}"]`);
    const identifier=toSafeString(row.identifier_display||row.gtin);
    const modes=document.createElement('div');modes.className='expiryResolutionModes';modes.hidden=!canCreate;
    modes.innerHTML=`<button type="button" class="secondaryButton is-active" data-existing-mode aria-pressed="true">Existing Item</button>${canCreate?'<button type="button" class="secondaryButton" data-create-mode aria-pressed="false">Create New Item</button>':''}`;
    input.closest('.expiryGlobalSearchRow').before(modes);
    const searchRow=input.closest('.expiryGlobalSearchRow');
    let timer=0,request=0,busy=false,mode='existing',uncertain=false;
    const setMode=next=>{
        if(busy||uncertain)return;
        mode=next;request++;clearTimeout(timer);matches.replaceChildren();selection.replaceChildren();selection.hidden=true;
        searchRow.hidden=next!=='existing';
        modes.querySelectorAll('button').forEach(b=>{const active=b.hasAttribute(next==='new'?'data-create-mode':'data-existing-mode');b.classList.toggle('is-active',active);b.setAttribute('aria-pressed',String(active));});
        if(next==='new')renderCreate();else{input.value='';input.focus();}
    };
    const submit=async(item,newItem,button)=>{
        if(busy||overlay.dataset.busy==='1')return;
        busy=true;overlay.dataset.busy='1';
        const controls=[...section.querySelectorAll('input,select,button')];
        const old=controls.map(control=>[control,control.disabled]);controls.forEach(control=>control.disabled=true);
        const label=button.textContent;button.textContent='Resolving…';
        const status=selection.querySelector('[data-resolution-status]');status.textContent='';
        try{
            await ExpiryReviewBackend.resolve(row.review_id,item,'Expiry Needs Review resolution',newItem);
            await onResolved();
        }catch(error){
            uncertain=!(error?.serverRejected===true&&Number(error.httpStatus)>=400&&Number(error.httpStatus)<500);
            status.textContent=uncertain?'Resolution not confirmed. Retry the same selection; the captured record is retained.':(error.message||'Unable to resolve. The captured record is retained.');
            status.classList.add('is-error');
            old.forEach(([control,disabled])=>control.disabled=uncertain?true:disabled);
            button.disabled=false;button.textContent=uncertain?'Retry Resolution':label;
        }finally{busy=false;overlay.dataset.busy='';}
    };
    const renderSelected=item=>{
        matches.replaceChildren();
        selection.hidden=false;
        selection.innerHTML=`<div>${expiryGlobalMasterSummary(item,esc)}</div><div class="expiryResolutionBarcode"><span>Scanned Barcode</span><strong>${esc(identifier)}</strong></div><p data-resolution-status role="status" aria-live="polite"></p><button type="button" class="primaryButton" data-confirm-resolution>Confirm Resolution</button>`;
        const button=selection.querySelector('[data-confirm-resolution]');
        button.onclick=()=>submit(item,null,button);
    };
    const renderCreate=()=>{
        selection.hidden=false;
        selection.innerHTML=`<form class="expiryResolutionForm"><label>Item Code<input name="item_code" autocomplete="off" required></label><label>Item Name<input name="item_name" autocomplete="off" required></label><label>Barcode / GTIN<input name="barcode" value="${esc(identifier)}" readonly></label><label>Group<select name="group_name" required><option value="">Select Group</option>${['Beauty','FMCG','HomeHealth','Medicine','Mom & Baby','Supplement'].map(g=>`<option value="${esc(g)}">${esc(g)}</option>`).join('')}</select></label><p data-resolution-status role="status" aria-live="polite"></p><button type="submit" class="primaryButton">Create &amp; Resolve</button></form>`;
        const form=selection.querySelector('form');
        form.onsubmit=event=>{
            event.preventDefault();if(!form.reportValidity())return;
            const code=form.querySelector('[name="item_code"]').value.trim(),name=form.querySelector('[name="item_name"]').value.trim(),group=form.querySelector('[name="group_name"]').value;
            if(!code||!name){selection.querySelector('[data-resolution-status]').textContent='Item Code and Item Name are required.';return;}
            return submit({itemCode:code},{item_name:name,group_name:group},form.querySelector('button'));
        };
        form.querySelector('[name="item_code"]').focus();
    };
    modes.querySelector('[data-existing-mode]').onclick=()=>setMode('existing');
    modes.querySelector('[data-create-mode]')?.addEventListener('click',()=>setMode('new'));
    input.addEventListener('input',()=>{
        if(busy||uncertain)return;clearTimeout(timer);const token=++request,query=input.value.trim();
        selection.hidden=true;selection.replaceChildren();matches.replaceChildren();if(!query)return;
        matches.textContent='Searching Global Master…';
        timer=setTimeout(async()=>{
            try{
                const items=await IdentifierService.searchItems(query,8);
                if(!section.isConnected||token!==request||mode!=='existing')return;
                matches.innerHTML=items.length?items.map((item,i)=>`<button type="button" data-global-match="${i}">${expiryGlobalMasterSummary(item,esc)}</button>`).join(''):'<div class="needsReviewNoMatches">No matching item in Global Master.</div>';
                matches.querySelectorAll('[data-global-match]').forEach(button=>button.onclick=()=>renderSelected(items[Number(button.dataset.globalMatch)]));
            }catch(error){if(token===request)matches.textContent=error.message||'Search unavailable. Try again.';}
        },220);
    });
}

async function openExpiryNeedsReviewPanel(options={}){
    closeNeedsReviewPhotoViewer();
    const previous=document.getElementById('needsReviewOverlay');
    if(previous){previous.querySelector('input,button')?.focus({preventScroll:true});return;}
    const overlay=document.createElement('div');overlay.id='needsReviewOverlay';overlay.className='needsReviewOverlay';
    overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Expiry Needs Review');overlay.setAttribute('aria-busy','true');
    overlay.innerHTML='<section class="needsReviewPanel expiryNeedsReviewPanel"><header><h2>Needs Review</h2><button type="button" class="needsReviewClose">Close</button></header><p class="needsReviewEmpty" role="status">Loading pending review…</p></section>';
    overlay.querySelector('button').onclick=()=>overlay.remove();document.body.appendChild(overlay);overlay.querySelector('button').focus({preventScroll:true});
    const esc=value=>escapeHTML(toSafeString(value));
    const canResolve=window.PharmFlowPermissions?.allowed("EXPIRY",true)===true && window.PharmFlowPermissions.allowed("DATA",true);
    const openingPharmacy=AuthState?.context?.pharmacy_id||getCurrentPharmacyId?.();
    let rows,canCreate=false;
    try{
      [rows,canCreate]=await Promise.all([ExpiryReviewBackend.list(),(async()=>{
        if(typeof expiryIsHandheld==='function'&&expiryIsHandheld())return false;
        try{return await authRpc('pharmflow_is_reference_master_admin_v1',{})===true;}catch(_){return false;}
      })()]);
    }catch(error){overlay.setAttribute('aria-busy','false');overlay.querySelector('[role="status"]').textContent=error?.message||'Unable to load Needs Review. Close and retry.';return;}
    if(!overlay.isConnected)return;
    if(openingPharmacy!==(AuthState?.context?.pharmacy_id||getCurrentPharmacyId?.())){overlay.remove();return;}
    overlay.setAttribute('aria-busy','false');
    overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','needsReviewTitle');
    overlay.innerHTML=`<button class="needsReviewScrim" data-review-close aria-label="Close Needs Review"></button><section class="needsReviewPanel expiryNeedsReviewPanel">
      <header><div><span class="needsReviewKicker">EXPIRY</span><h2 id="needsReviewTitle">Pending review <b class="pfnReviewCount">${rows.length}</b></h2></div>
      <div class="needsReviewHeaderActions"><button class="needsReviewClose" type="button" data-review-close aria-label="Close Needs Review">Close</button></div></header>
      <div class="needsReviewList" data-review-list>${rows.length?rows.map((row,index)=>`<section class="needsReviewRow" data-expiry-review-id="${esc(row.review_id)}"><div class="expiryReviewCaseHeading"><button class="needsReviewRowSummary" type="button" data-expiry-detail="${index}" aria-expanded="false"><strong>${esc(row.identifier_display||row.gtin||'Identifier unavailable')}</strong><i aria-hidden="true">›</i></button><button type="button" class="expiryCopyBarcode" data-copy-barcode="${index}">Copy Barcode</button></div><div class="needsReviewCaseDetail" data-expiry-case="${index}" hidden><div class="needsReviewInfo"><span>Batch <b>${esc(row.batch_no||'—')}</b></span>${row.sample_serial?`<span>Serial <b>${esc(row.sample_serial)}</b></span>`:''}<span>Expiry <b>${row.expiry_month?String(row.expiry_month).padStart(2,'0'):'—'}/${esc(row.expiry_year||'—')}</b></span><span>Quantity <b>${esc(row.quantity||row.pending_quantity||1)}</b></span></div>
<div class="pfnReviewPhotoGrid">${row.evidence_photo_path?`<div class="expiryReviewPhoto"><button type="button" data-expiry-photo-open="${index}" aria-label="Open evidence photo"><img data-expiry-photo="${index}" alt="Expiry Needs Review evidence" hidden><span data-expiry-photo-state="${index}">Open details to load evidence photo</span></button><button type="button" data-expiry-photo-retry="${index}" hidden>Retry photo</button></div>`:'<span>No evidence photo available</span>'}</div>
        ${row.status==='PENDING'&&canResolve?`<div class="needsReviewSearchRow expiryGlobalSearchRow"><label>Select Item<input type="search" autocomplete="off" data-master-search="${index}" placeholder="Search Global Master by Item Code or name"></label></div><div class="needsReviewMatches expiryGlobalMatches" data-master-matches="${index}"></div><div class="needsReviewSelection expiryGlobalSelection" data-master-selection="${index}" hidden></div>`:''}
        <div class="expiryReviewCaseActions"><button type="button" data-review-delete="${index}">Delete</button></div>
      </div></section>`).join(''):'<div class="needsReviewEmpty">Nothing needs review.</div>'}</div></section>`;
    document.body.appendChild(overlay);
    const setTabState=open=>{
        const reviewTab=document.getElementById('btnExpiryNeedsReview'),activity=document.getElementById('btnExpirySessionView'),inventory=document.getElementById('btnOpenExpiryInventory');
        if(reviewTab)reviewTab.setAttribute('aria-selected',String(open));
        if(activity)activity.setAttribute('aria-selected',String(!open&&ExpiryCaptureEngine.desktopView!=='INVENTORY'));
        if(inventory)inventory.setAttribute('aria-selected',String(!open&&ExpiryCaptureEngine.desktopView==='INVENTORY'));
    };
    setTabState(true);
    const close=()=>{if(overlay.dataset.busy==='1')return;overlay.disposeFocus?.();overlay.remove();setTabState(false);document.getElementById('btnExpiryNeedsReview')?.focus({preventScroll:true});};
    overlay.querySelectorAll('[data-review-close]').forEach(button=>button.addEventListener('click',close));
    overlay.addEventListener('keydown',event=>{
        if(event.key==='Escape'){event.preventDefault();close();return;}
        if(event.key!=='Tab')return;
        const controls=[...overlay.querySelectorAll('.expiryNeedsReviewPanel button,.expiryNeedsReviewPanel input,.expiryNeedsReviewPanel select')].filter(node=>!node.disabled&&node.getClientRects().length);
        const first=controls[0],last=controls[controls.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    });
    const completeCase=section=>{
        section.remove();expanded=null;
        const remaining=overlay.querySelectorAll('[data-expiry-review-id]').length;
        overlay.querySelector('.pfnReviewCount').textContent=String(remaining);
        if(!remaining)overlay.querySelector('[data-review-list]').innerHTML='<div class="needsReviewEmpty">Nothing needs review.</div>';
        (overlay.querySelector('[data-expiry-detail]')||overlay.querySelector('[data-review-close]'))?.focus({preventScroll:true});
    };
    let expanded=null;
    rows.forEach((row,index)=>{
        const section=overlay.querySelector(`[data-expiry-review-id="${CSS.escape(row.review_id)}"]`),detail=section?.querySelector(`[data-expiry-case="${index}"]`);
        let photoLoading=false,photoLoaded=false;
        const loadEvidencePhoto=async()=>{
            if(!row.evidence_photo_path||photoLoading||photoLoaded)return;
            photoLoading=true;
            const img=overlay.querySelector(`[data-expiry-photo="${index}"]`),state=overlay.querySelector(`[data-expiry-photo-state="${index}"]`);
            const retry=overlay.querySelector(`[data-expiry-photo-retry="${index}"]`);
            state.hidden=false;state.textContent='Loading evidence photo…';state.classList.remove('is-error');retry.hidden=true;img.hidden=true;
            try{
                const url=await nrV2PhotoObjectUrl(row.evidence_photo_path);
                if(!url)throw new Error('Private evidence photo could not be loaded');
                await nrV2WaitForEvidenceImage(img,url);
                img.hidden=false;state.hidden=true;photoLoaded=true;
            }
            catch(_){nrV2ReleasePhotoObjectUrl?.(row.evidence_photo_path);img.removeAttribute('src');state.textContent='Evidence photo unavailable. Retry or check pharmacy access.';state.classList.add('is-error');retry.hidden=false;}
            finally{photoLoading=false;}
        };
        section?.querySelector(`[data-expiry-detail="${index}"]`)?.addEventListener('click',event=>{const open=detail.hidden;if(expanded!==null&&expanded!==index){const prev=overlay.querySelector(`[data-expiry-case="${expanded}"]`);if(prev)prev.hidden=true;overlay.querySelector(`[data-expiry-detail="${expanded}"]`)?.setAttribute('aria-expanded','false');}detail.hidden=!open;event.currentTarget.setAttribute('aria-expanded',String(open));expanded=open?index:null;if(open)loadEvidencePhoto();});
        if(row.evidence_photo_path){
            overlay.querySelector(`[data-expiry-photo-open="${index}"]`)?.addEventListener('click',async()=>{const img=overlay.querySelector(`[data-expiry-photo="${index}"]`);if(img?.src&& !img.hidden)openNeedsReviewPhotoViewer(img.src);else showToast?.('Evidence photo is not available','error');});
            overlay.querySelector(`[data-expiry-photo-retry="${index}"]`)?.addEventListener('click',loadEvidencePhoto);
        }
        section?.querySelector(`[data-copy-barcode="${index}"]`)?.addEventListener('click',async()=>{
            try{await navigator.clipboard.writeText(toSafeString(row.raw_barcode||row.identifier_display||row.gtin));showToast?.('Barcode copied','success');}
            catch(_){showToast?.('Unable to copy barcode','error');}
        });
        section?.querySelector(`[data-review-delete="${index}"]`)?.addEventListener('click',async event=>{
            if(!window.confirm('Delete this pending Expiry review case?'))return;
            const button=event.currentTarget;button.disabled=true;
            try{await ExpiryReviewBackend.delete(row.review_id);nrV2ReleasePhotoObjectUrl?.(row.evidence_photo_path);showToast?.('Expiry review case deleted; evidence cleanup is queued','success');completeCase(section);}
            catch(error){button.disabled=false;showToast?.(error?.message||'Unable to delete Expiry review case','error');}
        });
        section?.querySelectorAll('[data-review-close]').forEach(button=>button.addEventListener('click',close));
        if(!canResolve)return;
        mountExpiryReviewResolver(section,row,index,{canCreate,overlay,onResolved:async()=>{
            nrV2ReleasePhotoObjectUrl?.(row.evidence_photo_path);
            showToast?.('Expiry case resolved','success');
            try{await refreshExpiryCurrentState();}catch(_){/* Resolution is committed; projections can refresh later. */}
            completeCase(section);
        }});
    });
    const target=options.reviewId?rows.findIndex(row=>row.review_id===options.reviewId):-1;
    if(target>=0){
        overlay.querySelector(`[data-expiry-detail="${target}"]`)?.click();
        overlay.querySelector(`[data-master-search="${target}"]`)?.focus({preventScroll:true});
    }
    else overlay.querySelector('[data-expiry-detail="0"]')?.focus();
}

window.refreshNeedsReviewCounters=refreshNeedsReviewCounters;

/* Cross-device Receiving Needs Review awareness. The selected-order badge
   needs scoped row projection, not a pharmacy-wide count. Its existing
   thirty-second watcher reads only while Receiving uses that badge. */
let needsReviewCloudWatchTimer=null;
let needsReviewCloudWatchBusy=false;
let needsReviewCloudLastReadAt=0;
async function refreshNeedsReviewCountFromCloud({force=false}={}){
    if(window.PharmFlowIdleSleep?.active) return;
    if(typeof isLikelyZebraDevice==="function" && isLikelyZebraDevice()) return;
    if(document.hidden || needsReviewCloudWatchBusy || typeof nrV2Count!=="function") return;
    const now=Date.now();
    /* B10 Clean20 — Needs Review awareness remains live, but idle PC tabs no
       longer hit Supabase every 6 seconds. Focus/visibility calls are also
       deduped so mobile browsers cannot double-fire the same count request. */
    if(!force && now-needsReviewCloudLastReadAt<25000) return;
    needsReviewCloudWatchBusy=true;
    needsReviewCloudLastReadAt=now;
    try{
        /* Cloud count is pharmacy-wide. PC display must remain selected-order scoped. */
        await refreshNeedsReviewCounters();
    }catch(error){
        Logger?.warn?.("Needs Review count sync failed",error);
    }finally{
        needsReviewCloudWatchBusy=false;
    }
}
function startNeedsReviewCloudWatch(){
    if(typeof isLikelyZebraDevice==="function" && isLikelyZebraDevice()) return;
    clearInterval(needsReviewCloudWatchTimer);
    refreshNeedsReviewCountFromCloud({force:true});
    needsReviewCloudWatchTimer=setInterval(refreshNeedsReviewCountFromCloud,30000);
}
window.startNeedsReviewCloudWatch=startNeedsReviewCloudWatch;
window.addEventListener("focus",()=>refreshNeedsReviewCountFromCloud());
document.addEventListener("visibilitychange",()=>{ if(!document.hidden) refreshNeedsReviewCountFromCloud(); });
setTimeout(startNeedsReviewCloudWatch,1200);
window.openNeedsReviewPanel=openNeedsReviewPanel;

function refreshOrderScopeControl(){
    const host=document.querySelector('.currentReceivingCard, .dashboardWorkspaceCard, .dashboardHeader') || document.querySelector('#dashboardPage');
    if(!host) return;
    let wrap=document.getElementById('orderScopeControl');
    const files=Array.isArray(AppState.workspace?.orderFiles)?AppState.workspace.orderFiles:[];
    const orders=Array.from(new Set(files.map(f=>normalizeOrderNumber(f.documentId||f.orderNumber||'')).filter(Boolean)));
    if(!orders.length){
        wrap?.remove();
        return;
    }
    if(!wrap){
        wrap=document.createElement('div'); wrap.id='orderScopeControl'; wrap.className='orderScopeControl';
        host.appendChild(wrap);
    }
    const current=getActiveOrderScope();
    if(current!=='ALL' && !orders.includes(current)) window.PharmFlowOrderScope='ALL';
    wrap.innerHTML=`<label>Order View</label><select id="orderScopeSelect"><option value="ALL">All Active Orders</option>${orders.map(o=>`<option value="${escapeHtml(o)}" ${getActiveOrderScope()===o?'selected':''}>${escapeHtml(o)}</option>`).join('')}</select>`;
    wrap.querySelector('select').onchange=e=>{ window.PharmFlowOrderScope=e.target.value||'ALL'; refreshDashboard(); refreshOpenKpiPanel(); };
}

AppEvents.on('workspace:saved',()=>setTimeout(refreshOrderScopeControl,0));
AppEvents.on('receiving:updated',()=>setTimeout(refreshOrderScopeControl,0));
window.addEventListener('auth:context-ready',()=>setTimeout(refreshOrderScopeControl,250));
setTimeout(refreshOrderScopeControl,800);
function setupPhase263ActionDelegation(){
    if(document.documentElement.dataset.phase263ActionsBound==="1") return;
    document.documentElement.dataset.phase263ActionsBound="1";
    document.addEventListener("click",event=>{
        /* Phase 2C.7.6: Dashboard Search Item and Receiving Search are one
           workflow. Capture binding prevents an older page-specific handler
           from opening a different/stale search implementation. */
        const unifiedSearch=event.target.closest?.("#btnReceivingSearch");
        if(unifiedSearch){
            event.preventDefault();
            event.stopImmediatePropagation?.();
            openItemSearchModal();
            return;
        }
        const received=event.target.closest?.("#btnReceivedItems");
        if(received){event.preventDefault();openDashboardKpiPanel("received");return;}
    },true);
}


/* =====================================================
   PHASE 2C.6.2 — DATA HEALTH + MULTI-ORDER CONTROL
===================================================== */
async function openCurrentMissingGTINPanel(){
    document.getElementById("currentMissingGTINOverlay")?.remove();
    const overlay=document.createElement("div");overlay.id="currentMissingGTINOverlay";overlay.className="quickKpiOverlay";
    overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");overlay.setAttribute("aria-label","Missing GTIN — Current Workspace");
    const esc=escapeHTML,pharmacyId=IdentifierService.pharmacyId(),epoch=AuthState.identityEpoch;
    overlay.innerHTML=`<div class="quickKpiPanel missingGTINPanel"><div class="quickKpiHeader"><h3>Missing GTIN — Current Workspace</h3><button type="button" class="quickKpiClose" data-close aria-label="Close">✕</button></div><div data-body class="quickKpiEmpty">Checking Global Database…</div><div class="missingGTINFooter"><span data-message role="status" aria-live="polite"></span><div class="missingGTINActions"><button type="button" class="gtinPrimaryAction" data-save-selected disabled>Save Selected (0)</button><button type="button" class="gtinPrimaryAction" data-save disabled>Save All</button></div></div></div>`;
    document.body.appendChild(overlay);window.PharmFlowModalStack?.open(overlay);
    let busy=false;
    const close=()=>{if(busy)return;window.PharmFlowModalStack?.close(overlay);overlay.remove();};
    overlay.querySelector('[data-close]').onclick=close;overlay.onclick=e=>{if(e.target===overlay)close();};
    const message=overlay.querySelector('[data-message]'),save=overlay.querySelector('[data-save]');
    const current=()=>pharmacyId===IdentifierService.pharmacyId()&&epoch===AuthState.identityEpoch;
    try{
        const projection=await IdentifierService.refreshWorkspaceIdentifiers();
        if(!overlay.isConnected||!current())return;
        const rows=projection.filter(row=>row.conflict||row.identifiers.length===0);
        const manageOrders=document.getElementById('pfnOrdersOverlay');
        if(manageOrders)manageOrders.dataset.identifiersStatus='ready';
        recalculateStatistics();refreshDashboard();refreshHealthSummary();
        const signature=IdentifierService.workspaceSignature();
        let pending=IdentifierService.pendingAdminRequest('BULK','workspace');
        const permitted=window.PharmFlowPermissions.allowed('GLOBAL',true)&&window.PharmFlowPermissions.allowed('RECEIVING',true);
        overlay.querySelector('[data-body]').innerHTML=rows.length?`<div class="missingGTINTableWrap"><table class="quickKpiTable"><thead><tr><th>Item Code</th><th>Item Name</th><th>Group</th><th>Barcode / GTIN</th><th>Ordered</th><th>Status</th></tr></thead><tbody>${rows.map((r,n)=>`<tr data-mapping="${n}"><td><label class="missingGTINCode"><input type="checkbox" data-selected aria-label="Select ${esc(r.itemCode)}" ${r.conflict||!permitted?'disabled':''}><span>${esc(r.itemCode)}</span></label></td><td class="missingGTINName"><b>${esc(r.itemName)}</b></td><td><label class="pfnCreateGroup"><span class="sr-only">Group for ${esc(r.itemCode)}</span><select data-group aria-label="Group for ${esc(r.itemCode)}" ${r.exists||r.conflict||!permitted?'disabled':''}>${renderReceivingGroupOptions(r.groupName)}</select></label></td><td><input data-barcode aria-label="Barcode for ${esc(r.itemCode)}" autocomplete="off" spellcheck="false" ${r.conflict||!permitted?'disabled':''}></td><td>${toNumber(r.orderedQty,0)}</td><td><span data-status class="missingGTINStatus">${r.conflict?'Conflict':'Pending'}</span></td></tr>`).join('')}</tbody></table></div>`:'<div class="quickKpiEmpty">No missing GTIN items in the current workspace.</div>';
        const nodes=[...overlay.querySelectorAll('[data-mapping]')];
        const saveSelected=overlay.querySelector('[data-save-selected]');
        const eligible=(node,n)=>node.dataset.saved!=='1'&&!rows[n].conflict&&!!node.querySelector('[data-barcode]').value.trim()&&(rows[n].exists||!!node.querySelector('[data-group]').value);
        const syncSelection=()=>{const count=nodes.filter((node,n)=>node.querySelector('[data-selected]').checked&&eligible(node,n)).length;saveSelected.textContent=`Save Selected (${count})`;saveSelected.disabled=!permitted||busy||!!pending||!count;};
        overlay.addEventListener('input',syncSelection);overlay.addEventListener('change',syncSelection);
        for(let n=0;n<rows.length;n++){
            const restored=pending?.rows.find(row=>normalizeItemCode(row.itemCode)===rows[n].itemCode);
            if(restored){nodes[n].querySelector('[data-barcode]').value=restored.identifierDisplay;nodes[n].querySelector('[data-group]').value=restored.groupName||rows[n].groupName||'';}
            nodes[n].querySelector('[data-barcode]').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();nodes[n+1]?.querySelector('[data-barcode]')?.focus();}});
            nodes[n].addEventListener('input',()=>{nodes[n].querySelector('[data-status]').textContent=nodes[n].querySelector('[data-barcode]').value.trim()?'Ready':'Pending';});
        }
        const lock=locked=>nodes.forEach((node,n)=>{node.querySelector('[data-selected]').disabled=locked||node.dataset.saved==='1'||!permitted||rows[n].conflict;node.querySelector('[data-barcode]').disabled=locked||node.dataset.saved==='1'||!permitted||rows[n].conflict;node.querySelector('[data-group]').disabled=locked||node.dataset.saved==='1'||!permitted||rows[n].exists||rows[n].conflict;});
        if(pending){lock(true);message.textContent='Uncertain confirmation — retry the original batch.';save.textContent='Confirm Save All';}
        else if(!permitted)message.textContent='Global Database modification permission required.';
        save.disabled=!permitted||(!rows.length&&!pending);
        const submit=async(selectedOnly=false)=>{
            if(busy)return;
            let submitted,writeConfirmed=false;
            try{
                if(!current()||IdentifierService.workspaceSignature()!==signature)throw new Error('Workspace or account changed. Close and reopen Missing GTIN.');
                submitted=pending?.rows||nodes.flatMap((node,n)=>{
                    if(node.dataset.saved==='1'||(selectedOnly&&(!node.querySelector('[data-selected]').checked||!eligible(node,n))))return [];
                    const identifierDisplay=node.querySelector('[data-barcode]').value.trim(),groupName=node.querySelector('[data-group]').value;
                    if(!identifierDisplay){if(!rows[n].exists&&groupName)throw new Error(`Barcode required for ${rows[n].itemCode}`);return [];}
                    if(rows[n].conflict)throw new Error(`Resolve Item Code conflict: ${rows[n].itemCode}`);
                    if(!rows[n].exists&&!groupName)throw new Error(`Select Group for ${rows[n].itemCode}`);
                    return [{itemCode:rows[n].itemCode,itemName:rows[n].itemName,groupName,identifierDisplay}];
                });
                if(!submitted.length)throw new Error('Enter at least one barcode.');
                const keys=submitted.map(r=>normalizeIdentifier(r.identifierDisplay));
                if(new Set(keys).size!==keys.length)throw new Error('Duplicate barcode in submission.');
                busy=true;save.disabled=true;saveSelected.disabled=true;lock(true);message.textContent='Saving…';
                await IdentifierService.runAdminOperation('BULK','workspace',submitted);
                writeConfirmed=true;
                nodes.forEach((node,n)=>{if(submitted.some(r=>r.itemCode===rows[n].itemCode)){node.dataset.saved='1';node.querySelector('[data-selected]').checked=false;node.querySelector('[data-status]').textContent='Saved';}});pending=null;
                await IdentifierService.refreshWorkspaceIdentifiers();
                // Full compatibility-cache paging must not delay a confirmed mapping save.
                Promise.resolve().then(()=>current()?ensureGlobalMasterGTINReady({silent:true}):undefined).catch(()=>{if(current()&&overlay.isConnected)message.textContent+=' Global cache refresh unavailable; reopen to verify.';});
                recalculateStatistics();refreshDashboard();refreshHealthSummary();
                message.textContent=`Saved ${submitted.length} mapping${submitted.length===1?'':'s'}.`;
                lock(false);save.disabled=nodes.every(node=>node.dataset.saved==='1');save.textContent=save.disabled?'Saved':'Save All';
            }catch(error){
                if(writeConfirmed){
                    message.textContent=`Saved ${submitted.length} mapping${submitted.length===1?'':'s'}. Identifier refresh unavailable — close and reopen to verify.`;
                    lock(false);save.disabled=nodes.every(node=>node.dataset.saved==='1');save.textContent=save.disabled?'Saved':'Save All';
                    return;
                }
                pending=IdentifierService.pendingAdminRequest('BULK','workspace');
                const uncertain=!!pending;
                message.textContent=(uncertain?'Uncertain confirmation — retry the original batch. ':'')+(error.message||'Save failed.');
                nodes.forEach((node,n)=>{if(submitted?.some(r=>r.itemCode===rows[n].itemCode))node.querySelector('[data-status]').textContent=uncertain?'Uncertain confirmation':/conflict|mapped|Duplicate/i.test(error.message)?'Conflict':'Failed';});
                lock(uncertain);save.textContent=uncertain?'Confirm Save All':'Save All';save.disabled=false;
            }finally{busy=false;syncSelection();}
        };
        save.addEventListener('click',()=>submit(false));
        saveSelected.addEventListener('click',()=>submit(true));
        syncSelection();
    }catch(error){message.textContent=error.message||'Unable to verify Global Database.';}
}

function buildManifestAfterActiveOrderClose(manifest, fileId, orderNumber){
    const orderFiles=manifest.orderFiles.filter(file=>file.id!==fileId);
    const remainingOrders=orderFiles
        .map(file=>normalizeOrderNumber(file.documentId||file.orderNumber||""))
        .filter(Boolean);
    const selection=remainingOrders.length===1
        ? remainingOrders[0]
        : (remainingOrders.length ? "ALL" : "");

    const orderData=manifest.orderData.map(item=>{
        const memberships=(Array.isArray(item.orderNumbers)?item.orderNumbers:[])
            .map(normalizeOrderNumber).filter(Boolean);
        if(!memberships.includes(orderNumber)) return item;
        const surviving=memberships.filter(number=>number!==orderNumber);
        return {
            ...item,
            orderNumbers:surviving,
            orderNumber:normalizeOrderNumber(item.orderNumber||"")===orderNumber
                ? surviving[0]||""
                : item.orderNumber
        };
    }).filter(item=>item.orderNumbers?.length>0 || item.manual===true);

    return {
        ...manifest,
        orderFiles,
        orderData,
        active:remainingOrders.length>0,
        selectedOrderNumbers:remainingOrders,
        selectedOrderNumber:selection,
        orderName:remainingOrders.join(" + "),
        handheldOrderNumbers:(manifest.handheldOrderNumbers||[])
            .map(normalizeOrderNumber)
            .filter(number=>remainingOrders.includes(number))
    };
}

async function requestRemoveActiveOrderFile(fileId){
    const file=(AppState.workspace?.orderFiles||[]).find(entry=>entry.id===fileId);
    const orderNumber=normalizeOrderNumber(file?.documentId||file?.orderNumber||"");
    if(!file || !orderNumber) return;
    const scope=activeOrderAuthorityScope();
    const pharmacyId=AuthState.context?.pharmacy_id;
    const revision=Number(PharmFlowCloudWorkspace.activeManifestRevision||0);

    showConfirmModal(
        "Close Order",
        `Close ${orderNumber}?\n\nThis removes the order from Active Receiving and Handheld assignment. Receiving history and historical data are preserved.`,
        async()=>{
            try{
                showLoading("Closing order...");
                if(!pharmacyId || scope!==activeOrderAuthorityScope()){
                    throw new Error("The pharmacy session changed. Open Manage Orders again.");
                }
                // Send pending receipts first so they stay in this order's
                // current cycle; any still pending are held after the close.
                if(typeof flushCloudWorkspaceQueue==="function") await flushCloudWorkspaceQueue().catch(()=>false);
                if(scope!==activeOrderAuthorityScope()) return;

                const result=await authRpc("get_pharmflow_active_order_manifest_v3",{
                    p_pharmacy_id:pharmacyId
                });
                if(scope!==activeOrderAuthorityScope()) return;
                const row=Array.isArray(result)?result[0]:result;
                const currentFile=row?.manifest?.orderFiles?.find(entry=>entry.id===fileId);
                if(Number(row?.revision||0)!==revision || !row?.updated_at ||
                   normalizeOrderNumber(currentFile?.documentId||currentFile?.orderNumber||"")!==orderNumber){
                    throw new Error("Active Orders changed. Review the current list before closing an order.");
                }

                const manifest=buildManifestAfterActiveOrderClose(row.manifest,fileId,orderNumber);
                const closed=await authRpc("close_pharmflow_active_order_v1",{
                    p_pharmacy_id:pharmacyId,
                    p_file_id:fileId,
                    p_order_number:orderNumber,
                    p_expected_generation:Number(row.workspace_generation||0),
                    p_expected_revision:revision,
                    p_expected_updated_at:row.updated_at,
                    p_manifest:manifest.orderFiles.length ? manifest : null
                });
                if(scope!==activeOrderAuthorityScope()) return;
                if(closed!==true) throw new Error("The server did not confirm the order closure.");

                await pullActiveOrderManifestAuthority({forceApply:true,clearIfMissing:true});
                if(scope!==activeOrderAuthorityScope()) return;
                const verified=await verifyActiveOrderManifestMatchesLocal();
                if(scope!==activeOrderAuthorityScope()) return;
                if(!verified || (AppState.workspace?.orderFiles||[])
                    .some(entry=>entry.id===fileId)){
                    throw new Error("Order closed on the server. Refresh to verify the current Active Orders.");
                }

                // Order Cycle Identity: the closed cycle's receipts leave this
                // browser's workspace copy (the server ledger keeps them).
                const released=typeof releaseClosedOrderLocalReceipts==="function"
                    ? releaseClosedOrderLocalReceipts(orderNumber) : null;

                const synced=await syncCloudWorkspaceAfterStructuralChange("Order closed");
                if(scope!==activeOrderAuthorityScope()) return;
                if(synced!==true){
                    throw new Error("Order closed on the server. Workspace synchronization is pending.");
                }
                if(typeof refreshReceivingOrderCyclesNow==="function") await refreshReceivingOrderCyclesNow();
                if(scope!==activeOrderAuthorityScope()) return;
                if(released?.held){
                    showToast(`${released.held} pending receipt(s) of ${orderNumber} are held for review on this device.`,"warning",10000);
                }

                await applyMasterGTINToCurrentOrder?.({silent:true});
                if(scope!==activeOrderAuthorityScope()) return;
                refreshEntireUI?.();
                window.refreshOpenManageOrders?.();
                showToast(`${orderNumber} closed. Receiving history preserved.`,"success",7000);
            }catch(error){
                if(scope!==activeOrderAuthorityScope()) return;
                Logger.error("Close active order failed",error);
                const stale=/STALE_ACTIVE_ORDER_CLOSE/.test(String(error?.message||error));
                if(stale || String(error?.message||"").startsWith("Active Orders changed")){
                    await pullActiveOrderManifestAuthority({forceApply:true,clearIfMissing:true});
                }
                if(scope!==activeOrderAuthorityScope()) return;
                showToast(stale
                    ? "Active Orders changed. Review the current list before closing an order."
                    : error?.message||"Unable to close order","error",10000);
            }finally{
                hideLoading();
            }
        }
    );
}

/* PharmFlow 2C.9 — handheld quantity semantics.
   Manual entry is ADDITIONAL quantity, not total quantity. */
function refreshHandheldQuantityGuidance(){
    const hint=document.getElementById("handheldQtyHint");
    if(!hint) return;
    const receivedEl=document.getElementById("lastReceived");
    const remainingEl=document.getElementById("lastRemaining");
    const deviceEl=document.getElementById("lastThisPcQty") || document.getElementById("lastThisDeviceQty");
    const d=deviceEl ? (deviceEl.textContent||"0").trim() : "0";
    const r=remainingEl ? (remainingEl.textContent||"0").trim() : "0";
    hint.textContent=`Scanned on this device: ${d} • Remaining to order: ${r}`;
}

if(typeof AppEvents!=="undefined"&&AppEvents?.on){
    AppEvents.on("route:changed",payload=>{
        // ensureNeedsReviewButtons owns the single counter refresh on entry.
        setTimeout(()=>ensureNeedsReviewButtons(),30);
    });
    AppEvents.on("receiving:updated",()=>setTimeout(refreshNeedsReviewCounters,30));
}


if(typeof AppEvents !== "undefined"){
    try{
        AppEvents.on?.("workspace:updated",()=>setTimeout(()=>ensurePcClearScreenButton?.(),20));
        AppEvents.on?.("receiving:updated",()=>setTimeout(()=>ensurePcClearScreenButton?.(),20));
        AppEvents.on?.("scan:processed",()=>setTimeout(()=>ensurePcClearScreenButton?.(),20));
    }catch(_){}
}
