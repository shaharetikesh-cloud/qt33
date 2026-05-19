-- Admin hard-delete tombstone: blocks login/profile recreation when profile row is removed.
-- Run in Supabase SQL editor before deploying admin-delete-user tombstone insert.

CREATE TABLE IF NOT EXISTS public.deleted_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text,
  username text,
  firebase_uid text,
  auth_user_id text,
  deleted_profile_id bigint,
  deleted_by_profile_id bigint,
  delete_reason text DEFAULT 'admin_hard_delete',
  created_at timestamp with time zone DEFAULT now()
);

CREATE INDEX IF NOT EXISTS deleted_users_email_idx ON public.deleted_users (lower(email));
CREATE INDEX IF NOT EXISTS deleted_users_firebase_uid_idx ON public.deleted_users (firebase_uid);
CREATE INDEX IF NOT EXISTS deleted_users_auth_user_id_idx ON public.deleted_users (auth_user_id);
CREATE INDEX IF NOT EXISTS deleted_users_username_idx ON public.deleted_users (lower(username));

ALTER TABLE public.deleted_users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS deleted_users_read_check ON public.deleted_users;
CREATE POLICY deleted_users_read_check
  ON public.deleted_users
  FOR SELECT
  TO anon, authenticated
  USING (true);

GRANT SELECT ON public.deleted_users TO anon, authenticated;
GRANT ALL ON public.deleted_users TO service_role;

-- Re-apply if login tombstone checks return empty due to grants:
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Manual repair example (run only when needed):
-- INSERT INTO public.deleted_users (email, username, firebase_uid, auth_user_id, deleted_profile_id, delete_reason)
-- VALUES (
--   'kajadi8341@acanok.com',
--   NULL,
--   'SVChRZ0Z6jdrN9f8WstdpMg3UBq2',
--   'SVChRZ0Z6jdrN9f8WstdpMg3UBq2',
--   33,
--   'admin_hard_delete'
-- );
