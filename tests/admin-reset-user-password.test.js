import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  ADMIN_RESET_SUCCESS_MESSAGE,
  parseAdminResetPasswordResponse,
} from '../src/lib/adminPasswordReset.js'

const root = path.resolve('.')

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf-8')
}

test('parseAdminResetPasswordResponse accepts ok payload', () => {
  const result = parseAdminResetPasswordResponse({
    ok: true,
    mustChangePassword: true,
    message: ADMIN_RESET_SUCCESS_MESSAGE,
    idempotent: false,
  })
  assert.equal(result.ok, true)
  assert.equal(result.mustChangePassword, true)
  assert.match(result.message, /Firebase/)
})

test('parseAdminResetPasswordResponse rejects legacy stub response', () => {
  assert.throws(
    () =>
      parseAdminResetPasswordResponse({
        message:
          'Password reset request accepted. Complete actual reset using secure backend admin API.',
      }),
    /not fully deployed/,
  )
})

test('parseAdminResetPasswordResponse rejects missing ok flag', () => {
  assert.throws(() => parseAdminResetPasswordResponse({ message: 'done' }), /done/)
})

test('edge function handles CORS preflight before POST validation', () => {
  const source = read('supabase/functions/admin-reset-user-password/index.ts')
  const optionsIndex = source.indexOf("request.method === 'OPTIONS'")
  const postGuardIndex = source.indexOf("request.method !== 'POST'")
  assert.ok(optionsIndex >= 0, 'OPTIONS handler missing')
  assert.ok(postGuardIndex >= 0, 'POST guard missing')
  assert.ok(optionsIndex < postGuardIndex, 'OPTIONS must run before POST method guard')
  assert.match(source, /corsPreflightResponse/)
  assert.doesNotMatch(source, /if \(request\.method !== 'POST'\)[\s\S]*OPTIONS/)
})

test('shared jsonResponse includes CORS headers', () => {
  const source = read('supabase/functions/_shared/auth.ts')
  assert.match(source, /Access-Control-Allow-Origin/)
  assert.match(source, /Access-Control-Allow-Headers/)
  assert.match(source, /Access-Control-Allow-Methods/)
  assert.match(source, /x-firebase-auth/)
})

test('edge function POST still enforces auth and RBAC', () => {
  const source = read('supabase/functions/admin-reset-user-password/index.ts')
  assert.match(source, /verifyFirebaseTokenFromRequest/)
  assert.match(source, /assertActorCanManageUsers/)
  assert.match(source, /assertScopedAccess/)
})

test('config disables Supabase JWT gateway for admin-reset-user-password', () => {
  const config = read('supabase/config.toml')
  assert.match(config, /\[functions\.admin-reset-user-password\]/)
  assert.match(config, /verify_jwt\s*=\s*false/)
})

test('verifyFirebaseTokenFromRequest prefers x-firebase-auth header', () => {
  const source = read('supabase/functions/_shared/auth.ts')
  const fnStart = source.indexOf('export async function verifyFirebaseTokenFromRequest')
  const fnBody = source.slice(fnStart, fnStart + 600)
  const firebaseHeaderIndex = fnBody.indexOf("x-firebase-auth")
  const authHeaderIndex = fnBody.indexOf("'Authorization'")
  assert.ok(firebaseHeaderIndex >= 0)
  assert.ok(authHeaderIndex >= 0)
  assert.ok(firebaseHeaderIndex < authHeaderIndex)
})

test('firebase token verifier strips Bearer and checks securetoken audience', () => {
  const source = read('supabase/functions/_shared/firebaseTokenVerify.ts')
  assert.match(source, /normalizeFirebaseIdToken/)
  assert.match(source, /bearer /i)
  assert.match(source, /securetoken\.google\.com/)
  assert.match(source, /FIREBASE_PROJECT_ID/)
  assert.match(source, /classifyLookupFailure/)
})

test('frontend admin reset uses getIdToken and dev-safe logs', () => {
  const source = read('src/lib/adminResetUserPassword.js')
  assert.match(source, /getIdToken\(true\)/)
  assert.match(source, /\[admin-reset\] hasCurrentUser/)
  assert.match(source, /\[admin-reset\] tokenPrefix/)
  assert.match(source, /normalizeClientFirebaseToken/)
  assert.match(source, /sb_publishable_.*Firebase ID token required/s)
})

test('frontend invokes reset with anon Authorization and x-firebase-auth', () => {
  const source = read('src/lib/adminResetUserPassword.js')
  assert.match(source, /x-firebase-auth/)
  assert.match(source, /Authorization:\s*`Bearer \$\{anonKey\}`/)
  assert.doesNotMatch(source, /invokeAdminFunction/)
})

test('edge function updates Firebase password and profiles.must_change_password', () => {
  const source = read('supabase/functions/admin-reset-user-password/index.ts')
  assert.match(source, /updateFirebaseUserPassword/)
  assert.match(source, /must_change_password:\s*true/)
  assert.match(source, /accounts:update|updateFirebaseUserPassword/)
  assert.match(source, /firebase_uid/)
  assert.match(source, /auth_user_id/)
  assert.match(source, /ok:\s*true/)
  assert.match(source, /mustChangePassword:\s*true/)
  assert.doesNotMatch(source, /Password reset request accepted/)
  assert.match(source, /idempotent/)
  assert.match(source, /assertScopedAccess/)
})

test('firebase admin auth shared helper exposes accounts:update', () => {
  const source = read('supabase/functions/_shared/firebaseAdminAuth.ts')
  assert.match(source, /accounts:update/)
  assert.match(source, /FIREBASE_SERVICE_ACCOUNT_JSON/)
})

test('localResetUserPassword uses dedicated edge invoke with response validation', () => {
  const source = read('src/lib/localApi.js')
  assert.match(source, /invokeAdminResetUserPasswordEdgeFunction/)
  const invokeSource = read('src/lib/adminResetUserPassword.js')
  assert.match(invokeSource, /parseAdminResetPasswordResponse/)
  assert.match(invokeSource, /admin-reset-user-password/)
})

test('UsersPage only shows success when payload.ok is true', () => {
  const source = read('src/pages/UsersPage.jsx')
  assert.match(source, /payload\?\.ok !== true/)
  assert.match(source, /Temporary password set in Firebase/)
})

test('ProtectedRoute redirects must_change_password users to session', () => {
  const source = read('src/App.jsx')
  assert.match(source, /must_change_password/)
  assert.match(source, /\/app\/session/)
})

test('localChangePassword clears must_change_password after Firebase update', () => {
  const source = read('src/lib/localApi.js')
  assert.match(source, /export async function localChangePassword/)
  assert.match(source, /updatePassword\(user, newPassword\)/)
  assert.match(source, /updateMustChangePasswordByUid/)
})

test('substation setup allows session route during must_change_password', () => {
  const source = read('src/App.jsx')
  assert.match(source, /SUBSTATION_SETUP_ALLOWED_PATHS/)
  assert.match(source, /'\/app\/session'/)
})
