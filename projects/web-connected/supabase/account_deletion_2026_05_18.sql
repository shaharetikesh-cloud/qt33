-- Self-service account deletion (soft delete + anonymization metadata).
alter table if exists public.profiles
  add column if not exists deleted_at timestamptz;

alter table if exists public.profiles
  add column if not exists deleted_by uuid;

alter table if exists public.profiles
  add column if not exists approval_status text;

create index if not exists profiles_deleted_at_idx
  on public.profiles (deleted_at)
  where deleted_at is not null;
