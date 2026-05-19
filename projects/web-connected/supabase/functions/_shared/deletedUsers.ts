import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

export const ADMIN_DELETED_CREATE_MESSAGE =
  'This email was deleted by admin. Contact administrator to restore access.'

export const DELETED_USERS_TABLE_MISSING_MESSAGE =
  'deleted_users table missing; run migration before hard delete'

export function toBigintOrNull(value: string | number | null | undefined): number | null {
  const raw = String(value ?? '').trim()
  if (!raw || !/^\d+$/.test(raw)) {
    return null
  }
  return Number(raw)
}

export function isMissingDeletedUsersTable(error: { message?: string } | null | undefined) {
  const message = String(error?.message || '').toLowerCase()
  return (
    message.includes('deleted_users') &&
    (message.includes('schema cache') ||
      message.includes('does not exist') ||
      message.includes('could not find the table') ||
      message.includes('relation'))
  )
}

type DeletedUserCriteria = {
  email?: string | null
  username?: string | null
  firebaseUid?: string | null
  authUserId?: string | null
}

export async function findDeletedUserRecord(
  admin: SupabaseClient,
  criteria: DeletedUserCriteria,
) {
  const email = String(criteria.email || '').trim().toLowerCase()
  const username = String(criteria.username || '').trim().toLowerCase()
  const firebaseUid = String(criteria.firebaseUid || '').trim()
  const authUserId = String(criteria.authUserId || '').trim()

  const queries: Promise<{ data: { id: string } | null; error: { message?: string } | null }>[] =
    []

  if (email) {
    queries.push(
      admin.from('deleted_users').select('id').ilike('email', email).limit(1).maybeSingle(),
    )
  }
  if (username) {
    queries.push(
      admin.from('deleted_users').select('id').eq('username', username).limit(1).maybeSingle(),
    )
  }
  if (firebaseUid) {
    queries.push(
      admin.from('deleted_users').select('id').eq('firebase_uid', firebaseUid).limit(1).maybeSingle(),
    )
  }
  if (authUserId && authUserId !== firebaseUid) {
    queries.push(
      admin.from('deleted_users').select('id').eq('auth_user_id', authUserId).limit(1).maybeSingle(),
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

export async function assertDeletedUsersTableExists(admin: SupabaseClient) {
  const { error } = await admin.from('deleted_users').select('id').limit(1)
  if (error && isMissingDeletedUsersTable(error)) {
    throw new Error(DELETED_USERS_TABLE_MISSING_MESSAGE)
  }
  if (error) {
    throw new Error(error.message)
  }
}

export async function assertNotDeletedForCreate(
  admin: SupabaseClient,
  criteria: DeletedUserCriteria,
) {
  const hit = await findDeletedUserRecord(admin, criteria)
  if (hit) {
    throw new Error(ADMIN_DELETED_CREATE_MESSAGE)
  }
}

export async function insertDeletedUserTombstone(
  admin: SupabaseClient,
  row: {
    email?: string | null
    username?: string | null
    firebase_uid?: string | null
    auth_user_id?: string | null
    deleted_profile_id?: string | number | null
    deleted_by_profile_id?: string | number | null
    delete_reason?: string
  },
) {
  await assertDeletedUsersTableExists(admin)

  const { error } = await admin.from('deleted_users').insert({
    email: row.email || null,
    username: row.username || null,
    firebase_uid: row.firebase_uid || null,
    auth_user_id: row.auth_user_id || null,
    deleted_profile_id: toBigintOrNull(row.deleted_profile_id),
    deleted_by_profile_id: toBigintOrNull(row.deleted_by_profile_id),
    delete_reason: row.delete_reason || 'admin_hard_delete',
  })

  if (error) {
    if (isMissingDeletedUsersTable(error)) {
      throw new Error(DELETED_USERS_TABLE_MISSING_MESSAGE)
    }
    throw new Error(error.message)
  }
}
