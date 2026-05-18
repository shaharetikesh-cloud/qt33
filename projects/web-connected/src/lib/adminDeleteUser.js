import { authHeader } from './authHeaders'
import { firebaseAuth } from './firebase'
import { supabase } from './supabase'

const ADMIN_DELETE_FUNCTION_NAME = 'admin-delete-user'

export function isAdminHardDeleteEnabled() {
  return String(import.meta.env.VITE_SUPABASE_ADMIN_FUNCTIONS || '').toLowerCase() === 'true'
}

function getSupabaseProjectUrl() {
  return String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '')
}

function getSupabaseAnonKey() {
  return String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()
}

export function getAdminDeleteUserFunctionUrl() {
  const projectUrl = getSupabaseProjectUrl()
  if (!projectUrl) {
    return ''
  }
  return `${projectUrl}/functions/v1/${ADMIN_DELETE_FUNCTION_NAME}`
}

/** profiles.id is bigint — keep numeric ids as numbers in JSON when possible. */
export function normalizeTargetProfileId(value) {
  if (value === null || value === undefined || value === '') {
    return null
  }
  const asString = String(value).trim()
  if (!asString) {
    return null
  }
  if (/^\d+$/.test(asString)) {
    return Number(asString)
  }
  return asString
}

function extractFunctionErrorMessage(payload, status) {
  if (typeof payload?.error === 'string' && payload.error) {
    return payload.error
  }
  if (typeof payload?.message === 'string' && payload.message) {
    return payload.message
  }
  return `Admin delete failed (${status}).`
}

async function invokeAdminDeleteUserEdgeFunction(targetProfileId) {
  const functionUrl = getAdminDeleteUserFunctionUrl()
  const anonKey = getSupabaseAnonKey()

  if (!functionUrl) {
    throw new Error('VITE_SUPABASE_URL missing. Cannot call admin-delete-user edge function.')
  }
  if (!anonKey) {
    throw new Error('VITE_SUPABASE_ANON_KEY missing. Cannot call admin-delete-user edge function.')
  }

  const user = firebaseAuth?.currentUser
  if (!user) {
    throw new Error('Login session not ready. Please sign in again.')
  }

  const token = String((await user.getIdToken(true)) || '').trim()
  if (!token) {
    throw new Error('Login session not ready. Please sign in again.')
  }

  const normalizedId = normalizeTargetProfileId(targetProfileId)
  if (normalizedId === null) {
    throw new Error('Target profile id is required for delete.')
  }

  console.info('[admin-delete-user] invoking', { targetProfileId: normalizedId })

  const response = await fetch(functionUrl, {
    method: 'POST',
    headers: {
      ...authHeader(token),
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      targetProfileId: normalizedId,
      userId: normalizedId,
    }),
  })

  let payload = {}
  try {
    payload = await response.json()
  } catch {
    payload = {}
  }

  console.info('[admin-delete-user] result', {
    ok: response.ok,
    status: response.status,
    payload,
  })

  if (!response.ok) {
    throw new Error(extractFunctionErrorMessage(payload, response.status))
  }

  if (payload?.error) {
    throw new Error(String(payload.error))
  }

  if (payload?.ok === false) {
    throw new Error(extractFunctionErrorMessage(payload, response.status))
  }

  return payload
}

/**
 * Hard-delete a user profile, related DB rows, and Firebase Auth when configured.
 */
export async function adminHardDeleteUser(targetProfileId, actor = null) {
  const profileId = normalizeTargetProfileId(targetProfileId)
  if (profileId === null) {
    throw new Error('User id required for delete.')
  }

  if (actor && String(actor.id) === String(profileId)) {
    throw new Error('You cannot delete your own account from the Users page.')
  }

  if (!isAdminHardDeleteEnabled()) {
    throw new Error(
      'Admin hard delete function is not enabled. Set VITE_SUPABASE_ADMIN_FUNCTIONS=true and redeploy.',
    )
  }

  if (!supabase) {
    throw new Error('Supabase not configured.')
  }

  return invokeAdminDeleteUserEdgeFunction(profileId)
}
