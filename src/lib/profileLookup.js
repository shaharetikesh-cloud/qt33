import { isConnectedAppProfile } from './appProfile'
import { ADMIN_DELETED_LOGIN_MESSAGE, PROFILE_NOT_FOUND_LOGIN_MESSAGE } from './deletedUsers'

function normalizeEmail(value = '') {
  return String(value || '').trim().toLowerCase()
}

function normalizeUsername(value = '') {
  return String(value || '').trim().toLowerCase()
}

function isMissingRelationError(error) {
  const code = String(error?.code || '')
  const message = String(error?.message || '').toLowerCase()
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    message.includes('does not exist') ||
    message.includes('could not find the table')
  )
}

function isBigintTypeMismatch(error) {
  const message = String(error?.message || '').toLowerCase()
  return (
    String(error?.code || '') === '22P02' &&
    message.includes('invalid input syntax for type bigint')
  )
}

export function maskSupabaseProjectRef(url = import.meta.env.VITE_SUPABASE_URL) {
  const raw = String(url || '').trim()
  if (!raw) {
    return '(missing)'
  }
  try {
    return new URL(raw).hostname.split('.')[0] || '(unknown)'
  } catch {
    return '(invalid)'
  }
}

function summarizeProfile(profile) {
  if (!profile) {
    return null
  }
  return {
    id: profile.id,
    role: profile.role,
    is_active: profile.is_active,
    approval_status: profile.approval_status,
    deleted_at: profile.deleted_at ?? null,
  }
}

function isDeletedProfileRow(profile = {}) {
  if (profile?.deleted_at) {
    return true
  }
  return String(profile?.approval_status || '').trim().toLowerCase() === 'deleted'
}

async function queryProfile(supabase, buildQuery, label) {
  try {
    const { data, error } = await buildQuery()
    if (error) {
      return {
        label,
        profile: null,
        error,
        skipped: isBigintTypeMismatch(error),
      }
    }
    return {
      label,
      profile: data || null,
      error: null,
      skipped: false,
    }
  } catch (error) {
    return {
      label,
      profile: null,
      error,
      skipped: false,
    }
  }
}

/**
 * Lookup order (connected login):
 * 1) auth_user_id
 * 2) firebase_uid
 * 3) email (ilike)
 * 4) username (ilike) when username login used
 */
export async function lookupProfileForAuthenticatedUser(
  supabase,
  { uid = '', email = '', username = '' } = {},
) {
  const authUid = String(uid || '').trim()
  const normalizedEmail = normalizeEmail(email)
  const normalizedUsername = normalizeUsername(username)

  const attempts = []

  if (authUid) {
    attempts.push(
      queryProfile(supabase, () =>
        supabase.from('profiles').select('*').eq('auth_user_id', authUid).maybeSingle(),
      'auth_user_id'),
    )
    attempts.push(
      queryProfile(supabase, () =>
        supabase.from('profiles').select('*').eq('firebase_uid', authUid).maybeSingle(),
      'firebase_uid'),
    )
  }

  if (normalizedEmail) {
    attempts.push(
      queryProfile(supabase, () =>
        supabase.from('profiles').select('*').ilike('email', normalizedEmail).maybeSingle(),
      'email'),
    )
  }

  if (normalizedUsername) {
    attempts.push(
      queryProfile(supabase, () =>
        supabase
          .from('profiles')
          .select('*')
          .ilike('username', normalizedUsername)
          .maybeSingle(),
      'username'),
    )
  }

  const debug = {
    found_by_auth_user_id: false,
    found_by_firebase_uid: false,
    found_by_email: false,
    found_by_username: false,
    not_found: true,
    errors: [],
    skipped: [],
  }

  for (const attempt of attempts) {
    if (attempt.error && !attempt.skipped) {
      debug.errors.push({
        via: attempt.label,
        code: String(attempt.error?.code || ''),
        message: String(attempt.error?.message || ''),
      })
      if (isMissingRelationError(attempt.error)) {
        continue
      }
    }
    if (attempt.skipped) {
      debug.skipped.push(attempt.label)
      continue
    }
    if (!attempt.profile) {
      continue
    }

    if (attempt.label === 'auth_user_id') {
      debug.found_by_auth_user_id = true
    }
    if (attempt.label === 'firebase_uid') {
      debug.found_by_firebase_uid = true
    }
    if (attempt.label === 'email') {
      debug.found_by_email = true
    }
    if (attempt.label === 'username') {
      debug.found_by_username = true
    }
    debug.not_found = false
    return { profile: attempt.profile, debug }
  }

  return { profile: null, debug }
}

export function logConnectedProfileLookupV3(payload = {}) {
  if (!isConnectedAppProfile || typeof console === 'undefined') {
    return
  }

  console.info('[CONNECTED_PROFILE_LOOKUP_V3]', {
    buildProfile: import.meta.env.VITE_APP_BUILD_PROFILE || '(none)',
    viteMode: import.meta.env.MODE,
    supabaseProjectRef: maskSupabaseProjectRef(),
    authUid: payload.authUid || '',
    firebaseUid: payload.firebaseUid || payload.authUid || '',
    authEmail: payload.authEmail || '',
    loginInput: payload.loginInput || '',
    attemptedFilters: payload.attemptedFilters || [],
    found_by_auth_user_id: Boolean(payload.debug?.found_by_auth_user_id),
    found_by_firebase_uid: Boolean(payload.debug?.found_by_firebase_uid),
    found_by_email: Boolean(payload.debug?.found_by_email),
    found_by_username: Boolean(payload.debug?.found_by_username),
    not_found: Boolean(payload.debug?.not_found),
    profile: summarizeProfile(payload.profile),
    lookupErrors: payload.debug?.errors || [],
    skippedLookups: payload.debug?.skipped || [],
  })
}

export function assertLoginProfileResolved(profile, debug = {}) {
  if (!profile) {
    logConnectedProfileLookupV3({
      debug,
      profile: null,
    })
    throw new Error(PROFILE_NOT_FOUND_LOGIN_MESSAGE)
  }

  if (isDeletedProfileRow(profile)) {
    logConnectedProfileLookupV3({
      debug,
      profile,
    })
    throw new Error(ADMIN_DELETED_LOGIN_MESSAGE)
  }

  return profile
}
