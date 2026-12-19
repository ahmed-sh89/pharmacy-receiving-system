"use strict";
/* Order Cycle Identity in the browser (root cloud-workspace.js, js/state.js,
   js/receiving-release.js) against a simulated server that follows the live
   SQL contract: a manifest entry always opens a new cycle, receipts are
   stamped with the open cycle, V4 returns only current-cycle rows and the
   open-cycle map. Nothing here touches a real database.

   Production report (9 Dec 2026): scan 3 → X / Close Order → upload the same
   order again showed the 3 old units instead of zero. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const cloud = fs.readFileSync("cloud-workspace.js", "utf8");
const orders = fs.readFileSync("js/orders.js", "utf8");
const state = fs.readFileSync("js/state.js", "utf8");
const release = fs.readFileSync("js/receiving-release.js", "utf8");
const ui = fs.readFileSync("ui.js", "utf8");
const excel = fs.readFileSync("js/excel.js", "utf8");
const html = fs.readFileSync("index.html", "utf8");

function fn(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, signature);
    const brace = src.indexOf("{", src.indexOf(")", start));
    let depth = 0;
    for (let i = brace; i < src.length; i++) {
        if (src[i] === "{") depth++;
        else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
    }
    throw new Error(signature);
}
function block(src, startMarker, endMarker) {
    const a = src.indexOf(startMarker), b = src.indexOf(endMarker, a);
    assert.ok(a >= 0 && b > a, startMarker);
    return src.slice(a, b);
}
const norm = v => String(v ?? "").trim().toUpperCase().replace(/\s+/g, "");
const clone = v => JSON.parse(JSON.stringify(v));

class Server {
    constructor() { this.t = 1000; this.rev = 0; this.files = []; this.cycles = []; this.rows = []; this.fileSeq = 0; this.cycleSeq = 0; }
    tick() { return ++this.t; }
    open(order) { return this.cycles.find(c => c.order === order && c.end == null); }
    upload(order) {
        order = norm(order);
        const old = this.open(order); if (old) { old.end = this.tick(); old.reason = "SUPERSEDED_BY_UPLOAD"; }
        this.files.push({ id: `ORDFILE-${++this.fileSeq}`, documentId: order, orderNumber: order });
        this.cycles.push({ id: `cycle-${++this.cycleSeq}`, order, start: this.tick(), end: null });
        this.rev++;
    }
    exit(order, reason) {
        order = norm(order);
        this.files = this.files.filter(f => f.documentId !== order);
        const c = this.open(order); if (c) { c.end = this.tick(); c.reason = reason; }
        this.rev++;
    }
    append(p) {
        if (this.rows.some(r => r.transaction_id === p.p_transaction_id)) return { acknowledged: true };
        const order = norm(p.p_order_number), c = order ? this.open(order) : null;
        this.rows.push({ transaction_id: p.p_transaction_id, order_number: order, item_code: p.p_item_code, quantity: p.p_quantity,
            payload: p.p_payload, created: this.tick(), cycle: c ? c.id : null });
        return { acknowledged: true };
    }
    active() { return [...new Set(this.files.map(f => f.documentId))].sort(); }
    v4(p) {
        const active = this.active();
        const map = {};
        for (const o of active) { const c = this.open(o); if (c) map[o] = { cycle_id: c.id, started_at: new Date(c.start).toISOString() }; }
        const after = p.p_after_created_at;
        const rows = this.rows.filter(r => (!r.order_number || (map[r.order_number] && r.cycle === map[r.order_number].cycle_id)) &&
            (after == null || r.created > after)).sort((a, b) => a.created - b.created).slice(0, p.p_limit);
        const last = rows[rows.length - 1];
        const horizon = this.t + 0.5;
        return {
            rows: rows.map(r => ({ transaction_id: r.transaction_id, order_number: r.order_number, item_code: r.item_code, quantity: r.quantity,
                payload: r.payload, sync_created_at: new Date(r.created).toISOString(), order_cycle_id: r.cycle })),
            row_count: rows.length, has_more: rows.length === p.p_limit,
            next_cursor: last ? { created_at: last.created, transaction_id: last.transaction_id } : { created_at: after, transaction_id: p.p_after_transaction_id },
            safe_cursor: last ? { created_at: last.created, transaction_id: last.transaction_id } : { created_at: after ?? horizon, transaction_id: "" },
            pass_horizon: horizon, manifest_revision: this.rev, manifest_generation: 1, workspace_generation: 1,
            active_orders: active, order_cycles: map
        };
    }
}

function device(server, { storage = new Map(), history = [], v3 = false } = {}) {
    let online = true;
    const h = {
        PharmFlowCloudWorkspace: {
            applyingRemote: false, receivingSyncBusy: false, receivingSyncPromise: null, lastTransactionReadAt: 0,
            lastTransactionReadSucceeded: false, lastReceivingSnapshotComplete: false, receivingBootstrapComplete: false,
            receivingCursorCreatedAt: null, receivingCursorTransactionId: null, receivingCursorMode: null,
            receivingCursorKey: null, receivingDeltaV4Unavailable: v3, contextSwitching: false, pendingKey: "q",
            orderCycles: {}, orderCyclesPharmacyId: null, activeManifestRevision: 0, generation: 1
        },
        AppState: { workspace: { orderFiles: [], orderData: [], receivingHistory: [] }, indexes: { transactionIds: new Set() }, session: { deviceId: "D" } },
        APP_CONFIG: { transactionSources: { scanner: "SCAN" } },
        localStorage: { getItem: k => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)) },
        navigator: { get onLine() { return online; } },
        Date, Promise, JSON, Set, Map, Array, Object, Number, String, Math, Error,
        cloudWorkspacePharmacyId: () => "pharmacy-1", activeOrderAuthorityScope: () => "pharmacy-1/user",
        authRpc: async (name, params) => {
            await null;
            if (!online) throw new Error("offline");
            if (name === "list_pharmflow_workspace_transactions_delta_v4") { if (v3) { const e = new Error("PGRST202"); e.code = "PGRST202"; throw e; } return server.v4(params); }
            if (name === "list_pharmflow_cloud_transactions_delta_v3") return [];
            if (name === "append_pharmflow_receiving_action_v4") return server.append(params);
            throw new Error("unexpected rpc " + name);
        },
        getActiveReceivingOrderNumbers: () => h.AppState.workspace.orderFiles.map(f => f.documentId),
        getItemByCode: code => h.AppState.workspace.orderData.find(i => i.itemCode === code) || null,
        updateItemCalculatedFields() {}, rebuildStateIndexes() {
            h.AppState.indexes.transactionIds = new Set(h.AppState.workspace.receivingHistory.map(r => r.transactionId));
        },
        recalculateStatistics() {}, saveWorkspaceSnapshot() {}, AppEvents: { emit() {} }, refreshEntireUI() {},
        setCloudWorkspaceStatus(kind, text) { h.status = text; }, Logger: { warn() {}, info() {}, error() {} },
        nowISO: () => new Date().toISOString(), deepClone: clone, createTransactionId: () => "tx-" + Math.random().toString(16).slice(2),
        toSafeString: v => (v === null || v === undefined ? "" : String(v)), toNumber: (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d),
        normalizeItemCode: v => String(v ?? "").trim().toUpperCase(), normalizeGTIN: v => String(v ?? "").replace(/\D/g, ""),
        getReceivingHydrationState: () => "READY", document: { getElementById: () => null }
    };
    vm.createContext(h);
    vm.runInContext([
        fn(orders, "function normalizeOrderNumber("),
        fn(state, "function normalizeReceivingTransactionIdentifier("),
        fn(state, "function addReceivingTransaction("),
        fn(cloud, "function cloudQueueStorageKey("), fn(cloud, "function readCloudQueue("), fn(cloud, "function writeCloudQueue("),
        fn(cloud, "function queueCloudWorkspaceTransaction("), fn(cloud, "function queueNewReceivingTransaction("),
        fn(cloud, "function receivingQueuedTxCycleDecision("), fn(cloud, "function holdQueuedReceivingTransactions("),
        fn(cloud, "function removeCloudQueueTransactions("), fn(cloud, "async function uploadCloudReceivingTransaction("),
        fn(cloud, "async function flushCloudWorkspaceQueue("), fn(cloud, "function getActiveReceivingOrderSetForCloud("),
        fn(cloud, "function rebuildReceivingQuantitiesFromLedger("), fn(cloud, "function normalizeCloudReceivingTransaction("),
        fn(cloud, "function mergeCloudReceivingLedger("),
        block(cloud, "const RECEIVING_DELTA_V4_RPC", "async function pullCloudWorkspaceTransactions("),
        fn(cloud, "async function pullCloudWorkspaceTransactions("),
        "this.api={addReceivingTransaction,queueNewReceivingTransaction,flushCloudWorkspaceQueue,readCloudQueue,pull:pullCloudWorkspaceTransactions," +
        "rebuild:rebuildReceivingQuantitiesFromLedger,releaseClosedOrderLocalReceipts,refreshReceivingOrderCyclesNow,receivingScanCycleContext," +
        "receivingScanCycleConflict,receivingTxInCurrentOrderCycle};"
    ].join("\n"), h);
    const api = h.api;
    for (const tx of history) api.addReceivingTransaction(clone(tx));
    const d = {
        h, api, storage,
        setOnline(v) { online = v; },
        applyManifest() {                      // what pullActiveOrderManifest applies locally
            h.AppState.workspace.orderFiles = clone(server.files);
            h.AppState.workspace.orderData = [{ itemCode: "TRIPLEX", orderedQty: 10, receivedQty: 0 }, { itemCode: "OTHER", orderedQty: 10, receivedQty: 0 }];
            h.PharmFlowCloudWorkspace.activeManifestRevision = server.rev;
            api.rebuild();
        },
        async scan(order, item = "TRIPLEX") {  // createReceivingTransaction + "receiving:transaction" event
            const record = api.addReceivingTransaction({ transactionId: d.name + "-" + (++d.seq), orderId: norm(order), selectedOrderNumber: norm(order), itemCode: item, quantity: 1 });
            api.queueNewReceivingTransaction(clone(record));
            await api.flushCloudWorkspaceQueue();
            api.rebuild();
            return record;
        },
        seq: 0, name: "dev" + Math.random().toString(16).slice(2, 8),
        received(item = "TRIPLEX") { api.rebuild(); return h.AppState.workspace.orderData.find(i => i.itemCode === item)?.receivedQty ?? 0; },
        async sync() { const ok = await api.pull({ force: true, includeUnassigned: true }); api.rebuild(); return ok; },
        localRows(order) { return h.AppState.workspace.receivingHistory.filter(r => norm(r.selectedOrderNumber) === norm(order)); }
    };
    return d;
}

async function ready(server, order = "TO-603") {
    server.upload(order);
    const a = device(server);
    a.applyManifest();
    await a.sync();
    return a;
}

test("scan 3 → X / Close Order → re-upload: zero immediately and after sync; server rows kept", async () => {
    const s = new Server();
    const a = await ready(s);
    for (let i = 0; i < 3; i++) await a.scan("TO-603");
    await a.sync();
    assert.equal(a.received(), 3);
    assert.equal(s.rows.length, 3);

    s.exit("TO-603", "CLOSED");                       // close_pharmflow_active_order_v1
    a.applyManifest();
    const released = a.api.releaseClosedOrderLocalReceipts("TO-603");
    await a.api.refreshReceivingOrderCyclesNow();
    assert.deepEqual({ ...released }, { removed: 3, held: 0 });
    assert.equal(a.localRows("TO-603").length, 0, "confirmed receipts leave the browser copy");
    assert.equal(a.received(), 0);

    s.upload("TO-603");                               // same order file again
    a.applyManifest();
    assert.equal(a.received(), 0, "zero before any server read");
    await a.api.refreshReceivingOrderCyclesNow();
    assert.equal(a.received(), 0, "zero after the cycle refresh");
    await a.sync();
    assert.equal(a.received(), 0, "zero after a later sync");

    await a.scan("TO-603");
    assert.equal(a.received(), 1, "new scan counts at once");
    await a.sync();
    assert.equal(a.received(), 1, "and after the server echo");
    assert.equal(s.rows.length, 4, "historical rows are never deleted");
    assert.deepEqual(s.rows.map(r => r.cycle), ["cycle-1", "cycle-1", "cycle-1", "cycle-2"]);
});

test("the old browser state alone (no Close cleanup) never shows the earlier cycle: fail closed", async () => {
    const s = new Server();
    const a = await ready(s);
    for (let i = 0; i < 3; i++) await a.scan("TO-603");
    await a.sync();
    s.exit("TO-603", "CLOSED"); s.upload("TO-603");
    a.applyManifest();                                // new file id, cycle map still says cycle-1
    assert.equal(a.received(), 0, "stale cycle map is not trusted for a new order file");
    await a.sync();
    assert.equal(a.received(), 0);
});

test("two devices: the other PC shows zero after the re-upload, before and after its sync", async () => {
    const s = new Server();
    const a = await ready(s);
    const b = device(s); b.applyManifest(); await b.sync();
    for (let i = 0; i < 3; i++) await a.scan("TO-603");
    await b.sync();
    assert.equal(b.received(), 3);
    s.exit("TO-603", "CLOSED"); s.upload("TO-603");    // B never sees the order inactive
    b.applyManifest();
    assert.equal(b.received(), 0);
    await b.sync();
    assert.equal(b.received(), 0);
    await a.api.refreshReceivingOrderCyclesNow(); a.applyManifest(); await a.sync();
    await a.scan("TO-603"); await b.sync();
    assert.equal(b.received(), 1);
});

test("reload: restored browser receipts keep their cycle; offline reload of an unchanged order still shows its receipts", async () => {
    const s = new Server();
    const a = await ready(s);
    for (let i = 0; i < 2; i++) await a.scan("TO-603");
    await a.sync();
    const saved = clone(a.h.AppState.workspace.receivingHistory);
    assert.ok(saved.every(r => r.orderCycleId === "cycle-1" && r.syncCreatedAt), "cycle id and save time preserved");

    const offline = device(s, { storage: a.storage, history: saved });
    offline.setOnline(false);
    offline.applyManifest();
    assert.equal(offline.received(), 2, "verified cycle cached per pharmacy");

    s.exit("TO-603", "CLOSED"); s.upload("TO-603");
    const after = device(s, { storage: a.storage, history: saved });
    after.applyManifest();
    assert.equal(after.received(), 0, "re-uploaded order: zero right after reload");
    await after.sync();
    assert.equal(after.received(), 0);
    assert.equal(s.rows.length, 2);
});

test("offline queued scans keep their cycle: never sent into the new cycle, held for review, not discarded", async () => {
    const s = new Server();
    const a = await ready(s);
    await a.scan("TO-603");
    const b = device(s); b.applyManifest(); await b.sync();
    b.setOnline(false);
    await b.scan("TO-603"); await b.scan("TO-603");    // queued offline under cycle-1
    assert.equal(b.api.readCloudQueue().length, 2);
    assert.ok(b.api.readCloudQueue().every(r => r.scanCycleId === "cycle-1"));
    assert.equal(b.received(), 3, "own pending scans still count while offline");

    s.exit("TO-603", "CLOSED"); s.upload("TO-603");    // closed and uploaded again elsewhere
    b.setOnline(true);
    b.applyManifest();
    assert.equal(await b.api.flushCloudWorkspaceQueue(), false, "unverified new cycle: deferred, not sent");
    assert.equal(s.rows.length, 1);
    assert.equal(b.api.readCloudQueue().filter(r => r.cycleHold).length, 0, "not held before the cycle is known");
    await b.sync();
    await b.api.flushCloudWorkspaceQueue();
    assert.equal(s.rows.length, 1, "never sent into cycle-2");
    const queue = b.api.readCloudQueue();
    assert.equal(queue.length, 2, "kept in the device queue");
    assert.ok(queue.every(r => r.cycleHold === true && r.cycleHoldReason === "ORDER_CYCLE_CHANGED" && r.selectedOrderNumber === "TO-603"));
    assert.match(b.h.status, /held for review/);
    assert.equal(b.received(), 0);
    await b.scan("TO-603");
    assert.equal(s.rows.length, 2, "held rows do not block later scans");
    assert.equal(s.rows[1].cycle, "cycle-2");
    assert.equal(b.received(), 1);
});

test("Close Order with receipts still pending: kept with their order, held, not counted after re-upload", async () => {
    const s = new Server();
    const a = await ready(s);
    a.setOnline(false);
    await a.scan("TO-603");
    a.setOnline(true);
    s.exit("TO-603", "CLOSED");
    a.applyManifest();
    const released = a.api.releaseClosedOrderLocalReceipts("TO-603");
    assert.equal(released.held, 1);
    assert.equal(a.localRows("TO-603").length, 1, "pending receipt kept");
    s.upload("TO-603"); a.applyManifest(); await a.sync(); await a.api.flushCloudWorkspaceQueue();
    assert.equal(s.rows.length, 0, "never sent into the new cycle");
    assert.equal(a.api.readCloudQueue()[0].cycleHoldReason, "ORDER_CLOSED");
    assert.equal(a.received(), 0);
});

test("Receive Order of one order while another stays active: the other keeps its count; re-upload starts at zero", async () => {
    const s = new Server();
    s.upload("TO-A"); s.upload("TO-B");
    const a = device(s); a.applyManifest(); await a.sync();
    await a.scan("TO-A"); await a.scan("TO-A"); await a.scan("TO-B", "OTHER");
    await a.sync();
    assert.equal(a.received(), 2); assert.equal(a.received("OTHER"), 1);
    s.exit("TO-A", "FINALIZED");
    a.applyManifest(); await a.sync();
    assert.equal(a.received("OTHER"), 1);
    assert.equal(a.received(), 0);
    s.upload("TO-A"); a.applyManifest();
    assert.equal(a.received(), 0); assert.equal(a.received("OTHER"), 1);
    await a.sync();
    assert.equal(a.received(), 0); assert.equal(a.received("OTHER"), 1);
    assert.equal(s.rows.length, 3);
});

test("V3 fallback is unchanged: no cycle map, every receipt of an active order counts and is sent", async () => {
    const s = new Server();
    s.upload("TO-603");
    const a = device(s, { v3: true }); a.applyManifest();
    await a.sync();
    assert.equal(a.h.PharmFlowCloudWorkspace.receivingCursorMode, "v3");
    await a.scan("TO-603");
    a.h.AppState.workspace.receivingHistory.forEach(r => { r.cloudSynced = true; });
    assert.equal(a.received(), 1);
    assert.equal(a.api.receivingTxInCurrentOrderCycle({ selectedOrderNumber: "TO-603", cloudSynced: true }), true);
    assert.equal(s.rows.length, 1);
});

test("Handheld durable scan: accepted under one cycle, never received into another", async () => {
    const s = new Server();
    const a = await ready(s);
    const context = a.api.receivingScanCycleContext();
    assert.deepEqual({ ...context.orders }, { "TO-603": "cycle-1" });
    const plan = [{ orderNumber: "TO-603", quantity: 1 }];
    assert.equal(a.api.receivingScanCycleConflict(context, plan), null);
    s.exit("TO-603", "CLOSED"); s.upload("TO-603"); a.applyManifest();
    assert.equal(a.api.receivingScanCycleConflict(context, plan), "DEFER");
    await a.sync();
    assert.equal(a.api.receivingScanCycleConflict(context, plan), "HOLD");
    assert.equal(a.api.receivingScanCycleConflict(null, plan), null, "scans accepted before this release keep the old path");
    assert.match(release, /cycleContext:window\.receivingScanCycleContext\?\.\(\)/);
    assert.match(release, /row\.state="held"/);
    assert.match(release, /receivingScanCycleConflict/);
});

test("wiring: upload and Close refresh the cycle; Close releases only the browser copy; scripts re-versioned", () => {
    const close = block(ui, "async function requestRemoveActiveOrderFile(fileId){", "/* PharmFlow 2C.9");
    assert.match(close, /releaseClosedOrderLocalReceipts\(orderNumber\)/);
    assert.match(close, /refreshReceivingOrderCyclesNow\(\)/);
    assert.match(close, /flushCloudWorkspaceQueue\(\)/);
    assert.doesNotMatch(close, /delete_pharmflow|discard_pharmflow/);
    assert.match(excel, /await refreshReceivingOrderCyclesNow\(\);\s*assertOrderImportScope\(importScope\);\s*\}\s*publishConfirmedOrderUpload\(\);/);
    assert.match(cloud, /AppEvents\.on\("receiving:transaction",queueNewReceivingTransaction\)/);
    for (const file of ["js/state.js", "ui.js", "js/excel.js", "cloud-workspace.js", "js/receiving-release.js"]) {
        const tag = file === "ui.js" ? "EXPIRY_QUICK_20261219" : "ORDER_CYCLE_CLIENT_20261209"; // ui.js re-versioned by the Expiry quick add
        assert.equal((html.match(new RegExp(file.replace(/[.\/]/g, "\\$&") + "\\?v=" + tag, "g")) || []).length, 2, file);
    }
});
