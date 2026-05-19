import { APP_PROFILE } from './appProfile'
import { firebaseAuth } from './firebase'
import { getSupabaseAccessToken, getSupabaseAuthDiagnostics } from './supabase'

const DEFAULT_TOKEN_ATTEMPTS = 6
const DEFAULT_TOKEN_DELAY_MS = 120

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

export async function waitForFirebaseCurrentUser(
  auth = firebaseAuth,
  { expectedUid = '', timeoutMs = 4000, intervalMs = 80 } = {},
) {
  if (!auth) {
    return null
  }

  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const user = auth.currentUser
    if (user && (!expectedUid || user.uid === expectedUid)) {
      return user
    }
    await delay(intervalMs)
  }

  return auth.currentUser || null
}

export async function ensureFirebaseIdToken(
  user,
  { forceRefresh = false, attempts = DEFAULT_TOKEN_ATTEMPTS, delayMs = DEFAULT_TOKEN_DELAY_MS } = {},
) {
  const authUser = user || firebaseAuth?.currentUser
  if (!authUser) {
    return null
  }

  for (let index = 0; index < attempts; index += 1) {
    try {
      const token = await authUser.getIdToken(Boolean(forceRefresh) && index === 0)
      const normalized = String(token || '').trim()
      if (normalized) {
        return normalized
      }
    } catch (error) {
      if (index === attempts - 1) {
        console.warn('[auth-session] Firebase ID token fetch failed', {
          message: String(error?.message || error),
        })
      }
    }
    await delay(delayMs * (index + 1))
  }

  return null
}

export async function waitForSupabaseAccessToken(options = {}) {
  for (let index = 0; index < (options.attempts || DEFAULT_TOKEN_ATTEMPTS); index += 1) {
    const token = await getSupabaseAccessToken({
      forceRefresh: Boolean(options.forceRefresh) && index === 0,
    })
    if (token) {
      return token
    }
    await delay((options.delayMs || DEFAULT_TOKEN_DELAY_MS) * (index + 1))
  }
  return null
}

export async function logAuthSessionReadyCheck(context = {}) {
  if (typeof console === 'undefined') {
    return
  }

  const diagnostics = getSupabaseAuthDiagnostics()
  const firebaseUser = firebaseAuth?.currentUser
  let supabaseAccessToken = false

  try {
    supabaseAccessToken = Boolean(await getSupabaseAccessToken())
  } catch {
    supabaseAccessToken = false
  }

  console.info('[AUTH_SESSION_READY_CHECK]', {
    buildProfile: APP_PROFILE,
    firebaseUidPresent: Boolean(firebaseUser?.uid),
    firebaseEmailPresent: Boolean(firebaseUser?.email),
    firebaseUid: firebaseUser?.uid || '',
    supabaseAccessTokenPresent: supabaseAccessToken,
    supabaseSessionPresent: supabaseAccessToken,
    authEmailForLookup: context.authEmail || firebaseUser?.email || '',
    loginInput: context.loginInput || '',
    ready: Boolean(firebaseUser?.uid && supabaseAccessToken),
    reason: context.reason || '',
    ...context.extra,
  })
}
