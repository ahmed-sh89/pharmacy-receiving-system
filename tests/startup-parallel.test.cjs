"use strict";
/* Startup parallelization (Staging): claim ∥ context, and generation ∥
   manifest ∥ first ledger page, with every existing gate preserved. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const auth = fs.readFileSync("js/auth.js", "utf8");
const cloud = fs.readFileSync("cloud-workspace.js", "utf8");
const app = fs.readFileSync("js/app.js", "utf8");
function fn(src, name) {
    const at = src.indexOf("function " + name + "(");
    assert.ok(at >= 0, name);
    return (src.slice(at - 6, at) === "async " ? "async " : "") + src.slice(at, src.indexOf("\n}", at) + 2);
}
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

function authHarness({ pending = false, mustChange = false } = {}) {
    const calls = [], waits = { claim: [], context: [] };
    const h = {
        AuthState: { mustChangePassword: mustChange, context: null },
        AUTH_PENDING_OWNER_KEY: "o", AUTH_PENDING_REGISTRATION_KEY: "r", AUTH_PENDING_INVITE_KEY: "i",
        localStorage: { getItem: k => (pending && k === "i" ? "x" : null) },
        getSupabaseAccessToken: () => "token", Promise, String,
        claimAssignedAdminIfAvailable() { calls.push("claim"); const d = deferred(); waits.claim.push(d); return d.promise; },
        loadMyAppContext() { calls.push("context"); const d = deferred(); waits.context.push(d); return d.promise; },
        async finishPendingAccessIfPossible() { calls.push("pending"); }
    };
    vm.createContext(h);
    for (const n of ["hasPendingAccessStep", "claimedAssignmentMissingFromContext", "loadStartupAccessContext"]) vm.runInContext(fn(auth, n), h);
    return { h, calls, waits };
}
const tick = () => new Promise(setImmediate);

test("regular user: claim and context start together; no reload when nothing is claimed", async () => {
    const { h, calls, waits } = authHarness();
    const run = h.loadStartupAccessContext();
    await tick();
    assert.deepEqual(calls, ["claim", "context"], "both requests are in flight before either answers");
    waits.claim[0].resolve(null);
    h.AuthState.context = { pharmacy_id: "p", member_role: "member" };
    waits.context[0].resolve(h.AuthState.context);
    assert.deepEqual(await run, { pharmacy_id: "p", member_role: "member" });
    assert.equal(calls.filter(c => c === "context").length, 1);
});

test("pharmacy admin already reflected in context: no extra round trip", async () => {
    const { h, calls, waits } = authHarness();
    const run = h.loadStartupAccessContext();
    await tick();
    h.AuthState.context = { pharmacy_id: "p", member_role: "admin" };
    waits.context[0].resolve(h.AuthState.context);
    waits.claim[0].resolve({ pharmacy_id: "p", member_role: "admin" });
    await run;
    assert.equal(calls.filter(c => c === "context").length, 1);
});

test("newly claimed admin assignment reloads context (and permissions) before the caller continues", async () => {
    const { h, calls, waits } = authHarness();
    let done = false;
    const run = h.loadStartupAccessContext().then(v => { done = true; return v; });
    await tick();
    h.AuthState.context = { pharmacy_id: null };
    waits.context[0].resolve(h.AuthState.context);
    waits.claim[0].resolve({ pharmacy_id: "p2", member_role: "admin" });
    await tick();
    assert.equal(calls.filter(c => c === "context").length, 2, "context requested again");
    assert.equal(done, false, "startup waits for the reloaded context");
    h.AuthState.context = { pharmacy_id: "p2", member_role: "admin" };
    waits.context[1].resolve(h.AuthState.context);
    assert.equal((await run).pharmacy_id, "p2");
});

test("pending owner/registration/invite and password-change flows keep the original serial order", async () => {
    for (const opts of [{ pending: true }, { mustChange: true }]) {
        const { h, calls, waits } = authHarness(opts);
        const run = h.loadStartupAccessContext();
        await tick();
        assert.deepEqual(calls, ["pending", "context"]);
        waits.context[0].resolve({});
        await run;
        assert.ok(!calls.includes("claim") || calls.indexOf("claim") > calls.indexOf("pending"));
    }
});

test("expired or failed session: context is retried once and a second failure stays an error", async () => {
    const { h, calls, waits } = authHarness();
    const run = h.loadStartupAccessContext();
    await tick();
    waits.claim[0].reject(new Error("JWT expired"));
    waits.context[0].reject(new Error("JWT expired"));
    await tick();
    assert.equal(calls.filter(c => c === "context").length, 2);
    waits.context[1].reject(new Error("Please sign in first"));
    await assert.rejects(run, /sign in/);
});

test("bootstrap renders and unlocks only after the startup access context settles", () => {
    const body = fn(app, "bootstrapMedryvo");
    const access = body.indexOf("loadStartupAccessContext()");
    assert.ok(access > 0);
    assert.ok(access < body.indexOf("renderAuthState()"));
    assert.ok(access < body.indexOf("hasApplicationAccess()"));
    assert.ok(access < body.indexOf("startApplication()"));
});

function cloudHarness() {
    const calls = [], waits = {};
    let scope = "p/u";
    const h = {
        PharmFlowCloudWorkspace: { activeManifestReadSerial: 0 }, AppState: { workspace: {} }, navigator: { onLine: true }, Promise,
        ensureCloudAccountContextIsolation() {}, cloudWorkspacePharmacyId: () => "p", activeOrderAuthorityScope: () => scope,
        authRpc() { throw new Error("unexpected"); },
        startReceivingDeltaV4Prefetch(pid, sc) { calls.push("ledger-page-1"); assert.equal(sc, scope); },
        getCloudWorkspaceGeneration() { calls.push("generation"); return (waits.generation = deferred()).promise; },
        pullActiveOrderManifest() { calls.push("manifest"); return (waits.manifest = deferred()).promise; },
        isAuthoritativeEmptyActiveOrderManifest: () => false,
        async pullCloudWorkspaceTransactions() { calls.push("ledger-apply"); return true; },
        setCloudWorkspaceStatus(status) { calls.push("status:" + status); }
    };
    vm.createContext(h);
    for (const n of ["pullActiveOrderManifestAuthority", "restoreCloudWorkspaceOnLogin"]) vm.runInContext(fn(cloud, n), h);
    return { h, calls, waits, setScope: v => { scope = v; } };
}

test("startup authority sends generation, manifest and the first ledger page in one wave; ledger applies after both", async () => {
    const { h, calls, waits } = cloudHarness();
    const run = h.restoreCloudWorkspaceOnLogin();
    await tick();
    assert.deepEqual(calls.filter(c => !c.startsWith("status")), ["ledger-page-1", "generation", "manifest"]);
    waits.manifest.resolve(true);
    await tick();
    assert.ok(!calls.includes("ledger-apply"), "ledger is not applied before generation settles");
    waits.generation.resolve(4);
    assert.equal(await run, true);
    assert.equal(h.PharmFlowCloudWorkspace.generation, 4);
    assert.ok(calls.indexOf("ledger-apply") > calls.indexOf("manifest"));
});

test("a failed generation or manifest read never marks the workspace ready", async () => {
    for (const fail of ["generation", "manifest"]) {
        const { h, calls, waits } = cloudHarness();
        const run = h.restoreCloudWorkspaceOnLogin();
        await tick();
        if (fail === "generation") { waits.generation.reject(new Error("offline")); waits.manifest.resolve(true); }
        else { waits.generation.resolve(1); waits.manifest.reject(new Error("offline")); }
        assert.equal(await run, false);
        assert.ok(!calls.includes("ledger-apply"));
        assert.ok(calls.includes("status:offline"));
    }
});

test("an account switch during the parallel wave cannot apply the old reads", async () => {
    const { h, calls, waits, setScope } = cloudHarness();
    const run = h.restoreCloudWorkspaceOnLogin();
    await tick();
    setScope("other");
    waits.generation.resolve(1); waits.manifest.resolve(true);
    assert.equal(await run, false);
    assert.ok(!calls.includes("ledger-apply"));
});

test("permission gate still precedes all Receiving reads", () => {
    const body = fn(cloud, "ensureStartupCloudAuthority");
    assert.ok(body.indexOf("PharmFlowPermissions.allowed(\"RECEIVING\")") < body.indexOf("restoreCloudWorkspaceOnLogin"));
    assert.match(fs.readFileSync("js/auth.js", "utf8"), /PharmFlowPermissions\?\.checkRpc\?\.\(functionName,params\)/, "client RPC guard unchanged");
});
