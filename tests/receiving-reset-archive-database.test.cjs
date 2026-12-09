"use strict";
/* Reset Receipt Archive (owner approved 9 Dec 2026) against in-memory PGlite.
   The real repository bodies of atomic_reset_pharmflow_current_workspace_v4
   (same length as live Staging) and delete_all_pharmflow_historical_data_v2
   are loaded unchanged; only auth/permission helpers are stubbed.
   No remote database is touched. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const DIR = path.join(__dirname, "../supabase/migrations");
const RELEASE = fs.readFileSync(path.join(DIR, "20261025115032_authorization_permissions_release_20261025.sql"), "utf8");
const MIGRATIONS = [
    "20261209000000_receiving_workspace_delta_v4.sql",
    "20261209001447_receiving_workspace_delta_v4_single_snapshot.sql",
    "20261209020000_receiving_order_cycle_identity.sql"
].map(name => fs.readFileSync(path.join(DIR, name), "utf8"));
const PH = "00000000-0000-4000-8000-000000000084";
const P2 = "00000000-0000-4000-8000-000000000077";
const OTHER = "00000000-0000-4000-8000-000000000099";
const USER = "00000000-0000-4000-8000-0000000000aa";

function releaseFunction(name) {
    const a = RELEASE.indexOf("CREATE OR REPLACE FUNCTION public." + name);
    const c = RELEASE.indexOf("$function$", RELEASE.indexOf("AS $function$", a) + 13) + 10;
    return RELEASE.slice(a, c) + ";";
}

async function database() {
    const { PGlite } = await import("@electric-sql/pglite");
    const db = new PGlite();
    await db.exec(`
        CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
        CREATE SCHEMA auth;
        CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT '${USER}'::uuid $$;
        CREATE SCHEMA pharmflow_auth_private;
        CREATE FUNCTION pharmflow_auth_private.require_access(uuid, text, boolean, text, text)
        RETURNS void LANGUAGE plpgsql AS $$
        BEGIN IF $1 = '${OTHER}'::uuid THEN RAISE EXCEPTION 'PHARMFLOW_PERMISSION_DENIED' USING ERRCODE = '42501'; END IF; END; $$;
        CREATE FUNCTION pharmflow_auth_private.require_receiving_compat(uuid, text, boolean, text)
        RETURNS void LANGUAGE plpgsql AS $$
        BEGIN IF $1 = '${OTHER}'::uuid THEN RAISE EXCEPTION 'PHARMFLOW_PERMISSION_DENIED' USING ERRCODE = '42501'; END IF; END; $$;
        CREATE FUNCTION public.pharmflow_receiving_member_v2(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT $1 <> '${OTHER}'::uuid $$;
        CREATE FUNCTION public.pharmflow_manifest_member_v2(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT $1 <> '${OTHER}'::uuid $$;
        CREATE FUNCTION public.is_pharmacy_admin(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT $1 <> '${OTHER}'::uuid $$;
        CREATE TABLE public.pharmflow_workspace_generation_v1 (pharmacy_id uuid PRIMARY KEY, generation bigint, reset_at timestamptz, reset_by uuid, updated_at timestamptz);
        CREATE TABLE public.pharmflow_active_order_manifest_v1 (pharmacy_id uuid PRIMARY KEY, manifest jsonb, revision bigint, updated_at timestamptz, workspace_generation bigint);
        CREATE TABLE public.pharmflow_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pharmacy_id uuid, order_number text, status text, uploaded_at timestamptz, received_at timestamptz);
        CREATE TABLE public.pharmflow_order_source_items (pharmacy_id uuid, order_number text, item_code text);
        CREATE TABLE public.pharmflow_finalized_archives_v1 (pharmacy_id uuid, archive_id text, order_numbers text[], closed_at timestamptz, archive_payload jsonb, created_by uuid, created_at timestamptz DEFAULT now());
        CREATE TABLE public.pharmflow_needs_review_v2 (pharmacy_id uuid, workflow text, status text, photo_path text, updated_at timestamptz);
        CREATE TABLE public.pharmflow_cloud_transactions (pharmacy_id uuid);
        CREATE TABLE public.pharmflow_cloud_workspaces (pharmacy_id uuid);
        CREATE FUNCTION public.clear_pharmflow_cloud_workspace(p_pharmacy_id uuid) RETURNS void LANGUAGE sql AS $$
            DELETE FROM public.pharmflow_cloud_transactions WHERE pharmacy_id = p_pharmacy_id;
            DELETE FROM public.pharmflow_cloud_workspaces WHERE pharmacy_id = p_pharmacy_id; $$;
        CREATE TABLE public.pharmflow_receiving_transactions_v1 (
            pharmacy_id uuid NOT NULL, transaction_id text NOT NULL, order_number text,
            item_code text, item_name text, gtin text, quantity numeric, source text,
            device_id text, occurred_at timestamptz, payload jsonb,
            created_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (pharmacy_id, transaction_id));
        INSERT INTO public.pharmflow_workspace_generation_v1 (pharmacy_id, generation) VALUES ('${PH}', 0), ('${P2}', 0);
    `);
    await db.exec(releaseFunction("atomic_reset_pharmflow_current_workspace_v4"));
    await db.exec(releaseFunction("delete_all_pharmflow_historical_data_v2"));
    for (const sql of MIGRATIONS) await db.exec(sql);
    return db;
}

const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const manifestOf = orders => JSON.stringify({ orderFiles: orders.map((o, i) => ({ id: `f${i}`, documentId: o })) });
async function saveManifest(db, orders, pharmacy = PH) {
    await db.query(`INSERT INTO pharmflow_active_order_manifest_v1 VALUES ($1,$2::jsonb,1,now(),0)
        ON CONFLICT (pharmacy_id) DO UPDATE SET manifest=excluded.manifest, revision=pharmflow_active_order_manifest_v1.revision+1, updated_at=now()`,
        [pharmacy, manifestOf(orders)]);
}
async function receipt(db, id, order, qty = 1, pharmacy = PH, extra = {}) {
    await db.query(`INSERT INTO pharmflow_receiving_transactions_v1
        (pharmacy_id, transaction_id, order_number, item_code, item_name, gtin, quantity, source, device_id, occurred_at, payload, created_at)
        VALUES ($1,$2,$3,'1012562','Item name','06281100',$4,'SCAN','DEVICE-7','2026-12-08T10:00:00Z',$5::jsonb, clock_timestamp())`,
        [pharmacy, id, order, qty, JSON.stringify({ note: "original", ...extra })]);
}
const reset = (db, pharmacy = PH) => db.query(`SELECT public.atomic_reset_pharmflow_current_workspace_v4($1,'RESET CURRENT WORKSPACE') j`, [pharmacy]);
const archived = async (db, where = "true") => (await db.query(`SELECT * FROM pharmflow_receiving_reset_archive_v1 WHERE ${where} ORDER BY transaction_id`)).rows;
async function v4(db, pharmacy = PH) {
    return (await db.query("SELECT public.list_pharmflow_workspace_transactions_delta_v4($1,NULL,NULL,1000,NULL) j", [pharmacy])).rows[0].j;
}

test("Reset still clears the Current Workspace, and archives every deleted receipt exactly once with all fields and its cycle", async () => {
    const db = await database();
    try {
        await receipt(db, "legacy", "TO-1", 9);          // before any cycle exists -> NO_CYCLE
        await tick();
        await saveManifest(db, ["TO-1"]);
        await tick();
        await receipt(db, "stamped", "TO-1", 4, PH, { k: [1, 2] });
        await receipt(db, "orderless", "", 2);
        await receipt(db, "theirs", "TO-1", 5, P2);
        const before = (await db.query("SELECT to_jsonb(t) r FROM pharmflow_receiving_transactions_v1 t WHERE pharmacy_id=$1 ORDER BY transaction_id", [PH])).rows.map(x => x.r);
        const cycle = (await v4(db)).order_cycles["TO-1"].cycle_id;

        const result = (await reset(db)).rows[0].j;
        assert.equal(result.receiving_transactions_deleted, 3, "Reset deletes exactly what it deleted before");
        const { rows: left } = await db.query("SELECT transaction_id FROM pharmflow_receiving_transactions_v1 ORDER BY 1");
        assert.deepEqual(left.map(r => r.transaction_id), ["theirs"], "Current Workspace cleared; other pharmacy untouched");
        assert.deepEqual((await v4(db)).rows, [], "V4 sees nothing after Reset");

        const rows = await archived(db);
        assert.equal(rows.length, 3);
        assert.deepEqual(rows.map(r => r.original_row), before, "every original field preserved, byte for byte");
        assert.deepEqual(rows.map(r => [r.transaction_id, r.cycle_attribution, r.order_cycle_id]),
            [["legacy", "NO_CYCLE", null], ["orderless", "ORDERLESS", null], ["stamped", "STAMPED", cycle]]);
        assert.ok(rows.every(r => Number(r.reset_generation) === Number(result.generation) && r.reset_by === USER && r.pharmacy_id === PH));
        const stamped = rows.find(r => r.transaction_id === "stamped");
        assert.deepEqual([stamped.item_code, stamped.item_name, stamped.gtin, Number(stamped.quantity), stamped.source, stamped.device_id],
            ["1012562", "Item name", "06281100", 4, "SCAN", "DEVICE-7"]);
        const { rows: c } = await db.query("SELECT end_reason FROM pharmflow_order_cycles_v1 WHERE cycle_id=$1", [cycle]);
        assert.equal(c[0].end_reason, "RESET");
    } finally { await db.close(); }
});

test("legacy rows written before cycle identity are attributed by cycle window", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-W"]);
        await tick();
        // Simulate a pre-migration row: insert, then clear the stamp (as rows written before the column existed).
        await receipt(db, "pre", "TO-W", 3);
        await db.query("ALTER TABLE pharmflow_receiving_transactions_v1 DISABLE TRIGGER USER");
        await db.query("UPDATE pharmflow_receiving_transactions_v1 SET order_cycle_id=NULL WHERE transaction_id='pre'");
        await db.query("ALTER TABLE pharmflow_receiving_transactions_v1 ENABLE TRIGGER USER");
        const cycle = (await v4(db)).order_cycles["TO-W"].cycle_id;
        await reset(db);
        const [row] = await archived(db);
        assert.deepEqual([row.cycle_attribution, row.order_cycle_id], ["CYCLE_WINDOW", cycle]);
    } finally { await db.close(); }
});

test("ordinary ledger deletion, single-order deletion and Delete All Historical Data never archive", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-1", "TO-2"]);
        await receipt(db, "a", "TO-1");
        await receipt(db, "b", "TO-2");
        await receipt(db, "h", "TO-H");
        await db.query("DELETE FROM pharmflow_receiving_transactions_v1 WHERE transaction_id='a'");
        await db.query("DELETE FROM pharmflow_receiving_transactions_v1 WHERE pharmacy_id=$1 AND order_number='TO-2'", [PH]);
        await db.query(`INSERT INTO pharmflow_orders (pharmacy_id, order_number, status, received_at) VALUES ($1,'TO-H','received',now())`, [PH]);
        const out = (await db.query(`SELECT public.delete_all_pharmflow_historical_data_v2($1,'DELETE ALL HISTORICAL DATA') j`, [PH])).rows[0].j;
        assert.equal(out.historical_receiving_transactions_deleted, 1);
        assert.deepEqual(await archived(db), []);
        // A generation update that is not a Reset (no increment + reset_at change) leaves no marker.
        await db.query("UPDATE pharmflow_workspace_generation_v1 SET updated_at=now() WHERE pharmacy_id=$1", [PH]);
        await db.query("UPDATE pharmflow_workspace_generation_v1 SET reset_at=now() WHERE pharmacy_id=$1", [PH]);
        await db.query("INSERT INTO pharmflow_workspace_generation_v1 (pharmacy_id, generation) VALUES ($1, 0)", [OTHER]);
        await receipt(db, "c", "TO-1");
        await db.query("DELETE FROM pharmflow_receiving_transactions_v1 WHERE transaction_id='c'");
        assert.deepEqual(await archived(db), []);
        const { rows } = await db.query("SELECT count(*)::int n FROM pharmflow_receiving_private.reset_markers_v1");
        assert.equal(rows[0].n, 0);
    } finally { await db.close(); }
});

test("the marker is transaction-bound: deletes after the Reset transaction, or in another transaction, are not archived", async () => {
    const db = await database();
    try {
        await receipt(db, "r1", "");
        await reset(db);
        assert.equal((await archived(db)).length, 1);
        // Same pharmacy, later transactions (even within the same second): no archive.
        await receipt(db, "after", "");
        await db.query("DELETE FROM pharmflow_receiving_transactions_v1 WHERE transaction_id='after'");
        await db.exec(`BEGIN; INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, quantity, payload) VALUES ('${PH}','tx2','',1,'{}');
            DELETE FROM pharmflow_receiving_transactions_v1 WHERE transaction_id='tx2'; COMMIT;`);
        assert.deepEqual((await archived(db)).map(r => r.transaction_id), ["r1"]);
        // A second Reset archives only its own rows, with its own generation.
        await receipt(db, "r2", "");
        await reset(db);
        const rows = await archived(db);
        assert.deepEqual(rows.map(r => [r.transaction_id, Number(r.reset_generation)]), [["r1", 1], ["r2", 2]]);
        const { rows: m } = await db.query("SELECT count(DISTINCT reset_xact)::int n FROM pharmflow_receiving_private.reset_markers_v1");
        assert.equal(m[0].n, 2);
    } finally { await db.close(); }
});

test("a Reset that fails and rolls back leaves no archive rows and no marker", async () => {
    const db = await database();
    try {
        await receipt(db, "keep", "TO-1");
        await db.exec(`CREATE OR REPLACE FUNCTION public.clear_pharmflow_cloud_workspace(p_pharmacy_id uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'cloud clear failed'; END; $$;`);
        await assert.rejects(reset(db), /cloud clear failed/);
        assert.deepEqual(await archived(db), []);
        const { rows } = await db.query("SELECT (SELECT count(*)::int FROM pharmflow_receiving_private.reset_markers_v1) m, (SELECT count(*)::int FROM pharmflow_receiving_transactions_v1) t");
        assert.deepEqual([rows[0].m, rows[0].t], [0, 1], "the ledger row is still there, nothing archived");
    } finally { await db.close(); }
});

test("a first-ever Reset (generation row created by the Reset itself) is archived", async () => {
    const db = await database();
    try {
        await db.query("DELETE FROM pharmflow_workspace_generation_v1 WHERE pharmacy_id=$1", [PH]);
        await receipt(db, "first", "");
        await reset(db);
        assert.deepEqual((await archived(db)).map(r => [r.transaction_id, Number(r.reset_generation)]), [["first", 1]]);
    } finally { await db.close(); }
});

test("re-upload after Reset starts a new cycle at zero; the archive never feeds V4, balances or counters", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-Z"]);
        await receipt(db, "old", "TO-Z", 61);
        const first = (await v4(db)).order_cycles["TO-Z"].cycle_id;
        await reset(db);
        await saveManifest(db, ["TO-Z"]);
        const page = await v4(db);
        assert.notEqual(page.order_cycles["TO-Z"].cycle_id, first);
        assert.deepEqual(page.rows, []);
        await receipt(db, "new", "TO-Z", 2);
        const cycle = (await v4(db)).order_cycles["TO-Z"].cycle_id;
        const { rows } = await db.query("SELECT public.pharmflow_order_cycle_item_balance_v1($1,$2,'1012562') b", [PH, cycle]);
        assert.equal(Number(rows[0].b), 2, "archived 61 is not part of the balance");
        await assert.rejects(db.exec(`BEGIN; INSERT INTO pharmflow_receiving_transactions_v1 (pharmacy_id, transaction_id, order_number, item_code, quantity, payload) VALUES ('${PH}','mv','TO-Z','1012562',-3,'{}'); COMMIT;`), /ORDER_CYCLE_BALANCE_EXCEEDED/);
        await db.exec("ROLLBACK").catch(() => {});
        const v4src = (await db.query("SELECT prosrc FROM pg_proc WHERE proname='list_pharmflow_workspace_transactions_delta_v4'")).rows[0].prosrc;
        assert.doesNotMatch(v4src, /reset_archive/);
    } finally { await db.close(); }
});

test("archive read RPC: paginated, filtered, pharmacy-isolated and permission-checked; tables closed to clients", async () => {
    const db = await database();
    try {
        for (let i = 0; i < 5; i++) await receipt(db, `p${i}`, i < 3 ? "TO-A" : "TO-B");
        await receipt(db, "x", "TO-A", 1, P2);
        await reset(db);
        await reset(db, P2);
        const call = (args) => db.query(`SELECT public.list_pharmflow_reset_receipt_archive_v1($1,$2,NULL,NULL,$3,$4,$5) j`, args).then(r => r.rows[0].j);
        const p1 = await call([PH, null, null, null, 2]);
        assert.equal(p1.row_count, 2);
        assert.equal(p1.has_more, true);
        const p2 = await call([PH, null, p1.next_cursor.archived_at, p1.next_cursor.archive_id, 2]);
        const p3 = await call([PH, null, p2.next_cursor.archived_at, p2.next_cursor.archive_id, 2]);
        const ids = [...p1.rows, ...p2.rows, ...p3.rows].map(r => r.transaction_id).sort();
        assert.deepEqual(ids, ["p0", "p1", "p2", "p3", "p4"], "all rows, no duplicates, other pharmacy excluded");
        assert.deepEqual((await call([PH, " to-a ", null, null, 100])).rows.map(r => r.transaction_id).sort(), ["p0", "p1", "p2"]);
        await assert.rejects(call([OTHER, null, null, null, 10]), /PHARMFLOW_PERMISSION_DENIED/);
        for (const t of ["pharmflow_receiving_reset_archive_v1", "reset_markers_v1"]) {
            const { rows } = await db.query(`SELECT relrowsecurity FROM pg_class WHERE relname=$1`, [t]);
            assert.equal(rows[0].relrowsecurity, true);
            const { rows: g } = await db.query(`SELECT grantee FROM information_schema.role_table_grants WHERE table_name=$1 AND grantee IN ('anon','authenticated')`, [t]);
            assert.deepEqual(g, []);
        }
        const { rows: ex } = await db.query(`SELECT has_function_privilege('anon','public.list_pharmflow_reset_receipt_archive_v1(uuid,text,timestamptz,timestamptz,timestamptz,uuid,integer)','EXECUTE') a,
            has_function_privilege('authenticated','public.list_pharmflow_reset_receipt_archive_v1(uuid,text,timestamptz,timestamptz,timestamptz,uuid,integer)','EXECUTE') b`);
        assert.deepEqual([ex[0].a, ex[0].b], [false, true]);
    } finally { await db.close(); }
});

test("Delete All Historical Data removes this pharmacy's Reset archive (verified), keeps other pharmacies' archive", async () => {
    const db = await database();
    try {
        await receipt(db, "a", "");
        await receipt(db, "b", "", 1, P2);
        await reset(db);
        await reset(db, P2);
        const out = (await db.query(`SELECT public.delete_all_pharmflow_historical_data_v2($1,'DELETE ALL HISTORICAL DATA') j`, [PH])).rows[0].j;
        assert.equal(out.reset_receipt_archive_deleted, 1);
        assert.equal(out.remaining_reset_receipt_archive, 0);
        assert.deepEqual((await archived(db)).map(r => r.pharmacy_id), [P2]);
        await assert.rejects(db.query(`SELECT public.delete_all_pharmflow_historical_data_v2($1,'DELETE ALL HISTORICAL DATA')`, [OTHER]), /PHARMFLOW_PERMISSION_DENIED/);
    } finally { await db.close(); }
});

test("migration stops (nothing applied) if the deployed historical-delete function differs from the repository", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const db = await database();
    await db.close();
    const fresh = new PGlite();
    try {
        await fresh.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
            CREATE FUNCTION public.delete_all_pharmflow_historical_data_v2(p_pharmacy_id uuid, p_confirmation text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;`);
        const manual = fs.readFileSync(path.join(__dirname, "../proposals/staging/20261209020000_receiving_order_cycle_identity_STAGING_MANUAL.sql"), "utf8");
        const guard = MIGRATIONS[2].slice(MIGRATIONS[2].indexOf("-- 8. Delete All Historical Data"));
        const doBlock = guard.slice(guard.indexOf("DO $$"), guard.indexOf("$$;", guard.indexOf("DO $$")) + 3);
        await assert.rejects(fresh.exec(doBlock), /differs from the repository version/);
        assert.ok(manual.includes(MIGRATIONS[2].trimEnd()));
    } finally { await fresh.close(); }
});

test("RESET end reason uses the same transaction-bound marker; reset_at = now() alone is not a Reset", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-N"]);
        // Same transaction sets reset_at = now() WITHOUT a generation increment, then removes the order.
        await db.exec(`BEGIN;
            UPDATE pharmflow_workspace_generation_v1 SET reset_at=now() WHERE pharmacy_id='${PH}';
            DELETE FROM pharmflow_active_order_manifest_v1 WHERE pharmacy_id='${PH}';
            COMMIT;`);
        let { rows } = await db.query("SELECT end_reason FROM pharmflow_order_cycles_v1 WHERE order_number='TO-N' ORDER BY started_at");
        assert.deepEqual(rows.map(r => r.end_reason), ["CLOSED"]);
        // Another pharmacy's Reset in the same transaction does not make this pharmacy's exit a RESET.
        await saveManifest(db, ["TO-N"]);
        await db.exec(`BEGIN;
            UPDATE pharmflow_workspace_generation_v1 SET generation=generation+1, reset_at=now() WHERE pharmacy_id='${P2}';
            DELETE FROM pharmflow_active_order_manifest_v1 WHERE pharmacy_id='${PH}';
            COMMIT;`);
        ({ rows } = await db.query("SELECT end_reason FROM pharmflow_order_cycles_v1 WHERE order_number='TO-N' ORDER BY started_at"));
        assert.deepEqual(rows.map(r => r.end_reason), ["CLOSED", "CLOSED"]);
        // The real Reset is RESET.
        await saveManifest(db, ["TO-N"]);
        await reset(db);
        ({ rows } = await db.query("SELECT end_reason FROM pharmflow_order_cycles_v1 WHERE order_number='TO-N' ORDER BY started_at"));
        assert.deepEqual(rows.map(r => r.end_reason), ["CLOSED", "CLOSED", "RESET"]);
    } finally { await db.close(); }
});

test("archive RPC returns every original field (original_row) exactly as stored", async () => {
    const db = await database();
    try {
        await saveManifest(db, ["TO-O"]);
        await receipt(db, "o1", "TO-O", 3, PH, { nested: { a: 1 }, list: ["x"] });
        const original = (await db.query("SELECT to_jsonb(t) r FROM pharmflow_receiving_transactions_v1 t WHERE transaction_id='o1'")).rows[0].r;
        await reset(db);
        const page = (await db.query(`SELECT public.list_pharmflow_reset_receipt_archive_v1($1) j`, [PH])).rows[0].j;
        assert.equal(page.row_count, 1);
        assert.deepEqual(page.rows[0].original_row, original);
        assert.deepEqual(Object.keys(page.rows[0].original_row).sort(), Object.keys(original).sort());
    } finally { await db.close(); }
});

test("Delete All Historical Data across three pharmacies: only the target's archive is removed, nothing is re-archived, others untouched", async () => {
    const db = await database();
    const P3 = "00000000-0000-4000-8000-000000000066";
    try {
        await db.query("INSERT INTO pharmflow_workspace_generation_v1 (pharmacy_id, generation) VALUES ($1, 0)", [P3]);
        for (const [ph, n] of [[PH, 3], [P2, 2], [P3, 4]]) {
            for (let i = 0; i < n; i++) await receipt(db, `${ph.slice(-2)}-${i}`, i % 2 ? "TO-H" : "", 1, ph);
            await reset(db, ph);
        }
        // Historical ledger rows that Delete All Historical Data will delete (not a Reset).
        for (const ph of [PH, P2, P3]) {
            await receipt(db, `${ph.slice(-2)}-hist`, "TO-H", 1, ph);
            await db.query(`INSERT INTO pharmflow_orders (pharmacy_id, order_number, status, received_at) VALUES ($1,'TO-H','received',now())`, [ph]);
        }
        const count = async () => Object.fromEntries((await db.query(
            "SELECT pharmacy_id, count(*)::int n FROM pharmflow_receiving_reset_archive_v1 GROUP BY 1")).rows.map(r => [r.pharmacy_id, r.n]));
        assert.deepEqual(await count(), { [PH]: 3, [P2]: 2, [P3]: 4 });
        const snapshotOthers = (await db.query("SELECT to_jsonb(a) r FROM pharmflow_receiving_reset_archive_v1 a WHERE pharmacy_id<>$1 ORDER BY archive_id", [PH])).rows;

        const out = (await db.query(`SELECT public.delete_all_pharmflow_historical_data_v2($1,'DELETE ALL HISTORICAL DATA') j`, [PH])).rows[0].j;
        assert.equal(out.reset_receipt_archive_deleted, 3);
        assert.equal(out.historical_receiving_transactions_deleted, 1);
        assert.deepEqual(await count(), { [P2]: 2, [P3]: 4 }, "target archive gone, nothing re-archived");
        const after = (await db.query("SELECT to_jsonb(a) r FROM pharmflow_receiving_reset_archive_v1 a WHERE pharmacy_id<>$1 ORDER BY archive_id", [PH])).rows;
        assert.deepEqual(after, snapshotOthers, "other pharmacies' archive rows are byte-identical");
        const { rows: ledger } = await db.query("SELECT pharmacy_id FROM pharmflow_receiving_transactions_v1 ORDER BY 1");
        assert.deepEqual(ledger.map(r => r.pharmacy_id), [P3, P2].sort(), "other pharmacies' ledgers untouched");

        // Second pharmacy, then a repeat on the target: still isolated, idempotent.
        const out2 = (await db.query(`SELECT public.delete_all_pharmflow_historical_data_v2($1,'DELETE ALL HISTORICAL DATA') j`, [P2])).rows[0].j;
        assert.equal(out2.reset_receipt_archive_deleted, 2);
        const again = (await db.query(`SELECT public.delete_all_pharmflow_historical_data_v2($1,'DELETE ALL HISTORICAL DATA') j`, [PH])).rows[0].j;
        assert.equal(again.reset_receipt_archive_deleted, 0);
        assert.deepEqual(await count(), { [P3]: 4 });
    } finally { await db.close(); }
});

test("a real Reset records RESET even for an order already received/finalized; Finalize and Close keep their reasons", async () => {
    const db = await database();
    try {
        // Completed earlier in this cycle (registry received), still active when Reset runs.
        await saveManifest(db, ["TO-DONE", "TO-OPEN"]);
        await tick();
        await receipt(db, "d1", "TO-DONE", 5);
        await db.query(`INSERT INTO pharmflow_orders (pharmacy_id, order_number, status, uploaded_at, received_at) VALUES ($1,'TO-DONE','received',now(),clock_timestamp())`, [PH]);
        await reset(db);
        const { rows } = await db.query("SELECT order_number, end_reason FROM pharmflow_order_cycles_v1 WHERE pharmacy_id=$1 ORDER BY order_number", [PH]);
        assert.deepEqual(rows.map(r => [r.order_number, r.end_reason]), [["TO-DONE", "RESET"], ["TO-OPEN", "RESET"]]);
        assert.deepEqual((await archived(db)).map(r => r.transaction_id), ["d1"]);

        // Normal Finalize (no Reset) stays FINALIZED; normal Close stays CLOSED.
        await saveManifest(db, ["TO-F", "TO-C"]);
        await tick();
        await db.query(`UPDATE pharmflow_orders SET received_at=clock_timestamp() WHERE pharmacy_id=$1 AND order_number='TO-DONE'`, [PH]);
        await db.query(`INSERT INTO pharmflow_orders (pharmacy_id, order_number, status, uploaded_at, received_at) VALUES ($1,'TO-F','received',now(),clock_timestamp())`, [PH]);
        await saveManifest(db, ["TO-F"]);                       // Close TO-C
        await db.query("DELETE FROM pharmflow_active_order_manifest_v1 WHERE pharmacy_id=$1", [PH]); // Finalize TO-F
        const { rows: r2 } = await db.query("SELECT order_number, end_reason FROM pharmflow_order_cycles_v1 WHERE order_number IN ('TO-F','TO-C') ORDER BY order_number");
        assert.deepEqual(r2.map(r => [r.order_number, r.end_reason]), [["TO-C", "CLOSED"], ["TO-F", "FINALIZED"]]);
    } finally { await db.close(); }
});

test("Reset marker: normal first-time initialization and ordinary updates never mark; only the real Reset (first or later) marks and archives", async () => {
    const db = await database();
    const P4 = "00000000-0000-4000-8000-000000000055";
    const markers = async () => (await db.query("SELECT pharmacy_id, generation FROM pharmflow_receiving_private.reset_markers_v1 ORDER BY created_at, generation")).rows.map(r => [r.pharmacy_id, Number(r.generation)]);
    try {
        // Normal initialization, exactly as save/patch/close paths do it.
        await db.query("INSERT INTO pharmflow_workspace_generation_v1 (pharmacy_id, generation) VALUES ($1, 0) ON CONFLICT (pharmacy_id) DO NOTHING", [P4]);
        await db.query("INSERT INTO pharmflow_workspace_generation_v1 (pharmacy_id, generation) VALUES ($1, 0) ON CONFLICT (pharmacy_id) DO NOTHING", [P4]);
        // Ordinary updates: timestamps, reset_at without increment, increment without reset_at, a jump of two.
        await db.query("UPDATE pharmflow_workspace_generation_v1 SET updated_at=now() WHERE pharmacy_id=$1", [P4]);
        await db.query("UPDATE pharmflow_workspace_generation_v1 SET reset_at=now() WHERE pharmacy_id=$1", [P4]);
        await db.query("UPDATE pharmflow_workspace_generation_v1 SET generation=generation+1 WHERE pharmacy_id=$1", [P4]);
        await db.query("UPDATE pharmflow_workspace_generation_v1 SET generation=generation+2, reset_at=clock_timestamp() WHERE pharmacy_id=$1", [P4]);
        // An initial row that is not a Reset shape (generation 0 with reset_at, or generation 5).
        await db.query("INSERT INTO pharmflow_workspace_generation_v1 (pharmacy_id, generation, reset_at) VALUES ('00000000-0000-4000-8000-000000000044', 0, now())");
        await db.query("INSERT INTO pharmflow_workspace_generation_v1 (pharmacy_id, generation, reset_at) VALUES ('00000000-0000-4000-8000-000000000033', 5, now())");
        assert.deepEqual(await markers(), []);
        await receipt(db, "keep", "", 1, P4);
        await db.query("DELETE FROM pharmflow_receiving_transactions_v1 WHERE transaction_id='keep'");
        assert.deepEqual(await archived(db), [], "no archive outside a Reset");

        // First-ever Reset of a pharmacy with no generation row (INSERT generation 1), then a later Reset (UPDATE +1).
        const P5 = "00000000-0000-4000-8000-000000000022";
        await receipt(db, "first", "", 1, P5);
        await reset(db, P5);
        await receipt(db, "second", "", 1, P5);
        await reset(db, P5);
        assert.deepEqual(await markers(), [[P5, 1], [P5, 2]]);
        assert.deepEqual((await archived(db)).map(r => [r.transaction_id, Number(r.reset_generation)]), [["first", 1], ["second", 2]]);
    } finally { await db.close(); }
});
