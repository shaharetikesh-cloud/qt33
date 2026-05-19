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

export async function findDeletedUserRecord(supabase, criteria = {}) {
  if (!supabase) {
    return null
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
  if (authUserId && authUserId !== firebaseUid) {
    queries.push(
      supabase.from('deleted_users').select('id').eq('auth_user_id', authUserId).limit(1).maybeSingle(),
    )
  }

  for (const query of queries) {
    const { data, error } = await query
    if (error) {
      if (isMissingDeletedUsersTable(error)) {
        return null
      }
      throw error
    }
    if (data?.id) {
      return data
    }
  }

  return null
}

export async function assertNotAdminDeletedUser(supabase, criteria = {}) {
  const hit = await findDeletedUserRecord(supabase, criteria)
  if (hit) {
    throw new Error(ADMIN_DELETED_LOGIN_MESSAGE)
  }
}

export async function assertSignupNotAdminDeleted(supabase, criteria = {}) {
  const hit = await findDeletedUserRecord(supabase, criteria)
  if (hit) {
    throw new Error(ADMIN_DELETED_SIGNUP_MESSAGE)
  }
}
