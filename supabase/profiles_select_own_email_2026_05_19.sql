-- Allow authenticated users to read their own profile row by JWT email
-- when auth_user_id/firebase_uid lookup is blocked by schema/type mismatch.
-- Complements profiles_select_secured_scope (auth uid match + super_admin).

drop policy if exists profiles_select_own_email on public.profiles;

create policy profiles_select_own_email
  on public.profiles
  for select
  to authenticated, anon
  using (
    coalesce(auth.jwt()->>'email', '') <> ''
    and lower(coalesce(email, '')) = lower(auth.jwt()->>'email')
  );
