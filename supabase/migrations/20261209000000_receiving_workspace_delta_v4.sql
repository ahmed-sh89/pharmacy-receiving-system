-- PharmFlow Delta V4: current-workspace receiving ledger read with safe_cursor.
--
-- Additive and read-only. V3 (list_pharmflow_cloud_transactions_delta_v3),
-- every table, index, RLS policy, grant and write function stay unchanged.
--
-- Scope (computed server-side, never from client-supplied order numbers):
--   * rows whose order_number is an order in this pharmacy's Active Order
--     Manifest (normalized like js/orders.js normalizeOrderNumber), and
--   * every row without an order (Unassigned, its corrections, legacy
--     orderless rows) with no time limit.
-- Closed-order rows stay in the table and are simply not returned.
--
-- safe_cursor: pg_stat_activity is read BEFORE the row snapshot. Any row the
-- row snapshot cannot see was inserted by a transaction that was either in
-- progress at that moment (created_at = its xact_start >= horizon) or started
-- later (created_at > horizon). Resuming the next pass at the horizon
-- therefore never loses a late commit; re-read rows are deduplicated by
-- transaction_id (primary key and client index). VOLATILE is required so the
-- row query takes its own snapshot after the horizon is computed.
--
-- Rollback: DROP FUNCTION public.list_pharmflow_workspace_transactions_delta_v4(uuid,timestamptz,text,integer,timestamptz);

CREATE OR REPLACE FUNCTION public.list_pharmflow_workspace_transactions_delta_v4(
    p_pharmacy_id uuid,
    p_after_created_at timestamptz DEFAULT NULL,
    p_after_transaction_id text DEFAULT NULL,
    p_limit integer DEFAULT 1000,
    p_pass_horizon timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_limit integer := greatest(1, least(coalesce(p_limit, 1000), 2000));
    v_horizon timestamptz;
    v_hidden integer;
    v_manifest jsonb;
    v_revision bigint;
    v_manifest_generation bigint;
    v_generation bigint;
    v_active text[];
    v_rows jsonb;
    v_count integer;
    v_last_created timestamptz;
    v_last_id text;
    v_result jsonb;
BEGIN
    PERFORM pharmflow_auth_private.require_access(
        p_pharmacy_id, 'RECEIVING', false,
        'list_pharmflow_workspace_transactions_delta_v4', NULL
    );
    IF NOT public.pharmflow_receiving_member_v2(p_pharmacy_id) THEN
        RAISE EXCEPTION 'Pharmacy access required';
    END IF;

    -- Step A: horizon from transactions in progress, before the row snapshot.
    SELECT count(*) FILTER (WHERE a.query = '<insufficient privilege>'),
           least(pg_catalog.clock_timestamp(), min(a.xact_start))
      INTO v_hidden, v_horizon
      FROM pg_catalog.pg_stat_activity a
     WHERE a.datname = pg_catalog.current_database()
       AND a.pid <> pg_catalog.pg_backend_pid()
       AND a.backend_type NOT IN ('walsender', 'autovacuum worker', 'autovacuum launcher');
    IF v_hidden > 0 THEN
        -- Fail closed: an invisible transaction could hide a late commit.
        RAISE EXCEPTION 'Receiving sync horizon unavailable';
    END IF;
    v_horizon := least(coalesce(v_horizon, pg_catalog.clock_timestamp()),
                       coalesce(p_pass_horizon, 'infinity'::timestamptz));

    -- Step B1: active order set, manifest revision and generation, read
    -- together after the horizon. The rows below are filtered by exactly this
    -- set, and the revision returned is the one that produced it; if the
    -- manifest changes afterwards, the client sees a new revision next time
    -- and restarts its pass.
    SELECT
        (SELECT mm.manifest
           FROM public.pharmflow_active_order_manifest_v1 mm
          WHERE mm.pharmacy_id = p_pharmacy_id),
        (SELECT mm.revision
           FROM public.pharmflow_active_order_manifest_v1 mm
          WHERE mm.pharmacy_id = p_pharmacy_id),
        (SELECT mm.workspace_generation
           FROM public.pharmflow_active_order_manifest_v1 mm
          WHERE mm.pharmacy_id = p_pharmacy_id),
        (SELECT gg.generation
           FROM public.pharmflow_workspace_generation_v1 gg
          WHERE gg.pharmacy_id = p_pharmacy_id)
      INTO v_manifest, v_revision, v_manifest_generation, v_generation;
    SELECT coalesce(pg_catalog.array_agg(DISTINCT x.o ORDER BY x.o), '{}'::text[])
      INTO v_active
      FROM (
        SELECT pg_catalog.upper(pg_catalog.regexp_replace(
                   coalesce(nullif(f.value->>'documentId', ''), f.value->>'orderNumber', ''),
                   '\s+', '', 'g')) AS o
          FROM pg_catalog.jsonb_array_elements(
                   CASE WHEN pg_catalog.jsonb_typeof(v_manifest->'orderFiles') = 'array'
                        THEN v_manifest->'orderFiles' ELSE '[]'::jsonb END) f
      ) x
     WHERE x.o <> '';

    -- Step B2: rows (new snapshot, taken after the horizon). The scoped rows
    -- are materialized before sorting so a generic plan cannot walk the whole
    -- pharmacy ledger in cursor order (measured read-only on Production:
    -- 112 ms cold instead of 960 ms, 2 ms for a delta). Two statements keep
    -- the keyset condition usable as an index condition.
    IF p_after_created_at IS NULL THEN
        WITH scoped AS MATERIALIZED (
            SELECT t.transaction_id, t.order_number, t.item_code, t.item_name, t.gtin,
                   t.quantity, t.source, t.device_id, t.occurred_at, t.payload, t.created_at
              FROM public.pharmflow_receiving_transactions_v1 t
             WHERE t.pharmacy_id = p_pharmacy_id
               AND (coalesce(pg_catalog.btrim(t.order_number), '') = ''
                    OR pg_catalog.upper(pg_catalog.regexp_replace(t.order_number, '\s+', '', 'g'))
                       = ANY (v_active))
        ), page AS (
            SELECT * FROM scoped ORDER BY created_at, transaction_id LIMIT v_limit
        )
        SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'transaction_id', p.transaction_id, 'order_number', p.order_number,
               'item_code', p.item_code, 'item_name', p.item_name, 'gtin', p.gtin,
               'quantity', p.quantity, 'source', p.source, 'device_id', p.device_id,
               'occurred_at', p.occurred_at, 'payload', p.payload,
               'sync_created_at', p.created_at)
               ORDER BY p.created_at, p.transaction_id), '[]'::jsonb),
           count(*),
           max(p.created_at)
          INTO v_rows, v_count, v_last_created
          FROM page p;
    ELSE
        WITH scoped AS MATERIALIZED (
            SELECT t.transaction_id, t.order_number, t.item_code, t.item_name, t.gtin,
                   t.quantity, t.source, t.device_id, t.occurred_at, t.payload, t.created_at
              FROM public.pharmflow_receiving_transactions_v1 t
             WHERE t.pharmacy_id = p_pharmacy_id
               AND (t.created_at, t.transaction_id)
                   > (p_after_created_at, coalesce(p_after_transaction_id, ''))
               AND (coalesce(pg_catalog.btrim(t.order_number), '') = ''
                    OR pg_catalog.upper(pg_catalog.regexp_replace(t.order_number, '\s+', '', 'g'))
                       = ANY (v_active))
        ), page AS (
            SELECT * FROM scoped ORDER BY created_at, transaction_id LIMIT v_limit
        )
        SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'transaction_id', p.transaction_id, 'order_number', p.order_number,
               'item_code', p.item_code, 'item_name', p.item_name, 'gtin', p.gtin,
               'quantity', p.quantity, 'source', p.source, 'device_id', p.device_id,
               'occurred_at', p.occurred_at, 'payload', p.payload,
               'sync_created_at', p.created_at)
               ORDER BY p.created_at, p.transaction_id), '[]'::jsonb),
           count(*),
           max(p.created_at)
          INTO v_rows, v_count, v_last_created
          FROM page p;
    END IF;
    IF v_count > 0 THEN
        v_last_id := v_rows->(v_count - 1)->>'transaction_id';
    END IF;

    v_result := pg_catalog.jsonb_build_object(
        'rows', v_rows,
        'row_count', v_count,
        'has_more', v_count = v_limit,
        'next_cursor', CASE WHEN v_count > 0
            THEN pg_catalog.jsonb_build_object('created_at', v_last_created, 'transaction_id', v_last_id)
            ELSE pg_catalog.jsonb_build_object('created_at', p_after_created_at, 'transaction_id', p_after_transaction_id) END,
        -- Resume point for the next pass: the earlier of the pass horizon and
        -- the last keyset read. Only the final page's value is used.
        'safe_cursor', CASE
            WHEN v_count > 0 AND v_last_created < v_horizon
                THEN pg_catalog.jsonb_build_object('created_at', v_last_created, 'transaction_id', v_last_id)
            WHEN v_count = 0 AND p_after_created_at IS NOT NULL AND p_after_created_at < v_horizon
                THEN pg_catalog.jsonb_build_object('created_at', p_after_created_at, 'transaction_id', p_after_transaction_id)
            ELSE pg_catalog.jsonb_build_object('created_at', v_horizon, 'transaction_id', '')
        END,
        'pass_horizon', v_horizon,
        'manifest_revision', v_revision,
        'manifest_generation', v_manifest_generation,
        'workspace_generation', v_generation,
        'active_orders', pg_catalog.to_jsonb(v_active)
    );

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.list_pharmflow_workspace_transactions_delta_v4(uuid,timestamptz,text,integer,timestamptz) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.list_pharmflow_workspace_transactions_delta_v4(uuid,timestamptz,text,integer,timestamptz) TO authenticated;

COMMENT ON FUNCTION public.list_pharmflow_workspace_transactions_delta_v4(uuid,timestamptz,text,integer,timestamptz) IS
    'Read-only current-workspace receiving ledger delta (active manifest orders plus orderless rows) with a late-commit-safe resume cursor. V3 remains unchanged.';
