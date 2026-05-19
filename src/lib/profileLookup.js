import { APP_PROFILE } from './appProfile'
import {
  ADMIN_DELETED_LOGIN_MESSAGE,
  PROFILE_NOT_FOUND_LOGIN_MESSAGE,
} from './deletedUsers'

export { PROFILE_NOT_FOUND_LOGIN_MESSAGE }

function normalizeEmail(value = '') {
  return String(value || '').trim().toLowerCase()
}

function normalizeUsername(value = '') {
  return String(value || '').trim().toLowerCase()
}

function isBigintTypeMismatch(error) {
  const message = String(error?.message || '').toLowerCase()
  return (
    String(error?.code || '') === '22P02' &&
    message.includes('invalid input syntax for type bigint')
  )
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

export function logLoginStabilizeV1(payload = {}) {
  if (typeof console === 'undefined') {
    return
  }

  console.info('[LOGIN_STABILIZE_V1]', {
    buildProfile: APP_PROFILE,
    uid: payload.uid || '',
    email: payload.email || '',
    loginInput: payload.loginInput || '',
    profileLookupAttempt: payload.profileLookupAttempt || '',
    foundBy: payload.foundBy || null,
    profile: summarizeProfile(payload.profile),
    queryError: payload.queryError || null,
  })
}

async function tryLookup(supabase, label, buildQuery) {
  try {
    const { data, error } = await buildQuery()
    if (error) {
      if (isBigintTypeMismatch(error) && label === 'auth_user_id') {
        return { label, profile: null, error: null, skipped: true }
      }
      return { label, profile: null, error, skipped: false }
    }
    return { label, profile: data || null, error: null, skipped: false }
  } catch (error) {
    return { label, profile: null, error, skipped: false }
  }
}

/**
 * Client profile lookup (anon / Firebase token). Order:
 * 1) firebase_uid 2) auth_user_id 3) email 4) username
 */
export async function lookupLoginProfile(
  supabase,
  { uid = '', email = '', username = '', loginInput = '' } = {},
) {
  const authUid = String(uid || '').trim()
  const normalizedEmail = normalizeEmail(email)
  const normalizedUsername = normalizeUsername(username)

  const debug = {
    found_by: null,
    errors: [],
    attempts: [],
  }

  const steps = []

  if (authUid) {
    steps.push([
      'firebase_uid',
      () => supabase.from('profiles').select('*').eq('firebase_uid', authUid).maybeSingle(),
    ])
    steps.push([
      'auth_user_id',
      () => supabase.from('profiles').select('*').eq('auth_user_id', authUid).maybeSingle(),
    ])
  }

  if (normalizedEmail) {
    steps.push([
      'email',
      () => supabase.from('profiles').select('*').ilike('email', normalizedEmail).maybeSingle(),
    ])
  }

  if (normalizedUsername) {
    steps.push([
      'username',
      () =>
        supabase.from('profiles').select('*').ilike('username', normalizedUsername).maybeSingle(),
    ])
  }

  for (const [label, buildQuery] of steps) {
    debug.attempts.push(label)
    logLoginStabilizeV1({
      uid: authUid,
      email: normalizedEmail,
      loginInput: loginInput || normalizedUsername || normalizedEmail,
      profileLookupAttempt: label,
    })

    const result = await tryLookup(supabase, label, buildQuery)
    if (result.error) {
      debug.errors.push({
        via: label,
        code: String(result.error?.code || ''),
        message: String(result.error?.message || ''),
      })
      continue
    }
    if (result.skipped) {
      continue
    }
    if (!result.profile) {
      continue
    }

    debug.found_by = label
    logLoginStabilizeV1({
      uid: authUid,
      email: normalizedEmail,
      loginInput: loginInput || normalizedUsername || normalizedEmail,
      profileLookupAttempt: label,
      foundBy: label,
      profile: result.profile,
    })
    return { profile: result.profile, debug }
  }

  logLoginStabilizeV1({
    uid: authUid,
    email: normalizedEmail,
    loginInput: loginInput || normalizedUsername || normalizedEmail,
    profileLookupAttempt: 'not_found',
    queryError: debug.errors[0] || null,
  })

  return { profile: null, debug }
}

export function assertLoginProfile(profile, debug = {}) {
  if (!profile) {
    const firstError = debug.errors?.[0]
    if (firstError?.message) {
      throw new Error(firstError.message)
    }
    throw new Error(PROFILE_NOT_FOUND_LOGIN_MESSAGE)
  }

  if (isDeletedProfileRow(profile)) {
    throw new Error(ADMIN_DELETED_LOGIN_MESSAGE)
  }

  if (isInactiveProfileRow(profile)) {
    throw new Error('Your account is inactive. Please contact administrator.')
  }

  if (isPendingApprovalProfileRow(profile)) {
    throw new Error('Your account is pending admin approval.')
  }

  return profile
}

/** @deprecated use lookupLoginProfile */
export async function lookupProfileForAuthenticatedUser(supabase, criteria = {}) {
  return lookupLoginProfile(supabase, {
    uid: criteria.uid,
    email: criteria.email,
    username: criteria.username,
    loginInput: criteria.username || criteria.email,
  })
}

/** @deprecated use lookupLoginProfile */
export async function resolveLoginProfile(supabase, firebaseUser, options = {}) {
  return lookupLoginProfile(supabase, {
    uid: firebaseUser?.uid,
    email: options.email || firebaseUser?.email,
    username: options.username,
    loginInput: options.username || options.email || firebaseUser?.email,
  })
}

export function assertLoginProfileResolved(profile, debug = {}) {
  return assertLoginProfile(profile, debug)
}

export function logConnectedProfileLookupV3(payload = {}) {
  logLoginStabilizeV1({
    uid: payload.authUid || payload.firebaseUid,
    email: payload.authEmail,
    loginInput: payload.loginInput,
    foundBy: payload.debug?.found_by,
    profile: payload.profile,
    queryError: payload.debug?.errors?.[0] || null,
  })
}
