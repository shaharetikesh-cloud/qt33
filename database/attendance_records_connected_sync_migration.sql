-- ==========================================================================
-- Connected Attendance sync — align legacy public.attendance_records with app
-- ==========================================================================
-- Safe, non-destructive migration. Does NOT drop/recreate the table.
-- Does NOT modify DLR / erp_records.
-- Apply in Supabase SQL editor after review.
-- ==========================================================================

-- App-shaped columns (add if missing from prior partial migrations).
alter table public.attendance_records add column if not exists record_date date;
alter table public.attendance_records add column if not exists employee_key text default '';
alter table public.attendance_records add column if not exists payload jsonb default '{}'::jsonb;
alter table public.attendance_records add column if not exists client_updated_at timestamptz default timezone('utc', now());
alter table public.attendance_records add column if not exists server_received_at timestamptz default timezone('utc', now());
alter table public.attendance_records add column if not exists version bigint default 1;
alter table public.attendance_records add column if not exists deleted boolean default false;
alter table public.attendance_records add column if not exists owner_user_id text;
alter table public.attendance_records add column if not exists device_id text;

-- Backfill record_date from legacy date column when present.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_records' and column_name = 'date'
  ) then
    execute $sql$
      update public.attendance_records
      set record_date = coalesce(
        record_date,
        date,
        nullif(payload->>'record_date', '')::date,
        nullif(payload->>'recordDate', '')::date,
        (updated_at at time zone 'utc')::date,
        current_date
      )
      where record_date is null
    $sql$;
  else
    update public.attendance_records
    set record_date = coalesce(
      record_date,
      nullif(payload->>'record_date', '')::date,
      nullif(payload->>'recordDate', '')::date,
      (updated_at at time zone 'utc')::date,
      current_date
    )
    where record_date is null;
  end if;
end $$;

-- Legacy columns: nullable so app upserts are not blocked.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_records' and column_name = 'date'
  ) then
    execute 'alter table public.attendance_records alter column date drop not null';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_records' and column_name = 'employee_name'
  ) then
    execute 'alter table public.attendance_records alter column employee_name drop not null';
  end if;
end $$;

-- record_date is the canonical date for Connected sync.
update public.attendance_records
set record_date = coalesce(record_date, current_date)
where record_date is null;

alter table public.attendance_records alter column record_date set not null;

-- Expand shift check to include Connected app channel values.
alter table public.attendance_records drop constraint if exists attendance_shift_check;

alter table public.attendance_records add constraint attendance_shift_check
  check (
    shift = any (
      array[
        'A'::text,
        'B'::text,
        'C'::text,
        'G'::text,
        'Night'::text,
        'Other'::text,
        'cells'::text,
        'shiftchart'::text
      ]
    )
  );

-- Optional: keep legacy date in sync when app writes record_date only.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_records' and column_name = 'date'
  ) then
    execute $sql$
      create or replace function public.sync_attendance_records_legacy_date()
      returns trigger
      language plpgsql
      as $body$
      begin
        if new.record_date is not null then
          new.date := coalesce(new.date, new.record_date);
        end if;
        return new;
      end;
      $body$
    $sql$;

    execute 'drop trigger if exists trg_attendance_records_sync_legacy_date on public.attendance_records';
    execute $sql$
      create trigger trg_attendance_records_sync_legacy_date
        before insert or update of record_date, date on public.attendance_records
        for each row execute function public.sync_attendance_records_legacy_date()
    $sql$;
  end if;
end $$;

create index if not exists attendance_records_substation_record_date_idx
  on public.attendance_records (substation_id, record_date desc);
