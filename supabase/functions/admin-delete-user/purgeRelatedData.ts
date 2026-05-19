import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

export type PurgeCounts = Record<string, number>

const OPTIONAL_CLEANUP_TABLES = new Set([
  'employees',
  'attendance_sheets',
  'dlr_records',
  'report_snapshots',
  'notices',
  'feedback_entries',
  'user_substation_mappings',
])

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

function isMissingTableError(error: { message?: string } | null | undefined) {
  const message = String(error?.message || '').toLowerCase()
  return (
    message.includes('does not exist') ||
    message.includes('relation') ||
    message.includes('schema cache') ||
    message.includes('could not find the table')
  )
}

function isMissingColumnError(error: { message?: string } | null | undefined) {
  const message = String(error?.message || '').toLowerCase()
  return message.includes('column') && message.includes('does not exist')
}

type DeleteResult = { count: number; warning?: string }

async function deleteWhereIn(
  admin: SupabaseClient,
  table: string,
  column: string,
  values: string[],
  options: { optional?: boolean } = {},
): Promise<DeleteResult> {
  if (!values.length) {
    return { count: 0 }
  }
  const { count, error } = await admin.from(table).delete({ count: 'exact' }).in(column, values)
  if (error) {
    if (isMissingTableError(error)) {
      if (options.optional || OPTIONAL_CLEANUP_TABLES.has(table)) {
        return {
          count: 0,
          warning: `Skipped missing optional table ${table}`,
        }
      }
      return { count: 0 }
    }
    if (options.optional && isMissingColumnError(error)) {
      return { count: 0 }
    }
    throw new Error(`${table}.${column}: ${error.message}`)
  }
  return { count: Number(count || 0) }
}

function collectDeleteResult(
  counts: PurgeCounts,
  warnings: string[],
  table: string,
  result: DeleteResult,
) {
  counts[table] = (counts[table] || 0) + result.count
  if (result.warning && !warnings.includes(result.warning)) {
    warnings.push(result.warning)
  }
}

async function deleteErpRecordsForOwnerKeys(
  admin: SupabaseClient,
  ownerKeys: string[],
  counts: PurgeCounts,
  warnings: string[],
) {
  collectDeleteResult(
    counts,
    warnings,
    'erp_records',
    await deleteWhereIn(admin, 'erp_records', 'owner_user_id', ownerKeys),
  )
  collectDeleteResult(
    counts,
    warnings,
    'erp_records',
    await deleteWhereIn(admin, 'erp_records', 'updated_by', ownerKeys),
  )
}

async function deleteAuthOwnedTables(
  admin: SupabaseClient,
  uid: string,
  counts: PurgeCounts,
  warnings: string[],
) {
  if (!uid) {
    return
  }
  const tables = [
    'employees',
    'attendance_sheets',
    'dlr_records',
    'report_snapshots',
    'notices',
    'feedback_entries',
  ]
  for (const table of tables) {
    const result = await deleteWhereIn(admin, table, 'owner_auth_user_id', [uid], { optional: true })
    collectDeleteResult(counts, warnings, table, result)
  }
}

async function deleteUserMappings(
  admin: SupabaseClient,
  profileId: string,
  ownerKeys: string[],
  counts: PurgeCounts,
  warnings: string[],
) {
  const mappingKeys = [...new Set([profileId, ...ownerKeys].filter(Boolean))]
  const columns = ['user_id', 'profile_id', 'auth_user_id']
  for (const column of columns) {
    const result = await deleteWhereIn(
      admin,
      'user_substation_mappings',
      column,
      mappingKeys,
      { optional: true },
    )
    collectDeleteResult(counts, warnings, 'user_substation_mappings', result)
    if (result.warning) {
      break
    }
  }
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
  counts: PurgeCounts,
  warnings: string[],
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
    if (isMissingTableError(error)) {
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
    collectDeleteResult(
      counts,
      warnings,
      'erp_records',
      await deleteWhereIn(admin, 'erp_records', 'substation_id', [substationId]),
    )
    const removed = await deleteWhereIn(admin, 'substations', 'id', [substationId])
    deleted += removed.count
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

  const counts: PurgeCounts = {}
  const warnings: string[] = []

  await deleteErpRecordsForOwnerKeys(admin, ownerKeys, counts, warnings)
  await deleteUserMappings(admin, profileId, ownerKeys, counts, warnings)
  counts.parent_admin_cleared = await clearParentAdminReferences(admin, profileId)
  counts.substations_orphan_deleted = await deleteOrphanSubstationsForCreator(
    admin,
    target,
    counts,
    warnings,
  )
  await deleteAuthOwnedTables(admin, uid, counts, warnings)

  return { counts, warnings }
}
