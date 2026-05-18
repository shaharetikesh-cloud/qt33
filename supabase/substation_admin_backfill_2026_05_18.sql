-- One-time backfill: link substation_admin profiles to owned public.substations (UUID).
-- profiles.id is bigint — do NOT join on owner_profile_id = p.id when p.id is numeric.
-- Use created_by_auth_user_id (Firebase uid text) as the safe ownership link.

-- Preview admins missing substation_id
select p.id, p.email, p.role, p.substation_id, p.firebase_uid, p.auth_user_id
from public.profiles p
where p.role = 'substation_admin'
  and p.substation_id is null;

-- Preview owned substations via auth uid (safe)
select
  p.id as profile_id,
  p.email,
  s.id as substation_id,
  s.name,
  s.created_by_auth_user_id
from public.profiles p
join public.substations s
  on s.created_by_auth_user_id = coalesce(nullif(trim(p.auth_user_id), ''), nullif(trim(p.firebase_uid), ''))
where p.role = 'substation_admin'
  and p.substation_id is null;

-- Safe backfill: exactly one substation per admin matched by firebase/auth uid
with candidates as (
  select
    p.id as profile_id,
    min(s.id::text)::uuid as substation_id,
    count(distinct s.id) as owned_count
  from public.profiles p
  join public.substations s
    on s.created_by_auth_user_id = coalesce(nullif(trim(p.auth_user_id), ''), nullif(trim(p.firebase_uid), ''))
  where p.role = 'substation_admin'
    and p.substation_id is null
    and coalesce(nullif(trim(p.auth_user_id), ''), nullif(trim(p.firebase_uid), '')) is not null
  group by p.id
)
update public.profiles p
set substation_id = c.substation_id,
    updated_at = timezone('utc', now())
from candidates c
where p.id = c.profile_id
  and c.owned_count = 1;
