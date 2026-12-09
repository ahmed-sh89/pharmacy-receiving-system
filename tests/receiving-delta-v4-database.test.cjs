"use strict";
/* Delta V4 SQL contract, run against an in-memory PGlite database (no remote
   database is touched). Covers scope, normalization, isolation, pagination,
   safe_cursor and the late-commit resume rule. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const MIGRATION = path.join(__dirname, "../supabase/migrations/20261209000000_receiving_workspace_delta_v4.sql");
// Forward fix applied after MIGRATION: manifest and generation in one snapshot.
const SNAPSHOT_FIX = path.join(__dirname, "../supabase/migrations/20261209001447_receiving_workspace_delta_v4_single_snapshot.sql");
const PH = "00000000-0000-4000-8000-000000000084";
const OTHER = "00000000-0000-4000-8000-000000000099";

async function database() {
    const { PGlite } = await import("@electric-sql/pglite");
    const db = new PGlite();
    await db.exec(`
        CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
        CREATE SCHEMA pharmflow_auth_private;
        CREATE TABLE public.access_calls (pharmacy_id uuid, module text, rpc text);
        CREATE FUNCTION pharmflow_auth_private.require_access(uuid, text, boolean, text, text)
        RETURNS void LANGUAGE plpgsql AS $$
        BEGIN
            INSERT INTO public.access_calls VALUES ($1, $2, $4);
            IF $1 = '${OTHER}'::uuid THEN RAISE EXCEPTION 'PHARMFLOW_PERMISSION_DENIED' USING ERRCODE = '42501'; END IF;
        END; $$;
        CREATE FUNCTION public.pharmflow_receiving_member_v2(uuid)
        RETURNS boolean LANGUAGE sql AS $$ SELECT $1 <> '${OTHER}'::uuid $$;
        CREATE TABLE public.pharmflow_workspace_generation_v1 (pharmacy_id uuid PRIMARY KEY, generation bigint);
        CREATE TABLE public.pharmflow_active_order_manifest_v1 (
            pharmacy_id uuid PRIMARY KEY, manifest jsonb, revision bigint,
            updated_at timestamptz, workspace_generation bigint);
        CREATE TABLE public.pharmflow_receiving_transactions_v1 (
            pharmacy_id uuid NOT NULL, transaction_id text NOT NULL, order_number text,
            item_code text, item_name text, gtin text, quantity numeric, source text,
            device_id text, occurred_at timestamptz, payload jsonb,
            created_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (pharmacy_id, transaction_id));
        CREATE INDEX ON public.pharmflow_receiving_transactions_v1 (pharmacy_id, created_at, transaction_id);
    `);
    await db.exec(fs.readFileSync(MIGRATION, "utf8"));
    await db.exec(fs.readFileSync(SNAPSHOT_FIX, "utf8"));
    return db;
}

const T0 = Date.parse("2026-12-01T08:00:00Z");
const at = seconds => new Date(T0 + seconds * 1000).toISOString();

async function insert(db, pharmacy, id, order, seconds, qty = 1, item = "ITEM-1") {
    await db.query(
        `INSERT INTO pharmflow_receiving_transactions_v1
         (pharmacy_id, transaction_id, order_number, item_code, quantity, payload, created_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
        [pharmacy, id, order, item, qty, JSON.stringify({ unassigned: !order }), at(seconds)]);
}

async function setManifest(db, orders, revision = 1, generation = 7) {
    const manifest = { orderFiles: orders.map((order, i) => (
        typeof order === "string" ? { id: `f${i}`, documentId: order } : order)) };
    await db.query("DELETE FROM pharmflow_active_order_manifest_v1 WHERE pharmacy_id=$1", [PH]);
    await db.query("INSERT INTO pharmflow_active_order_manifest_v1 VALUES ($1,$2::jsonb,$3,now(),$4)",
        [PH, JSON.stringify(manifest), revision, generation]);
    await db.query("INSERT INTO pharmflow_workspace_generation_v1 VALUES ($1,$2) ON CONFLICT (pharmacy_id) DO UPDATE SET generation=$2",
        [PH, generation]);
}

async function call(db, pharmacy, afterAt = null, afterId = null, limit = 1000, horizon = null) {
    const { rows } = await db.query(
        "SELECT public.list_pharmflow_workspace_transactions_delta_v4($1,$2,$3,$4,$5) AS j",
        [pharmacy, afterAt, afterId, limit, horizon]);
    return rows[0].j;
}

test("V4 returns active-order rows plus every orderless row; closed orders stay stored but are not returned", async () => {
    const db = await database();
    try {
        await setManifest(db, ["TO-000574437", { id: "f2", documentId: "", orderNumber: " to-\t000574613 " }]);
        await insert(db, PH, "a1", "TO-000574437", 1, 5);
        await insert(db, PH, "a2", "to-000574437 ", 2, 2);           // same order, different spacing/case
        await insert(db, PH, "b1", "TO-000574613", 3, 4);            // orderNumber fallback in manifest
        await insert(db, PH, "b2", "to-000574613", 3.5, 2);          // whitespace in manifest is normalized like the client
        await insert(db, PH, "u1", null, 4, 3);                      // Unassigned
        await insert(db, PH, "u2", "  ", 5, 1);                      // blank order = orderless
        await insert(db, PH, "old", "TO-000555528", 6, 9);           // closed order, same item code
        await insert(db, PH, "old2", "TO-000555528", -86400 * 40, 9);
        await insert(db, OTHER, "x1", "TO-000574437", 7, 50);        // other pharmacy, same order number

        const page = await call(db, PH);
        assert.deepEqual(page.rows.map(r => r.transaction_id), ["a1", "a2", "b1", "b2", "u1", "u2"]);
        assert.deepEqual(page.active_orders, ["TO-000574437", "TO-000574613"]);
        assert.equal(page.has_more, false);
        assert.equal(page.workspace_generation, 7);
        assert.equal(page.manifest_revision, 1);
        assert.ok(page.rows.every(r => "sync_created_at" in r && "payload" in r));
        const stored = (await db.query("SELECT count(*)::int n FROM pharmflow_receiving_transactions_v1 WHERE transaction_id LIKE 'old%'")).rows[0].n;
        assert.equal(stored, 2, "closed-order rows are untouched");
        const calls = (await db.query("SELECT module, rpc FROM access_calls")).rows;
        assert.deepEqual(calls[0], { module: "RECEIVING", rpc: "list_pharmflow_workspace_transactions_delta_v4" });
    } finally { await db.close(); }
});

test("V4 with no manifest returns only orderless rows; another pharmacy is denied", async () => {
    const db = await database();
    try {
        await insert(db, PH, "a1", "TO-1", 1);
        await insert(db, PH, "u1", "", 2);
        const page = await call(db, PH);
        assert.deepEqual(page.rows.map(r => r.transaction_id), ["u1"]);
        assert.deepEqual(page.active_orders, []);
        assert.equal(page.manifest_revision, null);
        await assert.rejects(call(db, OTHER), /PHARMFLOW_PERMISSION_DENIED/);
    } finally { await db.close(); }
});

test("V4 pages by keyset with the first page's horizon and never repeats or skips a row", async () => {
    const db = await database();
    try {
        await setManifest(db, ["TO-1"]);
        for (let i = 0; i < 25; i++) await insert(db, PH, `r${String(i).padStart(2, "0")}`, i % 3 ? "TO-1" : null, 10 + Math.floor(i / 2));
        await insert(db, PH, "closed", "TO-OLD", 11);
        const seen = [];
        let page = await call(db, PH, null, null, 10);
        const horizon = page.pass_horizon;
        seen.push(...page.rows.map(r => r.transaction_id));
        let pages = 1;
        while (page.has_more) {
            page = await call(db, PH, page.next_cursor.created_at, page.next_cursor.transaction_id, 10, horizon);
            seen.push(...page.rows.map(r => r.transaction_id));
            pages++;
        }
        assert.equal(pages, 3);
        assert.equal(seen.length, 25);
        assert.equal(new Set(seen).size, 25);
        assert.ok(!seen.includes("closed"));
        assert.ok(Date.parse(page.pass_horizon) <= Date.parse(horizon), "later pages never move the horizon forward");
        // Final safe_cursor = last row (all rows are older than the horizon).
        assert.equal(page.safe_cursor.transaction_id, "r24");
        const next = await call(db, PH, page.safe_cursor.created_at, page.safe_cursor.transaction_id);
        assert.equal(next.rows.length, 0);
        assert.equal(next.safe_cursor.transaction_id, "r24", "an empty delta keeps the resume point");
    } finally { await db.close(); }
});

test("safe_cursor stops at an in-flight transaction horizon so a late commit is read on the next pass", async () => {
    const db = await database();
    try {
        await setManifest(db, ["TO-1"]);
        // A save started at t=100s and is still open (horizon = 100s). Rows
        // that committed after it (t=101..1300s, more than one page) are read now.
        await insert(db, PH, "before", "TO-1", 50);
        for (let i = 0; i < 15; i++) await insert(db, PH, `after-${String(i).padStart(2, "0")}`, "TO-1", 101 + i * 80);
        const horizon = at(100);
        let page = await call(db, PH, null, null, 10, horizon);
        const seen = page.rows.map(r => r.transaction_id);
        while (page.has_more) {
            page = await call(db, PH, page.next_cursor.created_at, page.next_cursor.transaction_id, 10, horizon);
            seen.push(...page.rows.map(r => r.transaction_id));
        }
        assert.equal(seen.length, 16);
        assert.equal(page.safe_cursor.created_at.slice(0, 19), horizon.slice(0, 19), "resume point is the horizon, not the last row");
        assert.equal(page.safe_cursor.transaction_id, "");

        // The slow save commits 3 minutes and 10 minutes later; its created_at
        // is its transaction start (t=100s), far behind the last row read.
        await insert(db, PH, "late-3min", "TO-1", 100);
        await insert(db, PH, "late-10min", null, 100.5);
        page = await call(db, PH, page.safe_cursor.created_at, page.safe_cursor.transaction_id, 10);
        const second = page.rows.map(r => r.transaction_id);
        while (page.has_more) {
            page = await call(db, PH, page.next_cursor.created_at, page.next_cursor.transaction_id, 10, null);
            second.push(...page.rows.map(r => r.transaction_id));
        }
        assert.ok(second.includes("late-3min") && second.includes("late-10min"), "late commits are not lost");
        const union = new Set([...seen, ...second]);
        assert.equal(union.size, 18, "re-read rows are duplicates only, removed by transaction_id");
    } finally { await db.close(); }
});

for (const file of [MIGRATION, SNAPSHOT_FIX]) test(`${path.basename(file)} is additive: one SECURITY DEFINER read function, authenticated only, V3 untouched`, () => {
    const sql = fs.readFileSync(file, "utf8");
    const code = sql.replace(/--[^\n]*/g, "");
    assert.match(code, /SECURITY DEFINER/);
    assert.match(code, /SET search_path = ''/);
    assert.match(code, /VOLATILE/);
    assert.match(code, /REVOKE ALL ON FUNCTION public\.list_pharmflow_workspace_transactions_delta_v4\([^)]*\) FROM PUBLIC, anon, service_role/);
    assert.match(code, /GRANT EXECUTE ON FUNCTION public\.list_pharmflow_workspace_transactions_delta_v4\([^)]*\) TO authenticated;/);
    assert.doesNotMatch(code, /\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER TABLE|DROP|CREATE (TABLE|INDEX|POLICY))\b/i);
    assert.doesNotMatch(code, /list_pharmflow_cloud_transactions_delta_v3/);
    assert.match(code, /require_access\(\s*p_pharmacy_id, 'RECEIVING'/);
    if (file === SNAPSHOT_FIX) assert.match(code, /SELECT\s+\(SELECT mm\.manifest[\s\S]*?\)\s*,\s*\(SELECT mm\.revision[\s\S]*?INTO v_manifest, v_revision, v_manifest_generation, v_generation;/,
        "manifest and workspace generation are read by one SQL statement/snapshot");
});
