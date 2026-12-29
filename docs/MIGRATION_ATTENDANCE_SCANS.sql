-- Passages de badge horodatés, sans séance.
-- À exécuter une fois dans Supabase (SQL Editor). Le serveur écrit avec la
-- clé service_role, donc aucune politique n'est ouverte aux clients anon/authenticated.

create table if not exists public.attendance_scans (
  id uuid primary key default gen_random_uuid(),
  client_op_id uuid not null unique,
  member_id text not null,
  scanned_at timestamptz not null,
  received_at timestamptz not null default now(),
  scanned_by_chef_id text,
  device_id text,
  auth_mode text not null default 'unknown'
);

create index if not exists attendance_scans_scanned_at_idx
  on public.attendance_scans (scanned_at);

create index if not exists attendance_scans_member_scanned_idx
  on public.attendance_scans (member_id, scanned_at);

alter table public.attendance_scans enable row level security;

grant select, insert on public.attendance_scans to service_role;

create or replace function public.record_attendance_scan(
  p_client_op_id uuid,
  p_member_id text,
  p_scanned_at timestamptz,
  p_scanned_by_chef_id text,
  p_device_id text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_member_id, 0));

  if exists (
    select 1 from public.attendance_scans where client_op_id = p_client_op_id
  ) then
    return 'duplicate';
  end if;

  if exists (
    select 1
    from public.attendance_scans
    where member_id = p_member_id
      and scanned_at between p_scanned_at - interval '2 minutes' and p_scanned_at + interval '2 minutes'
  ) then
    return 'duplicate';
  end if;

  insert into public.attendance_scans (
    client_op_id,
    member_id,
    scanned_at,
    scanned_by_chef_id,
    device_id,
    auth_mode
  ) values (
    p_client_op_id,
    p_member_id,
    p_scanned_at,
    p_scanned_by_chef_id,
    p_device_id,
    'session'
  ) returning id into inserted_id;

  return 'accepted';
exception
  when unique_violation then
    return 'duplicate';
end;
$$;

revoke all on function public.record_attendance_scan(uuid, text, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.record_attendance_scan(uuid, text, timestamptz, text, text) to service_role;
