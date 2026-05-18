-- QT33: profiles.substation_id vs ERP UUID diagnostics (run in Supabase SQL Editor)

-- 1) Column type for profiles.substation_id
select
  table_schema,
  table_name,
  column_name,
  data_type,
  udt_name
from information_schema.columns
where table_schema = 'public'
  and table_name = 'profiles'
  and column_name = 'substation_id';

-- 2) Numeric substations in public.substations
select id, name, code, division, location
from public.substations
order by id;

-- 3) Profiles with UUID-shaped substation_id (invalid for bigint column)
select id, email, role, substation_id::text as substation_id_text
from public.profiles
where substation_id::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';

-- 4) Example: map one ERP UUID to public.substations (adjust table/column names if sync schema differs)
-- Replace :erp_uuid with e.g. '403376c8-57bb-4c13-8d01-b4c7b4afcf5b'
/*
select s.id as numeric_substation_id, s.name, e.id as erp_record_id
from public.substations s
join erp_records e on e.substation_id = s.id::text
where e.id = :erp_uuid;
*/

-- 5) Count profiles per numeric substation
select substation_id, count(*) as user_count
from public.profiles
where substation_id is not null
group by substation_id
order by substation_id;
