-- PharmFlow Order Cycle Identity (approved business rule, 9 Dec 2026).
--
-- Rule: when an order leaves the Active Order Manifest (finalize, reset,
-- removal) and the same order number is uploaded again, the new upload is a
-- new, independent order cycle. It starts from zero received quantity and
-- never inherits receipts of an earlier cycle because the number matches.
-- Earlier-cycle receipts stay in the ledger untouched, tied to their cycle.
--
-- Additive and forward-only:
--   1. public.pharmflow_order_cycles_v1: one row per order upload cycle,
--      opened and closed by the server from Active Order Manifest changes
--      (server clock, every manifest save path, reset included).
--   2. public.pharmflow_receiving_transactions_v1.order_cycle_id (nullable):
--      stamped by the server on insert for order-bound receipts. Existing
--      rows keep NULL and are placed by server time (created_at against the
--      cycle start). No existing ledger row is updated or deleted.
--   3. Delta V4 returns only receipts of the current cycle of each active
--      order (plus orderless rows, unchanged) and the cycle map, so every PC
--      and the Handheld converge on the same cycle.
--
-- Security: the new table has RLS enabled with no policies and no grants to
-- anon/authenticated; only SECURITY DEFINER code reads or writes it. The V4
-- signature, grants, SECURITY DEFINER and search_path are unchanged.
--
-- Rollback (Staging): re-apply the V4 body from
-- 20261209001447_receiving_workspace_delta_v4_single_snapshot.sql, drop the
-- two triggers and their functions. The table and column may stay (inert).

CREATE TABLE IF NOT EXISTS public.pharmflow_order_cycles_v1 (
    cycle_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pharmacy_id uuid NOT NULL,
    order_number text NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz,
    start_source text NOT NULL DEFAULT 'MANIFEST',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS pharmflow_order_cycles_v1_open_uq
    ON public.pharmflow_order_cycles_v1 (pharmacy_id, order_number)
    WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS pharmflow_order_cycles_v1_order_idx
    ON public.pharmflow_order_cycles_v1 (pharmacy_id, order_number, started_at);

ALTER TABLE public.pharmflow_order_cycles_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pharmflow_order_cycles_v1 FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.pharmflow_order_cycles_v1 IS
    'One row per order upload cycle. Opened/closed by the server from Active Order Manifest changes. A re-uploaded order number is a new cycle.';

ALTER TABLE public.pharmflow_receiving_transactions_v1
    ADD COLUMN IF NOT EXISTS order_cycle_id uuid;

COMMENT ON COLUMN public.pharmflow_receiving_transactions_v1.order_cycle_id IS
    'Order cycle of an order-bound receipt, stamped by the server on insert. NULL for orderless rows and for rows written before cycle identity existed.';

-- Normalized order numbers of a manifest document (same rule as Delta V4).
CREATE OR REPLACE FUNCTION public.pharmflow_manifest_order_numbers_v1(p_manifest jsonb)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    SELECT coalesce(pg_catalog.array_agg(DISTINCT x.o ORDER BY x.o), '{}'::text[])
      FROM (
        SELECT pg_catalog.upper(pg_catalog.regexp_replace(
                   coalesce(nullif(f.value->>'documentId', ''), f.value->>'orderNumber', ''),
                   '\s+', '', 'g')) AS o
          FROM pg_catalog.jsonb_array_elements(
                   CASE WHEN pg_catalog.jsonb_typeof(p_manifest->'orderFiles') = 'array'
                        THEN p_manifest->'orderFiles' ELSE '[]'::jsonb END) f
      ) x
     WHERE x.o <> '';
$$;
REVOKE ALL ON FUNCTION public.pharmflow_manifest_order_numbers_v1(jsonb) FROM PUBLIC, anon, authenticated;

-- Manifest trigger: orders that left the manifest end their cycle; orders
-- that entered it (first upload or re-upload) open a new cycle.
CREATE OR REPLACE FUNCTION public.pharmflow_sync_order_cycles_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_pharmacy uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.pharmacy_id ELSE NEW.pharmacy_id END;
    v_active text[] := CASE WHEN TG_OP = 'DELETE' THEN '{}'::text[]
                            ELSE public.pharmflow_manifest_order_numbers_v1(NEW.manifest) END;
BEGIN
    UPDATE public.pharmflow_order_cycles_v1 c
       SET ended_at = pg_catalog.now()
     WHERE c.pharmacy_id = v_pharmacy
       AND c.ended_at IS NULL
       AND NOT (c.order_number = ANY (v_active));

    INSERT INTO public.pharmflow_order_cycles_v1 (pharmacy_id, order_number, started_at, start_source)
    SELECT v_pharmacy, o, pg_catalog.now(), 'MANIFEST'
      FROM pg_catalog.unnest(v_active) o
     WHERE NOT EXISTS (
         SELECT 1 FROM public.pharmflow_order_cycles_v1 c
          WHERE c.pharmacy_id = v_pharmacy AND c.order_number = o AND c.ended_at IS NULL)
    ON CONFLICT DO NOTHING;

    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.pharmflow_sync_order_cycles_v1() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS pharmflow_sync_order_cycles_v1 ON public.pharmflow_active_order_manifest_v1;
CREATE TRIGGER pharmflow_sync_order_cycles_v1
    AFTER INSERT OR UPDATE OF manifest OR DELETE ON public.pharmflow_active_order_manifest_v1
    FOR EACH ROW EXECUTE FUNCTION public.pharmflow_sync_order_cycles_v1();

-- Ledger trigger: an order-bound receipt is stamped with the open cycle of
-- its order. Every append path (scan, search, manual, learned, allocation,
-- correction, cancel) goes through this insert.
CREATE OR REPLACE FUNCTION public.pharmflow_stamp_receipt_order_cycle_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.order_cycle_id IS NULL AND coalesce(pg_catalog.btrim(NEW.order_number), '') <> '' THEN
        SELECT c.cycle_id INTO NEW.order_cycle_id
          FROM public.pharmflow_order_cycles_v1 c
         WHERE c.pharmacy_id = NEW.pharmacy_id
           AND c.order_number = pg_catalog.upper(pg_catalog.regexp_replace(NEW.order_number, '\s+', '', 'g'))
           AND c.ended_at IS NULL;
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.pharmflow_stamp_receipt_order_cycle_v1() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS pharmflow_stamp_receipt_order_cycle_v1 ON public.pharmflow_receiving_transactions_v1;
CREATE TRIGGER pharmflow_stamp_receipt_order_cycle_v1
    BEFORE INSERT ON public.pharmflow_receiving_transactions_v1
    FOR EACH ROW EXECUTE FUNCTION public.pharmflow_stamp_receipt_order_cycle_v1();

-- Backfill: one open cycle per order already in an Active Order Manifest.
-- Start time, from server records only:
--   * registry says the order was received/finalized/closed: that earlier
--     cycle ended at received_at, so the current upload starts there;
--   * registry says uploaded: the upload registration time, less a margin
--     for the manifest save that precedes registration;
--   * no registry row: -infinity (every existing receipt stays counted,
--     exactly as before this migration).
INSERT INTO public.pharmflow_order_cycles_v1 (pharmacy_id, order_number, started_at, start_source)
SELECT m.pharmacy_id, o,
       coalesce(
         (SELECT CASE
                   WHEN lower(btrim(coalesce(r.status, 'uploaded'))) IN ('received', 'finalized', 'closed')
                        AND r.received_at IS NOT NULL THEN r.received_at
                   WHEN r.uploaded_at IS NOT NULL THEN r.uploaded_at - interval '10 minutes'
                 END
            FROM public.pharmflow_orders r
           WHERE r.pharmacy_id = m.pharmacy_id
             AND upper(regexp_replace(r.order_number, '\s+', '', 'g')) = o
           ORDER BY r.uploaded_at DESC NULLS LAST
           LIMIT 1),
         '-infinity'::timestamptz),
       'BACKFILL'
  FROM public.pharmflow_active_order_manifest_v1 m
 CROSS JOIN LATERAL unnest(public.pharmflow_manifest_order_numbers_v1(m.manifest)) o
ON CONFLICT DO NOTHING;

-- Delta V4: current cycle only for order-bound rows.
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
    v_cycles jsonb;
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

    -- Step B1: active order set, manifest revision, generation and the open
    -- cycle of each active order, read in one statement (one snapshot).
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
          WHERE gg.pharmacy_id = p_pharmacy_id),
        (SELECT coalesce(pg_catalog.jsonb_object_agg(cc.order_number, pg_catalog.jsonb_build_object(
                    'cycle_id', cc.cycle_id,
                    'started_at', CASE WHEN pg_catalog.isfinite(cc.started_at) THEN cc.started_at END)),
                '{}'::jsonb)
           FROM public.pharmflow_order_cycles_v1 cc
          WHERE cc.pharmacy_id = p_pharmacy_id AND cc.ended_at IS NULL)
      INTO v_manifest, v_revision, v_manifest_generation, v_generation, v_cycles;
    v_active := public.pharmflow_manifest_order_numbers_v1(v_manifest);
    -- Only cycles of orders in this manifest snapshot are returned.
    SELECT coalesce(pg_catalog.jsonb_object_agg(e.key, e.value), '{}'::jsonb)
      INTO v_cycles
      FROM pg_catalog.jsonb_each(v_cycles) e
     WHERE e.key = ANY (v_active);

    -- Step B2: rows (new snapshot, taken after the horizon). An order-bound
    -- row belongs to the current cycle when it carries that cycle id, or,
    -- for rows written before cycle identity, when the server wrote it at or
    -- after the cycle start. Active orders without a cycle row keep every
    -- receipt (no cycle can be proven).
    IF p_after_created_at IS NULL THEN
        WITH scoped AS MATERIALIZED (
            SELECT t.transaction_id, t.order_number, t.item_code, t.item_name, t.gtin,
                   t.quantity, t.source, t.device_id, t.occurred_at, t.payload, t.created_at,
                   t.order_cycle_id
              FROM public.pharmflow_receiving_transactions_v1 t
             WHERE t.pharmacy_id = p_pharmacy_id
               AND (coalesce(pg_catalog.btrim(t.order_number), '') = ''
                    OR pg_catalog.upper(pg_catalog.regexp_replace(t.order_number, '\s+', '', 'g'))
                       = ANY (v_active))
        ), current_cycle AS MATERIALIZED (
            SELECT s.* FROM scoped s
             LEFT JOIN LATERAL (
                 SELECT v_cycles->pg_catalog.upper(pg_catalog.regexp_replace(coalesce(s.order_number, ''), '\s+', '', 'g')) AS c
             ) k ON true
             WHERE coalesce(pg_catalog.btrim(s.order_number), '') = ''
                OR k.c IS NULL
                OR (s.order_cycle_id IS NOT NULL AND s.order_cycle_id::text = k.c->>'cycle_id')
                OR (s.order_cycle_id IS NULL AND (k.c->>'started_at' IS NULL OR s.created_at >= (k.c->>'started_at')::timestamptz))
        ), page AS (
            SELECT * FROM current_cycle ORDER BY created_at, transaction_id LIMIT v_limit
        )
        SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'transaction_id', p.transaction_id, 'order_number', p.order_number,
               'item_code', p.item_code, 'item_name', p.item_name, 'gtin', p.gtin,
               'quantity', p.quantity, 'source', p.source, 'device_id', p.device_id,
               'occurred_at', p.occurred_at, 'payload', p.payload,
               'sync_created_at', p.created_at, 'order_cycle_id', p.order_cycle_id)
               ORDER BY p.created_at, p.transaction_id), '[]'::jsonb),
           count(*),
           max(p.created_at)
          INTO v_rows, v_count, v_last_created
          FROM page p;
    ELSE
        WITH scoped AS MATERIALIZED (
            SELECT t.transaction_id, t.order_number, t.item_code, t.item_name, t.gtin,
                   t.quantity, t.source, t.device_id, t.occurred_at, t.payload, t.created_at,
                   t.order_cycle_id
              FROM public.pharmflow_receiving_transactions_v1 t
             WHERE t.pharmacy_id = p_pharmacy_id
               AND (t.created_at, t.transaction_id)
                   > (p_after_created_at, coalesce(p_after_transaction_id, ''))
               AND (coalesce(pg_catalog.btrim(t.order_number), '') = ''
                    OR pg_catalog.upper(pg_catalog.regexp_replace(t.order_number, '\s+', '', 'g'))
                       = ANY (v_active))
        ), current_cycle AS MATERIALIZED (
            SELECT s.* FROM scoped s
             LEFT JOIN LATERAL (
                 SELECT v_cycles->pg_catalog.upper(pg_catalog.regexp_replace(coalesce(s.order_number, ''), '\s+', '', 'g')) AS c
             ) k ON true
             WHERE coalesce(pg_catalog.btrim(s.order_number), '') = ''
                OR k.c IS NULL
                OR (s.order_cycle_id IS NOT NULL AND s.order_cycle_id::text = k.c->>'cycle_id')
                OR (s.order_cycle_id IS NULL AND (k.c->>'started_at' IS NULL OR s.created_at >= (k.c->>'started_at')::timestamptz))
        ), page AS (
            SELECT * FROM current_cycle ORDER BY created_at, transaction_id LIMIT v_limit
        )
        SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'transaction_id', p.transaction_id, 'order_number', p.order_number,
               'item_code', p.item_code, 'item_name', p.item_name, 'gtin', p.gtin,
               'quantity', p.quantity, 'source', p.source, 'device_id', p.device_id,
               'occurred_at', p.occurred_at, 'payload', p.payload,
               'sync_created_at', p.created_at, 'order_cycle_id', p.order_cycle_id)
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
        'active_orders', pg_catalog.to_jsonb(v_active),
        'order_cycles', v_cycles
    );

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.list_pharmflow_workspace_transactions_delta_v4(uuid,timestamptz,text,integer,timestamptz) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.list_pharmflow_workspace_transactions_delta_v4(uuid,timestamptz,text,integer,timestamptz) TO authenticated;

COMMENT ON FUNCTION public.list_pharmflow_workspace_transactions_delta_v4(uuid,timestamptz,text,integer,timestamptz) IS
    'Read-only current-workspace receiving ledger delta: receipts of the current cycle of each active manifest order plus orderless rows, with a late-commit-safe resume cursor and the open order-cycle map. V3 remains unchanged.';
