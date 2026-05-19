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

function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value.trim(),
    )
  )
}

function parentAdminUuidCandidates(target: {
  firebase_uid?: string | null
  auth_user_id?: string | null
}) {
  return [
    ...new Set(
      [String(target.auth_user_id || '').trim(), String(target.firebase_uid || '').trim()].filter(
        isUuid,
      ),
    ),
  ]
}

function isParentAdminUuidError(error: { message?: string } | null | undefined) {
  const message = String(error?.message || '').toLowerCase()
  return (
    message.includes('invalid input syntax for type uuid') ||
    message.includes('parent_admin_id') ||
    message.includes('uuid')
  )
}

const PARENT_ADMIN_SKIP_WARNING =
  'Skipped parent_admin_id cleanup because target profile id is bigint and parent_admin_id is uuid'

const SUBSTATION_OWNER_SKIP_WARNING =
  'Skipped substation owner cleanup because no valid creator filters were available'

function substationOwnerUuidCandidates(target: {
  created_by_profile_id?: string | null
  parent_admin_id?: string | null
  deleted_by?: string | null
  auth_user_id?: string | null
  firebase_uid?: string | null
}) {
  return [
    ...new Set(
      [
        target.created_by_profile_id,
        target.parent_admin_id,
        target.deleted_by,
        target.auth_user_id,
        target.firebase_uid,
      ]
        .map((value) => String(value || '').trim())
        .filter(isUuid),
    ),
  ]
}

function isSubstationProfileUuidError(error: { message?: string } | null | undefined) {
  const message = String(error?.message || '').toLowerCase()
  return (
    message.includes('invalid input syntax for type uuid') ||
    message.includes('created_by_profile_id') ||
    message.includes('owner_profile_id') ||
    message.includes('uuid')
  )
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

async function clearParentAdminReferences(
  admin: SupabaseClient,
  target: {
    firebase_uid?: string | null
    auth_user_id?: string | null
  },
  warnings: string[],
) {
  const parentAdminUuids = parentAdminUuidCandidates(target)
  if (!parentAdminUuids.length) {
    if (!warnings.includes(PARENT_ADMIN_SKIP_WARNING)) {
      warnings.push(PARENT_ADMIN_SKIP_WARNING)
    }
    return 0
  }

  try {
    let cleared = 0
    for (const parentAdminUuid of parentAdminUuids) {
      const { error } = await admin
        .from('profiles')
        .update({ parent_admin_id: null })
        .eq('parent_admin_id', parentAdminUuid)
      if (error) {
        if (isParentAdminUuidError(error)) {
          const warnMsg = `Skipped parent_admin_id cleanup: ${error.message}`
          if (!warnings.includes(warnMsg)) {
            warnings.push(warnMsg)
          }
          continue
        }
        throw new Error(`profiles.parent_admin_id: ${error.message}`)
      }
      cleared += 1
    }
    return cleared
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (isParentAdminUuidError({ message })) {
      const warnMsg = `Skipped parent_admin_id cleanup: ${message}`
      if (!warnings.includes(warnMsg)) {
        warnings.push(warnMsg)
      }
      return 0
    }
    throw error
  }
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
    created_by_profile_id?: string | null
    parent_admin_id?: string | null
    deleted_by?: string | null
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

  const filters: string[] = []
  if (uid) {
    filters.push(`created_by_auth_user_id.eq.${uid}`)
  }
  for (const uuid of substationOwnerUuidCandidates(target)) {
    filters.push(`created_by_profile_id.eq.${uuid}`)
    filters.push(`owner_profile_id.eq.${uuid}`)
  }

  if (!filters.length) {
    if (!warnings.includes(SUBSTATION_OWNER_SKIP_WARNING)) {
      warnings.push(SUBSTATION_OWNER_SKIP_WARNING)
    }
    return 0
  }

  try {
    const { data: ownedSubstations, error } = await admin
      .from('substations')
      .select('id')
      .or(filters.join(','))

    if (error) {
      if (isMissingTableError(error)) {
        return 0
      }
      if (isSubstationProfileUuidError(error)) {
        const warnMsg = `Skipped substation owner cleanup: ${error.message}`
        if (!warnings.includes(warnMsg)) {
          warnings.push(warnMsg)
        }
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
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (isSubstationProfileUuidError({ message })) {
      const warnMsg = `Skipped substation owner cleanup: ${message}`
      if (!warnings.includes(warnMsg)) {
        warnings.push(warnMsg)
      }
      return 0
    }
    throw error
  }
}

export async function purgeUserRelatedData(
  admin: SupabaseClient,
  target: {
    id: string | number
    role?: string | null
    firebase_uid?: string | null
    auth_user_id?: string | null
    created_by_profile_id?: string | null
    parent_admin_id?: string | null
    deleted_by?: string | null
  },
) {
  const profileId = String(target.id || '').trim()
  const ownerKeys = ownerKeysForTarget(target)
  const uid = String(target.firebase_uid || target.auth_user_id || '').trim()

  const counts: PurgeCounts = {}
  const warnings: string[] = []

  await deleteErpRecordsForOwnerKeys(admin, ownerKeys, counts, warnings)
  await deleteUserMappings(admin, profileId, ownerKeys, counts, warnings)
  counts.parent_admin_cleared = await clearParentAdminReferences(admin, target, warnings)
  counts.substations_orphan_deleted = await deleteOrphanSubstationsForCreator(
    admin,
    target,
    counts,
    warnings,
  )
  await deleteAuthOwnedTables(admin, uid, counts, warnings)

  return { counts, warnings }
}
