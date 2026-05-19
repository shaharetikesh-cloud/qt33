import { firebaseAuth } from './firebase'
import { idbListOutbox, idbListRecords, idbPutOutboxItem, idbPutRecord } from './indexedDb'
import { isOfflineLocalSingleUserProfile } from './runtimeConfig'
import { getNowIso } from './storageAdapter'
import { isUuidLike } from './substationIds'

const BAMNI_NAME_PATTERN = /\b(bamni|bamani|bamnee|bamny|bamani)\b/i

const SCOPES = [
  'attendance-sheets',
  'dlr-records',
  'feedback',
  'notices',
  'report-snapshots',
  'employees',
  'user-substation-mappings',
  'workspace-masters',
  'workspace-settings',
  'masters:motion',
  'masters:divisions',
  'masters:feeders',
  'masters:batterySets',
  'masters:transformers',
  'substations',
  'audit-events',
  'asset-master',
  'asset-history',
]

export function isBamniSubstationLabel(value = '') {
  return BAMNI_NAME_PATTERN.test(String(value || '').trim())
}

export function shouldRemapSubstationValue(value, profileSubstationId) {
  const raw = String(value ?? '').trim()
  if (!raw) {
    return true
  }
  if (isUuidLike(profileSubstationId) && raw === profileSubstationId) {
    return false
  }
  if (/^\d+$/.test(raw)) {
    return true
  }
  if (isBamniSubstationLabel(raw)) {
    return true
  }
  if (!isUuidLike(raw) && isUuidLike(profileSubstationId)) {
    return true
  }
  return false
}

export function buildImportOwnershipContext(profile, options = {}) {
  const authUserId = String(
    firebaseAuth?.currentUser?.uid ||
      profile?.auth_user_id ||
      profile?.firebase_uid ||
      options.authUserId ||
      '',
  ).trim()
  const profileId = String(profile?.id || options.profileId || '').trim()
  const substationId = String(profile?.substation_id || profile?.substationId || '').trim()
  const substationName = String(
    options.substationName || profile?.substation_name || profile?.substationName || '',
  ).trim()
  const role = String(profile?.role || '').trim().toLowerCase()

  return {
    authUserId,
    profileId,
    substationId,
    substationName,
    role,
    isGlobalAdmin: ['owner', 'main_admin', 'super_admin'].includes(role),
  }
}

export function normalizePayloadForOwnership(payload = {}, context = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return payload
  }

  const next = { ...payload }
  const { authUserId, profileId, substationId, substationName } = context

  if (substationId) {
    const substationFields = [
      'substation_id',
      'substationId',
      'substation',
      'substation_name',
      'substationName',
      'substation_code',
      'substationCode',
    ]
    for (const field of substationFields) {
      if (field in next && shouldRemapSubstationValue(next[field], substationId)) {
        if (field === 'substation_name' || field === 'substationName') {
          next[field] = substationName || next[field]
        } else if (field === 'substation_code' || field === 'substationCode') {
          next[field] = substationName || substationId
        } else {
          next[field] = substationId
        }
      }
    }
    if (shouldRemapSubstationValue(next.substation, substationId)) {
      next.substation = substationName || substationId
    }
    next.substation_id = substationId
    next.substationId = substationId
    if (substationName) {
      next.substation_name = substationName
      next.substationName = substationName
    }
  }

  if (authUserId) {
    next.owner_user_id = authUserId
    next.ownerUserId = authUserId
    next.updated_by = authUserId
    next.updatedBy = authUserId
    next.created_by = authUserId
    next.createdBy = authUserId
    next.auth_user_id = authUserId
  }
  if (profileId) {
    next.profile_id = profileId
    next.profileId = profileId
  }

  next.deleted_at = null
  next.deletedAt = null
  return next
}

export function normalizeRecordForCloudSync(record, profile, options = {}) {
  if (!record || !profile || isOfflineLocalSingleUserProfile) {
    return record
  }

  const context = buildImportOwnershipContext(profile, options)
  const now = getNowIso()
  const basePayload =
    record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
      ? { ...record.payload }
      : { ...record }

  const normalizedPayload = normalizePayloadForOwnership(basePayload, context)
  const normalized = {
    ...record,
    payload: normalizedPayload,
    sync_status: 'pending',
    deleted_at: null,
    deletedAt: null,
    client_updated_at: now,
    clientUpdatedAt: now,
    updated_at: now,
    updatedAt: now,
  }

  if (context.substationId) {
    normalized.substation_id = context.substationId
    normalized.substationId = context.substationId
  }
  if (context.authUserId) {
    normalized.owner_user_id = context.authUserId
    normalized.ownerUserId = context.authUserId
    normalized.updated_by = context.authUserId
    normalized.updatedBy = context.authUserId
    normalized.created_by = context.authUserId
    normalized.createdBy = context.authUserId
    normalized.auth_user_id = context.authUserId
  }
  if (context.profileId) {
    normalized.profile_id = context.profileId
    normalized.profileId = context.profileId
  }

  return normalized
}

export function normalizeOutboxOperation(operation, profile, context = null) {
  const ctx = context || buildImportOwnershipContext(profile)
  const payload = normalizePayloadForOwnership(operation.payload || {}, ctx)
  const authUserId = ctx.authUserId
  const changed =
    JSON.stringify(payload) !== JSON.stringify(operation.payload || {}) ||
    String(operation.updated_by || '') !== authUserId

  return {
    changed,
    item: {
      ...operation,
      payload,
      updated_by: authUserId,
      sync_status: 'pending',
      retry_count: 0,
      last_error: '',
      next_retry_at: Date.now(),
    },
  }
}

export async function resolveSubstationNameForProfile(profile) {
  const substationId = String(profile?.substation_id || '').trim()
  if (!substationId) {
    return ''
  }
  try {
    const rows = await idbListRecords('substations')
    const match = rows.find(
      (row) =>
        row.id === substationId ||
        String(row.payload?.id || '') === substationId,
    )
    return (
      String(match?.payload?.name || match?.payload?.substationName || '').trim() ||
      (isBamniSubstationLabel(match?.payload?.substation) ? 'Bamni' : '')
    )
  } catch {
    return isBamniSubstationLabel(substationId) ? 'Bamni' : ''
  }
}

export async function repairPendingImportOwnership(profile, options = {}) {
  if (!profile || isOfflineLocalSingleUserProfile) {
    return { repaired: 0, outbox: 0, records: 0 }
  }

  const substationName =
    options.substationName || (await resolveSubstationNameForProfile(profile))
  const context = buildImportOwnershipContext(profile, { substationName })
  let outboxRepaired = 0
  let recordsRepaired = 0

  const outboxRows = await idbListOutbox(5000)
  const repairStatuses = new Set(['pending', 'auth_error', 'failed'])
  for (const row of outboxRows) {
    if (!repairStatuses.has(row.sync_status)) {
      continue
    }
    const { changed, item } = normalizeOutboxOperation(row, profile, context)
    if (!changed) {
      continue
    }
    await idbPutOutboxItem(item)
    outboxRepaired += 1
  }

  for (const scope of SCOPES) {
    const rows = await idbListRecords(scope)
    for (const row of rows) {
      if (row.deleted) {
        continue
      }
      if (row.sync_status === 'synced' && row.server_received_at) {
        continue
      }
      const normalizedPayload = normalizePayloadForOwnership(row.payload || {}, context)
      const needsUpdate =
        JSON.stringify(normalizedPayload) !== JSON.stringify(row.payload || {}) ||
        String(row.updated_by || '') !== context.authUserId
      if (!needsUpdate) {
        continue
      }
      await idbPutRecord(scope, {
        ...row,
        payload: normalizedPayload,
        updated_by: context.authUserId,
        sync_status: 'pending',
        client_updated_at: getNowIso(),
      })
      recordsRepaired += 1
    }
  }

  return {
    repaired: outboxRepaired + recordsRepaired,
    outbox: outboxRepaired,
    records: recordsRepaired,
  }
}

export function extractRowOwnershipForDiagnostics(operation, row, context) {
  const payload = row?.payload || operation?.payload || {}
  return {
    recordId: operation?.id || row?.id || '',
    recordType: operation?.entity_type || operation?.scope || row?.scope || '',
    topLevelSubstationId: row?.substation_id || '',
    payloadSubstationId: payload.substation_id || payload.substationId || '',
    payloadSubstationName: payload.substation_name || payload.substationName || payload.substation || '',
    ownerUserId: row?.owner_user_id || payload.owner_user_id || payload.ownerUserId || '',
    updatedBy: row?.updated_by || operation?.updated_by || payload.updated_by || '',
    currentAuthUid: context.authUserId || '',
    profileSubstationId: context.substationId || '',
    substationMatchesProfile:
      String(row?.substation_id || payload.substation_id || payload.substationId || '').trim() ===
      String(context.substationId || '').trim(),
  }
}
