"use strict";
/* Delta V4 client reader (root cloud-workspace.js) against a simulated server
   that follows the SQL contract, including transactions that are still open
   (late commits). Nothing here touches a real database. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const cloud = fs.readFileSync("cloud-workspace.js", "utf8");
const orders = fs.readFileSync("js/orders.js", "utf8");

function block(src, startMarker, endMarker) {
    const a = src.indexOf(startMarker), b = src.indexOf(endMarker, a);
    assert.ok(a >= 0 && b > a, startMarker);
    return src.slice(a, b);
}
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

const norm = v => String(v ?? "").trim().toUpperCase().replace(/\s+/g, "");

/* Server model of list_pharmflow_workspace_transactions_delta_v4. */
class Server {
    constructor() { this.rows = []; this.now = 1_000_000; this.active = []; this.generation = 1; this.calls = []; this.v3Calls = 0; this.failWith = null; this.onCall = null; }
    begin(id, order, item = "I1", qty = 1) {             // open transaction: invisible until commit
        const row = { transaction_id: id, order_number: order, item_code: item, quantity: qty, created: ++this.now, committed: false };
        this.rows.push(row); return row;
    }
    add(id, order, item = "I1", qty = 1) { const r = this.begin(id, order, item, qty); r.committed = true; return r; }
    inScope(r) { const o = norm(r.order_number); return !o || this.active.map(norm).includes(o); }
    visible() { return this.rows.filter(r => r.committed).sort((a, b) => a.created - b.created || (a.transaction_id < b.transaction_id ? -1 : 1)); }
    out(r) { return { transaction_id: r.transaction_id, order_number: r.order_number, item_code: r.item_code, quantity: r.quantity, payload: {}, sync_created_at: r.created }; }
    v4(p) {
        this.calls.push({ ...p });
        if (this.onCall) this.onCall(this.calls.length, p);
        if (this.failWith) throw this.failWith;
        const open = this.rows.filter(r => !r.committed).map(r => r.created);
        let horizon = Math.min(this.now + 0.5, ...open);
        if (p.p_pass_horizon != null) horizon = Math.min(horizon, p.p_pass_horizon);
        const after = p.p_after_created_at;
        const rows = this.visible().filter(r => this.inScope(r) && (after == null || r.created > after ||
            (r.created === after && r.transaction_id > (p.p_after_transaction_id || "")))).slice(0, p.p_limit);
        const last = rows[rows.length - 1];
        let safe;
        if (last && last.created < horizon) safe = { created_at: last.created, transaction_id: last.transaction_id };
        else if (!last && after != null && after < horizon) safe = { created_at: after, transaction_id: p.p_after_transaction_id };
        else safe = { created_at: horizon, transaction_id: "" };
        return {
            rows: rows.map(r => this.out(r)), row_count: rows.length, has_more: rows.length === p.p_limit,
            next_cursor: last ? { created_at: last.created, transaction_id: last.transaction_id } : { created_at: after, transaction_id: p.p_after_transaction_id },
            safe_cursor: safe, pass_horizon: horizon, manifest_revision: this.generation, manifest_generation: this.generation,
            workspace_generation: this.generation, active_orders: [...new Set(this.active.map(norm))].sort()
        };
    }
    v3(p) {
        this.v3Calls++; this.v3Params = { ...p };
        const after = p.p_after_created_at;
        return this.visible().filter(r => after == null || r.created > after ||
            (r.created === after && r.transaction_id > (p.p_after_transaction_id || ""))).slice(0, p.p_limit).map(r => this.out(r));
    }
}

function device(server, localOrders = () => server.active) {
    const ledger = new Map();
    let rebuilds = 0, merges = 0, scope = "p/u";
    const h = {
        PharmFlowCloudWorkspace: {
            applyingRemote: false, receivingSyncBusy: false, receivingSyncPromise: null, lastTransactionReadAt: 0,
            lastTransactionReadSucceeded: false, lastReceivingSnapshotComplete: false, receivingBootstrapComplete: false,
            receivingCursorCreatedAt: null, receivingCursorTransactionId: null, receivingCursorMode: null,
            receivingCursorKey: null, receivingDeltaV4Unavailable: false, contextSwitching: false
        },
        AppState: { workspace: { orderData: [{ itemCode: "I1" }], receivingHistory: [] } },
        cloudWorkspacePharmacyId: () => "p", activeOrderAuthorityScope: () => scope,
        navigator: { onLine: true }, Date, Promise, JSON, Set, Map, Array, Object, Number, String, Math,
        authRpc: async (name, params) => {
            await null;
            if (name === "list_pharmflow_workspace_transactions_delta_v4") return server.v4(params);
            if (name === "list_pharmflow_cloud_transactions_delta_v3") return server.v3(params);
            throw new Error("unexpected rpc " + name);
        },
        getActiveReceivingOrderSetForCloud: () => new Set(localOrders().map(norm).filter(Boolean)),
        mergeCloudReceivingLedger(rows, options = {}) {
            merges++; let changed = false;
            for (const r of rows) if (!ledger.has(r.transaction_id)) { ledger.set(r.transaction_id, r); changed = true; }
            if (options.deferRebuild !== true) rebuilds++;
            return changed;
        },
        rebuildReceivingQuantitiesFromLedger() { rebuilds++; },
        rebuildStateIndexes() {}, recalculateStatistics() {}, saveWorkspaceSnapshot() {}, AppEvents: { emit() {} },
        refreshEntireUI() {}, refreshAllUI() {}, setCloudWorkspaceStatus() {}, Logger: { warn() {} }, nowISO: () => "now",
        toSafeString: v => (v === null || v === undefined ? "" : String(v)),
        getReceivingHydrationState: () => "READY", document: { getElementById: () => null }
    };
    vm.createContext(h);
    vm.runInContext(fn(orders, "function normalizeOrderNumber("), h);
    vm.runInContext(block(cloud, "const RECEIVING_DELTA_V4_RPC", "async function pullCloudWorkspaceTransactions(") +
        fn(cloud, "async function pullCloudWorkspaceTransactions(") +
        ";this.pullReceivingLedgerDeltaV4=pullReceivingLedgerDeltaV4;this.pull=pullCloudWorkspaceTransactions;" +
        "this.matches=receivingDeltaV4MatchesLocalOrders;", h);
    return {
        h, ledger, pull: () => h.pull({ force: true, includeUnassigned: true }),
        get rebuilds() { return rebuilds; }, get merges() { return merges; }, setScope(v) { scope = v; }
    };
}

test("cold start: 2,500 scoped rows in three 1,000-row pages, one horizon, one quantity rebuild", async () => {
    const s = new Server(); s.active = ["TO-1"];
    for (let i = 0; i < 2500; i++) s.add(`r${i}`, i % 5 ? "TO-1" : "");
    for (let i = 0; i < 4000; i++) s.add(`closed${i}`, "TO-OLD");
    const d = device(s);
    assert.equal(await d.pull(), true);
    assert.equal(s.calls.length, 3);
    assert.deepEqual(s.calls.map(c => c.p_limit), [1000, 1000, 1000]);
    assert.equal(s.calls[0].p_pass_horizon, null);
    assert.ok(s.calls.slice(1).every(c => c.p_pass_horizon === s.calls[0].p_pass_horizon || c.p_pass_horizon != null));
    assert.equal(d.ledger.size, 2500, "closed-order rows are never downloaded");
    assert.equal(d.rebuilds, 1, "quantities are rebuilt once per pass, not per page");
    assert.equal(s.v3Calls, 0);
    const c = d.h.PharmFlowCloudWorkspace;
    assert.equal(c.lastReceivingSnapshotComplete, true);
    assert.equal(c.receivingCursorMode, "v4");
    assert.ok(c.receivingCursorKey);
});

test("delta poll resumes from safe_cursor and downloads only new rows", async () => {
    const s = new Server(); s.active = ["TO-1"];
    for (let i = 0; i < 30; i++) s.add(`r${i}`, "TO-1");
    const d = device(s);
    await d.pull();
    s.calls = [];
    s.add("new1", "TO-1"); s.add("new2", "");
    assert.equal(await d.pull(), true);
    assert.equal(s.calls.length, 1);
    assert.ok(s.calls[0].p_after_created_at != null);
    assert.equal(d.ledger.size, 32);
});

for (const minutes of [3, 10]) {
    test(`a save that commits ${minutes} minutes late, behind more than one page of newer rows, is not lost`, async () => {
        const s = new Server(); s.active = ["TO-1"];
        s.add("early", "TO-1");
        const slow = s.begin("slow-save", "TO-1", "I1", 7);           // open transaction
        for (let i = 0; i < 1500; i++) s.add(`fast${i}`, i % 2 ? "TO-1" : "");
        const d = device(s);
        assert.equal(await d.pull(), true);
        assert.equal(d.ledger.has("slow-save"), false);
        // Polls during the delay keep the resume point at the open save.
        for (let poll = 0; poll < minutes * 4; poll++) { s.add(`during${poll}`, "TO-1"); assert.equal(await d.pull(), true); }
        assert.ok(d.h.PharmFlowCloudWorkspace.receivingCursorCreatedAt <= slow.created);
        slow.committed = true;                                            // commits late with its old created_at
        s.add("after-commit", "TO-1");
        assert.equal(await d.pull(), true);
        assert.equal(d.ledger.has("slow-save"), true, "late commit delivered");
        const expected = s.visible().filter(r => s.inScope(r)).length;
        assert.equal(d.ledger.size, expected, "no row lost and none duplicated");
        assert.ok(d.h.PharmFlowCloudWorkspace.receivingCursorCreatedAt >= slow.created, "cursor moves on after the commit");
    });
}

test("an order activated between polls restarts the pass so its earlier rows are received", async () => {
    const s = new Server(); s.active = ["TO-1"];
    s.add("a1", "TO-1"); s.add("b-early", "TO-2"); s.add("u1", "");
    const d = device(s);
    await d.pull();
    assert.equal(d.ledger.has("b-early"), false);
    s.active = ["TO-1", " to-2 "];
    s.calls = [];
    assert.equal(await d.pull(), true);
    assert.equal(d.ledger.has("b-early"), true);
    assert.equal(s.calls[1].p_after_created_at, null, "second call restarts from the beginning");
});

test("a scope change in the middle of a pass restarts it; a scope that never settles is not marked ready", async () => {
    const s = new Server(); s.active = ["TO-1"];
    for (let i = 0; i < 2100; i++) s.add(`r${i}`, "TO-1");
    s.add("t2", "TO-2");
    s.onCall = n => { if (n === 2) s.active = ["TO-1", "TO-2"]; };
    const d = device(s);
    assert.equal(await d.pull(), true);
    assert.equal(d.ledger.has("t2"), true);
    assert.equal(s.calls.filter(c => c.p_after_created_at == null).length, 2);

    const s2 = new Server(); s2.active = ["A"];
    for (let i = 0; i < 1500; i++) s2.add(`r${i}`, "A");
    s2.onCall = () => { s2.generation++; };
    const d2 = device(s2);
    assert.equal(await d2.pull(), false);
    assert.equal(d2.h.PharmFlowCloudWorkspace.lastReceivingSnapshotComplete, false);
    assert.equal(d2.rebuilds, 1, "merged rows still rebuild quantities once");
});

test("a lagging local manifest does not keep a cursor: the next poll re-reads the scope", async () => {
    const s = new Server(); s.active = ["TO-1", "TO-2"];
    s.add("a", "TO-1"); s.add("b", "TO-2");
    let local = ["TO-1"];
    const d = device(s, () => local);
    await d.pull();
    assert.equal(d.h.PharmFlowCloudWorkspace.receivingCursorKey, null);
    local = ["to-1", "TO-2 "];
    s.calls = [];
    await d.pull();
    assert.equal(s.calls[0].p_after_created_at, null);
    assert.ok(d.h.PharmFlowCloudWorkspace.receivingCursorKey, "cursor kept once local and server agree");
    assert.equal(d.h.matches({ active_orders: ["TO-1", "TO-2"] }), true);
});

for (const [label, error] of [
    ["missing function (PGRST202)", Object.assign(new Error("Could not find the function public.list_pharmflow_workspace_transactions_delta_v4 in the schema cache"), { code: "PGRST202" })],
    ["unavailable horizon", new Error("Receiving sync horizon unavailable")]
]) {
    test(`V4 ${label} falls back to V3 from the beginning for the session`, async () => {
        const s = new Server(); s.active = ["TO-1"];
        s.add("a", "TO-1"); s.add("closed", "TO-OLD");
        s.failWith = error;
        const d = device(s);
        d.h.PharmFlowCloudWorkspace.receivingCursorMode = "v4";
        d.h.PharmFlowCloudWorkspace.receivingCursorCreatedAt = 999;
        d.h.PharmFlowCloudWorkspace.receivingBootstrapComplete = true;
        assert.equal(await d.pull(), true);
        assert.equal(s.v3Calls, 1);
        assert.equal(s.v3Params.p_after_created_at, null, "V3 starts from its own beginning, not the V4 cursor");
        assert.equal(d.h.PharmFlowCloudWorkspace.receivingCursorMode, "v3");
        assert.equal(d.ledger.size, 2, "V3 behavior unchanged (client filters remain the guard)");
        s.failWith = null; s.calls = [];
        await d.pull();
        assert.equal(s.calls.length, 0, "no V4 retry within the session");
    });
}

test("other V4 errors fail closed without switching readers", async () => {
    const s = new Server(); s.failWith = new Error("network down");
    const d = device(s);
    assert.equal(await d.pull(), false);
    assert.equal(s.v3Calls, 0);
    assert.equal(d.h.PharmFlowCloudWorkspace.receivingDeltaV4Unavailable, false);
    assert.equal(d.h.PharmFlowCloudWorkspace.lastTransactionReadSucceeded, false);
});

test("a late V4 page cannot cross an account or pharmacy switch", async () => {
    const s = new Server(); s.active = ["TO-1"]; s.add("a", "TO-1");
    let d;
    s.onCall = () => d.setScope("other");
    d = device(s);
    assert.equal(await d.pull(), false);
    assert.equal(d.merges, 0);
});

test("two devices converge through activation, scanning and closure", async () => {
    const s = new Server(); s.active = ["TO-1"];
    const pc = device(s), hh = device(s);
    s.add("pc-1", "TO-1"); s.add("hh-1", "TO-1"); s.add("u-1", "");
    await pc.pull(); await hh.pull();
    s.active = ["TO-1", "TO-2"]; s.add("pc-2", "TO-2");
    await pc.pull(); await hh.pull();
    const scoped = () => s.visible().filter(r => s.inScope(r)).map(r => r.transaction_id).sort();
    assert.deepEqual([...pc.ledger.keys()].sort(), scoped());
    assert.deepEqual([...hh.ledger.keys()].sort(), scoped());
    s.active = ["TO-2"]; s.calls = [];                                     // TO-1 closed
    s.add("hh-2", "TO-2");
    await pc.pull(); await hh.pull();
    assert.ok(s.calls.filter(c => c.p_after_created_at == null).length >= 2, "closure restarts both devices' scope");
    assert.ok(pc.ledger.has("hh-2") && hh.ledger.has("hh-2"));
});

test("V4 rows give the same received quantities as V3 rows after the client's active-order filter", async () => {
    const s = new Server(); s.active = ["TO-1", "TO-2"];
    let n = 0;
    for (const order of ["TO-1", "to-2 ", "", "TO-OLD", "TO-1", "TO-OLD", ""]) for (const item of ["I1", "I2"]) s.add(`x${n++}`, order, item, n);
    const v4 = device(s), v3 = device(s);
    v3.h.PharmFlowCloudWorkspace.receivingDeltaV4Unavailable = true;
    await v4.pull(); await v3.pull();
    const active = new Set(s.active.map(norm));
    const qty = ledger => {
        const out = {};
        for (const r of ledger.values()) {
            const o = norm(r.order_number);
            if (o && !active.has(o)) continue;                              // client guard in rebuild
            const k = `${o || "UNASSIGNED"}|${r.item_code}`; out[k] = (out[k] || 0) + r.quantity;
        }
        return out;
    };
    assert.deepEqual(qty(v4.ledger), qty(v3.ledger));
    assert.ok(v3.ledger.size > v4.ledger.size, "V3 downloads closed-order rows that V4 skips");
});

test("permissions allowlist and cache-busting tags include Delta V4", () => {
    const perms = fs.readFileSync("js/permissions.js", "utf8");
    assert.match(perms, /"list_pharmflow_workspace_transactions_delta_v4":\["RECEIVING",false\]/);
    assert.match(perms, /"list_pharmflow_cloud_transactions_delta_v3":\["RECEIVING",false\]/);
    const html = fs.readFileSync("index.html", "utf8");
    assert.equal((html.match(/cloud-workspace\.js\?v=ORDER_CYCLE_CLIENT_20261209/g) || []).length, 2);
    assert.equal((html.match(/js\/permissions\.js\?v=STARTUP_PERMS_EARLY_20261209/g) || []).length, 2);
});

/* Startup parallelization: the first V4 page is requested together with the
   manifest and used only when it matches the applied authority. */
function prefetchDevice(server) {
    const d = device(server);
    vm.runInContext("this.startPrefetch=startReceivingDeltaV4Prefetch;", d.h);
    const c = d.h.PharmFlowCloudWorkspace;
    c.activeManifestRevision = server.generation; c.generation = server.generation;
    return d;
}

test("startup prefetch: a matching first page is used and not requested twice", async () => {
    const s = new Server(); s.active = ["TO-1"];
    for (let i = 0; i < 5; i++) s.add(`r${i}`, "TO-1");
    const d = prefetchDevice(s);
    d.h.startPrefetch("p", "p/u");
    assert.equal(s.calls.length, 0, "prefetch is sent asynchronously with the manifest read");
    await null; await null;
    assert.equal(await d.pull(), true);
    assert.equal(s.calls.length, 1);
    assert.equal(d.ledger.size, 5);
    assert.equal(d.h.PharmFlowCloudWorkspace.receivingDeltaV4Prefetch, null);
});

test("startup prefetch: a manifest or generation change between the reads discards the page", async () => {
    const s = new Server(); s.active = ["TO-1"];
    s.add("a", "TO-1"); s.add("b", "TO-2");
    const d = prefetchDevice(s);
    d.h.startPrefetch("p", "p/u");
    await new Promise(setImmediate);
    s.active = ["TO-1", "TO-2"]; s.generation++;                      // manifest saved after the prefetch
    d.h.PharmFlowCloudWorkspace.activeManifestRevision = s.generation; // client applied the newer manifest
    d.h.PharmFlowCloudWorkspace.generation = s.generation;
    assert.equal(await d.pull(), true);
    assert.equal(s.calls.length, 2, "stale page discarded and read again");
    assert.equal(d.ledger.has("b"), true);
});

test("startup prefetch: another scope, other cursor, an old prefetch or a failed prefetch is never used", async () => {
    for (const mutate of [
        d => { d.h.PharmFlowCloudWorkspace.receivingDeltaV4Prefetch.scope = "other"; },
        d => { d.h.PharmFlowCloudWorkspace.receivingDeltaV4Prefetch.key = "{}"; },
        d => { d.h.PharmFlowCloudWorkspace.receivingDeltaV4Prefetch.at -= 20000; },
        d => { const p = Promise.reject(new Error("network")); p.catch(() => {}); d.h.PharmFlowCloudWorkspace.receivingDeltaV4Prefetch.promise = p; }
    ]) {
        const s = new Server(); s.active = ["TO-1"]; s.add("a", "TO-1");
        const d = prefetchDevice(s);
        d.h.startPrefetch("p", "p/u");
        mutate(d);
        await new Promise(setImmediate);
        const before = s.calls.length;
        assert.equal(await d.pull(), true);
        assert.equal(s.calls.length - before, 1, "a fresh first page is requested");
        assert.equal(d.ledger.has("a"), true);
    }
});

test("startup prefetch is skipped when V4 is unavailable for the session", () => {
    const s = new Server();
    const d = prefetchDevice(s);
    d.h.PharmFlowCloudWorkspace.receivingDeltaV4Unavailable = true;
    assert.equal(d.h.startPrefetch("p", "p/u"), null);
});
