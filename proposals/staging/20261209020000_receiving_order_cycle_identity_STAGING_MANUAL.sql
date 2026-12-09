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
-- Reset Receipt Archive (owner approved 9 Dec 2026, 02:02 UTC): every ledger
-- row deleted by Reset is copied, in the Reset transaction, into
-- pharmflow_receiving_reset_archive_v1 (Historical Data domain). Reset itself
-- is unchanged. Delete All Historical Data also clears that archive.
--
-- Additive and forward-only. No existing ledger row is updated or deleted.
-- Security: the cycle table has RLS on, no policies and no client grants;
-- only SECURITY DEFINER code reads or writes it. V4 keeps its signature,
-- grants, SECURITY DEFINER and search_path.
--
-- Rollback (Staging): re-apply the V4 body of
-- 20261209001447_receiving_workspace_delta_v4_single_snapshot.sql and the
-- delete_all_pharmflow_historical_data_v2 body of 20261025115032, then drop
-- the five triggers. Tables and the column may stay (inert).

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
-- * An order that is not in the new manifest ends its cycle: RESET when this
--   transaction carries this pharmacy's Reset marker (section 7; takes
--   precedence), else FINALIZED when the registry records a completion inside
--   this cycle, otherwise CLOSED.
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
    -- RESET only when this very transaction is a Reset of this pharmacy: the
    -- transaction-bound marker written by pharmflow_mark_workspace_reset_v1
    -- (section 7) when Reset bumps the generation, before it deletes the
    -- manifest. Same marker as the Reset Receipt Archive.
    SELECT EXISTS (
        SELECT 1 FROM pharmflow_receiving_private.reset_markers_v1 mk
         WHERE mk.pharmacy_id = v_pharmacy
           AND mk.reset_xact = pg_catalog.pg_current_xact_id()
    ) INTO v_reset;

    UPDATE public.pharmflow_order_cycles_v1 c
       SET ended_at = pg_catalog.now(),
           end_reason = CASE
               WHEN c.order_number = ANY (v_active) THEN 'SUPERSEDED_BY_UPLOAD'
               -- A real Reset of this pharmacy in this transaction always wins,
               -- even when the registry already says received/finalized.
               WHEN v_reset THEN 'RESET'
               WHEN EXISTS (
                   SELECT 1 FROM public.pharmflow_orders r
                    WHERE r.pharmacy_id = v_pharmacy
                      AND pg_catalog.upper(pg_catalog.regexp_replace(r.order_number, '\s+', '', 'g')) = c.order_number
                      AND pg_catalog.lower(pg_catalog.btrim(coalesce(r.status, ''))) IN ('received', 'finalized', 'closed')
                      AND r.received_at >= c.started_at) THEN 'FINALIZED'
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

-- 7. Reset Receipt Archive -----------------------------------------------------
-- atomic_reset_pharmflow_current_workspace_v4 (unchanged) runs, in ONE
-- transaction and in this order: (a) bump workspace generation and set
-- reset_at/reset_by, (b) delete unfinished registry/source rows, (c) delete the
-- Active Order Manifest (cycles end with RESET), (d) delete every receiving
-- ledger row of the pharmacy, (e) other Current Workspace cleanup.
-- Marker: step (a) is the only server write that both increments the
-- generation and changes reset_at. A trigger on it records the CURRENT
-- TRANSACTION ID (pg_current_xact_id, 64-bit, never reused) for that pharmacy.
-- A ledger DELETE is archived only when a marker for the same pharmacy and
-- the same transaction id exists, so ordinary deletes, single-order deletes,
-- Delete All Historical Data and any other transaction never archive, and a
-- rolled-back Reset leaves neither marker nor archive rows. Reset behaviour,
-- what it deletes and what the user sees are unchanged.
CREATE SCHEMA IF NOT EXISTS pharmflow_receiving_private;

CREATE TABLE IF NOT EXISTS pharmflow_receiving_private.reset_markers_v1 (
    pharmacy_id uuid NOT NULL,
    reset_xact xid8 NOT NULL,
    generation bigint NOT NULL,
    reset_at timestamptz NOT NULL,
    reset_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (pharmacy_id, reset_xact)
);
ALTER TABLE pharmflow_receiving_private.reset_markers_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE pharmflow_receiving_private.reset_markers_v1 FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.pharmflow_receiving_reset_archive_v1 (
    archive_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pharmacy_id uuid NOT NULL,
    transaction_id text NOT NULL,
    order_number text,
    item_code text,
    item_name text,
    gtin text,
    quantity numeric,
    source text,
    device_id text,
    occurred_at timestamptz,
    payload jsonb,
    created_at timestamptz,
    original_row jsonb NOT NULL,
    order_cycle_id uuid,
    cycle_attribution text NOT NULL,
    reset_generation bigint NOT NULL,
    reset_at timestamptz NOT NULL,
    reset_by uuid,
    reset_xact xid8 NOT NULL,
    archived_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pharmflow_receiving_reset_archive_v1_attr_chk
        CHECK (cycle_attribution IN ('STAMPED', 'CYCLE_WINDOW', 'ORDERLESS', 'NO_CYCLE')),
    CONSTRAINT pharmflow_receiving_reset_archive_v1_once_uq
        UNIQUE (pharmacy_id, reset_xact, transaction_id)
);
CREATE INDEX IF NOT EXISTS pharmflow_receiving_reset_archive_v1_page_idx
    ON public.pharmflow_receiving_reset_archive_v1 (pharmacy_id, archived_at, archive_id);
CREATE INDEX IF NOT EXISTS pharmflow_receiving_reset_archive_v1_order_idx
    ON public.pharmflow_receiving_reset_archive_v1 (pharmacy_id, order_number, created_at);
ALTER TABLE public.pharmflow_receiving_reset_archive_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pharmflow_receiving_reset_archive_v1 FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.pharmflow_receiving_reset_archive_v1 IS
    'Historical Data domain: every receiving ledger row deleted by a Current Workspace Reset, copied in the Reset transaction with all original fields (original_row), its order cycle and the reset generation. Never read by Current Workspace, Delta V4, balances or counters. Removed only by delete_all_pharmflow_historical_data_v2.';

CREATE OR REPLACE FUNCTION public.pharmflow_mark_workspace_reset_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    -- Every non-Reset writer creates the row with generation 0 and no
    -- reset_at (save/patch/close paths: ON CONFLICT DO NOTHING). Reset creates
    -- it with generation 1 and reset_at, or increments it by exactly one and
    -- sets a new reset_at. Only those two shapes are a Reset.
    IF NEW.reset_at IS NOT NULL AND (
           (TG_OP = 'INSERT' AND NEW.generation = 1)
        OR (TG_OP = 'UPDATE' AND NEW.generation = OLD.generation + 1
            AND NEW.reset_at IS DISTINCT FROM OLD.reset_at)) THEN
        INSERT INTO pharmflow_receiving_private.reset_markers_v1
            (pharmacy_id, reset_xact, generation, reset_at, reset_by)
        VALUES (NEW.pharmacy_id, pg_catalog.pg_current_xact_id(), NEW.generation, NEW.reset_at, NEW.reset_by)
        ON CONFLICT (pharmacy_id, reset_xact) DO UPDATE
            SET generation = excluded.generation, reset_at = excluded.reset_at, reset_by = excluded.reset_by;
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.pharmflow_mark_workspace_reset_v1() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER pharmflow_mark_workspace_reset_v1
    AFTER INSERT OR UPDATE ON public.pharmflow_workspace_generation_v1
    FOR EACH ROW EXECUTE FUNCTION public.pharmflow_mark_workspace_reset_v1();

CREATE OR REPLACE FUNCTION public.pharmflow_archive_reset_receipts_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.pharmflow_receiving_reset_archive_v1 (
        pharmacy_id, transaction_id, order_number, item_code, item_name, gtin,
        quantity, source, device_id, occurred_at, payload, created_at,
        original_row, order_cycle_id, cycle_attribution,
        reset_generation, reset_at, reset_by, reset_xact)
    SELECT r.pharmacy_id, r.transaction_id, r.order_number, r.item_code, r.item_name, r.gtin,
           r.quantity, r.source, r.device_id, r.occurred_at, r.payload, r.created_at,
           pg_catalog.to_jsonb(r),
           coalesce(r.order_cycle_id, w.cycle_id),
           CASE WHEN r.order_cycle_id IS NOT NULL THEN 'STAMPED'
                WHEN coalesce(pg_catalog.btrim(r.order_number), '') = '' THEN 'ORDERLESS'
                WHEN w.cycle_id IS NOT NULL THEN 'CYCLE_WINDOW'
                ELSE 'NO_CYCLE' END,
           m.generation, m.reset_at, m.reset_by, m.reset_xact
      FROM removed_rows r
      JOIN LATERAL (
          SELECT mk.* FROM pharmflow_receiving_private.reset_markers_v1 mk
           WHERE mk.pharmacy_id = r.pharmacy_id
             AND mk.reset_xact = pg_catalog.pg_current_xact_id()
           ORDER BY mk.generation DESC LIMIT 1
      ) m ON true
      LEFT JOIN LATERAL (
          SELECT c.cycle_id FROM public.pharmflow_order_cycles_v1 c
           WHERE r.order_cycle_id IS NULL
             AND coalesce(pg_catalog.btrim(r.order_number), '') <> ''
             AND c.pharmacy_id = r.pharmacy_id
             AND c.order_number = pg_catalog.upper(pg_catalog.regexp_replace(r.order_number, '\s+', '', 'g'))
             AND c.started_at <= r.created_at
             AND (c.ended_at IS NULL OR r.created_at < c.ended_at)
           ORDER BY c.started_at DESC LIMIT 1
      ) w ON true
    ON CONFLICT (pharmacy_id, reset_xact, transaction_id) DO NOTHING;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.pharmflow_archive_reset_receipts_v1() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER pharmflow_archive_reset_receipts_v1
    AFTER DELETE ON public.pharmflow_receiving_transactions_v1
    REFERENCING OLD TABLE AS removed_rows
    FOR EACH STATEMENT EXECUTE FUNCTION public.pharmflow_archive_reset_receipts_v1();

-- Read access (Historical Data): pharmacy members with Receiving read access.
CREATE OR REPLACE FUNCTION public.list_pharmflow_reset_receipt_archive_v1(
    p_pharmacy_id uuid,
    p_order_number text DEFAULT NULL,
    p_from timestamptz DEFAULT NULL,
    p_to timestamptz DEFAULT NULL,
    p_after_archived_at timestamptz DEFAULT NULL,
    p_after_archive_id uuid DEFAULT NULL,
    p_limit integer DEFAULT 500
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_limit integer := greatest(1, least(coalesce(p_limit, 500), 1000));
    v_order text := nullif(pg_catalog.upper(pg_catalog.regexp_replace(coalesce(p_order_number, ''), '\s+', '', 'g')), '');
    v_rows jsonb;
    v_count integer;
BEGIN
    PERFORM pharmflow_auth_private.require_access(
        p_pharmacy_id, 'RECEIVING', false, 'list_pharmflow_reset_receipt_archive_v1', NULL);
    IF NOT public.pharmflow_receiving_member_v2(p_pharmacy_id) THEN
        RAISE EXCEPTION 'Pharmacy access required';
    END IF;

    WITH page AS (
        SELECT a.*
          FROM public.pharmflow_receiving_reset_archive_v1 a
         WHERE a.pharmacy_id = p_pharmacy_id
           AND (v_order IS NULL
                OR pg_catalog.upper(pg_catalog.regexp_replace(coalesce(a.order_number, ''), '\s+', '', 'g')) = v_order)
           AND (p_from IS NULL OR a.created_at >= p_from)
           AND (p_to IS NULL OR a.created_at < p_to)
           AND (p_after_archived_at IS NULL
                OR (a.archived_at, a.archive_id) > (p_after_archived_at, coalesce(p_after_archive_id, '00000000-0000-0000-0000-000000000000'::uuid)))
         ORDER BY a.archived_at, a.archive_id
         LIMIT v_limit
    )
    SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'archive_id', p.archive_id, 'transaction_id', p.transaction_id,
               'order_number', p.order_number, 'item_code', p.item_code, 'item_name', p.item_name,
               'gtin', p.gtin, 'quantity', p.quantity, 'source', p.source, 'device_id', p.device_id,
               'occurred_at', p.occurred_at, 'created_at', p.created_at, 'payload', p.payload,
               'order_cycle_id', p.order_cycle_id, 'cycle_attribution', p.cycle_attribution,
               'reset_generation', p.reset_generation, 'reset_at', p.reset_at, 'reset_by', p.reset_by,
               'archived_at', p.archived_at, 'original_row', p.original_row)
               ORDER BY p.archived_at, p.archive_id), '[]'::jsonb),
           count(*)
      INTO v_rows, v_count
      FROM page p;

    RETURN pg_catalog.jsonb_build_object(
        'rows', v_rows,
        'row_count', v_count,
        'has_more', v_count = v_limit,
        'next_cursor', CASE WHEN v_count > 0 THEN pg_catalog.jsonb_build_object(
            'archived_at', v_rows->(v_count - 1)->>'archived_at',
            'archive_id', v_rows->(v_count - 1)->>'archive_id') END);
END;
$$;
REVOKE ALL ON FUNCTION public.list_pharmflow_reset_receipt_archive_v1(uuid,text,timestamptz,timestamptz,timestamptz,uuid,integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.list_pharmflow_reset_receipt_archive_v1(uuid,text,timestamptz,timestamptz,timestamptz,uuid,integer) TO authenticated;

-- 8. Delete All Historical Data also removes the Reset Receipt Archive ---------
-- Fail closed on drift: the body below is the repository body of
-- 20261025115032 plus the archive delete/verification. If the deployed body
-- is not that exact repository body, the migration stops (nothing applied).
DO $$
BEGIN
    IF (SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n'))
          FROM pg_catalog.pg_proc p
         WHERE p.oid = 'public.delete_all_pharmflow_historical_data_v2(uuid,text)'::regprocedure)
       IS DISTINCT FROM '7b1afdebc4f02ad7f768df9edea667ff' THEN
        RAISE EXCEPTION 'delete_all_pharmflow_historical_data_v2 differs from the repository version; migration stopped, nothing changed';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_all_pharmflow_historical_data_v2(p_pharmacy_id uuid, p_confirmation text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_historical_order_numbers text[] := '{}'::text[];
    v_orders_deleted bigint := 0;
    v_archives_deleted bigint := 0;
    v_source_rows_deleted bigint := 0;
    v_receiving_transactions_deleted bigint := 0;
    v_remaining_historical_orders bigint := 0;
    v_remaining_archives bigint := 0;
    v_active_orders_preserved bigint := 0;
    v_reset_archive_deleted bigint := 0;
    v_remaining_reset_archive bigint := 0;
begin
 PERFORM pharmflow_auth_private.require_receiving_compat(p_pharmacy_id,'RECEIVING',true,'delete_all_pharmflow_historical_data_v2');

    if auth.uid() is null or not public.is_pharmacy_admin(p_pharmacy_id) then
        raise exception 'Pharmacy admin permission required';
    end if;

    if upper(trim(coalesce(p_confirmation,''))) <> 'DELETE ALL HISTORICAL DATA' then
        raise exception 'Invalid confirmation';
    end if;

    -- Build the complete known Historical Order set BEFORE deleting anything.
    -- Include registry historical states plus Order Numbers carried only by a
    -- finalized archive (legacy/finalized-before-registry cases).
    select coalesce(array_agg(distinct x.order_number), '{}'::text[])
      into v_historical_order_numbers
      from (
          select upper(trim(o.order_number)) as order_number
            from public.pharmflow_orders o
           where o.pharmacy_id=p_pharmacy_id
             and lower(trim(coalesce(o.status,''))) in ('received','finalized','closed')
             and nullif(trim(coalesce(o.order_number,'')),'') is not null

          union

          select upper(trim(n)) as order_number
            from public.pharmflow_finalized_archives_v1 a
            cross join lateral unnest(coalesce(a.order_numbers,'{}'::text[])) n
           where a.pharmacy_id=p_pharmacy_id
             and nullif(trim(coalesce(n,'')),'') is not null
      ) x;

    -- Immutable original-source snapshots belong to the historical order and
    -- must not survive Delete All Historical Data / Item Transfer cleanup.
    if coalesce(array_length(v_historical_order_numbers,1),0) > 0 then
        delete from public.pharmflow_order_source_items s
         where s.pharmacy_id=p_pharmacy_id
           and upper(trim(s.order_number))=any(v_historical_order_numbers);
        get diagnostics v_source_rows_deleted=row_count;

        -- Remove only receiving ledger rows for historical orders. Transactions
        -- for current active orders remain available and synchronized.
        delete from public.pharmflow_receiving_transactions_v1 t
         where t.pharmacy_id=p_pharmacy_id
           and upper(trim(coalesce(t.order_number,'')))=any(v_historical_order_numbers);
        get diagnostics v_receiving_transactions_deleted=row_count;
    end if;

    -- Finalized Archive is historical by definition and tenant-scoped.
    delete from public.pharmflow_finalized_archives_v1 a
     where a.pharmacy_id=p_pharmacy_id;
    get diagnostics v_archives_deleted=row_count;

    -- Reset Receipt Archive is historical by definition and tenant-scoped.
    delete from public.pharmflow_receiving_reset_archive_v1 r
     where r.pharmacy_id=p_pharmacy_id;
    get diagnostics v_reset_archive_deleted=row_count;

    -- Delete ONLY received/finalized/closed lifecycle rows.
    delete from public.pharmflow_orders o
     where o.pharmacy_id=p_pharmacy_id
       and lower(trim(coalesce(o.status,''))) in ('received','finalized','closed');
    get diagnostics v_orders_deleted=row_count;

    -- Server-side fail-fast verification. If either count is non-zero, raise;
    -- PostgreSQL rolls the entire transaction back rather than reporting a
    -- false success.
    select count(*)
      into v_remaining_historical_orders
      from public.pharmflow_orders o
     where o.pharmacy_id=p_pharmacy_id
       and lower(trim(coalesce(o.status,''))) in ('received','finalized','closed');

    select count(*)
      into v_remaining_archives
      from public.pharmflow_finalized_archives_v1 a
     where a.pharmacy_id=p_pharmacy_id;

    select count(*)
      into v_remaining_reset_archive
      from public.pharmflow_receiving_reset_archive_v1 r
     where r.pharmacy_id=p_pharmacy_id;

    if v_remaining_historical_orders<>0 or v_remaining_archives<>0 or v_remaining_reset_archive<>0 then
        raise exception
            'Historical deletion verification failed: orders %, archives %, reset receipts %',
            v_remaining_historical_orders,
            v_remaining_archives,
            v_remaining_reset_archive;
    end if;

    select count(*)
      into v_active_orders_preserved
      from public.pharmflow_orders o
     where o.pharmacy_id=p_pharmacy_id
       and lower(trim(coalesce(o.status,'uploaded'))) not in ('received','finalized','closed');

    return jsonb_build_object(
        'success',true,
        'pharmacy_id',p_pharmacy_id,
        'historical_orders_deleted',v_orders_deleted,
        'finalized_archives_deleted',v_archives_deleted,
        'historical_source_rows_deleted',v_source_rows_deleted,
        'historical_receiving_transactions_deleted',v_receiving_transactions_deleted,
        'remaining_historical_orders',v_remaining_historical_orders,
        'remaining_finalized_archives',v_remaining_archives,
        'reset_receipt_archive_deleted',v_reset_archive_deleted,
        'remaining_reset_receipt_archive',v_remaining_reset_archive,
        'active_orders_preserved',v_active_orders_preserved,
        'verified_at',now()
    );
end;
$function$;
REVOKE ALL ON FUNCTION public.delete_all_pharmflow_historical_data_v2(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.delete_all_pharmflow_historical_data_v2(uuid,text) TO authenticated;

-- 9. Delta V4 -------------------------------------------------------------------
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
-- Reset Receipt Archive (owner approved 9 Dec 2026, 02:02 UTC): every ledger
-- row deleted by Reset is copied, in the Reset transaction, into
-- pharmflow_receiving_reset_archive_v1 (Historical Data domain). Reset itself
-- is unchanged. Delete All Historical Data also clears that archive.
--
-- Additive and forward-only. No existing ledger row is updated or deleted.
-- Security: the cycle table has RLS on, no policies and no client grants;
-- only SECURITY DEFINER code reads or writes it. V4 keeps its signature,
-- grants, SECURITY DEFINER and search_path.
--
-- Rollback (Staging): re-apply the V4 body of
-- 20261209001447_receiving_workspace_delta_v4_single_snapshot.sql and the
-- delete_all_pharmflow_historical_data_v2 body of 20261025115032, then drop
-- the five triggers. Tables and the column may stay (inert).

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
-- * An order that is not in the new manifest ends its cycle: RESET when this
--   transaction carries this pharmacy's Reset marker (section 7; takes
--   precedence), else FINALIZED when the registry records a completion inside
--   this cycle, otherwise CLOSED.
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
    -- RESET only when this very transaction is a Reset of this pharmacy: the
    -- transaction-bound marker written by pharmflow_mark_workspace_reset_v1
    -- (section 7) when Reset bumps the generation, before it deletes the
    -- manifest. Same marker as the Reset Receipt Archive.
    SELECT EXISTS (
        SELECT 1 FROM pharmflow_receiving_private.reset_markers_v1 mk
         WHERE mk.pharmacy_id = v_pharmacy
           AND mk.reset_xact = pg_catalog.pg_current_xact_id()
    ) INTO v_reset;

    UPDATE public.pharmflow_order_cycles_v1 c
       SET ended_at = pg_catalog.now(),
           end_reason = CASE
               WHEN c.order_number = ANY (v_active) THEN 'SUPERSEDED_BY_UPLOAD'
               -- A real Reset of this pharmacy in this transaction always wins,
               -- even when the registry already says received/finalized.
               WHEN v_reset THEN 'RESET'
               WHEN EXISTS (
                   SELECT 1 FROM public.pharmflow_orders r
                    WHERE r.pharmacy_id = v_pharmacy
                      AND pg_catalog.upper(pg_catalog.regexp_replace(r.order_number, '\s+', '', 'g')) = c.order_number
                      AND pg_catalog.lower(pg_catalog.btrim(coalesce(r.status, ''))) IN ('received', 'finalized', 'closed')
                      AND r.received_at >= c.started_at) THEN 'FINALIZED'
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

-- 7. Reset Receipt Archive -----------------------------------------------------
-- atomic_reset_pharmflow_current_workspace_v4 (unchanged) runs, in ONE
-- transaction and in this order: (a) bump workspace generation and set
-- reset_at/reset_by, (b) delete unfinished registry/source rows, (c) delete the
-- Active Order Manifest (cycles end with RESET), (d) delete every receiving
-- ledger row of the pharmacy, (e) other Current Workspace cleanup.
-- Marker: step (a) is the only server write that both increments the
-- generation and changes reset_at. A trigger on it records the CURRENT
-- TRANSACTION ID (pg_current_xact_id, 64-bit, never reused) for that pharmacy.
-- A ledger DELETE is archived only when a marker for the same pharmacy and
-- the same transaction id exists, so ordinary deletes, single-order deletes,
-- Delete All Historical Data and any other transaction never archive, and a
-- rolled-back Reset leaves neither marker nor archive rows. Reset behaviour,
-- what it deletes and what the user sees are unchanged.
CREATE SCHEMA IF NOT EXISTS pharmflow_receiving_private;

CREATE TABLE IF NOT EXISTS pharmflow_receiving_private.reset_markers_v1 (
    pharmacy_id uuid NOT NULL,
    reset_xact xid8 NOT NULL,
    generation bigint NOT NULL,
    reset_at timestamptz NOT NULL,
    reset_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (pharmacy_id, reset_xact)
);
ALTER TABLE pharmflow_receiving_private.reset_markers_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE pharmflow_receiving_private.reset_markers_v1 FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.pharmflow_receiving_reset_archive_v1 (
    archive_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pharmacy_id uuid NOT NULL,
    transaction_id text NOT NULL,
    order_number text,
    item_code text,
    item_name text,
    gtin text,
    quantity numeric,
    source text,
    device_id text,
    occurred_at timestamptz,
    payload jsonb,
    created_at timestamptz,
    original_row jsonb NOT NULL,
    order_cycle_id uuid,
    cycle_attribution text NOT NULL,
    reset_generation bigint NOT NULL,
    reset_at timestamptz NOT NULL,
    reset_by uuid,
    reset_xact xid8 NOT NULL,
    archived_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pharmflow_receiving_reset_archive_v1_attr_chk
        CHECK (cycle_attribution IN ('STAMPED', 'CYCLE_WINDOW', 'ORDERLESS', 'NO_CYCLE')),
    CONSTRAINT pharmflow_receiving_reset_archive_v1_once_uq
        UNIQUE (pharmacy_id, reset_xact, transaction_id)
);
CREATE INDEX IF NOT EXISTS pharmflow_receiving_reset_archive_v1_page_idx
    ON public.pharmflow_receiving_reset_archive_v1 (pharmacy_id, archived_at, archive_id);
CREATE INDEX IF NOT EXISTS pharmflow_receiving_reset_archive_v1_order_idx
    ON public.pharmflow_receiving_reset_archive_v1 (pharmacy_id, order_number, created_at);
ALTER TABLE public.pharmflow_receiving_reset_archive_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pharmflow_receiving_reset_archive_v1 FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.pharmflow_receiving_reset_archive_v1 IS
    'Historical Data domain: every receiving ledger row deleted by a Current Workspace Reset, copied in the Reset transaction with all original fields (original_row), its order cycle and the reset generation. Never read by Current Workspace, Delta V4, balances or counters. Removed only by delete_all_pharmflow_historical_data_v2.';

CREATE OR REPLACE FUNCTION public.pharmflow_mark_workspace_reset_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    -- Every non-Reset writer creates the row with generation 0 and no
    -- reset_at (save/patch/close paths: ON CONFLICT DO NOTHING). Reset creates
    -- it with generation 1 and reset_at, or increments it by exactly one and
    -- sets a new reset_at. Only those two shapes are a Reset.
    IF NEW.reset_at IS NOT NULL AND (
           (TG_OP = 'INSERT' AND NEW.generation = 1)
        OR (TG_OP = 'UPDATE' AND NEW.generation = OLD.generation + 1
            AND NEW.reset_at IS DISTINCT FROM OLD.reset_at)) THEN
        INSERT INTO pharmflow_receiving_private.reset_markers_v1
            (pharmacy_id, reset_xact, generation, reset_at, reset_by)
        VALUES (NEW.pharmacy_id, pg_catalog.pg_current_xact_id(), NEW.generation, NEW.reset_at, NEW.reset_by)
        ON CONFLICT (pharmacy_id, reset_xact) DO UPDATE
            SET generation = excluded.generation, reset_at = excluded.reset_at, reset_by = excluded.reset_by;
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.pharmflow_mark_workspace_reset_v1() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER pharmflow_mark_workspace_reset_v1
    AFTER INSERT OR UPDATE ON public.pharmflow_workspace_generation_v1
    FOR EACH ROW EXECUTE FUNCTION public.pharmflow_mark_workspace_reset_v1();

CREATE OR REPLACE FUNCTION public.pharmflow_archive_reset_receipts_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.pharmflow_receiving_reset_archive_v1 (
        pharmacy_id, transaction_id, order_number, item_code, item_name, gtin,
        quantity, source, device_id, occurred_at, payload, created_at,
        original_row, order_cycle_id, cycle_attribution,
        reset_generation, reset_at, reset_by, reset_xact)
    SELECT r.pharmacy_id, r.transaction_id, r.order_number, r.item_code, r.item_name, r.gtin,
           r.quantity, r.source, r.device_id, r.occurred_at, r.payload, r.created_at,
           pg_catalog.to_jsonb(r),
           coalesce(r.order_cycle_id, w.cycle_id),
           CASE WHEN r.order_cycle_id IS NOT NULL THEN 'STAMPED'
                WHEN coalesce(pg_catalog.btrim(r.order_number), '') = '' THEN 'ORDERLESS'
                WHEN w.cycle_id IS NOT NULL THEN 'CYCLE_WINDOW'
                ELSE 'NO_CYCLE' END,
           m.generation, m.reset_at, m.reset_by, m.reset_xact
      FROM removed_rows r
      JOIN LATERAL (
          SELECT mk.* FROM pharmflow_receiving_private.reset_markers_v1 mk
           WHERE mk.pharmacy_id = r.pharmacy_id
             AND mk.reset_xact = pg_catalog.pg_current_xact_id()
           ORDER BY mk.generation DESC LIMIT 1
      ) m ON true
      LEFT JOIN LATERAL (
          SELECT c.cycle_id FROM public.pharmflow_order_cycles_v1 c
           WHERE r.order_cycle_id IS NULL
             AND coalesce(pg_catalog.btrim(r.order_number), '') <> ''
             AND c.pharmacy_id = r.pharmacy_id
             AND c.order_number = pg_catalog.upper(pg_catalog.regexp_replace(r.order_number, '\s+', '', 'g'))
             AND c.started_at <= r.created_at
             AND (c.ended_at IS NULL OR r.created_at < c.ended_at)
           ORDER BY c.started_at DESC LIMIT 1
      ) w ON true
    ON CONFLICT (pharmacy_id, reset_xact, transaction_id) DO NOTHING;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.pharmflow_archive_reset_receipts_v1() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER pharmflow_archive_reset_receipts_v1
    AFTER DELETE ON public.pharmflow_receiving_transactions_v1
    REFERENCING OLD TABLE AS removed_rows
    FOR EACH STATEMENT EXECUTE FUNCTION public.pharmflow_archive_reset_receipts_v1();

-- Read access (Historical Data): pharmacy members with Receiving read access.
CREATE OR REPLACE FUNCTION public.list_pharmflow_reset_receipt_archive_v1(
    p_pharmacy_id uuid,
    p_order_number text DEFAULT NULL,
    p_from timestamptz DEFAULT NULL,
    p_to timestamptz DEFAULT NULL,
    p_after_archived_at timestamptz DEFAULT NULL,
    p_after_archive_id uuid DEFAULT NULL,
    p_limit integer DEFAULT 500
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_limit integer := greatest(1, least(coalesce(p_limit, 500), 1000));
    v_order text := nullif(pg_catalog.upper(pg_catalog.regexp_replace(coalesce(p_order_number, ''), '\s+', '', 'g')), '');
    v_rows jsonb;
    v_count integer;
BEGIN
    PERFORM pharmflow_auth_private.require_access(
        p_pharmacy_id, 'RECEIVING', false, 'list_pharmflow_reset_receipt_archive_v1', NULL);
    IF NOT public.pharmflow_receiving_member_v2(p_pharmacy_id) THEN
        RAISE EXCEPTION 'Pharmacy access required';
    END IF;

    WITH page AS (
        SELECT a.*
          FROM public.pharmflow_receiving_reset_archive_v1 a
         WHERE a.pharmacy_id = p_pharmacy_id
           AND (v_order IS NULL
                OR pg_catalog.upper(pg_catalog.regexp_replace(coalesce(a.order_number, ''), '\s+', '', 'g')) = v_order)
           AND (p_from IS NULL OR a.created_at >= p_from)
           AND (p_to IS NULL OR a.created_at < p_to)
           AND (p_after_archived_at IS NULL
                OR (a.archived_at, a.archive_id) > (p_after_archived_at, coalesce(p_after_archive_id, '00000000-0000-0000-0000-000000000000'::uuid)))
         ORDER BY a.archived_at, a.archive_id
         LIMIT v_limit
    )
    SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'archive_id', p.archive_id, 'transaction_id', p.transaction_id,
               'order_number', p.order_number, 'item_code', p.item_code, 'item_name', p.item_name,
               'gtin', p.gtin, 'quantity', p.quantity, 'source', p.source, 'device_id', p.device_id,
               'occurred_at', p.occurred_at, 'created_at', p.created_at, 'payload', p.payload,
               'order_cycle_id', p.order_cycle_id, 'cycle_attribution', p.cycle_attribution,
               'reset_generation', p.reset_generation, 'reset_at', p.reset_at, 'reset_by', p.reset_by,
               'archived_at', p.archived_at, 'original_row', p.original_row)
               ORDER BY p.archived_at, p.archive_id), '[]'::jsonb),
           count(*)
      INTO v_rows, v_count
      FROM page p;

    RETURN pg_catalog.jsonb_build_object(
        'rows', v_rows,
        'row_count', v_count,
        'has_more', v_count = v_limit,
        'next_cursor', CASE WHEN v_count > 0 THEN pg_catalog.jsonb_build_object(
            'archived_at', v_rows->(v_count - 1)->>'archived_at',
            'archive_id', v_rows->(v_count - 1)->>'archive_id') END);
END;
$$;
REVOKE ALL ON FUNCTION public.list_pharmflow_reset_receipt_archive_v1(uuid,text,timestamptz,timestamptz,timestamptz,uuid,integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.list_pharmflow_reset_receipt_archive_v1(uuid,text,timestamptz,timestamptz,timestamptz,uuid,integer) TO authenticated;

-- 8. Delete All Historical Data also removes the Reset Receipt Archive ---------
-- Fail closed on drift: the body below is the repository body of
-- 20261025115032 plus the archive delete/verification. If the deployed body
-- is not that exact repository body, the migration stops (nothing applied).
DO $$
BEGIN
    IF (SELECT pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n'))
          FROM pg_catalog.pg_proc p
         WHERE p.oid = 'public.delete_all_pharmflow_historical_data_v2(uuid,text)'::regprocedure)
       IS DISTINCT FROM '7b1afdebc4f02ad7f768df9edea667ff' THEN
        RAISE EXCEPTION 'delete_all_pharmflow_historical_data_v2 differs from the repository version; migration stopped, nothing changed';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_all_pharmflow_historical_data_v2(p_pharmacy_id uuid, p_confirmation text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_historical_order_numbers text[] := '{}'::text[];
    v_orders_deleted bigint := 0;
    v_archives_deleted bigint := 0;
    v_source_rows_deleted bigint := 0;
    v_receiving_transactions_deleted bigint := 0;
    v_remaining_historical_orders bigint := 0;
    v_remaining_archives bigint := 0;
    v_active_orders_preserved bigint := 0;
    v_reset_archive_deleted bigint := 0;
    v_remaining_reset_archive bigint := 0;
begin
 PERFORM pharmflow_auth_private.require_receiving_compat(p_pharmacy_id,'RECEIVING',true,'delete_all_pharmflow_historical_data_v2');

    if auth.uid() is null or not public.is_pharmacy_admin(p_pharmacy_id) then
        raise exception 'Pharmacy admin permission required';
    end if;

    if upper(trim(coalesce(p_confirmation,''))) <> 'DELETE ALL HISTORICAL DATA' then
        raise exception 'Invalid confirmation';
    end if;

    -- Build the complete known Historical Order set BEFORE deleting anything.
    -- Include registry historical states plus Order Numbers carried only by a
    -- finalized archive (legacy/finalized-before-registry cases).
    select coalesce(array_agg(distinct x.order_number), '{}'::text[])
      into v_historical_order_numbers
      from (
          select upper(trim(o.order_number)) as order_number
            from public.pharmflow_orders o
           where o.pharmacy_id=p_pharmacy_id
             and lower(trim(coalesce(o.status,''))) in ('received','finalized','closed')
             and nullif(trim(coalesce(o.order_number,'')),'') is not null

          union

          select upper(trim(n)) as order_number
            from public.pharmflow_finalized_archives_v1 a
            cross join lateral unnest(coalesce(a.order_numbers,'{}'::text[])) n
           where a.pharmacy_id=p_pharmacy_id
             and nullif(trim(coalesce(n,'')),'') is not null
      ) x;

    -- Immutable original-source snapshots belong to the historical order and
    -- must not survive Delete All Historical Data / Item Transfer cleanup.
    if coalesce(array_length(v_historical_order_numbers,1),0) > 0 then
        delete from public.pharmflow_order_source_items s
         where s.pharmacy_id=p_pharmacy_id
           and upper(trim(s.order_number))=any(v_historical_order_numbers);
        get diagnostics v_source_rows_deleted=row_count;

        -- Remove only receiving ledger rows for historical orders. Transactions
        -- for current active orders remain available and synchronized.
        delete from public.pharmflow_receiving_transactions_v1 t
         where t.pharmacy_id=p_pharmacy_id
           and upper(trim(coalesce(t.order_number,'')))=any(v_historical_order_numbers);
        get diagnostics v_receiving_transactions_deleted=row_count;
    end if;

    -- Finalized Archive is historical by definition and tenant-scoped.
    delete from public.pharmflow_finalized_archives_v1 a
     where a.pharmacy_id=p_pharmacy_id;
    get diagnostics v_archives_deleted=row_count;

    -- Reset Receipt Archive is historical by definition and tenant-scoped.
    delete from public.pharmflow_receiving_reset_archive_v1 r
     where r.pharmacy_id=p_pharmacy_id;
    get diagnostics v_reset_archive_deleted=row_count;

    -- Delete ONLY received/finalized/closed lifecycle rows.
    delete from public.pharmflow_orders o
     where o.pharmacy_id=p_pharmacy_id
       and lower(trim(coalesce(o.status,''))) in ('received','finalized','closed');
    get diagnostics v_orders_deleted=row_count;

    -- Server-side fail-fast verification. If either count is non-zero, raise;
    -- PostgreSQL rolls the entire transaction back rather than reporting a
    -- false success.
    select count(*)
      into v_remaining_historical_orders
      from public.pharmflow_orders o
     where o.pharmacy_id=p_pharmacy_id
       and lower(trim(coalesce(o.status,''))) in ('received','finalized','closed');

    select count(*)
      into v_remaining_archives
      from public.pharmflow_finalized_archives_v1 a
     where a.pharmacy_id=p_pharmacy_id;

    select count(*)
      into v_remaining_reset_archive
      from public.pharmflow_receiving_reset_archive_v1 r
     where r.pharmacy_id=p_pharmacy_id;

    if v_remaining_historical_orders<>0 or v_remaining_archives<>0 or v_remaining_reset_archive<>0 then
        raise exception
            'Historical deletion verification failed: orders %, archives %, reset receipts %',
            v_remaining_historical_orders,
            v_remaining_archives,
            v_remaining_reset_archive;
    end if;

    select count(*)
      into v_active_orders_preserved
      from public.pharmflow_orders o
     where o.pharmacy_id=p_pharmacy_id
       and lower(trim(coalesce(o.status,'uploaded'))) not in ('received','finalized','closed');

    return jsonb_build_object(
        'success',true,
        'pharmacy_id',p_pharmacy_id,
        'historical_orders_deleted',v_orders_deleted,
        'finalized_archives_deleted',v_archives_deleted,
        'historical_source_rows_deleted',v_source_rows_deleted,
        'historical_receiving_transactions_deleted',v_receiving_transactions_deleted,
        'remaining_historical_orders',v_remaining_historical_orders,
        'remaining_finalized_archives',v_remaining_archives,
        'reset_receipt_archive_deleted',v_reset_archive_deleted,
        'remaining_reset_receipt_archive',v_remaining_reset_archive,
        'active_orders_preserved',v_active_orders_preserved,
        'verified_at',now()
    );
end;
$function$;
REVOKE ALL ON FUNCTION public.delete_all_pharmflow_historical_data_v2(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.delete_all_pharmflow_historical_data_v2(uuid,text) TO authenticated;

-- 9. Delta V4 -------------------------------------------------------------------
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
