export const ADMIN_DELETED_LOGIN_MESSAGE =
  'This account has been deleted by admin. Contact administrator.'

export const ADMIN_DELETED_SIGNUP_MESSAGE =
  'This email was deleted by admin. Contact administrator to restore access.'

/** @deprecated use PROFILE_NOT_FOUND_LOGIN_MESSAGE */
export const PROFILE_MISSING_LOGIN_MESSAGE =
  'Login successful but profile was not found in connected database. Please contact administrator.'

export const PROFILE_NOT_FOUND_LOGIN_MESSAGE = PROFILE_MISSING_LOGIN_MESSAGE

/**
 * Fail-closed tombstone lookup for login/bootstrap.
 * - match => blocked
 * - query errors => check_failed (caller must block login)
 * - no match + queries ok => clear
 */
export async function inspectDeletedUserGate(supabase, criteria = {}) {
  if (!supabase) {
    return { status: 'check_failed', reason: 'supabase_unavailable' }
  }

  const email = String(criteria.email || '').trim().toLowerCase()
  const username = String(criteria.username || '').trim().toLowerCase()
  const firebaseUid = String(criteria.firebaseUid || criteria.firebase_uid || '').trim()
  const authUserId = String(criteria.authUserId || criteria.auth_user_id || '').trim()

  const queries = []

  if (email) {
    queries.push(
      supabase.from('deleted_users').select('id').ilike('email', email).limit(1).maybeSingle(),
    )
  }
  if (username) {
    queries.push(
      supabase.from('deleted_users').select('id').eq('username', username).limit(1).maybeSingle(),
    )
  }
  if (firebaseUid) {
    queries.push(
      supabase.from('deleted_users').select('id').eq('firebase_uid', firebaseUid).limit(1).maybeSingle(),
    )
  }
  if (authUserId) {
    queries.push(
      supabase.from('deleted_users').select('id').eq('auth_user_id', authUserId).limit(1).maybeSingle(),
    )
  }

  if (!queries.length) {
    return { status: 'clear' }
  }

  let successCount = 0
  const errors = []

  for (const query of queries) {
    const { data, error } = await query
    if (error) {
      errors.push(error)
      continue
    }
    successCount += 1
    if (data?.id) {
      return { status: 'blocked' }
    }
  }

  if (successCount === 0) {
    const onlyMissingTable = errors.every((error) => isMissingDeletedUsersRelation(error))
    if (onlyMissingTable) {
      return { status: 'unavailable', reason: 'deleted_users_table_missing', errors }
    }
    return { status: 'check_failed', reason: 'deleted_users_query_failed', errors }
  }

  return { status: 'clear' }
}

function isMissingDeletedUsersRelation(error) {
  const code = String(error?.code || '')
  const message = String(error?.message || '').toLowerCase()
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    message.includes('deleted_users') && message.includes('does not exist')
  )
}

export async function enforceLoginDeletedUserGate(supabase, criteria = {}) {
  const gate = await inspectDeletedUserGate(supabase, criteria)
  if (gate.status === 'blocked') {
    throw new Error(ADMIN_DELETED_LOGIN_MESSAGE)
  }
  if (gate.status === 'check_failed') {
    console.warn('[deleted-users-gate] Tombstone check failed; allowing login to continue.', {
      reason: gate.reason,
    })
  }
  if (gate.status === 'unavailable') {
    console.warn('[deleted-users-gate] deleted_users table unavailable; skipping tombstone gate.')
  }
}

export async function enforceSignupDeletedUserGate(supabase, criteria = {}) {
  const gate = await inspectDeletedUserGate(supabase, criteria)
  if (gate.status === 'blocked' || gate.status === 'check_failed') {
    throw new Error(ADMIN_DELETED_SIGNUP_MESSAGE)
  }
}

/** @deprecated use enforceLoginDeletedUserGate */
export async function assertNotAdminDeletedUser(supabase, criteria = {}) {
  return enforceLoginDeletedUserGate(supabase, criteria)
}

/** @deprecated use enforceSignupDeletedUserGate */
export async function assertSignupNotAdminDeleted(supabase, criteria = {}) {
  return enforceSignupDeletedUserGate(supabase, criteria)
}

export async function findDeletedUserRecord(supabase, criteria = {}) {
  const gate = await inspectDeletedUserGate(supabase, criteria)
  if (gate.status === 'blocked') {
    return { id: 'blocked' }
  }
  return null
}
