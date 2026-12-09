-- PharmFlow STAGING ONLY: Supabase project tovkcakucyagvbzvlnks.
-- NEVER run on Production (zznoshzcyxmtwfbznjyr).
-- Repository file: supabase/migrations/20261209020000_receiving_order_cycle_identity.sql
-- One transaction: any error rolls back everything, including the history row.
BEGIN;

DO $guard$
BEGIN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20261209020000')
       OR to_regclass('public.pharmflow_order_cycles_v1') IS NOT NULL THEN
        RAISE EXCEPTION 'Migration 20261209020000 is already applied; nothing was changed';
    END IF;
END;
$guard$;

-- ===== migration body (byte-identical to the repository file) =====
-- PharmFlow Order Cycle Identity (approved business rule, 9 Dec 2026).
-- Supersedes the unapplied draft 20261209005500 (never applied anywhere).
--
-- Rule: when an order leaves the Active Order Manifest (Finalize, Close,
-- Reset) and the same order number is uploaded again, the new upload is a new,
-- independent order cycle. It starts from zero received quantity and never
-- inherits receipts or balances of an earlier cycle. Earlier receipts stay
-- in the ledger untouched and remain attributable to their own cycle.
--
-- Server-side lifecycle (verified against live Staging functions):
--   * Upload: js/excel.js refuses a number that is already active, then
--     save_pharmflow_active_order_manifest_v4 inserts/updates the manifest.
--   * Finalize: clear_pharmflow_active_order_manifest_v2 deletes the manifest
--     row (ledger rows are kept; Finalized Archive holds the snapshot).
--   * Close one order: close_pharmflow_active_order_v1 rewrites the manifest
--     through save v4, or deletes it when it was the last order.
--   * Reset: atomic_reset_pharmflow_current_workspace_v4 deletes the manifest
--     and, by its approved Current Workspace behaviour, the ledger rows. This
--     migration does not change Reset.
--   * Revise: revise_pharmflow_receiving_order_v1 updates the manifest; the
--     order stays active, so it stays in the same cycle.
--   Every exit and every entry is a write on the manifest row, so the cycle
--   event below is atomic with the very statement that changes membership.
--
-- Additive and forward-only. No existing ledger row is updated or deleted.
-- Security: the cycle table has RLS on, no policies and no client grants;
-- only SECURITY DEFINER code reads or writes it. V4 keeps its signature,
-- grants, SECURITY DEFINER and search_path.
--
-- Rollback (Staging): re-apply the V4 body of
-- 20261209001447_receiving_workspace_delta_v4_single_snapshot.sql and drop the
-- three triggers. The table and column may stay (inert).

-- 1. Cycle register -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pharmflow_order_cycles_v1 (
    cycle_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pharmacy_id uuid NOT NULL,
    order_number text NOT NULL,
    started_at timestamptz NOT NULL,
    ended_at timestamptz,
    start_source text NOT NULL,
    end_reason text,
    review_required boolean NOT NULL DEFAULT false,
    review_reason text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pharmflow_order_cycles_v1_source_chk
        CHECK (start_source IN ('UPLOAD', 'BACKFILL', 'BACKFILL_UNRESOLVED', 'LEGACY')),
    CONSTRAINT pharmflow_order_cycles_v1_end_chk
        CHECK (end_reason IS NULL OR end_reason IN
               ('FINALIZED', 'CLOSED', 'RESET', 'SUPERSEDED_BY_UPLOAD', 'LEGACY_BACKFILL')),
    CONSTRAINT pharmflow_order_cycles_v1_window_chk
        CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS pharmflow_order_cycles_v1_open_uq
    ON public.pharmflow_order_cycles_v1 (pharmacy_id, order_number)
    WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS pharmflow_order_cycles_v1_order_idx
    ON public.pharmflow_order_cycles_v1 (pharmacy_id, order_number, started_at);

ALTER TABLE public.pharmflow_order_cycles_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pharmflow_order_cycles_v1 FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.pharmflow_order_cycles_v1 IS
    'One row per order cycle. Opened and closed by the server in the same statement that changes Active Order Manifest membership. A re-uploaded order number is always a new cycle.';

ALTER TABLE public.pharmflow_receiving_transactions_v1
    ADD COLUMN IF NOT EXISTS order_cycle_id uuid;

COMMENT ON COLUMN public.pharmflow_receiving_transactions_v1.order_cycle_id IS
    'Cycle of an order-bound receipt, always set by the server on insert (client values are ignored). NULL for orderless rows, for receipts of an order that is not active, and for rows written before cycle identity existed (those are placed by created_at inside the cycle windows).';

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

-- 2. Cycle event on every manifest write ------------------------------------
-- * An order that is not in the new manifest ends its cycle (FINALIZED when
--   the registry records a receipt completion inside this cycle, RESET when
--   the workspace generation was reset in this transaction, otherwise CLOSED).
-- * An order that enters the manifest (INSERT, or UPDATE where it was not in
--   the previous manifest) always gets a NEW cycle; any stale open cycle of
--   that number is ended first (SUPERSEDED_BY_UPLOAD). A re-upload therefore
--   starts a new cycle even if an earlier exit was missed.
-- * An order that stays in the manifest (revise, priorities, other orders
--   added or closed) keeps its cycle.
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
    v_previous text[] := CASE WHEN TG_OP = 'UPDATE'
                              THEN public.pharmflow_manifest_order_numbers_v1(OLD.manifest)
                              ELSE '{}'::text[] END;
    v_reset boolean;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM public.pharmflow_workspace_generation_v1 g
         WHERE g.pharmacy_id = v_pharmacy AND g.reset_at = pg_catalog.now()
    ) INTO v_reset;

    UPDATE public.pharmflow_order_cycles_v1 c
       SET ended_at = pg_catalog.now(),
           end_reason = CASE
               WHEN c.order_number = ANY (v_active) THEN 'SUPERSEDED_BY_UPLOAD'
               WHEN EXISTS (
                   SELECT 1 FROM public.pharmflow_orders r
                    WHERE r.pharmacy_id = v_pharmacy
                      AND pg_catalog.upper(pg_catalog.regexp_replace(r.order_number, '\s+', '', 'g')) = c.order_number
                      AND pg_catalog.lower(pg_catalog.btrim(coalesce(r.status, ''))) IN ('received', 'finalized', 'closed')
                      AND r.received_at >= c.started_at) THEN 'FINALIZED'
               WHEN v_reset THEN 'RESET'
               ELSE 'CLOSED' END
     WHERE c.pharmacy_id = v_pharmacy
       AND c.ended_at IS NULL
       AND (NOT (c.order_number = ANY (v_active))
            OR NOT (c.order_number = ANY (v_previous)));

    INSERT INTO public.pharmflow_order_cycles_v1 (pharmacy_id, order_number, started_at, start_source)
    SELECT v_pharmacy, o, pg_catalog.now(), 'UPLOAD'
      FROM pg_catalog.unnest(v_active) o
     WHERE NOT EXISTS (
         SELECT 1 FROM public.pharmflow_order_cycles_v1 c
          WHERE c.pharmacy_id = v_pharmacy AND c.order_number = o AND c.ended_at IS NULL);

    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.pharmflow_sync_order_cycles_v1() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER pharmflow_sync_order_cycles_v1
    AFTER INSERT OR UPDATE OF manifest OR DELETE ON public.pharmflow_active_order_manifest_v1
    FOR EACH ROW EXECUTE FUNCTION public.pharmflow_sync_order_cycles_v1();

-- 3. Receipt stamping ---------------------------------------------------------
-- The server always decides the cycle; a client-supplied value is replaced.
CREATE OR REPLACE FUNCTION public.pharmflow_stamp_receipt_order_cycle_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    NEW.order_cycle_id := NULL;
    IF coalesce(pg_catalog.btrim(NEW.order_number), '') <> '' THEN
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

CREATE OR REPLACE TRIGGER pharmflow_stamp_receipt_order_cycle_v1
    BEFORE INSERT ON public.pharmflow_receiving_transactions_v1
    FOR EACH ROW EXECUTE FUNCTION public.pharmflow_stamp_receipt_order_cycle_v1();

-- 4. Current-cycle balance guard ---------------------------------------------
-- correct_pharmflow_extra_receipts_v1, cancel_pharmflow_extra_receipt_v1 and
-- allocate_pharmflow_receiving_v1 move quantity by appending negative ledger
-- rows, and their own pre-checks sum by order number (all cycles). This
-- deferred guard checks the final state of the transaction: a negative
-- order-bound row may never take its cycle's balance for that item below
-- zero, so an earlier cycle's quantity can never be corrected, cancelled or
-- allocated through the new cycle. It applies to every present and future
-- writer without changing their bodies.
CREATE OR REPLACE FUNCTION public.pharmflow_order_cycle_item_balance_v1(
    p_pharmacy_id uuid, p_cycle_id uuid, p_item_code text)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT coalesce(sum(t.quantity), 0)
      FROM public.pharmflow_order_cycles_v1 c
      JOIN public.pharmflow_receiving_transactions_v1 t
        ON t.pharmacy_id = c.pharmacy_id
     WHERE c.cycle_id = p_cycle_id
       AND c.pharmacy_id = p_pharmacy_id
       AND t.item_code IS NOT DISTINCT FROM p_item_code
       AND (t.order_cycle_id = c.cycle_id
            OR (t.order_cycle_id IS NULL
                AND coalesce(pg_catalog.btrim(t.order_number), '') <> ''
                AND pg_catalog.upper(pg_catalog.regexp_replace(t.order_number, '\s+', '', 'g')) = c.order_number
                AND t.created_at >= c.started_at
                AND (c.ended_at IS NULL OR t.created_at < c.ended_at)));
$$;
REVOKE ALL ON FUNCTION public.pharmflow_order_cycle_item_balance_v1(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pharmflow_guard_order_cycle_balance_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.order_cycle_id IS NOT NULL AND coalesce(NEW.quantity, 0) < 0
       AND public.pharmflow_order_cycle_item_balance_v1(NEW.pharmacy_id, NEW.order_cycle_id, NEW.item_code) < 0 THEN
        RAISE EXCEPTION 'ORDER_CYCLE_BALANCE_EXCEEDED'
            USING DETAIL = 'A correction, cancellation or allocation cannot use quantity received in an earlier cycle of this order.';
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.pharmflow_guard_order_cycle_balance_v1() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger
         WHERE tgname = 'pharmflow_guard_order_cycle_balance_v1'
           AND tgrelid = 'public.pharmflow_receiving_transactions_v1'::regclass) THEN
        CREATE CONSTRAINT TRIGGER pharmflow_guard_order_cycle_balance_v1
            AFTER INSERT ON public.pharmflow_receiving_transactions_v1
            DEFERRABLE INITIALLY DEFERRED
            FOR EACH ROW EXECUTE FUNCTION public.pharmflow_guard_order_cycle_balance_v1();
    END IF;
END;
$$;

-- 5. Backfill (server records only; fail closed) ------------------------------
-- For each order already in an Active Order Manifest the cycle boundary is the
-- import time the manifest recorded for its file (importedAt), accepted only
-- when server records agree with it:
--   * it is not later than the server time the manifest was saved, and
--   * it is later than the completion (received_at) of an earlier finalized
--     cycle of the same number, when the registry records one.
-- Otherwise the boundary cannot be proven: the order starts a cycle now, with
-- zero earlier receipts, and is flagged for review (BACKFILL_UNRESOLVED). It
-- never falls back to "all historical receipts are current".
-- A resolved order is also flagged when receipts exist before its boundary
-- that no finalized earlier cycle explains; they stay excluded (fail closed).
CREATE TEMP TABLE pharmflow_cycle_backfill_v1 AS
WITH files AS (
    SELECT m.pharmacy_id, m.updated_at AS saved_at, f.value AS file,
           upper(regexp_replace(coalesce(nullif(f.value->>'documentId', ''), f.value->>'orderNumber', ''), '\s+', '', 'g')) AS o
      FROM public.pharmflow_active_order_manifest_v1 m
     CROSS JOIN LATERAL jsonb_array_elements(
         CASE WHEN jsonb_typeof(m.manifest->'orderFiles') = 'array' THEN m.manifest->'orderFiles' ELSE '[]'::jsonb END) f
), per_order AS (
    SELECT pharmacy_id, o, max(saved_at) AS saved_at, count(*) AS files,
           max(CASE WHEN file->>'importedAt' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}(:?\d{2})?)$'
                    THEN (file->>'importedAt')::timestamptz END) AS imported_at
      FROM files
     WHERE o <> ''
     GROUP BY pharmacy_id, o
), evidence AS (
    SELECT p.*,
           (SELECT r.received_at FROM public.pharmflow_orders r
             WHERE r.pharmacy_id = p.pharmacy_id
               AND upper(regexp_replace(r.order_number, '\s+', '', 'g')) = p.o
               AND lower(btrim(coalesce(r.status, ''))) IN ('received', 'finalized', 'closed')
               AND r.received_at IS NOT NULL
             ORDER BY r.received_at DESC LIMIT 1) AS prior_end
      FROM per_order p
), decided AS (
    SELECT e.*,
           CASE
               WHEN e.files > 1 THEN 'DUPLICATE_ACTIVE_FILE'
               WHEN e.imported_at IS NULL THEN 'NO_IMPORT_TIME'
               WHEN e.imported_at > e.saved_at THEN 'IMPORT_TIME_AFTER_SERVER_SAVE'
               WHEN e.prior_end IS NOT NULL AND e.imported_at <= e.prior_end THEN 'IMPORT_TIME_BEFORE_PREVIOUS_COMPLETION'
           END AS unresolved_reason
      FROM evidence e
)
SELECT d.pharmacy_id, d.o, d.prior_end,
       CASE WHEN d.unresolved_reason IS NULL THEN d.imported_at ELSE now() END AS boundary,
       d.unresolved_reason
  FROM decided d;

INSERT INTO public.pharmflow_order_cycles_v1
    (pharmacy_id, order_number, started_at, start_source, review_required, review_reason)
SELECT b.pharmacy_id, b.o, b.boundary,
       CASE WHEN b.unresolved_reason IS NULL THEN 'BACKFILL' ELSE 'BACKFILL_UNRESOLVED' END,
       b.unresolved_reason IS NOT NULL OR EXISTS (
           SELECT 1 FROM public.pharmflow_receiving_transactions_v1 t
            WHERE t.pharmacy_id = b.pharmacy_id
              AND coalesce(btrim(t.order_number), '') <> ''
              AND upper(regexp_replace(t.order_number, '\s+', '', 'g')) = b.o
              AND t.created_at < b.boundary
              AND (b.prior_end IS NULL OR t.created_at > b.prior_end)),
       coalesce(b.unresolved_reason,
           CASE WHEN EXISTS (
               SELECT 1 FROM public.pharmflow_receiving_transactions_v1 t
                WHERE t.pharmacy_id = b.pharmacy_id
                  AND coalesce(btrim(t.order_number), '') <> ''
                  AND upper(regexp_replace(t.order_number, '\s+', '', 'g')) = b.o
                  AND t.created_at < b.boundary
                  AND (b.prior_end IS NULL OR t.created_at > b.prior_end))
                THEN 'UNVERIFIED_EARLIER_RECEIPTS' END)
  FROM pharmflow_cycle_backfill_v1 b
ON CONFLICT DO NOTHING;

-- Earlier receipts are attributed, not modified: one closed LEGACY cycle per
-- order number covers every pre-existing order-bound receipt before the
-- current boundary (or before now for orders that are not active). Windows
-- are contiguous, so each NULL-stamped row belongs to exactly one cycle.
INSERT INTO public.pharmflow_order_cycles_v1
    (pharmacy_id, order_number, started_at, ended_at, start_source, end_reason)
SELECT x.pharmacy_id, x.o, x.first_at, x.window_end, 'LEGACY', 'LEGACY_BACKFILL'
  FROM (
    SELECT t.pharmacy_id,
           upper(regexp_replace(t.order_number, '\s+', '', 'g')) AS o,
           min(t.created_at) AS first_at,
           coalesce(max(b.boundary), now()) AS window_end
      FROM public.pharmflow_receiving_transactions_v1 t
      LEFT JOIN pharmflow_cycle_backfill_v1 b
        ON b.pharmacy_id = t.pharmacy_id
       AND b.o = upper(regexp_replace(t.order_number, '\s+', '', 'g'))
     WHERE coalesce(btrim(t.order_number), '') <> ''
       AND t.created_at < coalesce(b.boundary, now())
     GROUP BY 1, 2
  ) x
 WHERE x.first_at <= x.window_end;

-- Session-local working table of this migration only; no stored data.
DROP TABLE pg_temp.pharmflow_cycle_backfill_v1;

-- 6. Review list for orders whose boundary could not be proven ---------------
CREATE OR REPLACE FUNCTION public.list_pharmflow_order_cycle_review_v1(p_pharmacy_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM pharmflow_auth_private.require_access(
        p_pharmacy_id, 'RECEIVING', true, 'list_pharmflow_order_cycle_review_v1', NULL);
    IF NOT public.pharmflow_receiving_member_v2(p_pharmacy_id) THEN
        RAISE EXCEPTION 'Pharmacy access required';
    END IF;

    RETURN (
        SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                   'order_number', c.order_number,
                   'cycle_id', c.cycle_id,
                   'started_at', c.started_at,
                   'start_source', c.start_source,
                   'review_reason', c.review_reason,
                   'earlier_receipts', e.n,
                   'earlier_quantity', e.q) ORDER BY c.order_number), '[]'::jsonb)
          FROM public.pharmflow_order_cycles_v1 c
          CROSS JOIN LATERAL (
              SELECT count(*) AS n, coalesce(sum(t.quantity), 0) AS q
                FROM public.pharmflow_receiving_transactions_v1 t
               WHERE t.pharmacy_id = c.pharmacy_id
                 AND coalesce(pg_catalog.btrim(t.order_number), '') <> ''
                 AND pg_catalog.upper(pg_catalog.regexp_replace(t.order_number, '\s+', '', 'g')) = c.order_number
                 AND t.order_cycle_id IS DISTINCT FROM c.cycle_id
                 AND t.created_at < c.started_at
          ) e
         WHERE c.pharmacy_id = p_pharmacy_id
           AND c.ended_at IS NULL
           AND c.review_required
    );
END;
$$;
REVOKE ALL ON FUNCTION public.list_pharmflow_order_cycle_review_v1(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.list_pharmflow_order_cycle_review_v1(uuid) TO authenticated;

-- 7. Delta V4 -------------------------------------------------------------------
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
                    'started_at', cc.started_at)),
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
    -- for rows written before cycle identity (order_cycle_id NULL), when the
    -- server wrote it at or after the cycle start. Fail closed: an active
    -- order without an open cycle returns no order-bound rows.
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
                OR (k.c IS NOT NULL AND s.order_cycle_id IS NOT NULL
                    AND s.order_cycle_id::text = k.c->>'cycle_id')
                OR (k.c IS NOT NULL AND s.order_cycle_id IS NULL
                    AND s.created_at >= (k.c->>'started_at')::timestamptz)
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
                OR (k.c IS NOT NULL AND s.order_cycle_id IS NOT NULL
                    AND s.order_cycle_id::text = k.c->>'cycle_id')
                OR (k.c IS NOT NULL AND s.order_cycle_id IS NULL
                    AND s.created_at >= (k.c->>'started_at')::timestamptz)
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
-- ===== end of migration body =====

-- Record it the same way the Supabase CLI does (version, name, statements).
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261209020000', 'receiving_order_cycle_identity', ARRAY[$pfmig_20261209020000$-- PharmFlow Order Cycle Identity (approved business rule, 9 Dec 2026).
-- Supersedes the unapplied draft 20261209005500 (never applied anywhere).
--
-- Rule: when an order leaves the Active Order Manifest (Finalize, Close,
-- Reset) and the same order number is uploaded again, the new upload is a new,
-- independent order cycle. It starts from zero received quantity and never
-- inherits receipts or balances of an earlier cycle. Earlier receipts stay
-- in the ledger untouched and remain attributable to their own cycle.
--
-- Server-side lifecycle (verified against live Staging functions):
--   * Upload: js/excel.js refuses a number that is already active, then
--     save_pharmflow_active_order_manifest_v4 inserts/updates the manifest.
--   * Finalize: clear_pharmflow_active_order_manifest_v2 deletes the manifest
--     row (ledger rows are kept; Finalized Archive holds the snapshot).
--   * Close one order: close_pharmflow_active_order_v1 rewrites the manifest
--     through save v4, or deletes it when it was the last order.
--   * Reset: atomic_reset_pharmflow_current_workspace_v4 deletes the manifest
--     and, by its approved Current Workspace behaviour, the ledger rows. This
--     migration does not change Reset.
--   * Revise: revise_pharmflow_receiving_order_v1 updates the manifest; the
--     order stays active, so it stays in the same cycle.
--   Every exit and every entry is a write on the manifest row, so the cycle
--   event below is atomic with the very statement that changes membership.
--
-- Additive and forward-only. No existing ledger row is updated or deleted.
-- Security: the cycle table has RLS on, no policies and no client grants;
-- only SECURITY DEFINER code reads or writes it. V4 keeps its signature,
-- grants, SECURITY DEFINER and search_path.
--
-- Rollback (Staging): re-apply the V4 body of
-- 20261209001447_receiving_workspace_delta_v4_single_snapshot.sql and drop the
-- three triggers. The table and column may stay (inert).

-- 1. Cycle register -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pharmflow_order_cycles_v1 (
    cycle_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pharmacy_id uuid NOT NULL,
    order_number text NOT NULL,
    started_at timestamptz NOT NULL,
    ended_at timestamptz,
    start_source text NOT NULL,
    end_reason text,
    review_required boolean NOT NULL DEFAULT false,
    review_reason text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pharmflow_order_cycles_v1_source_chk
        CHECK (start_source IN ('UPLOAD', 'BACKFILL', 'BACKFILL_UNRESOLVED', 'LEGACY')),
    CONSTRAINT pharmflow_order_cycles_v1_end_chk
        CHECK (end_reason IS NULL OR end_reason IN
               ('FINALIZED', 'CLOSED', 'RESET', 'SUPERSEDED_BY_UPLOAD', 'LEGACY_BACKFILL')),
    CONSTRAINT pharmflow_order_cycles_v1_window_chk
        CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS pharmflow_order_cycles_v1_open_uq
    ON public.pharmflow_order_cycles_v1 (pharmacy_id, order_number)
    WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS pharmflow_order_cycles_v1_order_idx
    ON public.pharmflow_order_cycles_v1 (pharmacy_id, order_number, started_at);

ALTER TABLE public.pharmflow_order_cycles_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pharmflow_order_cycles_v1 FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.pharmflow_order_cycles_v1 IS
    'One row per order cycle. Opened and closed by the server in the same statement that changes Active Order Manifest membership. A re-uploaded order number is always a new cycle.';

ALTER TABLE public.pharmflow_receiving_transactions_v1
    ADD COLUMN IF NOT EXISTS order_cycle_id uuid;

COMMENT ON COLUMN public.pharmflow_receiving_transactions_v1.order_cycle_id IS
    'Cycle of an order-bound receipt, always set by the server on insert (client values are ignored). NULL for orderless rows, for receipts of an order that is not active, and for rows written before cycle identity existed (those are placed by created_at inside the cycle windows).';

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

-- 2. Cycle event on every manifest write ------------------------------------
-- * An order that is not in the new manifest ends its cycle (FINALIZED when
--   the registry records a receipt completion inside this cycle, RESET when
--   the workspace generation was reset in this transaction, otherwise CLOSED).
-- * An order that enters the manifest (INSERT, or UPDATE where it was not in
--   the previous manifest) always gets a NEW cycle; any stale open cycle of
--   that number is ended first (SUPERSEDED_BY_UPLOAD). A re-upload therefore
--   starts a new cycle even if an earlier exit was missed.
-- * An order that stays in the manifest (revise, priorities, other orders
--   added or closed) keeps its cycle.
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
    v_previous text[] := CASE WHEN TG_OP = 'UPDATE'
                              THEN public.pharmflow_manifest_order_numbers_v1(OLD.manifest)
                              ELSE '{}'::text[] END;
    v_reset boolean;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM public.pharmflow_workspace_generation_v1 g
         WHERE g.pharmacy_id = v_pharmacy AND g.reset_at = pg_catalog.now()
    ) INTO v_reset;

    UPDATE public.pharmflow_order_cycles_v1 c
       SET ended_at = pg_catalog.now(),
           end_reason = CASE
               WHEN c.order_number = ANY (v_active) THEN 'SUPERSEDED_BY_UPLOAD'
               WHEN EXISTS (
                   SELECT 1 FROM public.pharmflow_orders r
                    WHERE r.pharmacy_id = v_pharmacy
                      AND pg_catalog.upper(pg_catalog.regexp_replace(r.order_number, '\s+', '', 'g')) = c.order_number
                      AND pg_catalog.lower(pg_catalog.btrim(coalesce(r.status, ''))) IN ('received', 'finalized', 'closed')
                      AND r.received_at >= c.started_at) THEN 'FINALIZED'
               WHEN v_reset THEN 'RESET'
               ELSE 'CLOSED' END
     WHERE c.pharmacy_id = v_pharmacy
       AND c.ended_at IS NULL
       AND (NOT (c.order_number = ANY (v_active))
            OR NOT (c.order_number = ANY (v_previous)));

    INSERT INTO public.pharmflow_order_cycles_v1 (pharmacy_id, order_number, started_at, start_source)
    SELECT v_pharmacy, o, pg_catalog.now(), 'UPLOAD'
      FROM pg_catalog.unnest(v_active) o
     WHERE NOT EXISTS (
         SELECT 1 FROM public.pharmflow_order_cycles_v1 c
          WHERE c.pharmacy_id = v_pharmacy AND c.order_number = o AND c.ended_at IS NULL);

    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.pharmflow_sync_order_cycles_v1() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER pharmflow_sync_order_cycles_v1
    AFTER INSERT OR UPDATE OF manifest OR DELETE ON public.pharmflow_active_order_manifest_v1
    FOR EACH ROW EXECUTE FUNCTION public.pharmflow_sync_order_cycles_v1();

-- 3. Receipt stamping ---------------------------------------------------------
-- The server always decides the cycle; a client-supplied value is replaced.
CREATE OR REPLACE FUNCTION public.pharmflow_stamp_receipt_order_cycle_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    NEW.order_cycle_id := NULL;
    IF coalesce(pg_catalog.btrim(NEW.order_number), '') <> '' THEN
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

CREATE OR REPLACE TRIGGER pharmflow_stamp_receipt_order_cycle_v1
    BEFORE INSERT ON public.pharmflow_receiving_transactions_v1
    FOR EACH ROW EXECUTE FUNCTION public.pharmflow_stamp_receipt_order_cycle_v1();

-- 4. Current-cycle balance guard ---------------------------------------------
-- correct_pharmflow_extra_receipts_v1, cancel_pharmflow_extra_receipt_v1 and
-- allocate_pharmflow_receiving_v1 move quantity by appending negative ledger
-- rows, and their own pre-checks sum by order number (all cycles). This
-- deferred guard checks the final state of the transaction: a negative
-- order-bound row may never take its cycle's balance for that item below
-- zero, so an earlier cycle's quantity can never be corrected, cancelled or
-- allocated through the new cycle. It applies to every present and future
-- writer without changing their bodies.
CREATE OR REPLACE FUNCTION public.pharmflow_order_cycle_item_balance_v1(
    p_pharmacy_id uuid, p_cycle_id uuid, p_item_code text)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT coalesce(sum(t.quantity), 0)
      FROM public.pharmflow_order_cycles_v1 c
      JOIN public.pharmflow_receiving_transactions_v1 t
        ON t.pharmacy_id = c.pharmacy_id
     WHERE c.cycle_id = p_cycle_id
       AND c.pharmacy_id = p_pharmacy_id
       AND t.item_code IS NOT DISTINCT FROM p_item_code
       AND (t.order_cycle_id = c.cycle_id
            OR (t.order_cycle_id IS NULL
                AND coalesce(pg_catalog.btrim(t.order_number), '') <> ''
                AND pg_catalog.upper(pg_catalog.regexp_replace(t.order_number, '\s+', '', 'g')) = c.order_number
                AND t.created_at >= c.started_at
                AND (c.ended_at IS NULL OR t.created_at < c.ended_at)));
$$;
REVOKE ALL ON FUNCTION public.pharmflow_order_cycle_item_balance_v1(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pharmflow_guard_order_cycle_balance_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.order_cycle_id IS NOT NULL AND coalesce(NEW.quantity, 0) < 0
       AND public.pharmflow_order_cycle_item_balance_v1(NEW.pharmacy_id, NEW.order_cycle_id, NEW.item_code) < 0 THEN
        RAISE EXCEPTION 'ORDER_CYCLE_BALANCE_EXCEEDED'
            USING DETAIL = 'A correction, cancellation or allocation cannot use quantity received in an earlier cycle of this order.';
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.pharmflow_guard_order_cycle_balance_v1() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger
         WHERE tgname = 'pharmflow_guard_order_cycle_balance_v1'
           AND tgrelid = 'public.pharmflow_receiving_transactions_v1'::regclass) THEN
        CREATE CONSTRAINT TRIGGER pharmflow_guard_order_cycle_balance_v1
            AFTER INSERT ON public.pharmflow_receiving_transactions_v1
            DEFERRABLE INITIALLY DEFERRED
            FOR EACH ROW EXECUTE FUNCTION public.pharmflow_guard_order_cycle_balance_v1();
    END IF;
END;
$$;

-- 5. Backfill (server records only; fail closed) ------------------------------
-- For each order already in an Active Order Manifest the cycle boundary is the
-- import time the manifest recorded for its file (importedAt), accepted only
-- when server records agree with it:
--   * it is not later than the server time the manifest was saved, and
--   * it is later than the completion (received_at) of an earlier finalized
--     cycle of the same number, when the registry records one.
-- Otherwise the boundary cannot be proven: the order starts a cycle now, with
-- zero earlier receipts, and is flagged for review (BACKFILL_UNRESOLVED). It
-- never falls back to "all historical receipts are current".
-- A resolved order is also flagged when receipts exist before its boundary
-- that no finalized earlier cycle explains; they stay excluded (fail closed).
CREATE TEMP TABLE pharmflow_cycle_backfill_v1 AS
WITH files AS (
    SELECT m.pharmacy_id, m.updated_at AS saved_at, f.value AS file,
           upper(regexp_replace(coalesce(nullif(f.value->>'documentId', ''), f.value->>'orderNumber', ''), '\s+', '', 'g')) AS o
      FROM public.pharmflow_active_order_manifest_v1 m
     CROSS JOIN LATERAL jsonb_array_elements(
         CASE WHEN jsonb_typeof(m.manifest->'orderFiles') = 'array' THEN m.manifest->'orderFiles' ELSE '[]'::jsonb END) f
), per_order AS (
    SELECT pharmacy_id, o, max(saved_at) AS saved_at, count(*) AS files,
           max(CASE WHEN file->>'importedAt' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}(:?\d{2})?)$'
                    THEN (file->>'importedAt')::timestamptz END) AS imported_at
      FROM files
     WHERE o <> ''
     GROUP BY pharmacy_id, o
), evidence AS (
    SELECT p.*,
           (SELECT r.received_at FROM public.pharmflow_orders r
             WHERE r.pharmacy_id = p.pharmacy_id
               AND upper(regexp_replace(r.order_number, '\s+', '', 'g')) = p.o
               AND lower(btrim(coalesce(r.status, ''))) IN ('received', 'finalized', 'closed')
               AND r.received_at IS NOT NULL
             ORDER BY r.received_at DESC LIMIT 1) AS prior_end
      FROM per_order p
), decided AS (
    SELECT e.*,
           CASE
               WHEN e.files > 1 THEN 'DUPLICATE_ACTIVE_FILE'
               WHEN e.imported_at IS NULL THEN 'NO_IMPORT_TIME'
               WHEN e.imported_at > e.saved_at THEN 'IMPORT_TIME_AFTER_SERVER_SAVE'
               WHEN e.prior_end IS NOT NULL AND e.imported_at <= e.prior_end THEN 'IMPORT_TIME_BEFORE_PREVIOUS_COMPLETION'
           END AS unresolved_reason
      FROM evidence e
)
SELECT d.pharmacy_id, d.o, d.prior_end,
       CASE WHEN d.unresolved_reason IS NULL THEN d.imported_at ELSE now() END AS boundary,
       d.unresolved_reason
  FROM decided d;

INSERT INTO public.pharmflow_order_cycles_v1
    (pharmacy_id, order_number, started_at, start_source, review_required, review_reason)
SELECT b.pharmacy_id, b.o, b.boundary,
       CASE WHEN b.unresolved_reason IS NULL THEN 'BACKFILL' ELSE 'BACKFILL_UNRESOLVED' END,
       b.unresolved_reason IS NOT NULL OR EXISTS (
           SELECT 1 FROM public.pharmflow_receiving_transactions_v1 t
            WHERE t.pharmacy_id = b.pharmacy_id
              AND coalesce(btrim(t.order_number), '') <> ''
              AND upper(regexp_replace(t.order_number, '\s+', '', 'g')) = b.o
              AND t.created_at < b.boundary
              AND (b.prior_end IS NULL OR t.created_at > b.prior_end)),
       coalesce(b.unresolved_reason,
           CASE WHEN EXISTS (
               SELECT 1 FROM public.pharmflow_receiving_transactions_v1 t
                WHERE t.pharmacy_id = b.pharmacy_id
                  AND coalesce(btrim(t.order_number), '') <> ''
                  AND upper(regexp_replace(t.order_number, '\s+', '', 'g')) = b.o
                  AND t.created_at < b.boundary
                  AND (b.prior_end IS NULL OR t.created_at > b.prior_end))
                THEN 'UNVERIFIED_EARLIER_RECEIPTS' END)
  FROM pharmflow_cycle_backfill_v1 b
ON CONFLICT DO NOTHING;

-- Earlier receipts are attributed, not modified: one closed LEGACY cycle per
-- order number covers every pre-existing order-bound receipt before the
-- current boundary (or before now for orders that are not active). Windows
-- are contiguous, so each NULL-stamped row belongs to exactly one cycle.
INSERT INTO public.pharmflow_order_cycles_v1
    (pharmacy_id, order_number, started_at, ended_at, start_source, end_reason)
SELECT x.pharmacy_id, x.o, x.first_at, x.window_end, 'LEGACY', 'LEGACY_BACKFILL'
  FROM (
    SELECT t.pharmacy_id,
           upper(regexp_replace(t.order_number, '\s+', '', 'g')) AS o,
           min(t.created_at) AS first_at,
           coalesce(max(b.boundary), now()) AS window_end
      FROM public.pharmflow_receiving_transactions_v1 t
      LEFT JOIN pharmflow_cycle_backfill_v1 b
        ON b.pharmacy_id = t.pharmacy_id
       AND b.o = upper(regexp_replace(t.order_number, '\s+', '', 'g'))
     WHERE coalesce(btrim(t.order_number), '') <> ''
       AND t.created_at < coalesce(b.boundary, now())
     GROUP BY 1, 2
  ) x
 WHERE x.first_at <= x.window_end;

-- Session-local working table of this migration only; no stored data.
DROP TABLE pg_temp.pharmflow_cycle_backfill_v1;

-- 6. Review list for orders whose boundary could not be proven ---------------
CREATE OR REPLACE FUNCTION public.list_pharmflow_order_cycle_review_v1(p_pharmacy_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM pharmflow_auth_private.require_access(
        p_pharmacy_id, 'RECEIVING', true, 'list_pharmflow_order_cycle_review_v1', NULL);
    IF NOT public.pharmflow_receiving_member_v2(p_pharmacy_id) THEN
        RAISE EXCEPTION 'Pharmacy access required';
    END IF;

    RETURN (
        SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                   'order_number', c.order_number,
                   'cycle_id', c.cycle_id,
                   'started_at', c.started_at,
                   'start_source', c.start_source,
                   'review_reason', c.review_reason,
                   'earlier_receipts', e.n,
                   'earlier_quantity', e.q) ORDER BY c.order_number), '[]'::jsonb)
          FROM public.pharmflow_order_cycles_v1 c
          CROSS JOIN LATERAL (
              SELECT count(*) AS n, coalesce(sum(t.quantity), 0) AS q
                FROM public.pharmflow_receiving_transactions_v1 t
               WHERE t.pharmacy_id = c.pharmacy_id
                 AND coalesce(pg_catalog.btrim(t.order_number), '') <> ''
                 AND pg_catalog.upper(pg_catalog.regexp_replace(t.order_number, '\s+', '', 'g')) = c.order_number
                 AND t.order_cycle_id IS DISTINCT FROM c.cycle_id
                 AND t.created_at < c.started_at
          ) e
         WHERE c.pharmacy_id = p_pharmacy_id
           AND c.ended_at IS NULL
           AND c.review_required
    );
END;
$$;
REVOKE ALL ON FUNCTION public.list_pharmflow_order_cycle_review_v1(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.list_pharmflow_order_cycle_review_v1(uuid) TO authenticated;

-- 7. Delta V4 -------------------------------------------------------------------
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
                    'started_at', cc.started_at)),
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
    -- for rows written before cycle identity (order_cycle_id NULL), when the
    -- server wrote it at or after the cycle start. Fail closed: an active
    -- order without an open cycle returns no order-bound rows.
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
                OR (k.c IS NOT NULL AND s.order_cycle_id IS NOT NULL
                    AND s.order_cycle_id::text = k.c->>'cycle_id')
                OR (k.c IS NOT NULL AND s.order_cycle_id IS NULL
                    AND s.created_at >= (k.c->>'started_at')::timestamptz)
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
                OR (k.c IS NOT NULL AND s.order_cycle_id IS NOT NULL
                    AND s.order_cycle_id::text = k.c->>'cycle_id')
                OR (k.c IS NOT NULL AND s.order_cycle_id IS NULL
                    AND s.created_at >= (k.c->>'started_at')::timestamptz)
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
$pfmig_20261209020000$]);

COMMIT;
