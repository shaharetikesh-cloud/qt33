import { idbDeleteRecord, idbListRecords, idbPutRecord, idbQueueUpsert } from './indexedDb'
import { getDeviceId } from './clientIdentity'
import { APP_VERSION_NAME } from './appVersion'
import { appName } from './runtimeConfig'
import { getNowIso } from './storageAdapter'
import { firebaseAuth } from './firebase'

export const BACKUP_VERSION = '3'
export const BACKUP_SCHEMA_VERSION = 'erp-records-v1'

/** IndexedDB scopes synced with the cloud (see syncEngine.js). */
export const BACKUP_IDB_SCOPES = [
  'substations',
  'employees',
  'workspace-masters',
  'workspace-settings',
  'masters:divisions',
  'masters:feeders',
  'masters:batterySets',
  'masters:transformers',
  'user-substation-mappings',
  'attendance-sheets',
  'dlr-records',
  'report-snapshots',
  'notices',
  'feedback',
  'audit-events',
  'asset-master',
  'asset-history',
]

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|token|secret|api[_-]?key|private[_-]?key|session|authorization|refresh[_-]?token|access[_-]?token|passwordhash|password_hash|supabase|firebase)/i

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function sanitizeForExport(value) {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForExport(item))
  }
  if (!isPlainObject(value)) {
    return value
  }
  const next = {}
  for (const [key, child] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      continue
    }
    next[key] = sanitizeForExport(child)
  }
  return next
}

function countArray(value) {
  return Array.isArray(value) ? value.length : 0
}

function countMasterType(masters, type) {
  if (!masters || typeof masters !== 'object') {
    return 0
  }
  return countArray(masters[type])
}

function unwrapIdbRows(rows = []) {
  return rows
    .filter((row) => !row?.deleted)
    .map((row) => sanitizeForExport({
      ...(row.payload || {}),
      id: row.id,
      updatedAt: row.updated_at || row.payload?.updatedAt || '',
      updated_at: row.updated_at || row.payload?.updated_at || '',
    }))
}

function mergeMastersFromScopes(scopeRows = {}) {
  const legacy = scopeRows['workspace-masters']?.[0]?.payload || {}
  const typed = {
    divisions: unwrapIdbRows(scopeRows['masters:divisions'] || []),
    feeders: unwrapIdbRows(scopeRows['masters:feeders'] || []),
    batterySets: unwrapIdbRows(scopeRows['masters:batterySets'] || []),
    transformers: unwrapIdbRows(scopeRows['masters:transformers'] || []),
  }

  return sanitizeForExport({
    divisions: [],
    feeders: [],
    batterySets: [],
    transformers: [],
    ...legacy,
    ...typed,
  })
}

export function buildCanonicalBackupData({
  masters = {},
  substations = [],
  employees = [],
  settings = {},
  userSubstationMappings = [],
  attendanceDocuments = [],
  dlrRecords = [],
  reportSnapshots = [],
  notices = [],
  feedbackEntries = [],
  auditEvents = [],
  assetMaster = [],
  assetHistory = [],
  referenceCache = null,
} = {}) {
  const safeSubstations = sanitizeForExport(substations)
  const safeEmployees = sanitizeForExport(employees)
  return {
    masters: sanitizeForExport({
      divisions: [],
      feeders: [],
      batterySets: [],
      transformers: [],
      ...masters,
    }),
    substations: safeSubstations,
    employees: safeEmployees,
    settings: sanitizeForExport(settings),
    userSubstationMappings: sanitizeForExport(userSubstationMappings),
    attendanceDocuments: sanitizeForExport(attendanceDocuments),
    dlrRecords: sanitizeForExport(dlrRecords),
    reportSnapshots: sanitizeForExport(reportSnapshots),
    notices: sanitizeForExport(notices),
    feedbackEntries: sanitizeForExport(feedbackEntries),
    auditEvents: sanitizeForExport(auditEvents),
    assetMaster: sanitizeForExport(assetMaster),
    assetHistory: sanitizeForExport(assetHistory),
    referenceCache: sanitizeForExport(
      referenceCache || {
        substations: safeSubstations,
        employees: safeEmployees,
        updatedAt: getNowIso(),
      },
    ),
  }
}

export function buildCanonicalBackupDataFromIdbScopeRows(scopeRows = {}) {
  const settingsRow = scopeRows['workspace-settings']?.[0]
  return buildCanonicalBackupData({
    masters: mergeMastersFromScopes(scopeRows),
    substations: unwrapIdbRows(scopeRows.substations),
    employees: unwrapIdbRows(scopeRows.employees),
    settings: settingsRow?.payload || {},
    userSubstationMappings: unwrapIdbRows(scopeRows['user-substation-mappings']),
    attendanceDocuments: unwrapIdbRows(scopeRows['attendance-sheets']),
    dlrRecords: unwrapIdbRows(scopeRows['dlr-records']),
    reportSnapshots: unwrapIdbRows(scopeRows['report-snapshots']),
    notices: unwrapIdbRows(scopeRows.notices),
    feedbackEntries: unwrapIdbRows(scopeRows.feedback),
    auditEvents: unwrapIdbRows(scopeRows['audit-events']),
    assetMaster: unwrapIdbRows(scopeRows['asset-master']),
    assetHistory: unwrapIdbRows(scopeRows['asset-history']),
  })
}

export function extractBackupPayload(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') {
    return null
  }
  if (snapshot.data && typeof snapshot.data === 'object') {
    return snapshot.data
  }
  if (snapshot.snapshotPayload && typeof snapshot.snapshotPayload === 'object') {
    return normalizeLegacyPayload(snapshot.snapshotPayload)
  }
  return normalizeLegacyPayload(snapshot)
}

function normalizeLegacyPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return buildCanonicalBackupData()
  }

  const scopeKeys = Object.keys(payload)
  const looksLikeIdbScopes = scopeKeys.some((key) => BACKUP_IDB_SCOPES.includes(key))
  if (looksLikeIdbScopes) {
    return buildCanonicalBackupDataFromIdbScopeRows(payload)
  }

  const masters = payload.masters && typeof payload.masters === 'object'
    ? payload.masters
    : {
        divisions: payload.divisions || [],
        feeders: payload.feeders || [],
        batterySets: payload.batterySets || [],
        transformers: payload.transformers || [],
      }

  return buildCanonicalBackupData({
    masters,
    substations: payload.substations || payload.referenceCache?.substations || [],
    employees: payload.employees || payload.referenceCache?.employees || [],
    settings: payload.settings || {},
    userSubstationMappings: payload.userSubstationMappings || [],
    attendanceDocuments: payload.attendanceDocuments || [],
    dlrRecords: payload.dlrRecords || [],
    reportSnapshots: payload.reportSnapshots || [],
    notices: payload.notices || [],
    feedbackEntries: payload.feedbackEntries || [],
    auditEvents: payload.auditEvents || [],
    assetMaster: payload.assetMaster || payload['asset-master'] || [],
    assetHistory: payload.assetHistory || payload['asset-history'] || [],
    referenceCache: payload.referenceCache || null,
  })
}

export function summarizeBackupCounts(data) {
  const masters = data?.masters || {}
  const dlrRecords = data?.dlrRecords || []
  let interruptionEntries = 0
  let meterChangeEvents = 0
  let kwhReadingRows = 0
  let loadReadingRows = 0

  for (const record of dlrRecords) {
    const payload = record?.payload || record
    interruptionEntries += countArray(payload?.interruptions)
    meterChangeEvents += countArray(payload?.meterChangeEvents)
    const readings = payload?.readings || payload?.feederReadings || {}
    if (readings && typeof readings === 'object') {
      for (const feederReadings of Object.values(readings)) {
        if (!feederReadings || typeof feederReadings !== 'object') {
          continue
        }
        if (feederReadings.kwh !== undefined || feederReadings.openingKwh !== undefined) {
          kwhReadingRows += 1
        }
        if (feederReadings.amp !== undefined || feederReadings.load !== undefined) {
          loadReadingRows += 1
        }
      }
    }
  }

  return {
    divisions: countMasterType(masters, 'divisions'),
    circles: countArray(data?.substations?.filter?.((item) => item?.circle) || []),
    subdivisions: countArray(
      data?.substations?.filter?.((item) => item?.subDivision || item?.subdivision) || [],
    ),
    substations: countArray(data?.substations),
    feeders: countMasterType(masters, 'feeders'),
    employees: countArray(data?.employees),
    dailyLogs: countArray(dlrRecords),
    interruptions: interruptionEntries,
    meterChanges: meterChangeEvents,
    kwhReadings: kwhReadingRows,
    loadReadings: loadReadingRows,
    attendanceDocuments: countArray(data?.attendanceDocuments),
    reportSnapshots: countArray(data?.reportSnapshots),
    notices: countArray(data?.notices),
    feedbackEntries: countArray(data?.feedbackEntries),
    auditEvents: countArray(data?.auditEvents),
    assetMaster: countArray(data?.assetMaster),
    assetHistory: countArray(data?.assetHistory),
    userSubstationMappings: countArray(data?.userSubstationMappings),
  }
}

export function validateBackupSnapshot(snapshot) {
  const errors = []
  if (!snapshot || typeof snapshot !== 'object') {
    return { ok: false, errors: ['Backup file valid nahi.'], data: null, counts: null }
  }

  try {
    JSON.parse(JSON.stringify(snapshot))
  } catch {
    errors.push('Backup JSON corrupt aahe.')
  }

  const version = String(snapshot.backupVersion || snapshot.version || '').trim()
  if (!version && !snapshot.exportedAt && !snapshot.created_at) {
    errors.push('backupVersion kinva exportedAt missing aahe.')
  }

  const data = extractBackupPayload(snapshot)
  if (!data || typeof data !== 'object') {
    errors.push('data object missing aahe.')
    return { ok: false, errors, data: null, counts: null }
  }

  if (!data.masters || typeof data.masters !== 'object') {
    errors.push('masters object required aahe.')
  }
  if (!Array.isArray(data.substations)) {
    errors.push('substations array required aahe.')
  }
  if (!Array.isArray(data.dlrRecords)) {
    errors.push('dlrRecords array required aahe.')
  }

  const counts = summarizeBackupCounts(data)
  const hasAnyData = Object.values(counts).some((value) => Number(value) > 0)
  if (!hasAnyData) {
    errors.push('Backup madhe restore karayla data nahi.')
  }

  return {
    ok: errors.length === 0,
    errors,
    data,
    counts,
    backupVersion: version || 'legacy',
    exportedAt: snapshot.exportedAt || snapshot.created_at || '',
    appVersion: snapshot.appVersion || snapshot.app_version || 'unknown',
  }
}

export function wrapBackupSnapshot(data, meta = {}) {
  const exportedAt = meta.exportedAt || getNowIso()
  const canonical = buildCanonicalBackupData(data)
  const counts = summarizeBackupCounts(canonical)
  return {
    backupVersion: BACKUP_VERSION,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    created_at: exportedAt,
    appName: meta.appName || appName,
    appVersion: meta.appVersion || APP_VERSION_NAME,
    deviceInfo: meta.deviceInfo || null,
    data: canonical,
    counts,
    snapshotPayload: canonical,
  }
}

function recordKey(record) {
  return String(record?.id || '').trim()
}

function mergeRecordsById(existing = [], incoming = []) {
  const map = new Map()
  for (const item of existing) {
    const key = recordKey(item)
    if (key) {
      map.set(key, item)
    }
  }
  for (const item of incoming) {
    const key = recordKey(item)
    if (!key) {
      continue
    }
    const previous = map.get(key)
    map.set(key, previous ? { ...previous, ...item } : item)
  }
  return Array.from(map.values())
}

function mergeMasterCollections(existing = {}, incoming = {}) {
  const next = { ...existing }
  for (const type of ['divisions', 'feeders', 'batterySets', 'transformers']) {
    next[type] = mergeRecordsById(existing[type] || [], incoming[type] || [])
  }
  return next
}

export function mergeBackupData(current = {}, incoming = {}) {
  const currentData = buildCanonicalBackupData(current)
  const incomingData = buildCanonicalBackupData(incoming)
  return buildCanonicalBackupData({
    masters: mergeMasterCollections(currentData.masters, incomingData.masters),
    substations: mergeRecordsById(currentData.substations, incomingData.substations),
    employees: mergeRecordsById(currentData.employees, incomingData.employees),
    settings: { ...currentData.settings, ...incomingData.settings },
    userSubstationMappings: mergeRecordsById(
      currentData.userSubstationMappings,
      incomingData.userSubstationMappings,
    ),
    attendanceDocuments: mergeRecordsById(
      currentData.attendanceDocuments,
      incomingData.attendanceDocuments,
    ),
    dlrRecords: mergeRecordsById(currentData.dlrRecords, incomingData.dlrRecords),
    reportSnapshots: mergeRecordsById(currentData.reportSnapshots, incomingData.reportSnapshots),
    notices: mergeRecordsById(currentData.notices, incomingData.notices),
    feedbackEntries: mergeRecordsById(currentData.feedbackEntries, incomingData.feedbackEntries),
    auditEvents: mergeRecordsById(currentData.auditEvents, incomingData.auditEvents),
    assetMaster: mergeRecordsById(currentData.assetMaster, incomingData.assetMaster),
    assetHistory: mergeRecordsById(currentData.assetHistory, incomingData.assetHistory),
    referenceCache: {
      substations: mergeRecordsById(
        currentData.referenceCache?.substations || currentData.substations,
        incomingData.referenceCache?.substations || incomingData.substations,
      ),
      employees: mergeRecordsById(
        currentData.referenceCache?.employees || currentData.employees,
        incomingData.referenceCache?.employees || incomingData.employees,
      ),
      updatedAt: getNowIso(),
    },
  })
}

function normalizeImportedRecordForSync(record, profile) {
  const normalized = { ...record }
  const substationId = String(profile?.substation_id || '').trim()
  const authUserId = String(
    firebaseAuth?.currentUser?.uid ||
      profile?.auth_user_id ||
      profile?.firebase_uid ||
      '',
  ).trim()

  if (substationId) {
    normalized.substationId = substationId
    normalized.substation_id = substationId
  }

  if (authUserId) {
    normalized.ownerUserId = normalized.ownerUserId || authUserId
    normalized.owner_user_id = normalized.owner_user_id || authUserId
    normalized.updated_by = normalized.updated_by || authUserId
    normalized.updatedBy = normalized.updatedBy || authUserId
  }

  normalized.sync_status = 'pending'
  normalized.deleted_at = null
  normalized.deletedAt = null
  return normalized
}

function toIdbRecord(scope, record, profile = null) {
  const scopedRecord = profile ? normalizeImportedRecordForSync(record, profile) : record
  const updatedAt = scopedRecord.updated_at || scopedRecord.updatedAt || getNowIso()
  const authUserId = String(
    profile?.auth_user_id || profile?.firebase_uid || scopedRecord.updated_by || '',
  ).trim()
  return {
    id: recordKey(scopedRecord) || crypto.randomUUID(),
    scope,
    payload: { ...scopedRecord },
    sync_status: 'pending',
    updated_at: updatedAt,
    client_updated_at: updatedAt,
    device_id: scopedRecord.device_id || getDeviceId(),
    updated_by: authUserId || scopedRecord.updated_by || '',
    operation_type: 'update',
  }
}

const DATA_KEY_TO_IDB_SCOPE = {
  substations: 'substations',
  employees: 'employees',
  userSubstationMappings: 'user-substation-mappings',
  attendanceDocuments: 'attendance-sheets',
  dlrRecords: 'dlr-records',
  reportSnapshots: 'report-snapshots',
  notices: 'notices',
  feedbackEntries: 'feedback',
  auditEvents: 'audit-events',
  assetMaster: 'asset-master',
  assetHistory: 'asset-history',
}

const MASTER_TYPE_TO_SCOPE = {
  divisions: 'masters:divisions',
  feeders: 'masters:feeders',
  batterySets: 'masters:batterySets',
  transformers: 'masters:transformers',
}

async function listActiveScopeIds(scope) {
  const rows = await idbListRecords(scope)
  return rows.filter((row) => !row.deleted).map((row) => row.id).filter(Boolean)
}

async function replaceScopeRecords(scope, records = [], { merge = false, profile = null } = {}) {
  const incoming = Array.isArray(records) ? records : []
  if (!merge) {
    const existingIds = await listActiveScopeIds(scope)
    for (const id of existingIds) {
      await idbDeleteRecord(scope, id)
    }
  }

  for (const record of incoming) {
    const idbRow = toIdbRecord(scope, record, profile)
    await idbPutRecord(scope, idbRow)
    await idbQueueUpsert(scope, idbRow)
  }
}

async function applyMastersToIdb(masters = {}, { merge = false, profile = null } = {}) {
  if (!merge) {
    await replaceScopeRecords('workspace-masters', [{
      id: 'default-masters',
      ...masters,
    }], { profile })
  } else {
    const existingRows = await idbListRecords('workspace-masters')
    const existing = existingRows[0]?.payload || {}
    const merged = mergeMasterCollections(existing, masters)
    await replaceScopeRecords('workspace-masters', [{ id: 'default-masters', ...merged }], {
      merge: true,
      profile,
    })
  }

  for (const [type, scope] of Object.entries(MASTER_TYPE_TO_SCOPE)) {
    await replaceScopeRecords(scope, masters[type] || [], { merge, profile })
  }
}

export async function applyBackupDataToIdb(data, { mode = 'merge', profile = null } = {}) {
  const canonical = buildCanonicalBackupData(data)
  const merge = mode === 'merge'

  await applyMastersToIdb(canonical.masters, { merge, profile })
  await replaceScopeRecords(
    'workspace-settings',
    [{ id: 'default-settings', ...canonical.settings }],
    { merge, profile },
  )

  for (const [dataKey, scope] of Object.entries(DATA_KEY_TO_IDB_SCOPE)) {
    await replaceScopeRecords(scope, canonical[dataKey] || [], { merge, profile })
  }

  return canonical
}

export async function exportIdbBackupScopeRows() {
  const scopeRows = {}
  for (const scope of BACKUP_IDB_SCOPES) {
    scopeRows[scope] = await idbListRecords(scope)
  }
  return scopeRows
}

export async function collectIdbBackupData() {
  const scopeRows = await exportIdbBackupScopeRows()
  return buildCanonicalBackupDataFromIdbScopeRows(scopeRows)
}
