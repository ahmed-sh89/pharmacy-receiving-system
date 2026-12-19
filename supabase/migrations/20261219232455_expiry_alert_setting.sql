-- PharmFlow — shared Expiry Alert period (Receiving → Expiry quick integration).
-- Additive and backward compatible: one new pharmacy-scoped settings table and
-- two SECURITY DEFINER RPCs. No existing table, function, policy or grant changes.
-- Deny-by-default: RLS on, no client table grants; access only through the RPCs.

create table if not exists public.pharmflow_expiry_alert_settings_v1(
  pharmacy_id uuid primary key references public.pharmacies(id) on delete cascade,
  mode text not null check (mode in ('M3','M6','M12','RANGE')),
  range_start date,
  range_end date,
  revision bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pharmflow_expiry_alert_range_check check (
    (mode='RANGE' and range_start is not null and range_end is not null
      and range_start<=range_end and range_end<=range_start+interval '10 years')
    or (mode<>'RANGE' and range_start is null and range_end is null))
);
alter table public.pharmflow_expiry_alert_settings_v1 enable row level security;
revoke all on table public.pharmflow_expiry_alert_settings_v1 from public, anon, authenticated;

create or replace function public.get_pharmflow_expiry_alert_setting_v1(p_pharmacy_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog','public'
as $function$
declare r public.pharmflow_expiry_alert_settings_v1%rowtype;
begin
 perform pharmflow_auth_private.require_access(p_pharmacy_id,'EXPIRY',false,'get_pharmflow_expiry_alert_setting_v1',null);
 if auth.uid() is null or public.is_pharmacy_member(p_pharmacy_id) is not true then
  raise exception 'Pharmacy access required' using errcode='42501';
 end if;
 select * into r from public.pharmflow_expiry_alert_settings_v1 where pharmacy_id=p_pharmacy_id;
 if not found then
  -- Default until a pharmacy administrator saves a period.
  return jsonb_build_object('pharmacy_id',p_pharmacy_id,'mode','M6','range_start',null,'range_end',null,'revision',0,'configured',false);
 end if;
 return jsonb_build_object('pharmacy_id',r.pharmacy_id,'mode',r.mode,'range_start',r.range_start,'range_end',r.range_end,
  'revision',r.revision,'configured',true,'updated_at',r.updated_at);
end $function$;

create or replace function public.save_pharmflow_expiry_alert_setting_v1(
  p_pharmacy_id uuid, p_mode text, p_range_start date, p_range_end date, p_expected_revision bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog','public'
as $function$
declare v_revision bigint;
begin
 perform pharmflow_auth_private.require_access(p_pharmacy_id,'EXPIRY',true,'save_pharmflow_expiry_alert_setting_v1',null);
 if auth.uid() is null or public.is_pharmacy_member(p_pharmacy_id) is not true or public.is_pharmacy_admin(p_pharmacy_id) is not true then
  raise exception 'Pharmacy administrator access required' using errcode='42501';
 end if;
 if p_mode is null or p_mode not in ('M3','M6','M12','RANGE') then raise exception 'Invalid Expiry Alert period';end if;
 if p_mode='RANGE' and (p_range_start is null or p_range_end is null or p_range_start>p_range_end
   or p_range_end>p_range_start+interval '10 years' or p_range_start<date '2020-01-01' or p_range_end>date '2200-12-31') then
  raise exception 'Invalid Expiry Alert date range';
 end if;
 if p_mode<>'RANGE' and (p_range_start is not null or p_range_end is not null) then raise exception 'Date range applies to Custom only';end if;
 perform pg_advisory_xact_lock(hashtextextended('expiry-alert-setting/'||p_pharmacy_id::text,0));
 select revision into v_revision from public.pharmflow_expiry_alert_settings_v1 where pharmacy_id=p_pharmacy_id for update;
 if p_expected_revision is null or p_expected_revision<>coalesce(v_revision,0) then raise exception 'EXPIRY_ALERT_CONFLICT';end if;
 insert into public.pharmflow_expiry_alert_settings_v1(pharmacy_id,mode,range_start,range_end,revision,updated_at,updated_by)
 values(p_pharmacy_id,p_mode,case when p_mode='RANGE' then p_range_start end,case when p_mode='RANGE' then p_range_end end,1,now(),auth.uid())
 on conflict(pharmacy_id) do update set mode=excluded.mode,range_start=excluded.range_start,range_end=excluded.range_end,
  revision=public.pharmflow_expiry_alert_settings_v1.revision+1,updated_at=now(),updated_by=auth.uid();
 return public.get_pharmflow_expiry_alert_setting_v1(p_pharmacy_id);
end $function$;

revoke all on function public.get_pharmflow_expiry_alert_setting_v1(uuid) from public, anon;
revoke all on function public.save_pharmflow_expiry_alert_setting_v1(uuid,text,date,date,bigint) from public, anon;
grant execute on function public.get_pharmflow_expiry_alert_setting_v1(uuid) to authenticated;
grant execute on function public.save_pharmflow_expiry_alert_setting_v1(uuid,text,date,date,bigint) to authenticated;

comment on table public.pharmflow_expiry_alert_settings_v1 is 'One shared Expiry Alert period per pharmacy (Desktop and Handheld). Read/written only through get_/save_pharmflow_expiry_alert_setting_v1.';
