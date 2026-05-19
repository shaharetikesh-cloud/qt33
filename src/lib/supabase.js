import { createClient } from '@supabase/supabase-js'
import { buildMissingEnvError, getMissingEnvKeys } from './envConfig'
import { firebaseAuth } from './firebase'
import { isOfflineLocalSingleUserProfile } from './runtimeConfig'
import { normalizeAuthToken } from './authHeaders'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
const missingSupabaseEnv = getMissingEnvKeys('supabase')

let accessTokenProvider = null
let resolvingAccessToken = null

export function setSupabaseAccessTokenProvider(provider) {
  accessTokenProvider = provider
}

export async function getSupabaseAccessToken({ forceRefresh = false } = {}) {
  if (!accessTokenProvider) {
    return null
  }

  if (resolvingAccessToken) {
    try {
      return normalizeAuthToken(await resolvingAccessToken)
    } catch {
      return null
    }
  }

  resolvingAccessToken = (async () => {
    try {
      const raw = await accessTokenProvider({ forceRefresh })
      return normalizeAuthToken(raw)
    } catch {
      return null
    }
  })()

  try {
    return await resolvingAccessToken
  } finally {
    resolvingAccessToken = null
  }
}

export function getSupabaseAuthDiagnostics() {
  const user = firebaseAuth?.currentUser
  return {
    hasFirebaseUser: Boolean(user),
    userId: user?.uid || '',
  }
}

export function hasSupabaseAccessTokenProvider() {
  return Boolean(accessTokenProvider)
}

export const supabaseConfigError =
  missingSupabaseEnv.length > 0
    ? buildMissingEnvError('supabase', 'Supabase')
    : null

export const supabase =
  !supabaseConfigError && !isOfflineLocalSingleUserProfile
    ? createClient(supabaseUrl, supabaseAnonKey, {
      accessToken: async () => {
        const token = await getSupabaseAccessToken()
        return token || undefined
      },
      global: {
        fetch: async (url, options = {}) => {
          const token = await getSupabaseAccessToken()
          const headers = new Headers(options.headers || {})
          if (token) {
            if (!headers.has('Authorization')) {
              headers.set('Authorization', `Bearer ${token}`)
            }
            if (!headers.has('x-firebase-auth')) {
              headers.set('x-firebase-auth', token)
            }
          }
          return fetch(url, { ...options, headers })
        },
      },
    })
    : null

/** True when the shared client uses the `accessToken` option (Firebase JWT); `auth.getSession()` must not be called. */
export const supabaseUsesAccessTokenAuth = Boolean(supabase)

if (import.meta.env.DEV) {
  if (supabaseConfigError) {
    console.warn('[Config] Supabase not initialized. Missing env:', missingSupabaseEnv)
  } else {
    console.info('[Config] Supabase client initialized successfully.')
  }
}
