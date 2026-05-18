import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

export type PurgeCounts = Record<string, number>

function ownerKeysForTarget(target: {
  id: string | number
  firebase_uid?: string | null
  auth_user_id?: string | null
}) {
  return [
    String(target.firebase_uid || '').trim(),
    String(target.auth_user_id || '').trim(),
    String(target.id || '').trim(),
  ].filter(Boolean)
}

async function deleteWhereIn(
  admin: SupabaseClient,
  table: string,
  column: string,
  values: string[],
) {
  if (!values.length) {
    return 0
  }
  const { count, error } = await admin.from(table).delete({ count: 'exact' }).in(column, values)
  if (error) {
    const message = String(error.message || '').toLowerCase()
    if (message.includes('does not exist') || message.includes('relation')) {
      return 0
    }
    throw new Error(`${table}.${column}: ${error.message}`)
  }
  return Number(count || 0)
}

async function deleteErpRecordsForOwnerKeys(admin: SupabaseClient, ownerKeys: string[]) {
  let total = 0
  total += await deleteWhereIn(admin, 'erp_records', 'owner_user_id', ownerKeys)
  total += await deleteWhereIn(admin, 'erp_records', 'updated_by', ownerKeys)
  return total
}

async function deleteAuthOwnedTables(admin: SupabaseClient, uid: string) {
  if (!uid) {
    return {} as PurgeCounts
  }
  const tables = [
    'employees',
    'attendance_sheets',
    'dlr_records',
    'report_snapshots',
    'notices',
    'feedback_entries',
  ]
  const counts: PurgeCounts = {}
  for (const table of tables) {
    counts[table] = await deleteWhereIn(admin, table, 'owner_auth_user_id', [uid])
  }
  return counts
}

async function deleteUserMappings(admin: SupabaseClient, profileId: string, ownerKeys: string[]) {
  const mappingKeys = [...new Set([profileId, ...ownerKeys].filter(Boolean))]
  return deleteWhereIn(admin, 'user_substation_mappings', 'user_id', mappingKeys)
}

async function clearParentAdminReferences(admin: SupabaseClient, profileId: string) {
  const { error } = await admin
    .from('profiles')
    .update({ parent_admin_id: null })
    .eq('parent_admin_id', profileId)
  if (error) {
    const message = String(error.message || '').toLowerCase()
    if (!message.includes('parent_admin_id')) {
      throw new Error(`profiles.parent_admin_id: ${error.message}`)
    }
    return 0
  }
  return 1
}

async function countOtherActiveUsersOnSubstation(
  admin: SupabaseClient,
  substationId: string,
  excludeProfileId: string,
) {
  const { count, error } = await admin
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('substation_id', substationId)
    .neq('id', excludeProfileId)
    .eq('is_active', true)

  if (error) {
    throw new Error(error.message)
  }
  return Number(count || 0)
}

async function deleteOrphanSubstationsForCreator(
  admin: SupabaseClient,
  target: {
    id: string | number
    role?: string | null
    firebase_uid?: string | null
    auth_user_id?: string | null
  },
) {
  const role = String(target.role || '').trim().toLowerCase()
  if (role !== 'substation_admin') {
    return 0
  }

  const uid = String(target.firebase_uid || target.auth_user_id || '').trim()
  const profileId = String(target.id || '').trim()
  if (!uid && !profileId) {
    return 0
  }

  const filters = []
  if (uid) {
    filters.push(`created_by_auth_user_id.eq.${uid}`)
  }
  if (profileId) {
    filters.push(`created_by_profile_id.eq.${profileId}`)
    filters.push(`owner_profile_id.eq.${profileId}`)
  }

  const { data: ownedSubstations, error } = await admin
    .from('substations')
    .select('id')
    .or(filters.join(','))

  if (error) {
    const message = String(error.message || '').toLowerCase()
    if (message.includes('does not exist') || message.includes('relation')) {
      return 0
    }
    throw new Error(error.message)
  }

  let deleted = 0
  for (const row of ownedSubstations || []) {
    const substationId = String(row.id || '').trim()
    if (!substationId) {
      continue
    }
    const others = await countOtherActiveUsersOnSubstation(admin, substationId, profileId)
    if (others > 0) {
      continue
    }
    await deleteWhereIn(admin, 'erp_records', 'substation_id', [substationId])
    const removed = await deleteWhereIn(admin, 'substations', 'id', [substationId])
    deleted += removed
  }
  return deleted
}

export async function purgeUserRelatedData(
  admin: SupabaseClient,
  target: {
    id: string | number
    role?: string | null
    firebase_uid?: string | null
    auth_user_id?: string | null
  },
) {
  const profileId = String(target.id || '').trim()
  const ownerKeys = ownerKeysForTarget(target)
  const uid = String(target.firebase_uid || target.auth_user_id || '').trim()

  const relatedDeleted: PurgeCounts = {
    erp_records: await deleteErpRecordsForOwnerKeys(admin, ownerKeys),
    user_substation_mappings: await deleteUserMappings(admin, profileId, ownerKeys),
    parent_admin_cleared: await clearParentAdminReferences(admin, profileId),
    substations_orphan_deleted: await deleteOrphanSubstationsForCreator(admin, target),
  }

  const authOwned = await deleteAuthOwnedTables(admin, uid)
  return { ...relatedDeleted, ...authOwned }
}
