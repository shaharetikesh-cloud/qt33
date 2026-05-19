export const ADMIN_DELETED_LOGIN_MESSAGE =
  'This account has been deleted by admin. Contact administrator.'

export const ADMIN_DELETED_SIGNUP_MESSAGE =
  'This email was deleted by admin. Contact administrator to restore access.'

export const PROFILE_MISSING_LOGIN_MESSAGE =
  'Profile not found or account deleted. Contact administrator.'

function isMissingDeletedUsersTable(error) {
  const message = String(error?.message || '').toLowerCase()
  return (
    message.includes('deleted_users') &&
    (message.includes('schema cache') ||
      message.includes('does not exist') ||
      message.includes('could not find the table') ||
      message.includes('relation'))
  )
}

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
    return { status: 'check_failed', reason: 'deleted_users_query_failed', errors }
  }

  return { status: 'clear' }
}

export async function enforceLoginDeletedUserGate(supabase, criteria = {}) {
  const gate = await inspectDeletedUserGate(supabase, criteria)
  if (gate.status === 'blocked') {
    throw new Error(ADMIN_DELETED_LOGIN_MESSAGE)
  }
  if (gate.status === 'check_failed') {
    throw new Error(PROFILE_MISSING_LOGIN_MESSAGE)
  }
}

export async function enforceSignupDeletedUserGate(supabase, criteria = {}) {
  const gate = await inspectDeletedUserGate(supabase, criteria)
  if (gate.status === 'blocked' || gate.status === 'check_failed') {
    throw new Error(ADMIN_DELETED_SIGNUP_MESSAGE)
  }
}

export async function assertNotAdminDeletedUser(supabase, criteria = {}) {
  return enforceLoginDeletedUserGate(supabase, criteria)
}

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
