import { authHeader } from './authHeaders'

const FUNCTION_NAME = 'resolve-login-profile'

function getSupabaseProjectUrl() {
  return String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '')
}

function getSupabaseAnonKey() {
  return String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()
}

function getFunctionUrl() {
  const projectUrl = getSupabaseProjectUrl()
  if (!projectUrl) {
    return ''
  }
  return `${projectUrl}/functions/v1/${FUNCTION_NAME}`
}

async function postResolveLoginProfile({ idToken, body = {} }) {
  const functionUrl = getFunctionUrl()
  const anonKey = getSupabaseAnonKey()
  if (!functionUrl || !anonKey) {
    throw new Error('Supabase configuration incomplete for profile lookup.')
  }
  if (!idToken) {
    throw new Error('Firebase session token missing for profile lookup.')
  }

  const response = await fetch(functionUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: anonKey,
      ...authHeader(idToken),
    },
    body: JSON.stringify(body),
  })

  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(
      String(payload?.error || payload?.message || `Profile lookup failed (${response.status}).`),
    )
    error.status = response.status
    error.payload = payload
    throw error
  }

  return payload
}

export async function resolveEmailForUsername(username) {
  const anonKey = getSupabaseAnonKey()
  const functionUrl = getFunctionUrl()
  if (!functionUrl || !anonKey) {
    return null
  }

  try {
    const response = await fetch(functionUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
      },
      body: JSON.stringify({
        intent: 'email_for_username',
        username: String(username || '').trim().toLowerCase(),
      }),
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) {
      return null
    }
    return String(payload?.email || '').trim().toLowerCase() || null
  } catch {
    return null
  }
}

export async function fetchLoginProfileViaEdge(firebaseUser, { username = '', idToken = '' } = {}) {
  const token =
    String(idToken || '').trim() ||
    (firebaseUser ? String((await firebaseUser.getIdToken(true)) || '').trim() : '')

  const payload = await postResolveLoginProfile({
    idToken: token,
    body: {
      username: String(username || '').trim().toLowerCase(),
      email: String(firebaseUser?.email || '').trim().toLowerCase(),
    },
  })

  return {
    profile: payload?.profile || null,
    foundBy: payload?.foundBy || null,
    via: 'edge',
  }
}

export function isEdgeProfileLookupAvailable() {
  return Boolean(getFunctionUrl() && getSupabaseAnonKey())
}
