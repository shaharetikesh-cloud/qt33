import { isConnectedAppProfile } from './appProfile'
import { getMissingEnvKeys } from './envConfig'

function maskSupabaseUrl(url = '') {
  const raw = String(url || '').trim()
  if (!raw) {
    return '(missing)'
  }
  try {
    const parsed = new URL(raw)
    const host = parsed.hostname || raw
    const ref = host.split('.')[0] || host
    return `${parsed.protocol}//${ref}.***`
  } catch {
    return '(invalid-url)'
  }
}

function maskKey(value = '') {
  const raw = String(value || '').trim()
  if (!raw) {
    return '(missing)'
  }
  if (raw.length <= 12) {
    return `${raw.slice(0, 4)}…`
  }
  return `${raw.slice(0, 8)}…${raw.slice(-4)}`
}

export function logConnectedEnvCheck() {
  if (!isConnectedAppProfile || typeof console === 'undefined') {
    return
  }

  const missingFirebase = getMissingEnvKeys('firebase')
  const missingSupabase = getMissingEnvKeys('supabase')

  console.info('[CONNECTED_ENV_CHECK]', {
    buildMode: import.meta.env.MODE,
    appBuildProfile: import.meta.env.VITE_APP_BUILD_PROFILE || '(none)',
    runtimeProfile: import.meta.env.VITE_RUNTIME_PROFILE || '(none)',
    backendMode: import.meta.env.VITE_BACKEND_MODE || '(none)',
    supabaseProjectRef: maskSupabaseUrl(import.meta.env.VITE_SUPABASE_URL),
    supabaseAnonKey: maskKey(import.meta.env.VITE_SUPABASE_ANON_KEY),
    firebaseProjectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '(missing)',
    firebaseAuthDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '(missing)',
    firebaseConfigured: missingFirebase.length === 0,
    supabaseConfigured: missingSupabase.length === 0,
    missingFirebase,
    missingSupabase,
  })

  if (missingFirebase.length || missingSupabase.length) {
    console.error(
      '[CONNECTED_ENV_CHECK] Connected build is missing production Firebase/Supabase env keys.',
    )
  }
}
