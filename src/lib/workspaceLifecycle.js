import { BACKUP_IDB_SCOPES } from './backupRestore'
import { firebaseAuth } from './firebase'
import {
  idbDeleteOutboxItem,
  idbDeleteRecord,
  idbListOutbox,
  idbListRecords,
  idbQueueDelete,
} from './indexedDb'
import { getDeviceId } from './clientIdentity'
import { supabase } from './supabase'
import { querySubstationsWithIsActiveFallback } from './substationSchemaFallback'
import { isOfflineLocalSingleUserProfile } from './runtimeConfig'
import { scheduleSync } from './syncEngine'
import {
  getAllowedSubstationIdsForUser,
  normalizeAccessRole,
} from './substationAccess'
import { getNowIso, readScope, writeScope } from './storageAdapter'

export const LOGIN_MESSAGES = {
  PENDING: 'Your account is pending approval.',
  DISABLED: 'Your account has been disabled by admin.',
  SUBSTATION_DISABLED: 'Your substation access is disabled. Contact admin.',
  NO_SUBSTATION_ASSIGNED: 'No substation assigned to your account. Contact admin.',
  SUBSTATION_NOT_FOUND: 'Substation not found. Contact admin.',
  /** @deprecated use SUBSTATION_NOT_FOUND or SUBSTATION_DISABLED */
  SUBSTATION_REMOVED: 'Your substation access has been removed. Contact main admin.',
  DELETED: 'This account has been deleted.',
}

const MASTERS_SCOPE = 'masters'
const DLR_SCOPE = 'dlr-records'
const MAPPINGS_SCOPE = 'user-substation-mappings'
const CACHE_SCOPE = 'reference-cache'
const ASSET_MASTER_SCOPE = 'asset-master'
const ASSET_HISTORY_SCOPE = 'asset-history'
const ATTENDANCE_SCOPE = 'attendance-documents'
const NOTICE_SCOPE = 'notice-board'
const REPORT_SNAPSHOT_SCOPE = 'report-snapshots'
const FEEDBACK_SCOPE = 'feedback-entries'
const AUDIT_SCOPE = 'audit-events'

const GLOBAL_ADMIN_ROLES = new Set(['owner', 'main_admin', 'super_admin'])

function toId(value) {
  return String(value || '').trim()
}

function readMasters() {
  return readScope(MASTERS_SCOPE, {
    divisions: [],
    feeders: [],
    batterySets: [],
    transformers: [],
  })
}

function writeMasters(value) {
  writeScope(MASTERS_SCOPE, value)
}

function readDlrRecords() {
  return readScope(DLR_SCOPE, [])
}

function writeDlrRecords(value) {
  writeScope(DLR_SCOPE, value)
}

function readMappings() {
  return readScope(MAPPINGS_SCOPE, [])
}

function writeMappings(value) {
  writeScope(MAPPINGS_SCOPE, value)
}

function readReferenceCache() {
  return readScope(CACHE_SCOPE, { substations: [], employees: [], updatedAt: '' })
}

function writeReferenceCache(value) {
  writeScope(CACHE_SCOPE, value)
}

export function isGlobalAdminProfile(profile) {
  return GLOBAL_ADMIN_ROLES.has(normalizeAccessRole(profile?.role))
}

export function resolveSubstationDisplayName(substations, substationId, fallback = '-') {
  const targetId = toId(substationId)
  if (!targetId) {
    return fallback
  }
  const match = (substations || []).find((item) => toId(item?.id) === targetId)
  return match?.name || match?.code || fallback
}

export function resolveFeederDisplayName(feeders, feederId, fallback = '-') {
  const targetId = toId(feederId)
  if (!targetId) {
    return fallback
  }
  const match = (feeders || []).find((item) => toId(item?.id) === targetId)
  return match?.name || match?.code || fallback
}

function findSubstationRow(substations, substationId) {
  const targetId = toId(substationId)
  if (!targetId) {
    return null
  }
  return (substations || []).find((item) => toId(item?.id) === targetId) || null
}

function isSubstationRowDisabled(row) {
  if (!row) {
    return false
  }
  if (row.deleted === true) {
    return true
  }
  if (row.is_active === false) {
    return true
  }
  const payload = row.payload || row
  if (payload?.is_active === false || payload?.deleted === true) {
    return true
  }
  return false
}

export function resolveSubstationForLogin(profile, substations = []) {
  if (!profile || isGlobalAdminProfile(profile)) {
    return { ok: true, substationId: '' }
  }

  const assignedId = toId(profile?.substation_id || profile?.substationId)
  if (!assignedId) {
    return { ok: false, reason: 'missing_substation' }
  }

  const row = findSubstationRow(substations, assignedId)
  if (!row) {
    return { ok: false, reason: 'substation_not_found' }
  }

  if (isSubstationRowDisabled(row)) {
    return { ok: false, reason: 'substation_disabled' }
  }

  return { ok: true, substationId: assignedId }
}

/**
 * Fail-closed workspace access gate for login and live session checks.
 * Call only after reference/bootstrap data is loaded (referenceReady).
 */
export function validateUserWorkspaceAccess(
  profile,
  { substations = [], mappings = [], referenceReady = true } = {},
) {
  if (!profile) {
    throw new Error('Profile load zala nahi.')
  }

  if (isOfflineLocalSingleUserProfile) {
    return profile
  }

  if (!referenceReady) {
    return profile
  }

  if (profile.deleted_at) {
    throw new Error(LOGIN_MESSAGES.DELETED)
  }

  const approvalStatus = String(profile.approval_status || '').trim().toLowerCase()
  if (approvalStatus === 'deleted') {
    throw new Error(LOGIN_MESSAGES.DELETED)
  }

  if (approvalStatus === 'pending') {
    throw new Error(LOGIN_MESSAGES.PENDING)
  }

  if (approvalStatus === 'rejected') {
    throw new Error(LOGIN_MESSAGES.DISABLED)
  }

  if (profile.is_active === false || approvalStatus === 'inactive' || approvalStatus === 'disabled') {
    throw new Error(LOGIN_MESSAGES.DISABLED)
  }

  if (approvalStatus && approvalStatus !== 'approved') {
    throw new Error(LOGIN_MESSAGES.DISABLED)
  }

  if (isGlobalAdminProfile(profile)) {
    return profile
  }

  const substationCheck = resolveSubstationForLogin(profile, substations)
  if (substationCheck.ok) {
    return profile
  }

  const allowedIds = getAllowedSubstationIdsForUser({ profile, substations, mappings })
  if (Array.isArray(allowedIds) && allowedIds.length > 0) {
    const allowedRows = (substations || []).filter((item) => allowedIds.includes(toId(item?.id)))
    const hasActiveAllowed = allowedRows.some((row) => !isSubstationRowDisabled(row))
    if (hasActiveAllowed) {
      return profile
    }
    if (allowedRows.length > 0) {
      throw new Error(LOGIN_MESSAGES.SUBSTATION_DISABLED)
    }
  }

  if (substationCheck.reason === 'substation_disabled') {
    throw new Error(LOGIN_MESSAGES.SUBSTATION_DISABLED)
  }

  if (substationCheck.reason === 'missing_substation') {
    throw new Error(LOGIN_MESSAGES.NO_SUBSTATION_ASSIGNED)
  }

  throw new Error(LOGIN_MESSAGES.SUBSTATION_NOT_FOUND)
}

function recordMatchesSubstation(record, substationId) {
  const targetId = toId(substationId)
  if (!targetId) {
    return false
  }
  const candidates = [
    record?.substationId,
    record?.substation_id,
    record?.payload?.substationId,
    record?.payload?.substation_id,
  ].map(toId)
  return candidates.includes(targetId)
}

function recordMatchesFeeder(record, feederId) {
  const targetId = toId(feederId)
  if (!targetId) {
    return false
  }
  const payload = record?.payload || {}
  const direct = [
    record?.feederId,
    record?.feeder_id,
    payload?.feederId,
    payload?.feeder_id,
    payload?.baseFeederId,
  ].map(toId)
  if (direct.includes(targetId)) {
    return true
  }

  const affected = payload?.affectedFeederIds || payload?.affected_feeder_ids || []
  if (Array.isArray(affected) && affected.map(toId).includes(targetId)) {
    return true
  }

  const readings = payload?.rows || payload?.hourlyRows || []
  if (Array.isArray(readings)) {
    for (const row of readings) {
      if (row?.feederReadings && Object.prototype.hasOwnProperty.call(row.feederReadings, targetId)) {
        return true
      }
    }
  }
  if (payload?.feederReadings && Object.prototype.hasOwnProperty.call(payload.feederReadings, targetId)) {
    return true
  }

  const interruptions = payload?.interruptions || []
  if (Array.isArray(interruptions)) {
    for (const interruption of interruptions) {
      const ids = interruption?.affectedFeederIds || [interruption?.feeder_id, interruption?.feederId]
      if (Array.isArray(ids) && ids.map(toId).includes(targetId)) {
        return true
      }
      if (toId(interruption?.feeder_id || interruption?.feederId) === targetId) {
        return true
      }
    }
  }

  return false
}

function stripFeederFromDailyLogPayload(payload, feederId) {
  const targetId = toId(feederId)
  if (!payload || typeof payload !== 'object') {
    return { payload, changed: false, empty: true }
  }

  const next = { ...payload }
  let changed = false

  if (Array.isArray(next.rows)) {
    const rows = next.rows.map((row) => {
      if (!row?.feederReadings || !row.feederReadings[targetId]) {
        return row
      }
      changed = true
      const feederReadings = { ...row.feederReadings }
      delete feederReadings[targetId]
      return { ...row, feederReadings }
    })
    next.rows = rows
  }

  if (Array.isArray(next.interruptions)) {
    const interruptions = next.interruptions.filter((item) => {
      const ids = item?.affectedFeederIds || [item?.feeder_id, item?.feederId]
      const matches = Array.isArray(ids)
        ? ids.map(toId).includes(targetId)
        : toId(item?.feeder_id || item?.feederId) === targetId
      if (matches) {
        changed = true
      }
      return !matches
    })
    next.interruptions = interruptions
  }

  const hasFeederReadings = Array.isArray(next.rows)
    ? next.rows.some((row) => Object.keys(row?.feederReadings || {}).length > 0)
    : false

  return {
    payload: next,
    changed,
    empty: !hasFeederReadings && !(next.interruptions || []).length,
  }
}

async function queueScopedDelete(scope, id) {
  const updatedAt = getNowIso()
  await idbDeleteRecord(scope, id)
  await idbQueueDelete(
    scope,
    id,
    updatedAt,
    getDeviceId(),
    firebaseAuth?.currentUser?.uid || '',
  )
}

async function deleteIdbRecordByScope(scope, id) {
  if (!toId(id)) {
    return
  }
  await queueScopedDelete(scope, id)
}

function collectFeederIdsForDelete(feederId, masters) {
  const targetId = toId(feederId)
  const feeders = masters?.feeders || []
  const childIds = feeders
    .filter((item) => toId(item?.parentFeederId || item?.parent_feeder_id) === targetId)
    .map((item) => toId(item?.id))
    .filter(Boolean)
  return Array.from(new Set([targetId, ...childIds].filter(Boolean)))
}

export async function pruneOutboxForDeletedScope({
  substationId = '',
  feederIds = [],
  recordIds = [],
  scopes = BACKUP_IDB_SCOPES,
} = {}) {
  const normalizedSubstationId = toId(substationId)
  const normalizedFeederIds = new Set((feederIds || []).map(toId).filter(Boolean))
  const normalizedRecordIds = new Set((recordIds || []).map(toId).filter(Boolean))
  const allowedScopes = new Set(scopes || BACKUP_IDB_SCOPES)

  const outboxRows = await idbListOutbox(5000)
  for (const row of outboxRows) {
    const scope = String(row.entity_type || row.scope || '').trim()
    if (!allowedScopes.has(scope)) {
      continue
    }
    if (row.operation_type === 'delete') {
      continue
    }

    const rowId = toId(row.id)
    const payload = row.payload || {}
    let shouldDrop = false

    if (normalizedRecordIds.has(rowId)) {
      shouldDrop = true
    }

    if (!shouldDrop && normalizedSubstationId) {
      const substationCandidates = [
        payload.substationId,
        payload.substation_id,
        payload.substation,
      ].map(toId)
      if (substationCandidates.includes(normalizedSubstationId)) {
        shouldDrop = true
      }
      if (scope === 'substations' && rowId === normalizedSubstationId) {
        shouldDrop = true
      }
    }

    if (!shouldDrop && normalizedFeederIds.size) {
      for (const feederId of normalizedFeederIds) {
        if (recordMatchesFeeder({ payload, feederId }, feederId)) {
          shouldDrop = true
          break
        }
      }
      if (scope.startsWith('masters:feeders') && normalizedFeederIds.has(rowId)) {
        shouldDrop = true
      }
    }

    if (shouldDrop && row.queue_id) {
      await idbDeleteOutboxItem(row.queue_id)
    }
  }
}

export async function cascadeDeleteFeederData(feederId, options = {}) {
  const masters = readMasters()
  const feederIds = options.includeChildren === false
    ? [toId(feederId)].filter(Boolean)
    : collectFeederIdsForDelete(feederId, masters)

  if (!feederIds.length) {
    return { deletedFeederIds: [], deletedRecordIds: [] }
  }

  const deletedRecordIds = new Set()
  const updatedRecords = []

  const dlrRecords = readDlrRecords()
  const nextDlr = []

  for (const record of dlrRecords) {
    const matches = feederIds.some((id) => recordMatchesFeeder(record, id))
    if (!matches) {
      nextDlr.push(record)
      continue
    }

    if (record.moduleName === 'daily_log') {
      let payload = record.payload || {}
      let empty = false
      for (const id of feederIds) {
        const stripped = stripFeederFromDailyLogPayload(payload, id)
        payload = stripped.payload
        empty = stripped.empty
      }
      if (empty) {
        deletedRecordIds.add(record.id)
        continue
      }
      const updated = {
        ...record,
        payload,
        updatedAt: getNowIso(),
      }
      updatedRecords.push(updated)
      nextDlr.push(updated)
      continue
    }

    deletedRecordIds.add(record.id)
  }

  writeDlrRecords(nextDlr)

  const assetMaster = readScope(ASSET_MASTER_SCOPE, [])
  const nextAssetMaster = assetMaster.filter((item) => {
    if (feederIds.includes(toId(item?.feederId))) {
      deletedRecordIds.add(toId(item.id))
      return false
    }
    return true
  })
  writeScope(ASSET_MASTER_SCOPE, nextAssetMaster)

  const assetHistory = readScope(ASSET_HISTORY_SCOPE, [])
  const nextAssetHistory = assetHistory.filter((item) => {
    if (feederIds.includes(toId(item?.feederId))) {
      deletedRecordIds.add(toId(item.id))
      return false
    }
    return true
  })
  writeScope(ASSET_HISTORY_SCOPE, nextAssetHistory)

  const nextMasters = {
    ...masters,
    feeders: (masters.feeders || []).filter((item) => !feederIds.includes(toId(item?.id))),
    transformers: (masters.transformers || []).filter(
      (item) => !feederIds.includes(toId(item?.feederId || item?.feeder_id)),
    ),
  }
  writeMasters(nextMasters)

  for (const id of feederIds) {
    await deleteIdbRecordByScope(`masters:feeders`, id)
  }

  const configRows = await idbListRecords('workspace-masters')
  const configRow = configRows.find((row) => row.id === 'default-masters' && !row.deleted)
  if (configRow?.payload) {
    const { idbPutRecord, idbQueueUpsert } = await import('./indexedDb')
    const payload = {
      ...configRow.payload,
      feeders: (configRow.payload.feeders || []).filter((item) => !feederIds.includes(toId(item?.id))),
      transformers: (configRow.payload.transformers || []).filter(
        (item) => !feederIds.includes(toId(item?.feederId || item?.feeder_id)),
      ),
    }
    const row = {
      id: 'default-masters',
      payload,
      operation_type: 'update',
      updated_at: getNowIso(),
      client_updated_at: getNowIso(),
      device_id: getDeviceId(),
      updated_by: firebaseAuth?.currentUser?.uid || '',
    }
    await idbPutRecord('workspace-masters', row)
    await idbQueueUpsert('workspace-masters', row)
  }

  for (const recordId of deletedRecordIds) {
    await deleteIdbRecordByScope(DLR_SCOPE, recordId)
  }

  for (const record of updatedRecords) {
    const { idbPutRecord, idbQueueUpsert } = await import('./indexedDb')
    const row = {
      id: record.id,
      payload: record,
      operation_type: 'update',
      updated_at: record.updatedAt || getNowIso(),
      client_updated_at: record.updatedAt || getNowIso(),
      device_id: getDeviceId(),
      updated_by: firebaseAuth?.currentUser?.uid || '',
    }
    await idbPutRecord(DLR_SCOPE, row)
    await idbQueueUpsert(DLR_SCOPE, row)
  }

  await pruneOutboxForDeletedScope({
    feederIds,
    recordIds: [...deletedRecordIds],
  })

  const cache = readReferenceCache()
  writeReferenceCache({ ...cache, updatedAt: getNowIso() })

  if (options.scheduleSync !== false) {
    scheduleSync(200)
  }

  return {
    deletedFeederIds: feederIds,
    deletedRecordIds: [...deletedRecordIds],
    updatedRecordIds: updatedRecords.map((item) => item.id),
  }
}

export async function invalidateUsersForDeletedSubstation(substationId) {
  const targetId = toId(substationId)
  if (!targetId || !supabase) {
    return { clearedProfiles: 0, clearedMappings: 0 }
  }

  let clearedProfiles = 0
  const { data: affectedProfiles, error } = await supabase
    .from('profiles')
    .select('id, substation_id, role')
    .eq('substation_id', targetId)

  if (!error && Array.isArray(affectedProfiles)) {
    for (const row of affectedProfiles) {
      if (isGlobalAdminProfile(row)) {
        continue
      }
      const { error: updateError } = await supabase
        .from('profiles')
        .update({ substation_id: null })
        .eq('id', row.id)
      if (!updateError) {
        clearedProfiles += 1
      }
    }
  }

  const mappings = readMappings()
  const nextMappings = mappings.filter((item) => {
    const mappingSubstationId = toId(item?.substationId || item?.substation_id)
    return mappingSubstationId !== targetId
  })
  const clearedMappings = mappings.length - nextMappings.length
  writeMappings(nextMappings)

  const idbMappings = await idbListRecords('user-substation-mappings')
  for (const row of idbMappings) {
    if (row.deleted) {
      continue
    }
    const mappingSubstationId = toId(
      row.payload?.substationId || row.payload?.substation_id,
    )
    if (mappingSubstationId === targetId) {
      await deleteIdbRecordByScope('user-substation-mappings', row.id)
    }
  }

  return { clearedProfiles, clearedMappings }
}

export async function cascadeDeleteSubstationData(substationId, options = {}) {
  const targetId = toId(substationId)
  if (!targetId) {
    throw new Error('Substation id required aahe.')
  }

  const masters = readMasters()
  const feederIds = (masters.feeders || [])
    .filter((item) => toId(item?.substationId || item?.substation_id) === targetId)
    .map((item) => toId(item?.id))
    .filter(Boolean)

  for (const feederId of feederIds) {
    await cascadeDeleteFeederData(feederId, { scheduleSync: false, includeChildren: true })
  }

  const deletedRecordIds = new Set()

  const scopesToClear = [
    { scope: DLR_SCOPE, storage: readDlrRecords, write: writeDlrRecords },
    {
      scope: ATTENDANCE_SCOPE,
      storage: () => readScope(ATTENDANCE_SCOPE, []),
      write: (value) => writeScope(ATTENDANCE_SCOPE, value),
    },
    {
      scope: NOTICE_SCOPE,
      storage: () => readScope(NOTICE_SCOPE, []),
      write: (value) => writeScope(NOTICE_SCOPE, value),
    },
    {
      scope: REPORT_SNAPSHOT_SCOPE,
      storage: () => readScope(REPORT_SNAPSHOT_SCOPE, []),
      write: (value) => writeScope(REPORT_SNAPSHOT_SCOPE, value),
    },
    {
      scope: FEEDBACK_SCOPE,
      storage: () => readScope(FEEDBACK_SCOPE, []),
      write: (value) => writeScope(FEEDBACK_SCOPE, value),
    },
    {
      scope: AUDIT_SCOPE,
      storage: () => readScope(AUDIT_SCOPE, []),
      write: (value) => writeScope(AUDIT_SCOPE, value),
    },
  ]

  for (const { scope, storage, write } of scopesToClear) {
    const rows = storage()
    const nextRows = rows.filter((record) => {
      if (recordMatchesSubstation(record, targetId)) {
        deletedRecordIds.add(toId(record.id))
        return false
      }
      return true
    })
    write(nextRows)

    const idbRows = await idbListRecords(scope)
    for (const row of idbRows) {
      if (row.deleted) {
        continue
      }
      if (recordMatchesSubstation({ payload: row.payload, id: row.id }, targetId)) {
        deletedRecordIds.add(row.id)
        await deleteIdbRecordByScope(scope, row.id)
      }
    }
  }

  writeScope(
    ASSET_MASTER_SCOPE,
    readScope(ASSET_MASTER_SCOPE, []).filter((item) => {
      if (toId(item?.substationId) === targetId) {
        deletedRecordIds.add(toId(item.id))
        return false
      }
      return true
    }),
  )

  writeScope(
    ASSET_HISTORY_SCOPE,
    readScope(ASSET_HISTORY_SCOPE, []).filter((item) => {
      if (toId(item?.substationId) === targetId) {
        deletedRecordIds.add(toId(item.id))
        return false
      }
      return true
    }),
  )

  const employeesScope = 'employees'
  const employeeRows = await idbListRecords(employeesScope).catch(() => [])
  for (const row of employeeRows) {
    if (row.deleted) {
      continue
    }
    if (recordMatchesSubstation({ payload: row.payload }, targetId)) {
      deletedRecordIds.add(row.id)
      await deleteIdbRecordByScope(employeesScope, row.id)
    }
  }

  const nextMasters = {
    divisions: (masters.divisions || []).filter(
      (item) => toId(item?.substationId || item?.substation_id) !== targetId,
    ),
    feeders: (masters.feeders || []).filter(
      (item) => toId(item?.substationId || item?.substation_id) !== targetId,
    ),
    batterySets: (masters.batterySets || []).filter(
      (item) => toId(item?.substationId || item?.substation_id) !== targetId,
    ),
    transformers: (masters.transformers || []).filter(
      (item) => toId(item?.substationId || item?.substation_id) !== targetId,
    ),
  }
  writeMasters(nextMasters)

  for (const type of ['divisions', 'feeders', 'batterySets', 'transformers']) {
    const rows = await idbListRecords(`masters:${type}`)
    for (const row of rows) {
      if (row.deleted) {
        continue
      }
      if (recordMatchesSubstation({ payload: row.payload }, targetId)) {
        deletedRecordIds.add(row.id)
        await deleteIdbRecordByScope(`masters:${type}`, row.id)
      }
    }
  }

  await deleteIdbRecordByScope('substations', targetId)

  const cache = readReferenceCache()
  writeReferenceCache({
    ...cache,
    substations: (cache.substations || []).filter((item) => toId(item?.id) !== targetId),
    employees: (cache.employees || []).filter(
      (item) => toId(item?.substation_id || item?.substationId) !== targetId,
    ),
    updatedAt: getNowIso(),
  })

  await invalidateUsersForDeletedSubstation(targetId)

  await pruneOutboxForDeletedScope({
    substationId: targetId,
    feederIds,
    recordIds: [...deletedRecordIds],
  })

  if (options.scheduleSync !== false) {
    scheduleSync(200)
  }

  return {
    substationId: targetId,
    deletedFeederIds: feederIds,
    deletedRecordIds: [...deletedRecordIds],
  }
}

export async function loadSubstationsForAccessCheck() {
  const { isLocalSqlMode } = await import('./runtimeConfig')
  if (isLocalSqlMode) {
    const { localListSubstations, localListUserSubstationMappings } = await import('./localApi')
    return {
      substations: await localListSubstations({ actor: null }),
      mappings: await localListUserSubstationMappings(),
    }
  }

  if (supabase) {
    const { data, error } = await querySubstationsWithIsActiveFallback(
      (includeIsActive) => {
        const columns = includeIsActive ? 'id, name, code, is_active' : 'id, name, code'
        return supabase.from('substations').select(columns)
      },
      { context: 'workspace:load-substations-access-check' },
    )
    if (!error && Array.isArray(data)) {
      return { substations: data, mappings: readMappings() }
    }
  }

  const cache = readReferenceCache()
  return {
    substations: cache.substations || [],
    mappings: readMappings(),
  }
}

export function enrichDlrRecordDisplayNames(record, { substations = [], feeders = [] } = {}) {
  if (!record) {
    return record
  }
  const substationId = toId(record.substationId || record.payload?.substationId)
  const feederId = toId(record.payload?.feederId || record.payload?.feeder_id)
  const substationName = resolveSubstationDisplayName(substations, substationId, record.substationName || '')
  const feederName = resolveFeederDisplayName(feeders, feederId, record.payload?.feederName || '')

  return {
    ...record,
    substationName: substationName || record.substationName,
    payload: {
      ...(record.payload || {}),
      substationName: substationName || record.payload?.substationName || '',
      feederName: feederName || record.payload?.feederName || '',
    },
  }
}
