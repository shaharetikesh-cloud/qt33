-- One-time backfill: link substation_admin profiles to owned public.substations (UUID).
-- Run in Supabase SQL Editor after verifying column types are uuid.

-- Preview admins missing substation_id
select p.id, p.email, p.role, p.substation_id
from public.profiles p
where p.role = 'substation_admin'
  and p.substation_id is null;

-- Preview owned substations per admin (adjust if your ownership columns differ)
select
  p.id as profile_id,
  p.email,
  s.id as substation_id,
  s.name
from public.profiles p
join public.substations s
  on s.owner_profile_id = p.id
  or s.created_by_profile_id = p.id
  or s.parent_admin_id = p.id
where p.role = 'substation_admin'
  and p.substation_id is null;

-- Safe backfill only when exactly one owned substation exists
with candidates as (
  select
    p.id as profile_id,
    min(s.id::text)::uuid as substation_id,
    count(distinct s.id) as owned_count
  from public.profiles p
  join public.substations s
    on s.owner_profile_id = p.id
    or s.created_by_profile_id = p.id
    or s.parent_admin_id = p.id
  where p.role = 'substation_admin'
    and p.substation_id is null
  group by p.id
)
update public.profiles p
set substation_id = c.substation_id,
    updated_at = timezone('utc', now())
from candidates c
where p.id = c.profile_id
  and c.owned_count = 1;
