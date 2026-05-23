import { firebaseAuth } from './firebase'
import { parseAdminResetPasswordResponse } from './adminPasswordReset.js'

const ADMIN_RESET_FUNCTION_NAME = 'admin-reset-user-password'

function getSupabaseProjectUrl() {
  return String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '')
}

function getSupabaseAnonKey() {
  return String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()
}

function getAdminResetUserPasswordFunctionUrl() {
  const projectUrl = getSupabaseProjectUrl()
  if (!projectUrl) {
    return ''
  }
  return `${projectUrl}/functions/v1/${ADMIN_RESET_FUNCTION_NAME}`
}

function extractFunctionErrorMessage(payload, status) {
  if (typeof payload?.error === 'string' && payload.error) {
    return payload.error
  }
  if (typeof payload?.message === 'string' && payload.message) {
    return payload.message
  }
  return `Admin password reset failed (${status}).`
}

function normalizeClientFirebaseToken(raw) {
  let token = String(raw || '').trim()
  if (token.toLowerCase().startsWith('bearer ')) {
    token = token.slice(7).trim()
  }
  if (token.startsWith('sb_publishable_') || token.startsWith('sb_secret_')) {
    throw new Error('Firebase ID token required; received Supabase key in session.')
  }
  if (!token || token.split('.').length !== 3) {
    throw new Error('Firebase ID token invalid. Please sign out and sign in again.')
  }
  return token
}

/**
 * Invoke admin-reset-user-password with anon apikey in Authorization and Firebase token in x-firebase-auth.
 * Gateway must use verify_jwt=false so Authorization is not validated as a Supabase JWT.
 */
export async function invokeAdminResetUserPasswordEdgeFunction(userId, temporaryPassword) {
  const functionUrl = getAdminResetUserPasswordFunctionUrl()
  const anonKey = getSupabaseAnonKey()

  if (!functionUrl) {
    throw new Error('VITE_SUPABASE_URL missing. Cannot call admin-reset-user-password edge function.')
  }
  if (!anonKey) {
    throw new Error('VITE_SUPABASE_ANON_KEY missing. Cannot call admin-reset-user-password edge function.')
  }

  const currentUser = firebaseAuth?.currentUser
  if (import.meta.env.DEV) {
    console.info('[admin-reset] hasCurrentUser', Boolean(currentUser))
    console.info('[admin-reset] currentUser.email', currentUser?.email || '')
  }

  if (!currentUser) {
    throw new Error('Login session not ready. Please sign in again.')
  }

  const firebaseToken = normalizeClientFirebaseToken(await currentUser.getIdToken(true))

  if (import.meta.env.DEV) {
    console.info('[admin-reset] tokenLength', firebaseToken.length)
    console.info('[admin-reset] tokenPrefix', firebaseToken.slice(0, 20))
  }

  const response = await fetch(functionUrl, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      'x-firebase-auth': firebaseToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      userId: String(userId || '').trim(),
      temporaryPassword: String(temporaryPassword || ''),
    }),
  })

  let payload = {}
  try {
    payload = await response.json()
  } catch {
    payload = {}
  }

  if (!response.ok) {
    throw new Error(extractFunctionErrorMessage(payload, response.status))
  }

  return parseAdminResetPasswordResponse(payload)
}
