import { isConnectedAppProfile, APP_PROFILE } from './appProfile'
import {
  ADMIN_DELETED_LOGIN_MESSAGE,
  PROFILE_NOT_FOUND_LOGIN_MESSAGE,
} from './deletedUsers'

export { PROFILE_NOT_FOUND_LOGIN_MESSAGE }
import { getSupabaseAccessToken } from './supabase'
import { fetchLoginProfileViaEdge, isEdgeProfileLookupAvailable } from './resolveLoginProfileEdge'

export const PROFILE_RLS_BLOCKED_MESSAGE =
  'Login successful but profile lookup is blocked by database policy/session. Please contact administrator.'

export const PROFILE_INACTIVE_MESSAGE =
  'Your account is inactive. Please contact administrator.'

export const PROFILE_PENDING_APPROVAL_MESSAGE =
  'Your account is pending admin approval.'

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

function isRlsOrAuthError(error) {
  const code = String(error?.code || '').toUpperCase()
  const status = Number(error?.status || error?.statusCode || 0)
  const message = String(error?.message || '').toLowerCase()
  return (
    status === 401 ||
    status === 403 ||
    code === '42501' ||
    message.includes('permission denied') ||
    message.includes('row-level security') ||
    message.includes('jwt')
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

function isInactiveProfileRow(profile = {}) {
  return profile?.is_active === false
}

function isPendingApprovalProfileRow(profile = {}) {
  return String(profile?.approval_status || '').trim().toLowerCase() === 'pending'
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

export function classifyProfileLookup(debug = {}, { hasAccessToken = false } = {}) {
  const errors = debug.errors || []
  const hasRlsError = errors.some((item) => isRlsOrAuthError(item))
  const hasQueryError = errors.some((item) => !isMissingRelationError(item) && !isBigintTypeMismatch(item))

  if (hasRlsError) {
    return 'rls_blocked'
  }
  if (hasQueryError && !hasAccessToken) {
    return 'session_missing'
  }
  if (hasQueryError) {
    return 'query_error'
  }
  if (debug.not_found !== false) {
    if (hasAccessToken && errors.length === 0) {
      return 'profile_not_found'
    }
    if (!hasAccessToken) {
      return 'session_missing'
    }
    return 'profile_not_found'
  }
  return 'found'
}

/**
 * Client-side lookup order:
 * 1) auth_user_id 2) firebase_uid 3) email 4) username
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
    via: 'client',
  }

  for (const attempt of attempts) {
    if (attempt.error && !attempt.skipped) {
      debug.errors.push({
        via: attempt.label,
        code: String(attempt.error?.code || ''),
        message: String(attempt.error?.message || ''),
        status: Number(attempt.error?.status || attempt.error?.statusCode || 0),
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

export async function resolveLoginProfile(supabase, firebaseUser, options = {}) {
  const uid = String(firebaseUser?.uid || '').trim()
  const email = normalizeEmail(options.email || firebaseUser?.email || '')
  const username = normalizeUsername(options.username || '')
  const idToken = String(options.idToken || '').trim()

  await getSupabaseAccessToken({ forceRefresh: Boolean(idToken) })

  const clientResult = await lookupProfileForAuthenticatedUser(supabase, {
    uid,
    email,
    username,
  })

  let profile = clientResult.profile
  let debug = clientResult.debug
  let accessToken = idToken || (await getSupabaseAccessToken())

  if (!profile && isEdgeProfileLookupAvailable()) {
    const shouldTryEdge =
      classifyProfileLookup(debug, { hasAccessToken: Boolean(accessToken) }) !== 'query_error' ||
      debug.errors.length === 0

    if (shouldTryEdge) {
      try {
        const edgeResult = await fetchLoginProfileViaEdge(firebaseUser, {
          username,
          idToken: accessToken,
        })
        if (edgeResult.profile) {
          profile = edgeResult.profile
          debug = {
            ...debug,
            via: 'edge',
            edge_found_by: edgeResult.foundBy || null,
            not_found: false,
          }
          if (edgeResult.foundBy === 'auth_user_id') {
            debug.found_by_auth_user_id = true
          }
          if (edgeResult.foundBy === 'firebase_uid') {
            debug.found_by_firebase_uid = true
          }
          if (edgeResult.foundBy === 'email') {
            debug.found_by_email = true
          }
          if (edgeResult.foundBy === 'username') {
            debug.found_by_username = true
          }
        }
      } catch (edgeError) {
        debug.errors.push({
          via: 'edge',
          code: String(edgeError?.status || ''),
          message: String(edgeError?.message || edgeError),
        })
      }
    }
  }

  const outcome = profile
    ? 'found'
    : classifyProfileLookup(debug, { hasAccessToken: Boolean(accessToken) })

  return { profile, debug, outcome }
}

export function logConnectedProfileLookupV3(payload = {}) {
  if (typeof console === 'undefined') {
    return
  }

  const tag = isConnectedAppProfile ? 'CONNECTED_PROFILE_LOOKUP_V3' : 'PROFILE_LOOKUP_V3'

  console.info(`[${tag}]`, {
    buildProfile: APP_PROFILE,
    viteMode: import.meta.env.MODE,
    supabaseProjectRef: maskSupabaseProjectRef(),
    authUid: payload.authUid || '',
    firebaseUid: payload.firebaseUid || payload.authUid || '',
    authEmail: payload.authEmail || '',
    loginInput: payload.loginInput || '',
    attemptedFilters: payload.attemptedFilters || [],
    outcome: payload.outcome || '',
    found_by_auth_user_id: Boolean(payload.debug?.found_by_auth_user_id),
    found_by_firebase_uid: Boolean(payload.debug?.found_by_firebase_uid),
    found_by_email: Boolean(payload.debug?.found_by_email),
    found_by_username: Boolean(payload.debug?.found_by_username),
    edge_found_by: payload.debug?.edge_found_by || null,
    lookupVia: payload.debug?.via || 'client',
    not_found: Boolean(payload.debug?.not_found),
    profile: summarizeProfile(payload.profile),
    lookupErrors: payload.debug?.errors || [],
    skippedLookups: payload.debug?.skipped || [],
  })
}

export function assertLoginProfileResolved(profile, debug = {}, outcome = '') {
  const resolvedOutcome =
    outcome || (profile ? 'found' : classifyProfileLookup(debug, { hasAccessToken: true }))

  logConnectedProfileLookupV3({
    debug,
    profile,
    outcome: resolvedOutcome,
  })

  if (!profile) {
    if (resolvedOutcome === 'rls_blocked' || resolvedOutcome === 'session_missing') {
      throw new Error(PROFILE_RLS_BLOCKED_MESSAGE)
    }
    if (resolvedOutcome === 'query_error') {
      throw new Error(
        debug.errors?.[0]?.message || 'Profile lookup failed. Please try again.',
      )
    }
    throw new Error(PROFILE_NOT_FOUND_LOGIN_MESSAGE)
  }

  if (isDeletedProfileRow(profile)) {
    throw new Error(ADMIN_DELETED_LOGIN_MESSAGE)
  }

  if (isInactiveProfileRow(profile)) {
    throw new Error(PROFILE_INACTIVE_MESSAGE)
  }

  if (isPendingApprovalProfileRow(profile)) {
    throw new Error(PROFILE_PENDING_APPROVAL_MESSAGE)
  }

  return profile
}
