"use strict";
/* Order Cycle Identity SQL contract (approved rule, 9 Dec 2026), run against
   an in-memory PGlite database. No remote database is touched.
   A re-uploaded order number is a new cycle: it starts from zero and never
   inherits earlier-cycle receipts; earlier receipts stay stored, untouched. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const MIGRATIONS = [
    "20261209000000_receiving_workspace_delta_v4.sql",
    "20261209001447_receiving_workspace_delta_v4_single_snapshot.sql",
    "20261209005500_receiving_order_cycle_identity.sql"
].map(name => path.join(__dirname, "../supabase/migrations", name));
const PH = "00000000-0000-4000-8000-000000000084";
const OTHER = "00000000-0000-4000-8000-000000000099";

async function database(seed = "") {
    const { PGlite } = await import("@electric-sql/pglite");
    const db = new PGlite();
    await db.exec(`
        CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
        CREATE SCHEMA pharmflow_auth_private;
        CREATE FUNCTION pharmflow_auth_private.require_access(uuid, text, boolean, text, text)
        RETURNS void LANGUAGE plpgsql AS $$
        BEGIN
            IF $1 = '${OTHER}'::uuid THEN RAISE EXCEPTION 'PHARMFLOW_PERMISSION_DENIED' USING ERRCODE = '42501'; END IF;
        END; $$;
        CREATE FUNCTION public.pharmflow_receiving_member_v2(uuid)
        RETURNS boolean LANGUAGE sql AS $$ SELECT $1 <> '${OTHER}'::uuid $$;
        CREATE TABLE public.pharmflow_workspace_generation_v1 (pharmacy_id uuid PRIMARY KEY, generation bigint);
        CREATE TABLE public.pharmflow_active_order_manifest_v1 (
            pharmacy_id uuid PRIMARY KEY, manifest jsonb, revision bigint,
            updated_at timestamptz, workspace_generation bigint);
        CREATE TABLE public.pharmflow_orders (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pharmacy_id uuid, order_number text,
            status text, uploaded_at timestamptz, received_at timestamptz);
        CREATE TABLE public.pharmflow_receiving_transactions_v1 (
            pharmacy_id uuid NOT NULL, transaction_id text NOT NULL, order_number text,
            item_code text, item_name text, gtin text, quantity numeric, source text,
            device_id text, occurred_at timestamptz, payload jsonb,
            created_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (pharmacy_id, transaction_id));
        INSERT INTO public.pharmflow_workspace_generation_v1 VALUES ('${PH}', 7);
    `);
    await db.exec(fs.readFileSync(MIGRATIONS[0], "utf8"));
    await db.exec(fs.readFileSync(MIGRATIONS[1], "utf8"));
    if (seed) await db.exec(seed);
    await db.exec(fs.readFileSync(MIGRATIONS[2], "utf8"));
    return db;
}

const manifestOf = orders => JSON.stringify({ orderFiles: orders.map((o, i) => ({ id: `f${i}`, documentId: o })) });

async function saveManifest(db, orders, revision) {
    // Same upsert shape as save_pharmflow_active_order_manifest_v4.
    await db.query(`INSERT INTO pharmflow_active_order_manifest_v1 VALUES ($1,$2::jsonb,$3,now(),7)
        ON CONFLICT (pharmacy_id) DO UPDATE SET manifest=excluded.manifest, revision=excluded.revision, updated_at=now()`,
        [PH, manifestOf(orders), revision]);
}

async function receipt(db, id, order, qty = 1, item = "ITEM-1", pharmacy = PH) {
    await db.query(`INSERT INTO pharmflow_receiving_transactions_v1
        (pharmacy_id, transaction_id, order_number, item_code, quantity, payload, created_at)
        VALUES ($1,$2,$3,$4,$5,$6::jsonb, clock_timestamp())`,
        [pharmacy, id, order, item, qty, JSON.stringify({ unassigned: !order })]);
}

async function v4(db, pharmacy = PH) {
    const { rows } = await db.query("SELECT public.list_pharmflow_workspace_transactions_delta_v4($1,NULL,NULL,1000,NULL) AS j", [pharmacy]);
    return rows[0].j;
}

const tick = () => new Promise(resolve => setTimeout(resolve, 5));

test("re-upload of the same order number starts a new cycle from zero; old receipts stay stored and tied to the old cycle", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-000528294"], 1);
        await tick();
        await receipt(db, "old-61", "TO-000528294", 61, "1012562");
        const first = await v4(db);
        const firstCycle = first.order_cycles["TO-000528294"].cycle_id;
        assert.deepEqual(first.rows.map(r => r.transaction_id), ["old-61"]);
        assert.equal(first.rows[0].order_cycle_id, firstCycle);

        // Finalize/reset removes the order; the same number is uploaded again.
        await db.query("DELETE FROM pharmflow_active_order_manifest_v1 WHERE pharmacy_id=$1", [PH]);
        await tick();
        await saveManifest(db, ["to-000528294 "], 1);
        await tick();
        const second = await v4(db);
        const secondCycle = second.order_cycles["TO-000528294"].cycle_id;
        assert.notEqual(secondCycle, firstCycle);
        assert.deepEqual(second.rows, [], "the new cycle inherits nothing");

        await receipt(db, "new-2", "TO-000528294", 2, "1012562");
        const third = await v4(db);
        assert.deepEqual(third.rows.map(r => [r.transaction_id, r.order_cycle_id]), [["new-2", secondCycle]]);

        // Old receipt: still stored, unchanged, still tied to the old cycle.
        const { rows: stored } = await db.query("SELECT transaction_id, quantity, order_cycle_id FROM pharmflow_receiving_transactions_v1 ORDER BY transaction_id");
        assert.deepEqual(stored.map(r => [r.transaction_id, Number(r.quantity), r.order_cycle_id]),
            [["new-2", 2, secondCycle], ["old-61", 61, firstCycle]]);
        const { rows: cycles } = await db.query("SELECT cycle_id, ended_at IS NOT NULL AS ended FROM pharmflow_order_cycles_v1 ORDER BY started_at");
        assert.deepEqual(cycles.map(c => [c.cycle_id, c.ended]), [[firstCycle, true], [secondCycle, false]]);
    } finally { await db.close(); }
});

test("a manifest save that keeps an order keeps its cycle; only orders that leave end, only orders that enter open", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-1", "TO-2"], 1);
        const a = (await v4(db)).order_cycles;
        await receipt(db, "r1", "TO-1");
        await saveManifest(db, ["TO-1", "TO-3"], 2);
        const b = (await v4(db));
        assert.equal(b.order_cycles["TO-1"].cycle_id, a["TO-1"].cycle_id);
        assert.equal(b.order_cycles["TO-2"], undefined);
        assert.ok(b.order_cycles["TO-3"].cycle_id);
        assert.deepEqual(b.rows.map(r => r.transaction_id), ["r1"]);
    } finally { await db.close(); }
});

test("orderless and Unassigned receipts are not cycle-bound and stay visible", async () => {
    const db = await database();
    try {
        await receipt(db, "u1", null, 1, "1011925");
        await saveManifest(db, ["TO-1"], 1);
        await receipt(db, "u2", "", 3, "1011925");
        const page = await v4(db);
        assert.deepEqual(page.rows.map(r => [r.transaction_id, r.order_cycle_id]), [["u1", null], ["u2", null]]);
    } finally { await db.close(); }
});

test("backfill: a stale received registry starts the current cycle at received_at; unregistered orders keep every receipt", async () => {
    const seed = `
        INSERT INTO pharmflow_active_order_manifest_v1 VALUES ('${PH}', '${manifestOf(["TO-000528294", "TO-NEW"])}'::jsonb, 4, now(), 7);
        INSERT INTO pharmflow_orders (pharmacy_id, order_number, status, uploaded_at, received_at)
            VALUES ('${PH}', 'TO-000528294', 'received', '2026-12-06T01:36:11Z', '2026-12-06T01:37:09Z');
        INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, item_code, quantity, payload, created_at) VALUES
            ('${PH}', 'old-cycle', 'TO-000528294', '1012562', 61, '{}', '2026-12-06T01:36:33Z'),
            ('${PH}', 'after-reupload', 'TO-000528294', '1012562', 4, '{}', '2026-12-09T00:30:00Z'),
            ('${PH}', 'legacy', 'TO-NEW', 'X', 2, '{}', '2026-11-01T00:00:00Z');`;
    const db = await database(seed);
    try {
        const page = await v4(db);
        assert.deepEqual(page.rows.map(r => r.transaction_id).sort(), ["after-reupload", "legacy"]);
        assert.equal(page.order_cycles["TO-NEW"].started_at, null, "no registry: -infinity, all receipts kept");
        const { rows } = await db.query("SELECT count(*)::int n FROM pharmflow_receiving_transactions_v1");
        assert.equal(rows[0].n, 3, "no ledger row deleted or changed");
    } finally { await db.close(); }
});

test("pharmacy isolation: cycles and receipts of another pharmacy never leak, and access is denied", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-1"], 1);
        await db.query(`INSERT INTO pharmflow_active_order_manifest_v1 VALUES ($1,$2::jsonb,1,now(),1)`, [OTHER.replace("99", "77"), manifestOf(["TO-1"])]);
        await receipt(db, "mine", "TO-1");
        await receipt(db, "theirs", "TO-1", 9, "ITEM-1", OTHER.replace("99", "77"));
        const page = await v4(db);
        assert.deepEqual(page.rows.map(r => r.transaction_id), ["mine"]);
        const { rows } = await db.query("SELECT count(DISTINCT cycle_id)::int n FROM pharmflow_order_cycles_v1");
        assert.equal(rows[0].n, 2, "each pharmacy has its own cycle for the same number");
        await assert.rejects(v4(db, OTHER), /PHARMFLOW_PERMISSION_DENIED/);
    } finally { await db.close(); }
});

test("the cycle table is closed to client roles and the V4 contract is preserved", async () => {
    const db = await database();
    try {
        const { rows: rls } = await db.query("SELECT relrowsecurity FROM pg_class WHERE relname='pharmflow_order_cycles_v1'");
        assert.equal(rls[0].relrowsecurity, true);
        const { rows: grants } = await db.query(`SELECT grantee FROM information_schema.role_table_grants
            WHERE table_name='pharmflow_order_cycles_v1' AND grantee IN ('anon','authenticated')`);
        assert.deepEqual(grants, []);
        const { rows: fn } = await db.query(`SELECT prosecdef, proconfig, provolatile FROM pg_proc WHERE proname='list_pharmflow_workspace_transactions_delta_v4'`);
        assert.equal(fn.length, 1);
        assert.equal(fn[0].prosecdef, true);
        assert.deepEqual(fn[0].proconfig, ['search_path=""']);
        assert.equal(fn[0].provolatile, "v");
        const { rows: exec } = await db.query(`SELECT has_function_privilege('anon','public.list_pharmflow_workspace_transactions_delta_v4(uuid,timestamptz,text,integer,timestamptz)','EXECUTE') a,
            has_function_privilege('authenticated','public.list_pharmflow_workspace_transactions_delta_v4(uuid,timestamptz,text,integer,timestamptz)','EXECUTE') b`);
        assert.deepEqual([exec[0].a, exec[0].b], [false, true]);
    } finally { await db.close(); }
});
