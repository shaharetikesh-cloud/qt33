-- ==========================================================================
-- Attendance Module — Supabase Schema & RLS  (DO NOT AUTO-APPLY)
-- ==========================================================================
-- This migration file is prepared for manual review.
-- It creates isolated attendance_* tables; it does NOT modify any existing
-- QT33/DLR tables, profiles, substations, or RLS policies.
--
-- Prerequisites:
--   1. pgcrypto extension (already enabled in QT33 combined_schema.sql)
--   2. Existing helper functions from rls_substation_access_hardening:
--      - public.current_actor_uid_text()
--      - public.current_actor_role()
--      - public.is_super_admin_actor()
--      - public.is_substation_admin_actor()
--      - public.can_access_substation_text(text)
--      - public.actor_profile_substation_text()
-- ==========================================================================

-- -------------------------------------------------------------------
-- 0) Shared trigger for updated_at (reuse existing if present)
-- -------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;


-- ===================================================================
--  TABLE 1: attendance_employees
--  Employee master specific to attendance tracking.
-- ===================================================================
create table if not exists public.attendance_employees (
  id             uuid        primary key default gen_random_uuid(),
  substation_id  uuid        not null,
  name           text        not null,
  cpf            text,
  employee_type  text,
  designation    text,
  mobile         text,
  email          text,
  address        text,
  joining_date   date,
  weekly_off     text,
  status         text        not null default 'Active',
  color          text,
  company_name   text,
  metadata       jsonb       not null default '{}'::jsonb,
  created_by     uuid,
  created_at     timestamptz not null default timezone('utc', now()),
  updated_at     timestamptz not null default timezone('utc', now())
);

create index if not exists attendance_employees_substation_idx
  on public.attendance_employees(substation_id);

drop trigger if exists trg_attendance_employees_updated_at on public.attendance_employees;
create trigger trg_attendance_employees_updated_at
  before update on public.attendance_employees
  for each row execute function public.set_updated_at();


-- ===================================================================
--  TABLE 2: attendance_months
--  One row per substation per month — header/settings for that period.
-- ===================================================================
create table if not exists public.attendance_months (
  id             uuid        primary key default gen_random_uuid(),
  substation_id  uuid        not null,
  year           int         not null,
  month          int         not null check (month >= 1 and month <= 12),
  sheet_type     text        not null default 'simple',
  status         text        not null default 'draft',
  remark         text,
  metadata       jsonb       not null default '{}'::jsonb,
  created_by     uuid,
  created_at     timestamptz not null default timezone('utc', now()),
  updated_at     timestamptz not null default timezone('utc', now()),
  unique (substation_id, year, month, sheet_type)
);

create index if not exists attendance_months_substation_idx
  on public.attendance_months(substation_id);

drop trigger if exists trg_attendance_months_updated_at on public.attendance_months;
create trigger trg_attendance_months_updated_at
  before update on public.attendance_months
  for each row execute function public.set_updated_at();


-- ===================================================================
--  TABLE 3: attendance_entries
--  Daily attendance values (P, A, CL, EL, etc.) per employee per day.
-- ===================================================================
create table if not exists public.attendance_entries (
  id              uuid        primary key default gen_random_uuid(),
  substation_id   uuid        not null,
  month_id        uuid        references public.attendance_months(id) on delete cascade,
  employee_id     uuid        references public.attendance_employees(id) on delete cascade,
  day             int         not null check (day >= 1 and day <= 31),
  value           text        not null default '-',
  remark          text,
  created_by      uuid,
  created_at      timestamptz not null default timezone('utc', now()),
  updated_at      timestamptz not null default timezone('utc', now()),
  unique (month_id, employee_id, day)
);

create index if not exists attendance_entries_substation_idx
  on public.attendance_entries(substation_id);
create index if not exists attendance_entries_month_idx
  on public.attendance_entries(month_id);

drop trigger if exists trg_attendance_entries_updated_at on public.attendance_entries;
create trigger trg_attendance_entries_updated_at
  before update on public.attendance_entries
  for each row execute function public.set_updated_at();


-- ===================================================================
--  TABLE 4: attendance_shift_entries
--  Shift duty values (I, II, III or A, B, C) per employee per day.
-- ===================================================================
create table if not exists public.attendance_shift_entries (
  id              uuid        primary key default gen_random_uuid(),
  substation_id   uuid        not null,
  month_id        uuid        references public.attendance_months(id) on delete cascade,
  employee_id     uuid        references public.attendance_employees(id) on delete cascade,
  day             int         not null check (day >= 1 and day <= 31),
  shift_value     text        not null default '-',
  created_by      uuid,
  created_at      timestamptz not null default timezone('utc', now()),
  updated_at      timestamptz not null default timezone('utc', now()),
  unique (month_id, employee_id, day)
);

create index if not exists attendance_shift_entries_substation_idx
  on public.attendance_shift_entries(substation_id);
create index if not exists attendance_shift_entries_month_idx
  on public.attendance_shift_entries(month_id);

drop trigger if exists trg_attendance_shift_entries_updated_at on public.attendance_shift_entries;
create trigger trg_attendance_shift_entries_updated_at
  before update on public.attendance_shift_entries
  for each row execute function public.set_updated_at();


-- ===================================================================
--  TABLE 5: attendance_night_allowance
--  Night-shift allowance counts per employee per month.
-- ===================================================================
create table if not exists public.attendance_night_allowance (
  id              uuid        primary key default gen_random_uuid(),
  substation_id   uuid        not null,
  month_id        uuid        references public.attendance_months(id) on delete cascade,
  employee_id     uuid        references public.attendance_employees(id) on delete cascade,
  night_count     int         not null default 0,
  rate            numeric(10,2) not null default 0,
  total_amount    numeric(12,2) not null default 0,
  created_by      uuid,
  created_at      timestamptz not null default timezone('utc', now()),
  updated_at      timestamptz not null default timezone('utc', now()),
  unique (month_id, employee_id)
);

create index if not exists attendance_night_allowance_substation_idx
  on public.attendance_night_allowance(substation_id);

drop trigger if exists trg_attendance_night_allowance_updated_at on public.attendance_night_allowance;
create trigger trg_attendance_night_allowance_updated_at
  before update on public.attendance_night_allowance
  for each row execute function public.set_updated_at();


-- ===================================================================
--  TABLE 6: attendance_overtime
--  Overtime entries per employee per month.
-- ===================================================================
create table if not exists public.attendance_overtime (
  id              uuid        primary key default gen_random_uuid(),
  substation_id   uuid        not null,
  month_id        uuid        references public.attendance_months(id) on delete cascade,
  employee_id     uuid        references public.attendance_employees(id) on delete cascade,
  category        text,
  hours           numeric(6,2) not null default 0,
  remark          text,
  created_by      uuid,
  created_at      timestamptz not null default timezone('utc', now()),
  updated_at      timestamptz not null default timezone('utc', now())
);

create index if not exists attendance_overtime_substation_idx
  on public.attendance_overtime(substation_id);
create index if not exists attendance_overtime_month_idx
  on public.attendance_overtime(month_id);

drop trigger if exists trg_attendance_overtime_updated_at on public.attendance_overtime;
create trigger trg_attendance_overtime_updated_at
  before update on public.attendance_overtime
  for each row execute function public.set_updated_at();


-- ===================================================================
--  TABLE 7: attendance_settings
--  Per-substation attendance configuration.
-- ===================================================================
create table if not exists public.attendance_settings (
  id              uuid        primary key default gen_random_uuid(),
  substation_id   uuid        not null unique,
  settings_json   jsonb       not null default '{}'::jsonb,
  created_by      uuid,
  created_at      timestamptz not null default timezone('utc', now()),
  updated_at      timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_attendance_settings_updated_at on public.attendance_settings;
create trigger trg_attendance_settings_updated_at
  before update on public.attendance_settings
  for each row execute function public.set_updated_at();


-- ===================================================================
--  TABLE 8: attendance_audit_logs
--  Immutable audit trail of attendance data changes.
-- ===================================================================
create table if not exists public.attendance_audit_logs (
  id              uuid        primary key default gen_random_uuid(),
  substation_id   uuid        not null,
  table_name      text        not null,
  record_id       uuid,
  action          text        not null check (action in ('insert','update','delete')),
  old_data        jsonb,
  new_data        jsonb,
  created_by      uuid,
  created_at      timestamptz not null default timezone('utc', now()),
  updated_at      timestamptz not null default timezone('utc', now())
);

create index if not exists attendance_audit_logs_substation_idx
  on public.attendance_audit_logs(substation_id);
create index if not exists attendance_audit_logs_table_idx
  on public.attendance_audit_logs(table_name);

drop trigger if exists trg_attendance_audit_logs_updated_at on public.attendance_audit_logs;
create trigger trg_attendance_audit_logs_updated_at
  before update on public.attendance_audit_logs
  for each row execute function public.set_updated_at();


-- ===================================================================
--  RLS — Enable Row Level Security on all attendance tables
-- ===================================================================
alter table public.attendance_employees       enable row level security;
alter table public.attendance_months          enable row level security;
alter table public.attendance_entries         enable row level security;
alter table public.attendance_shift_entries   enable row level security;
alter table public.attendance_night_allowance enable row level security;
alter table public.attendance_overtime        enable row level security;
alter table public.attendance_settings        enable row level security;
alter table public.attendance_audit_logs      enable row level security;


-- ===================================================================
--  RLS POLICIES
--
--  Strategy (mirrors rls_substation_access_hardening_2026_04_24.sql):
--    • super_admin  → full access to all rows
--    • substation_admin → access rows where substation_id matches
--      their assigned substation or substations they own/created
--    • normal / substation user → access rows where substation_id
--      matches their assigned profiles.substation_id
--
--  Reuses existing helper functions:
--    public.is_super_admin_actor()
--    public.can_access_substation_text(text)
-- ===================================================================

-- Helper macro: generates SELECT / INSERT / UPDATE / DELETE policies
-- for an attendance table using substation_id scoping.

-- ---------- attendance_employees ----------
drop policy if exists att_employees_select on public.attendance_employees;
create policy att_employees_select on public.attendance_employees
  for select using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_employees_insert on public.attendance_employees;
create policy att_employees_insert on public.attendance_employees
  for insert with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_employees_update on public.attendance_employees;
create policy att_employees_update on public.attendance_employees
  for update
  using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  )
  with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_employees_delete on public.attendance_employees;
create policy att_employees_delete on public.attendance_employees
  for delete using (
    public.is_super_admin_actor()
    or (
      public.can_access_substation_text(substation_id::text)
      and public.is_substation_admin_actor()
    )
  );

-- ---------- attendance_months ----------
drop policy if exists att_months_select on public.attendance_months;
create policy att_months_select on public.attendance_months
  for select using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_months_insert on public.attendance_months;
create policy att_months_insert on public.attendance_months
  for insert with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_months_update on public.attendance_months;
create policy att_months_update on public.attendance_months
  for update
  using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  )
  with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_months_delete on public.attendance_months;
create policy att_months_delete on public.attendance_months
  for delete using (
    public.is_super_admin_actor()
    or (
      public.can_access_substation_text(substation_id::text)
      and public.is_substation_admin_actor()
    )
  );

-- ---------- attendance_entries ----------
drop policy if exists att_entries_select on public.attendance_entries;
create policy att_entries_select on public.attendance_entries
  for select using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_entries_insert on public.attendance_entries;
create policy att_entries_insert on public.attendance_entries
  for insert with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_entries_update on public.attendance_entries;
create policy att_entries_update on public.attendance_entries
  for update
  using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  )
  with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_entries_delete on public.attendance_entries;
create policy att_entries_delete on public.attendance_entries
  for delete using (
    public.is_super_admin_actor()
    or (
      public.can_access_substation_text(substation_id::text)
      and public.is_substation_admin_actor()
    )
  );

-- ---------- attendance_shift_entries ----------
drop policy if exists att_shift_entries_select on public.attendance_shift_entries;
create policy att_shift_entries_select on public.attendance_shift_entries
  for select using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_shift_entries_insert on public.attendance_shift_entries;
create policy att_shift_entries_insert on public.attendance_shift_entries
  for insert with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_shift_entries_update on public.attendance_shift_entries;
create policy att_shift_entries_update on public.attendance_shift_entries
  for update
  using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  )
  with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_shift_entries_delete on public.attendance_shift_entries;
create policy att_shift_entries_delete on public.attendance_shift_entries
  for delete using (
    public.is_super_admin_actor()
    or (
      public.can_access_substation_text(substation_id::text)
      and public.is_substation_admin_actor()
    )
  );

-- ---------- attendance_night_allowance ----------
drop policy if exists att_night_allowance_select on public.attendance_night_allowance;
create policy att_night_allowance_select on public.attendance_night_allowance
  for select using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_night_allowance_insert on public.attendance_night_allowance;
create policy att_night_allowance_insert on public.attendance_night_allowance
  for insert with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_night_allowance_update on public.attendance_night_allowance;
create policy att_night_allowance_update on public.attendance_night_allowance
  for update
  using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  )
  with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_night_allowance_delete on public.attendance_night_allowance;
create policy att_night_allowance_delete on public.attendance_night_allowance
  for delete using (
    public.is_super_admin_actor()
    or (
      public.can_access_substation_text(substation_id::text)
      and public.is_substation_admin_actor()
    )
  );

-- ---------- attendance_overtime ----------
drop policy if exists att_overtime_select on public.attendance_overtime;
create policy att_overtime_select on public.attendance_overtime
  for select using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_overtime_insert on public.attendance_overtime;
create policy att_overtime_insert on public.attendance_overtime
  for insert with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_overtime_update on public.attendance_overtime;
create policy att_overtime_update on public.attendance_overtime
  for update
  using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  )
  with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_overtime_delete on public.attendance_overtime;
create policy att_overtime_delete on public.attendance_overtime
  for delete using (
    public.is_super_admin_actor()
    or (
      public.can_access_substation_text(substation_id::text)
      and public.is_substation_admin_actor()
    )
  );

-- ---------- attendance_settings ----------
drop policy if exists att_settings_select on public.attendance_settings;
create policy att_settings_select on public.attendance_settings
  for select using (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

drop policy if exists att_settings_insert on public.attendance_settings;
create policy att_settings_insert on public.attendance_settings
  for insert with check (
    public.is_super_admin_actor()
    or (
      public.can_access_substation_text(substation_id::text)
      and public.is_substation_admin_actor()
    )
  );

drop policy if exists att_settings_update on public.attendance_settings;
create policy att_settings_update on public.attendance_settings
  for update
  using (
    public.is_super_admin_actor()
    or (
      public.can_access_substation_text(substation_id::text)
      and public.is_substation_admin_actor()
    )
  )
  with check (
    public.is_super_admin_actor()
    or (
      public.can_access_substation_text(substation_id::text)
      and public.is_substation_admin_actor()
    )
  );

drop policy if exists att_settings_delete on public.attendance_settings;
create policy att_settings_delete on public.attendance_settings
  for delete using (
    public.is_super_admin_actor()
  );

-- ---------- attendance_audit_logs ----------
drop policy if exists att_audit_logs_select on public.attendance_audit_logs;
create policy att_audit_logs_select on public.attendance_audit_logs
  for select using (
    public.is_super_admin_actor()
    or (
      public.can_access_substation_text(substation_id::text)
      and (public.is_substation_admin_actor())
    )
  );

drop policy if exists att_audit_logs_insert on public.attendance_audit_logs;
create policy att_audit_logs_insert on public.attendance_audit_logs
  for insert with check (
    public.is_super_admin_actor()
    or public.can_access_substation_text(substation_id::text)
  );

-- Audit logs are immutable: no update/delete for non-super-admins.
drop policy if exists att_audit_logs_update on public.attendance_audit_logs;
create policy att_audit_logs_update on public.attendance_audit_logs
  for update using (public.is_super_admin_actor())
  with check (public.is_super_admin_actor());

drop policy if exists att_audit_logs_delete on public.attendance_audit_logs;
create policy att_audit_logs_delete on public.attendance_audit_logs
  for delete using (public.is_super_admin_actor());


-- ===================================================================
--  End of attendance schema migration.
--  DO NOT apply to production until schema and RLS are reviewed.
-- ===================================================================
