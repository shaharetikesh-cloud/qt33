-- ==========================================================================
-- Attendance granular records — Supabase table for Connected app sync
-- ==========================================================================
-- Idempotent: safe if public.attendance_records already exists with an older shape.
-- Does NOT modify DLR / erp_records tables.
-- Prerequisites: RLS helpers from rls_substation_access_hardening (if used).
-- ==========================================================================

create table if not exists public.attendance_records (
  id                 text primary key,
  substation_id      text not null,
  owner_user_id      text null,
  record_date        date not null,
  shift              text not null default 'cells',
  employee_key       text not null default '',
  payload            jsonb not null default '{}'::jsonb,
  updated_by         text null,
  device_id          text null,
  client_updated_at  timestamptz not null default timezone('utc', now()),
  server_received_at timestamptz not null default timezone('utc', now()),
  version            bigint not null default 1,
  deleted            boolean not null default false,
  updated_at         timestamptz not null default timezone('utc', now())
);

-- Upgrade legacy / partial tables (CREATE TABLE IF NOT EXISTS skips new columns).
alter table public.attendance_records add column if not exists substation_id text;
alter table public.attendance_records add column if not exists owner_user_id text;
alter table public.attendance_records add column if not exists record_date date;
alter table public.attendance_records add column if not exists shift text default 'cells';
alter table public.attendance_records add column if not exists employee_key text default '';
alter table public.attendance_records add column if not exists payload jsonb default '{}'::jsonb;
alter table public.attendance_records add column if not exists updated_by text;
alter table public.attendance_records add column if not exists device_id text;
alter table public.attendance_records add column if not exists client_updated_at timestamptz default timezone('utc', now());
alter table public.attendance_records add column if not exists server_received_at timestamptz default timezone('utc', now());
alter table public.attendance_records add column if not exists version bigint default 1;
alter table public.attendance_records add column if not exists deleted boolean default false;
alter table public.attendance_records add column if not exists updated_at timestamptz default timezone('utc', now());

-- Backfill record_date from payload or legacy column names when null.
update public.attendance_records
set record_date = coalesce(
  record_date,
  nullif(payload->>'record_date', '')::date,
  nullif(payload->>'recordDate', '')::date,
  nullif(payload->>'date', '')::date,
  (client_updated_at at time zone 'utc')::date,
  (updated_at at time zone 'utc')::date,
  current_date
)
where record_date is null;

update public.attendance_records
set substation_id = coalesce(
  nullif(substation_id, ''),
  nullif(payload->>'substation_id', ''),
  nullif(payload->>'substationId', ''),
  'unknown'
)
where substation_id is null or substation_id = '';

update public.attendance_records
set shift = coalesce(nullif(shift, ''), nullif(payload->>'shift', ''), 'cells')
where shift is null or shift = '';

update public.attendance_records
set employee_key = coalesce(
  nullif(employee_key, ''),
  nullif(payload->>'employee_key', ''),
  nullif(payload->>'employeeKey', ''),
  ''
)
where employee_key is null;

update public.attendance_records
set payload = coalesce(payload, '{}'::jsonb)
where payload is null;

alter table public.attendance_records alter column substation_id set not null;
alter table public.attendance_records alter column record_date set not null;
alter table public.attendance_records alter column shift set default 'cells';
alter table public.attendance_records alter column shift set not null;
alter table public.attendance_records alter column employee_key set default '';
alter table public.attendance_records alter column employee_key set not null;
alter table public.attendance_records alter column payload set default '{}'::jsonb;
alter table public.attendance_records alter column payload set not null;
alter table public.attendance_records alter column client_updated_at set default timezone('utc', now());
alter table public.attendance_records alter column client_updated_at set not null;
alter table public.attendance_records alter column server_received_at set default timezone('utc', now());
alter table public.attendance_records alter column server_received_at set not null;
alter table public.attendance_records alter column version set default 1;
alter table public.attendance_records alter column version set not null;
alter table public.attendance_records alter column deleted set default false;
alter table public.attendance_records alter column deleted set not null;
alter table public.attendance_records alter column updated_at set default timezone('utc', now());
alter table public.attendance_records alter column updated_at set not null;

create index if not exists attendance_records_substation_date_idx
  on public.attendance_records (substation_id, record_date desc);

create index if not exists attendance_records_owner_idx
  on public.attendance_records (owner_user_id);

create index if not exists attendance_records_updated_idx
  on public.attendance_records (updated_at desc);

create or replace function public.set_attendance_records_timestamps()
returns trigger
language plpgsql
as $$
begin
  new.server_received_at = timezone('utc', now());
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists trg_attendance_records_timestamps on public.attendance_records;
create trigger trg_attendance_records_timestamps
  before insert or update on public.attendance_records
  for each row execute function public.set_attendance_records_timestamps();

alter table public.attendance_records enable row level security;

drop policy if exists attendance_records_select on public.attendance_records;
create policy attendance_records_select on public.attendance_records
  for select using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id)
  );

drop policy if exists attendance_records_insert on public.attendance_records;
create policy attendance_records_insert on public.attendance_records
  for insert with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id)
  );

drop policy if exists attendance_records_update on public.attendance_records;
create policy attendance_records_update on public.attendance_records
  for update
  using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id)
  )
  with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id)
  );

drop policy if exists attendance_records_delete on public.attendance_records;
create policy attendance_records_delete on public.attendance_records
  for delete using (
    public.is_super_admin_actor()
    or (
      public.can_access_substation_text(substation_id)
      and public.is_substation_admin_actor()
    )
  );
