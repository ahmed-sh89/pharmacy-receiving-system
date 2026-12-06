-- PharmFlow Staging ONLY (tovkcakucyagvbzvlnks). NEVER run on Production.
-- Remaining part of the 6 Dec 2026 Staging functional sync (owner-approved scope).
-- Blocked only because the Supabase MCP destructive-statement confirmation never
-- reached the owner. Apply in the Supabase Studio SQL editor of the Staging project
-- (or via MCP with the confirmation answered). It runs as one transaction.
-- No table data is changed. DROP FUNCTION is needed only where Staging's return type
-- differs from Production; grants are restored at the end to match Production
-- (authenticated only). Rollback source: staging_sync_backup.objects_20261206.
-- Function bodies: Production pg_get_functiondef as of 6 Dec 2026; close/clear come
-- from supabase/migrations/20261122223000_guard_active_order_close.sql (same logic).
BEGIN;

-- Staging guard: aborts (and rolls back everything) unless this is the Staging
-- project. The backup schema exists only in Staging (verified absent in Production).
DO $$
BEGIN
  IF to_regnamespace('staging_sync_backup') IS NULL
     OR to_regprocedure('public.close_pharmflow_active_order_v1(uuid,text,text,bigint,bigint,timestamptz,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'ABORT: not PharmFlow Staging, or this script was already applied';
  END IF;
END $$;

-- 1) Active Order close guard
CREATE OR REPLACE FUNCTION public.close_pharmflow_active_order_v1(
    p_pharmacy_id uuid,
    p_file_id text,
    p_order_number text,
    p_expected_generation bigint,
    p_expected_revision bigint,
    p_expected_updated_at timestamptz,
    p_manifest jsonb
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_generation bigint;
    v_current public.pharmflow_active_order_manifest_v1%ROWTYPE;
    v_remaining_files jsonb;
    v_target_count integer;
BEGIN
    PERFORM pharmflow_auth_private.require_access(
        p_pharmacy_id, 'RECEIVING', true, 'close_pharmflow_active_order_v1', NULL
    );
    IF NOT public.pharmflow_manifest_member_v2(p_pharmacy_id) THEN
        RAISE EXCEPTION 'Pharmacy access required';
    END IF;

    SELECT g.generation INTO v_generation
      FROM public.pharmflow_workspace_generation_v1 g
     WHERE g.pharmacy_id = p_pharmacy_id
       FOR UPDATE;

    SELECT m.* INTO v_current
      FROM public.pharmflow_active_order_manifest_v1 m
     WHERE m.pharmacy_id = p_pharmacy_id
       FOR UPDATE;

    IF NOT FOUND
       OR v_generation IS DISTINCT FROM p_expected_generation
       OR v_current.workspace_generation IS DISTINCT FROM p_expected_generation
       OR v_current.revision IS DISTINCT FROM p_expected_revision
       OR v_current.updated_at IS DISTINCT FROM p_expected_updated_at THEN
        RAISE EXCEPTION 'STALE_ACTIVE_ORDER_CLOSE';
    END IF;

    SELECT count(*) FILTER (WHERE f.value->>'id' = p_file_id
                   AND upper(regexp_replace(coalesce(nullif(f.value->>'documentId',''),
                       f.value->>'orderNumber', ''), '\s', '', 'g')) = p_order_number),
           coalesce(jsonb_agg(f.value ORDER BY f.ordinality)
               FILTER (WHERE f.value->>'id' IS DISTINCT FROM p_file_id), '[]'::jsonb)
      INTO v_target_count, v_remaining_files
      FROM jsonb_array_elements(v_current.manifest->'orderFiles') WITH ORDINALITY AS f;

    IF v_target_count <> 1 OR p_order_number IS NULL OR p_order_number = '' THEN
        RAISE EXCEPTION 'STALE_ACTIVE_ORDER_CLOSE';
    END IF;

    IF v_remaining_files = '[]'::jsonb AND p_manifest IS NULL THEN
        DELETE FROM public.pharmflow_active_order_manifest_v1
         WHERE pharmacy_id = p_pharmacy_id;
    ELSIF v_remaining_files <> '[]'::jsonb
          AND p_manifest->'orderFiles' = v_remaining_files THEN
        PERFORM public.save_pharmflow_active_order_manifest_v4(
            p_pharmacy_id, p_manifest, p_expected_generation, p_expected_revision
        );
    ELSE
        RAISE EXCEPTION 'ACTIVE_ORDER_CLOSE_INVALID_REMAINDER';
    END IF;

    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.close_pharmflow_active_order_v1(
    uuid, text, text, bigint, bigint, timestamptz, jsonb
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.close_pharmflow_active_order_v1(
    uuid, text, text, bigint, bigint, timestamptz, jsonb
) TO authenticated;

-- The old endpoint is still used after Receive Order and Receive All.
-- It may clear a manifest only when each active order was already finalized.
CREATE OR REPLACE FUNCTION public.clear_pharmflow_active_order_manifest_v2(p_pharmacy_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_manifest jsonb;
BEGIN
    PERFORM pharmflow_auth_private.require_receiving_compat(
        p_pharmacy_id, 'RECEIVING', true, 'clear_pharmflow_active_order_manifest_v2'
    );
    IF NOT public.pharmflow_manifest_member_v2(p_pharmacy_id) THEN
        RAISE EXCEPTION 'Pharmacy access required';
    END IF;

    PERFORM 1 FROM public.pharmflow_workspace_generation_v1
     WHERE pharmacy_id = p_pharmacy_id FOR UPDATE;

    SELECT m.manifest INTO v_manifest
      FROM public.pharmflow_active_order_manifest_v1 m
     WHERE m.pharmacy_id = p_pharmacy_id FOR UPDATE;

    IF NOT FOUND THEN
        RETURN true;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(v_manifest->'orderFiles') AS f(value)
        WHERE NOT EXISTS (
            SELECT 1
              FROM public.pharmflow_orders o
             WHERE o.pharmacy_id = p_pharmacy_id
               AND o.order_number = upper(regexp_replace(coalesce(
                   nullif(f.value->>'documentId',''), f.value->>'orderNumber', ''
               ), '\s', '', 'g'))
               AND o.status = 'received'
               AND o.received_at IS NOT NULL
        )
    ) THEN
        RAISE EXCEPTION 'ACTIVE_ORDERS_CHANGED_REFRESH_REQUIRED';
    END IF;

    DELETE FROM public.pharmflow_active_order_manifest_v1
     WHERE pharmacy_id = p_pharmacy_id;
    RETURN true;
END;
$$;

-- 2) Return-type alignment (DROP + CREATE)
DROP FUNCTION public.count_pharmflow_needs_review_v2(uuid,text);
CREATE FUNCTION public.count_pharmflow_needs_review_v2(p_pharmacy_id uuid, p_workflow text DEFAULT 'RECEIVING'::text)
 RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_count integer;
begin
PERFORM pharmflow_auth_private.require_access(p_pharmacy_id,upper(coalesce(p_workflow,'RECEIVING')),false,'count_pharmflow_needs_review_v2',NULL);
    if auth.uid() is null or not public.is_pharmacy_member(p_pharmacy_id) then
        raise exception 'Pharmacy access required';
    end if;
    select count(*)::integer into v_count
      from (
        select r.gtin, coalesce(r.order_number,''), r.review_reason
          from public.pharmflow_needs_review_v2 r
         where r.pharmacy_id=p_pharmacy_id and r.status='PENDING'
           and r.workflow=upper(trim(coalesce(p_workflow,'RECEIVING')))
         group by r.gtin, coalesce(r.order_number,''), r.review_reason
      ) grouped_cases;
    return coalesce(v_count,0);
end;
$function$;

DROP FUNCTION public.deactivate_pharmacy_expiry_worker(uuid,uuid);
CREATE FUNCTION public.deactivate_pharmacy_expiry_worker(p_pharmacy_id uuid, p_worker_id uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
declare w public.pharmflow_expiry_workers_v1%rowtype;
begin
PERFORM pharmflow_auth_private.require_access(p_pharmacy_id,'EXPIRY',true,'deactivate_pharmacy_expiry_worker',NULL);
 perform pharmflow_expiry_private.valid_auth_session();
 if public.is_pharmacy_member(p_pharmacy_id) is not true or public.is_pharmacy_admin(p_pharmacy_id) is not true then raise exception 'Pharmacy administrator required';end if;
 perform pg_advisory_xact_lock(hashtextextended('expiry-operators/'||p_pharmacy_id::text,0));
 select * into w from public.pharmflow_expiry_workers_v1 where id=p_worker_id and pharmacy_id=p_pharmacy_id for update;
 if not found then return false;end if;
 if not w.active then return true;end if;
 update public.pharmflow_expiry_workers_v1 set active=false,updated_at=now() where id=w.id returning * into w;
 insert into pharmflow_expiry_private.operator_audit_v1(pharmacy_id,worker_id,actor,action,name) values(p_pharmacy_id,w.id,auth.uid(),'DEACTIVATE',w.worker_name);
 return true;
end $function$;

DROP FUNCTION public.save_pharmacy_expiry_worker(uuid,text);
CREATE FUNCTION public.save_pharmacy_expiry_worker(p_pharmacy_id uuid, p_worker_name text)
 RETURNS TABLE(worker_id uuid, worker_name text, active boolean) LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
declare w public.pharmflow_expiry_workers_v1%rowtype;n text:=btrim(p_worker_name);
begin
PERFORM pharmflow_auth_private.require_access(p_pharmacy_id,'EXPIRY',true,'save_pharmacy_expiry_worker',NULL);
 perform pharmflow_expiry_private.valid_auth_session();
 if public.is_pharmacy_member(p_pharmacy_id) is not true or public.is_pharmacy_admin(p_pharmacy_id) is not true then raise exception 'Pharmacy administrator required';end if;
 if n is null or length(n)<2 or length(n)>60 or n~'[[:cntrl:]]' then raise exception 'Enter an Operator name of 2 to 60 characters';end if;
 perform pg_advisory_xact_lock(hashtextextended('expiry-operators/'||p_pharmacy_id::text,0));
 select existing.* into w from public.pharmflow_expiry_workers_v1 existing where existing.pharmacy_id=p_pharmacy_id and lower(btrim(existing.worker_name))=lower(n);
 if found then if not w.active then raise exception 'Operator name already exists (inactive)';end if;return query select w.id,w.worker_name,w.active; return;end if;
 insert into public.pharmflow_expiry_workers_v1(pharmacy_id,worker_name,active,created_by) values(p_pharmacy_id,n,true,auth.uid()) returning * into w;
 insert into pharmflow_expiry_private.operator_audit_v1(pharmacy_id,worker_id,actor,action,name) values(p_pharmacy_id,w.id,auth.uid(),'ADD',n);
 return query select w.id,w.worker_name,w.active; return;
end $function$;

-- 3) Identifier removal RPCs (Production bodies; they DELETE one mapping row by design)
CREATE OR REPLACE FUNCTION public.remove_pharmflow_global_identifier_v2(p_operation_id uuid, p_identifier_id uuid, p_expected_mapping_revision bigint, p_reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 v_mapping public.pharmflow_global_item_identifiers_v2%rowtype;
 v_reason text:=btrim(coalesce(p_reason,''));
begin
PERFORM pharmflow_auth_private.require_access(NULL,'GLOBAL',true,'remove_pharmflow_global_identifier_v2',p_operation_id::text);
 if auth.uid() is null or not public.pharmflow_is_reference_master_admin_v1() then raise exception 'Global Identifier write permission required';end if;
  perform pg_advisory_xact_lock(hashtextextended(m.identifier_key,1152)) from public.pharmflow_global_item_identifiers_v2 m where m.id=p_identifier_id;
  perform pg_advisory_xact_lock(hashtextextended(m.identifier_key,1153)) from public.pharmflow_global_item_identifiers_v2 m where m.id=p_identifier_id;
 if p_operation_id is null or p_identifier_id is null or coalesce(p_expected_mapping_revision,0)<=0 or v_reason='' then raise exception 'Operation, identifier, revision and reason are required';end if;
 select * into v_mapping from public.pharmflow_global_item_identifiers_v2 where id=p_identifier_id for update;
 if v_mapping.id is null then raise exception 'Identifier mapping is missing';end if;
 if v_mapping.mapping_revision<>p_expected_mapping_revision then raise exception 'Identifier mapping changed; refresh before removing';end if;
 insert into public.pharmflow_identifier_mapping_audit_v1(operation_id,action,identifier_id,identifier_display,identifier_key,old_item_code,new_item_code,reason,performed_by)
 values(p_operation_id,'REMOVE',v_mapping.id,v_mapping.identifier_display,v_mapping.identifier_key,v_mapping.item_code,null,v_reason,auth.uid());
 delete from public.pharmflow_global_item_identifiers_v2 where id=v_mapping.id;
 return jsonb_build_object('success',true,'removedIdentifierId',v_mapping.id,'itemCode',v_mapping.item_code);
end $function$;

CREATE OR REPLACE FUNCTION public.remove_pharmflow_pharmacy_identifier_v2(p_operation_id uuid, p_pharmacy_id uuid, p_identifier_id uuid, p_expected_mapping_revision bigint, p_reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_reason text := btrim(coalesce(p_reason,'')); v_audit public.pharmflow_pharmacy_identifier_mapping_audit_v2%rowtype;
  v_mapping public.pharmflow_pharmacy_gtin_v1%rowtype; v_result jsonb;
begin
PERFORM pharmflow_auth_private.require_access(p_pharmacy_id,'DATA',true,'remove_pharmflow_pharmacy_identifier_v2',p_operation_id::text);
  if not public.pharmflow_is_pharmacy_identifier_admin_v2(p_pharmacy_id) then raise exception 'Pharmacy ADMIN access is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(m.identifier_key,1152)) from public.pharmflow_pharmacy_gtin_v1 m where m.id=p_identifier_id and m.pharmacy_id=p_pharmacy_id;
  perform pg_advisory_xact_lock(hashtextextended(m.identifier_key,1153)) from public.pharmflow_pharmacy_gtin_v1 m where m.id=p_identifier_id and m.pharmacy_id=p_pharmacy_id;
  if p_operation_id is null or p_identifier_id is null or coalesce(p_expected_mapping_revision,0)<=0 or v_reason='' then raise exception 'Operation, mapping, revision and reason are required'; end if;
  select * into v_audit from public.pharmflow_pharmacy_identifier_mapping_audit_v2 where pharmacy_id=p_pharmacy_id and operation_id=p_operation_id;
  if v_audit.id is not null then
    if v_audit.action<>'REMOVE' or v_audit.mapping_id<>p_identifier_id then raise exception 'Operation ID was already used with different pharmacy mapping input'; end if;
    return v_audit.result;
  end if;
  select * into v_mapping from public.pharmflow_pharmacy_gtin_v1 where pharmacy_id=p_pharmacy_id and id=p_identifier_id for update;
  if v_mapping.id is null then raise exception 'Pharmacy identifier mapping not found'; end if;
  if v_mapping.mapping_revision<>p_expected_mapping_revision then raise exception 'Pharmacy identifier mapping changed; reload before removing'; end if;
  v_result:=jsonb_build_object('success',true,'scope','PHARMACY','action','REMOVE','identifierId',v_mapping.id,'identifierDisplay',v_mapping.identifier_display,'identifierKey',v_mapping.identifier_key,'itemCode',v_mapping.item_code);
  delete from public.pharmflow_pharmacy_gtin_v1 where id=v_mapping.id;
  insert into public.pharmflow_pharmacy_identifier_mapping_audit_v2(pharmacy_id,operation_id,action,identifier_display,identifier_key,mapping_id,old_item_code,reason,result)
  values(p_pharmacy_id,p_operation_id,'REMOVE',v_mapping.identifier_display,v_mapping.identifier_key,v_mapping.id,v_mapping.item_code,v_reason,v_result);
  return v_result;
end;
$function$;

-- 4) Grants: exactly Production's ACL {postgres=X, authenticated=X} (verified 6 Dec 2026).
-- Covers the 7 functions above plus the 7 RPCs added earlier on Staging, which were
-- granted service_role in excess of Production. Nothing is widened.
DO $$
DECLARE r regprocedure;
BEGIN
 FOR r IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname IN (
     'close_pharmflow_active_order_v1','clear_pharmflow_active_order_manifest_v2',
     'count_pharmflow_needs_review_v2','deactivate_pharmacy_expiry_worker','save_pharmacy_expiry_worker',
     'remove_pharmflow_global_identifier_v2','remove_pharmflow_pharmacy_identifier_v2',
     'cancel_pharmflow_expiry_capture_v1','correct_pharmacy_expiry_current_state_v1',
     'list_pharmflow_handheld_receiving_history_v1','remove_pharmflow_settings_identifier_v1',
     'create_pharmflow_global_item_and_learn_v1','learn_pharmflow_identifier_v2','update_my_pharmacy_name')
 LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, service_role', r);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r);
 END LOOP;
END $$;

-- 5) Verification: aborts and rolls back if any of the 14 ACLs differs from Production.
DO $$
DECLARE bad text;
BEGIN
 SELECT string_agg(p.oid::regprocedure::text, ', ') INTO bad
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN (
     'close_pharmflow_active_order_v1','clear_pharmflow_active_order_manifest_v2',
     'count_pharmflow_needs_review_v2','deactivate_pharmacy_expiry_worker','save_pharmacy_expiry_worker',
     'remove_pharmflow_global_identifier_v2','remove_pharmflow_pharmacy_identifier_v2',
     'cancel_pharmflow_expiry_capture_v1','correct_pharmacy_expiry_current_state_v1',
     'list_pharmflow_handheld_receiving_history_v1','remove_pharmflow_settings_identifier_v1',
     'create_pharmflow_global_item_and_learn_v1','learn_pharmflow_identifier_v2','update_my_pharmacy_name')
    AND (has_function_privilege('anon', p.oid, 'EXECUTE')
      OR has_function_privilege('service_role', p.oid, 'EXECUTE')
      OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE'));
 IF bad IS NOT NULL THEN RAISE EXCEPTION 'ACL mismatch: %', bad; END IF;
END $$;

COMMIT;
