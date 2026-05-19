# Admin Edge Functions

## Functions

- `admin-create-user`
- `admin-delete-user`
- `admin-disable-user`
- `admin-reset-user-password`
- `delete-my-account` (self-service; session token only — ignores `userId` in body; uses local `./auth.ts` for deploy bundling)
- `resolve-login-profile` (Firebase login profile lookup via service role; also `intent=email_for_username` for username sign-in)

All functions:

- Verify Firebase ID token from `Authorization: Bearer <token>`
- Resolve actor profile from `profiles`
- Enforce RBAC:
  - `super_admin`: full access
  - `substation_admin`: only users in same substation, cannot manage admin roles

## Required env vars (Supabase project secrets)

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `FIREBASE_WEB_API_KEY`
- `FIREBASE_SERVICE_ACCOUNT_JSON` (required for admin hard-delete Firebase Auth removal)
- `FIREBASE_PROJECT_ID` (optional if present in service account JSON)

## Deploy

```bash
supabase functions deploy admin-create-user
supabase functions deploy admin-delete-user
supabase functions deploy admin-disable-user
supabase functions deploy admin-reset-user-password
supabase functions deploy delete-my-account
supabase functions deploy resolve-login-profile
```

Then in frontend environment:

- `VITE_SUPABASE_ADMIN_FUNCTIONS=true`
