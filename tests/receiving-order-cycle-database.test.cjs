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
    "20261209020000_receiving_order_cycle_identity.sql"
].map(name => path.join(__dirname, "../supabase/migrations", name));
const RELEASE = fs.readFileSync(path.join(__dirname, "../supabase/migrations/20261025115032_authorization_permissions_release_20261025.sql"), "utf8");
const HISTORICAL_DELETE = (() => {
    const a = RELEASE.indexOf("CREATE OR REPLACE FUNCTION public.delete_all_pharmflow_historical_data_v2");
    return RELEASE.slice(a, RELEASE.indexOf("$function$", RELEASE.indexOf("AS $function$", a) + 13) + 10) + ";";
})();
// Pre-migration objects the migration touches besides the ledger/manifest.
const HISTORY_STUBS = `
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
    CREATE OR REPLACE FUNCTION pharmflow_auth_private.require_receiving_compat(uuid, text, boolean, text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
    CREATE OR REPLACE FUNCTION public.is_pharmacy_admin(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
    CREATE TABLE public.pharmflow_order_source_items (pharmacy_id uuid, order_number text, item_code text);
    CREATE TABLE public.pharmflow_finalized_archives_v1 (pharmacy_id uuid, archive_id text, order_numbers text[], closed_at timestamptz, archive_payload jsonb);
`;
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
        CREATE TABLE public.pharmflow_workspace_generation_v1 (pharmacy_id uuid PRIMARY KEY, generation bigint, reset_at timestamptz, reset_by uuid);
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
        INSERT INTO public.pharmflow_workspace_generation_v1 VALUES ('${PH}', 7, NULL, NULL);
    `);
    await db.exec(HISTORY_STUBS + HISTORICAL_DELETE);
    await db.exec(fs.readFileSync(MIGRATIONS[0], "utf8"));
    await db.exec(fs.readFileSync(MIGRATIONS[1], "utf8"));
    if (seed) await db.exec(seed);
    await db.exec(fs.readFileSync(MIGRATIONS[2], "utf8"));
    return db;
}

const manifestOf = (orders, importedAt = null) => JSON.stringify({ orderFiles: orders.map((o, i) => ({ id: `f${i}`, documentId: o, ...(importedAt ? { importedAt } : {}) })) });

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

async function cycleRows(db, order) {
    const { rows } = await db.query(`SELECT cycle_id, start_source, end_reason, ended_at IS NULL AS open, review_required, review_reason
        FROM pharmflow_order_cycles_v1 WHERE pharmacy_id=$1 AND order_number=$2 ORDER BY started_at, created_at`, [PH, order]);
    return rows;
}

test("Finalize, Close and Reset each end the cycle with their reason; every re-upload starts at zero", async () => {
    const db = await database();
    try {
        // Finalize: registry marked received, then clear v2 deletes the manifest; ledger rows stay.
        await saveManifest(db, ["TO-F"], 1);
        await tick();
        await receipt(db, "f-old", "TO-F", 5);
        await db.query(`INSERT INTO pharmflow_orders (pharmacy_id, order_number, status, uploaded_at, received_at) VALUES ($1,'TO-F','received',now(),clock_timestamp())`, [PH]);
        await db.query("DELETE FROM pharmflow_active_order_manifest_v1 WHERE pharmacy_id=$1", [PH]);
        assert.deepEqual((await cycleRows(db, "TO-F")).map(c => [c.end_reason, c.open]), [["FINALIZED", false]]);
        await tick();
        await saveManifest(db, ["TO-F"], 1);
        assert.deepEqual((await v4(db)).rows, [], "re-upload after Finalize starts at zero");

        // Close one order: save v4 rewrites the manifest without it; ledger rows stay.
        await saveManifest(db, ["TO-F", "TO-C"], 2);
        await tick();
        await receipt(db, "c-old", "TO-C", 3);
        await saveManifest(db, ["TO-F"], 3);
        assert.equal((await cycleRows(db, "TO-C"))[0].end_reason, "CLOSED");
        await tick();
        await saveManifest(db, ["TO-F", "TO-C"], 4);
        assert.deepEqual((await v4(db)).rows, [], "re-upload after Close starts at zero");
        const { rows: kept } = await db.query("SELECT transaction_id FROM pharmflow_receiving_transactions_v1 ORDER BY 1");
        assert.deepEqual(kept.map(r => r.transaction_id), ["c-old", "f-old"], "Finalize and Close never delete receipts");

        // Reset (same statements as atomic_reset_pharmflow_current_workspace_v4, one transaction).
        await db.exec(`BEGIN;
            UPDATE pharmflow_workspace_generation_v1 SET generation=generation+1, reset_at=now() WHERE pharmacy_id='${PH}';
            DELETE FROM pharmflow_orders WHERE pharmacy_id='${PH}' AND lower(trim(coalesce(status,'uploaded'))) NOT IN ('received','finalized','closed');
            DELETE FROM pharmflow_active_order_manifest_v1 WHERE pharmacy_id='${PH}';
            DELETE FROM pharmflow_receiving_transactions_v1 WHERE pharmacy_id='${PH}';
            COMMIT;`);
        assert.deepEqual((await cycleRows(db, "TO-C")).map(c => c.end_reason), ["CLOSED", "RESET"]);
        const { rows: open } = await db.query("SELECT count(*)::int n FROM pharmflow_order_cycles_v1 WHERE ended_at IS NULL");
        assert.equal(open[0].n, 0, "Reset ends every open cycle; cycle records themselves survive Reset");
    } finally { await db.close(); }
});

test("revise keeps the order in the same cycle even when the file id changes", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-R"], 1);
        await receipt(db, "r1", "TO-R", 4);
        const before = (await v4(db)).order_cycles["TO-R"].cycle_id;
        // revise_pharmflow_receiving_order_v1: f||p_file replaces the file object in place.
        await db.query(`UPDATE pharmflow_active_order_manifest_v1 SET manifest=$2::jsonb, revision=revision+1 WHERE pharmacy_id=$1`,
            [PH, JSON.stringify({ orderFiles: [{ id: "new-file-id", documentId: "TO-R", revisionOperation: "op-1" }] })]);
        const after = await v4(db);
        assert.equal(after.order_cycles["TO-R"].cycle_id, before);
        assert.deepEqual(after.rows.map(r => r.transaction_id), ["r1"]);
    } finally { await db.close(); }
});

test("an order entering the manifest always gets a new cycle, even if an earlier exit was missed", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-S"], 1);
        const first = (await v4(db)).order_cycles["TO-S"].cycle_id;
        await tick();
        await receipt(db, "s-old", "TO-S", 2);
        // A fresh manifest INSERT (no OLD row) with the same number.
        await db.query("ALTER TABLE pharmflow_active_order_manifest_v1 DISABLE TRIGGER pharmflow_sync_order_cycles_v1");
        await db.query("DELETE FROM pharmflow_active_order_manifest_v1 WHERE pharmacy_id=$1", [PH]);
        await db.query("ALTER TABLE pharmflow_active_order_manifest_v1 ENABLE TRIGGER pharmflow_sync_order_cycles_v1");
        await tick();
        await saveManifest(db, ["TO-S"], 1);
        const page = await v4(db);
        assert.notEqual(page.order_cycles["TO-S"].cycle_id, first);
        assert.deepEqual(page.rows, []);
        assert.deepEqual((await cycleRows(db, "TO-S")).map(c => c.end_reason), ["SUPERSEDED_BY_UPLOAD", null]);
    } finally { await db.close(); }
});

test("the server decides the receipt cycle; a client-supplied cycle id is replaced", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-X"], 1);
        const cycle = (await v4(db)).order_cycles["TO-X"].cycle_id;
        await db.query(`INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, item_code, quantity, payload, order_cycle_id)
            VALUES ($1,'forged','TO-X','I',1,'{}','11111111-1111-4111-8111-111111111111')`, [PH]);
        await db.query(`INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, item_code, quantity, payload, order_cycle_id)
            VALUES ($1,'forged-orderless','','I',1,'{}','11111111-1111-4111-8111-111111111111')`, [PH]);
        const { rows } = await db.query("SELECT transaction_id, order_cycle_id FROM pharmflow_receiving_transactions_v1 ORDER BY 1");
        assert.deepEqual(rows.map(r => [r.transaction_id, r.order_cycle_id]), [["forged", cycle], ["forged-orderless", null]]);
    } finally { await db.close(); }
});

test("correct/cancel/allocate cannot use an earlier cycle's balance: negative rows are limited to the current cycle", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-B"], 1);
        await tick();
        await receipt(db, "old-61", "TO-B", 61, "1012562");
        await db.query("DELETE FROM pharmflow_active_order_manifest_v1 WHERE pharmacy_id=$1", [PH]);
        await tick();
        await saveManifest(db, ["TO-B"], 1);
        await tick();
        await receipt(db, "new-2", "TO-B", 2, "1012562");

        // Moving 3 out of TO-B (old 61 + new 2 by order number = 63) must fail: the new cycle holds 2.
        await assert.rejects(
            db.exec(`BEGIN;
                INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, item_code, quantity, payload)
                    VALUES ('${PH}','move-out','TO-B','1012562',-3,'{}');
                INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, item_code, quantity, payload)
                    VALUES ('${PH}','move-in','','1012562',3,'{}');
                COMMIT;`),
            /ORDER_CYCLE_BALANCE_EXCEEDED/);
        await db.exec("ROLLBACK").catch(() => {});
        const { rows: none } = await db.query("SELECT count(*)::int n FROM pharmflow_receiving_transactions_v1 WHERE transaction_id LIKE 'move-%'");
        assert.equal(none[0].n, 0, "the whole operation rolls back");

        // Within the current cycle balance it succeeds, and other items/orderless rows are unaffected.
        await db.exec(`BEGIN;
            INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, item_code, quantity, payload)
                VALUES ('${PH}','move-ok','TO-B','1012562',-2,'{}');
            INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, item_code, quantity, payload)
                VALUES ('${PH}','orderless-neg','','1012562',-1,'{}');
            COMMIT;`);
        const { rows: bal } = await db.query(`SELECT public.pharmflow_order_cycle_item_balance_v1($1,$2,'1012562') b`,
            [PH, (await v4(db)).order_cycles["TO-B"].cycle_id]);
        assert.equal(Number(bal[0].b), 0);
        const { rows: old } = await db.query("SELECT quantity FROM pharmflow_receiving_transactions_v1 WHERE transaction_id='old-61'");
        assert.equal(Number(old[0].quantity), 61, "the earlier cycle row is untouched");
    } finally { await db.close(); }
});

test("backfill: an active order with earlier receipts starts at zero even if importedAt is old; receipts kept in LEGACY and listed for review", async () => {
    // importedAt (browser clock) deliberately points to the past: it must be ignored.
    const seed = `
        INSERT INTO pharmflow_active_order_manifest_v1 VALUES ('${PH}', '${manifestOf(["TO-OPEN"], "2026-01-01T00:00:00Z")}'::jsonb, 4, '2026-12-09T00:23:02Z', 7);
        INSERT INTO pharmflow_orders (pharmacy_id, order_number, status, uploaded_at, received_at)
            VALUES ('${PH}', 'TO-OPEN', 'uploaded', '2026-12-01T00:00:00Z', NULL);
        INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, item_code, quantity, payload, created_at) VALUES
            ('${PH}', 'unproven-1', 'TO-OPEN', 'X', 5, '{"k":1}', '2026-12-02T10:00:00Z'),
            ('${PH}', 'unproven-2', 'TO-OPEN', 'X', 3, '{}', '2026-12-08T10:00:00Z');`;
    const db = await database(seed);
    try {
        const page = await v4(db);
        assert.deepEqual(page.rows, [], "no unproven receipt is counted as current");
        const cycles = await cycleRows(db, "TO-OPEN");
        assert.deepEqual(cycles.map(c => [c.start_source, c.open, c.review_required, c.review_reason]),
            [["LEGACY", false, false, null], ["BACKFILL_UNRESOLVED", true, true, "UNPROVEN_EARLIER_RECEIPTS"]]);
        const review = (await db.query(`SELECT public.list_pharmflow_order_cycle_review_v1($1) j`, [PH])).rows[0].j;
        assert.deepEqual(review.map(r => [r.order_number, r.earlier_receipts, Number(r.earlier_quantity)]), [["TO-OPEN", 2, 8]]);
        const { rows } = await db.query("SELECT transaction_id, quantity, payload, order_cycle_id FROM pharmflow_receiving_transactions_v1 ORDER BY 1");
        assert.deepEqual(rows.map(r => [r.transaction_id, Number(r.quantity), r.payload, r.order_cycle_id]),
            [["unproven-1", 5, { k: 1 }, null], ["unproven-2", 3, {}, null]], "LEGACY rows unchanged, nothing deleted");
        // The balance guard cannot use them either.
        await assert.rejects(db.exec(`BEGIN; INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, item_code, quantity, payload) VALUES ('${PH}','mv','TO-OPEN','X',-1,'{}'); COMMIT;`), /ORDER_CYCLE_BALANCE_EXCEEDED/);
        await db.exec("ROLLBACK").catch(() => {});
        // New receipts after the migration count normally.
        await receipt(db, "fresh", "TO-OPEN", 1, "X");
        assert.deepEqual((await v4(db)).rows.map(r => r.transaction_id), ["fresh"]);
    } finally { await db.close(); }
});

test("backfill: receipts proven older than a recorded Finalize need no review; an active order without receipts is unaffected; non-active history goes to LEGACY", async () => {
    const seed = `
        INSERT INTO pharmflow_active_order_manifest_v1 VALUES ('${PH}', '${manifestOf(["TO-000528294", "TO-EMPTY"], "2099-01-01T00:00:00Z")}'::jsonb, 4, '2026-12-09T00:23:02Z', 7);
        INSERT INTO pharmflow_orders (pharmacy_id, order_number, status, uploaded_at, received_at)
            VALUES ('${PH}', 'TO-000528294', 'received', '2026-12-06T01:36:11Z', '2026-12-06T01:37:09Z');
        INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, item_code, quantity, payload, created_at) VALUES
            ('${PH}', 'old-cycle', 'TO-000528294', '1012562', 61, '{}', '2026-12-06T01:36:32Z'),
            ('${PH}', 'closed-order', 'TO-GONE', 'X', 2, '{}', '2026-11-01T00:00:00Z');`;
    const db = await database(seed);
    try {
        const page = await v4(db);
        assert.deepEqual(page.rows, []);
        assert.deepEqual((await cycleRows(db, "TO-000528294")).map(c => [c.start_source, c.open, c.review_required]),
            [["LEGACY", false, false], ["BACKFILL", true, false]]);
        assert.deepEqual((await cycleRows(db, "TO-EMPTY")).map(c => [c.start_source, c.open, c.review_required]),
            [["BACKFILL", true, false]], "no receipts: no LEGACY, no review");
        assert.deepEqual((await cycleRows(db, "TO-GONE")).map(c => [c.start_source, c.open]), [["LEGACY", false]]);
        assert.deepEqual((await db.query(`SELECT public.list_pharmflow_order_cycle_review_v1($1) j`, [PH])).rows[0].j, []);
        // Cycle starts are server time of the migration, never the (future) importedAt.
        const { rows } = await db.query("SELECT bool_and(started_at <= now()) ok FROM pharmflow_order_cycles_v1 WHERE ended_at IS NULL");
        assert.equal(rows[0].ok, true);
        const { rows: n } = await db.query("SELECT count(*)::int n FROM pharmflow_receiving_transactions_v1");
        assert.equal(n[0].n, 2);
    } finally { await db.close(); }
});

test("orders uploaded after the migration start at server time and are unaffected by the backfill", async () => {
    const db = await database();
    try {
        const before = (await db.query("SELECT now() t")).rows[0].t;
        await tick();
        await db.query(`INSERT INTO pharmflow_active_order_manifest_v1 VALUES ($1,$2::jsonb,1,now(),7)`, [PH, manifestOf(["TO-NEW"], "2001-01-01T00:00:00Z")]);
        await receipt(db, "n1", "TO-NEW", 4);
        const page = await v4(db);
        assert.deepEqual(page.rows.map(r => r.transaction_id), ["n1"]);
        const [c] = await cycleRows(db, "TO-NEW");
        assert.deepEqual([c.start_source, c.review_required], ["UPLOAD", false]);
        assert.ok(new Date(page.order_cycles["TO-NEW"].started_at) >= new Date(before), "server time, not importedAt");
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

test("manual Staging script: one transaction, refuses a second run, records version/name/statements like the CLI", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const manual = fs.readFileSync(path.join(__dirname, "../proposals/staging/20261209020000_receiving_order_cycle_identity_STAGING_MANUAL.sql"), "utf8");
    const body = fs.readFileSync(MIGRATIONS[2], "utf8");
    assert.ok(manual.includes(body.trimEnd()), "migration body is byte-identical to the repository file");
    assert.match(manual, /^BEGIN;$/m);
    assert.match(manual, /^COMMIT;$/m);
    assert.ok(manual.split("\n").filter(l => l.includes("zznoshzcyxmtwfbznjyr")).every(l => l.startsWith("--")), "Production ref appears only in a warning comment");

    const fresh = new PGlite();
    try {
        // Rebuild the pre-migration schema on a fresh database.
        await fresh.exec(`
            CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
            CREATE SCHEMA pharmflow_auth_private;
            CREATE FUNCTION pharmflow_auth_private.require_access(uuid, text, boolean, text, text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
            CREATE FUNCTION public.pharmflow_receiving_member_v2(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
            CREATE TABLE public.pharmflow_workspace_generation_v1 (pharmacy_id uuid PRIMARY KEY, generation bigint, reset_at timestamptz, reset_by uuid);
            CREATE TABLE public.pharmflow_active_order_manifest_v1 (pharmacy_id uuid PRIMARY KEY, manifest jsonb, revision bigint, updated_at timestamptz, workspace_generation bigint);
            CREATE TABLE public.pharmflow_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pharmacy_id uuid, order_number text, status text, uploaded_at timestamptz, received_at timestamptz);
            CREATE TABLE public.pharmflow_receiving_transactions_v1 (pharmacy_id uuid NOT NULL, transaction_id text NOT NULL, order_number text, item_code text, item_name text, gtin text, quantity numeric, source text, device_id text, occurred_at timestamptz, payload jsonb, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (pharmacy_id, transaction_id));
            CREATE SCHEMA supabase_migrations;
            CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text, created_by text, idempotency_key text UNIQUE, rollback text[]);`);
        await fresh.exec(HISTORY_STUBS + HISTORICAL_DELETE);
        await fresh.exec(fs.readFileSync(MIGRATIONS[0], "utf8"));
        await fresh.exec(fs.readFileSync(MIGRATIONS[1], "utf8"));
        await fresh.exec(manual);
        const { rows } = await fresh.query("SELECT version, name, statements FROM supabase_migrations.schema_migrations");
        assert.equal(rows.length, 1);
        assert.equal(rows[0].version, "20261209020000");
        assert.equal(rows[0].name, "receiving_order_cycle_identity");
        assert.deepEqual(rows[0].statements, [body]);
        await assert.rejects(fresh.exec(manual), /already applied/);
        await fresh.exec("ROLLBACK").catch(() => {});
        const { rows: after } = await fresh.query("SELECT count(*)::int n FROM supabase_migrations.schema_migrations");
        assert.equal(after[0].n, 1, "second run changed nothing");
    } finally { await fresh.close(); }
});

test("manual Staging script rolls back completely when any statement fails", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const manual = fs.readFileSync(path.join(__dirname, "../proposals/staging/20261209020000_receiving_order_cycle_identity_STAGING_MANUAL.sql"), "utf8");
    const db = new PGlite();
    try {
        // Missing ledger table: the body fails part-way.
        await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
            CREATE SCHEMA supabase_migrations;
            CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text, created_by text, idempotency_key text UNIQUE, rollback text[]);`);
        await assert.rejects(db.exec(manual));
        await db.exec("ROLLBACK").catch(() => {});
        const { rows } = await db.query("SELECT to_regclass('public.pharmflow_order_cycles_v1') t, (SELECT count(*)::int FROM supabase_migrations.schema_migrations) n");
        assert.deepEqual([rows[0].t, rows[0].n], [null, 0]);
    } finally { await db.close(); }
});
