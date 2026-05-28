import {
  localCreateAppAuditEvent,
  localDeleteAttendanceSheet,
  localDeleteDlrRecord,
  localDeleteMasterRecord,
  localDeleteNotice,
  localDeleteSubstation,
  localGetSessionActivity,
  localListEmployees,
  localListAppAuditEvents,
  localListAttendanceSheets,
  localListDlrRecords,
  localListFeedbackEntries,
  localListNotices,
  localListReportSnapshots,
  localListSubstations,
  localGetWorkspaceConfig,
  localDeleteUserSubstationMapping,
  localListUserSubstationMappings,
  localSaveAttendanceSheet,
  localSaveDlrRecord,
  localSaveFeedbackEntry,
  localSaveMasterRecord,
  localSaveNotice,
  localSaveReportSnapshot,
  localSaveSettingsBundle,
  localSaveUserSubstationMapping,
  localUpdateFeedbackEntry,
  localUpdateSubstation,
  localCreateSubstation,
} from './localApi'
import { isLocalSqlMode } from './runtimeConfig'
import {
  canAccessSubstationForUser,
  getAllowedSubstationIdsForUser,
  getAllowedSubstationsForUser as getAllowedSubstationsForUserFromScope,
  normalizeAccessRole,
} from './substationAccess'
import {
  createLocalId,
  getNowIso,
  readScope,
  writeScope,
} from './storageAdapter'
import { APP_VERSION_NAME } from './appVersion'
import {
  applyBackupDataToIdb,
  buildCanonicalBackupData,
  collectIdbBackupData,
  mergeBackupData,
  validateBackupSnapshot,
  wrapBackupSnapshot,
} from './backupRestore'
import {
  IMPORT_PLAN_MODES,
  planBackupSnapshotImport,
  planWorkspaceImport,
} from './importPlanner'
import {
  applySafeMergeImport,
  canApplyPlannedImport,
} from './importApply'
import { bootstrapCloudWorkspaceForProfile } from './cloudBootstrap'
import { repairPendingImportOwnership, resolveSubstationNameForProfile } from './importOwnershipRepair'
import {
  logDailyLogListDebug,
  normalizeDlrRecordForList,
  resolveDlrModuleName,
  resolveDlrOperationalDate,
  resolveDlrRecordForDuplicateSafeSave,
  resolveDlrSubstationId,
} from './dlrRecordNormalize'
import {
  cascadeDeleteFeederData,
  cascadeDeleteSubstationData,
  enrichDlrRecordDisplayNames,
} from './workspaceLifecycle'
import { isProfileSyncReady, stabilizeSyncForProfile } from './syncEngine'

const MASTERS_SCOPE = 'masters'
const SETTINGS_SCOPE = 'settings'
const MAPPINGS_SCOPE = 'user-substation-mappings'
const ATTENDANCE_SCOPE = 'attendance-documents'
const DLR_SCOPE = 'dlr-records'
const AUDIT_SCOPE = 'audit-events'
const CACHE_SCOPE = 'reference-cache'
const REPORT_SNAPSHOT_SCOPE = 'report-snapshots'
const NOTICE_SCOPE = 'notice-board'
const FEEDBACK_SCOPE = 'feedback-entries'
const ASSET_MASTER_SCOPE = 'asset-master'
const ASSET_HISTORY_SCOPE = 'asset-history'

const defaultMasterCollections = {
  divisions: [],
  feeders: [],
  batterySets: [],
  transformers: [],
}

const defaultSettings = {
  companyProfile: {
    companyName: 'Maharashtra State Electricity Distribution Co. Ltd.',
    officeName: 'Unified MSEDCL Office',
    address: '',
    contactNumber: '',
    reportFooter: 'QT - Unified Substation ERP Software',
  },
  printSettings: {
    compactTables: true,
    defaultOrientation: 'portrait',
    fontScale: 1,
  },
  attendanceRules: {
    operatorShiftCycle: ['OFF', 'II', 'III', 'I', 'II', 'III', 'I'],
    operatorGeneralDutyPattern: ['OFF', 'II', 'III', 'I', 'G', 'G', 'G'],
    generalDutyCode: 'G',
    weeklyOffCode: 'WO',
    weeklyOffShiftCode: 'OFF',
    presentCode: 'P',
    defaultWeeklyOffDay: 0,
    nightAllowanceRate: 150,
    abnormalConsumptionThresholdPercent: 20,
  },
}

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value))
}

function readMasters() {
  return {
    ...cloneValue(defaultMasterCollections),
    ...(readScope(MASTERS_SCOPE, cloneValue(defaultMasterCollections)) || {}),
  }
}

function writeMasters(value) {
  writeScope(MASTERS_SCOPE, value)
}

function readSettings() {
  const storedSettings = readScope(SETTINGS_SCOPE, cloneValue(defaultSettings))

  return {
    companyProfile: {
      ...defaultSettings.companyProfile,
      ...(storedSettings?.companyProfile || {}),
    },
    printSettings: {
      ...defaultSettings.printSettings,
      ...(storedSettings?.printSettings || {}),
    },
    attendanceRules: {
      ...defaultSettings.attendanceRules,
      ...(storedSettings?.attendanceRules || {}),
    },
  }
}

function writeSettings(value) {
  writeScope(SETTINGS_SCOPE, value)
}

function readMappings() {
  return readScope(MAPPINGS_SCOPE, [])
}

function writeMappings(value) {
  writeScope(MAPPINGS_SCOPE, value)
}

function readAttendanceDocuments() {
  return readScope(ATTENDANCE_SCOPE, [])
}

function writeAttendanceDocuments(value) {
  writeScope(ATTENDANCE_SCOPE, value)
}

function readDlrRecords() {
  return readScope(DLR_SCOPE, [])
}

function writeDlrRecords(value) {
  writeScope(DLR_SCOPE, value)
}

function readAuditEvents() {
  return readScope(AUDIT_SCOPE, [])
}

function writeAuditEvents(value) {
  writeScope(AUDIT_SCOPE, value)
}

function readReferenceCache() {
  return readScope(CACHE_SCOPE, {
    substations: [],
    employees: [],
    updatedAt: '',
  })
}

function writeReferenceCache(value) {
  writeScope(CACHE_SCOPE, value)
}

function readReportSnapshots() {
  return readScope(REPORT_SNAPSHOT_SCOPE, [])
}

function writeReportSnapshots(value) {
  writeScope(REPORT_SNAPSHOT_SCOPE, value)
}

function readNotices() {
  return readScope(NOTICE_SCOPE, [])
}

function writeNotices(value) {
  writeScope(NOTICE_SCOPE, value)
}

function readFeedbackEntries() {
  return readScope(FEEDBACK_SCOPE, [])
}

function writeFeedbackEntries(value) {
  writeScope(FEEDBACK_SCOPE, value)
}

function upsertCollectionRecord(collection, incomingRecord, prefix) {
  const now = getNowIso()
  const record = {
    ...incomingRecord,
    id: incomingRecord.id || createLocalId(prefix),
    updatedAt: now,
  }

  if (!incomingRecord.id) {
    record.createdAt = now
  }

  const nextCollection = [...collection]
  const index = nextCollection.findIndex((item) => item.id === record.id)

  if (index >= 0) {
    nextCollection[index] = {
      ...nextCollection[index],
      ...record,
    }
  } else {
    nextCollection.unshift(record)
  }

  return {
    record,
    nextCollection,
  }
}

function sortRecordsByUpdatedDate(collection = []) {
  return [...collection].sort((left, right) => {
    const leftTime = new Date(left.updatedAt || left.updated_at || left.createdAt || left.created_at || 0).getTime()
    const rightTime = new Date(right.updatedAt || right.updated_at || right.createdAt || right.created_at || 0).getTime()
    return rightTime - leftTime
  })
}

function mergeCollectionRecords(collection = [], incomingCollection = []) {
  const merged = new Map(collection.map((item) => [item.id, item]))

  for (const item of incomingCollection) {
    if (!item?.id) {
      continue
    }

    merged.set(item.id, {
      ...(merged.get(item.id) || {}),
      ...item,
    })
  }

  return sortRecordsByUpdatedDate(Array.from(merged.values()))
}

export function isAdminRole(role) {
  const normalizedRole = normalizeUserRole(role)
  return normalizedRole === 'super_admin' || normalizedRole === 'substation_admin'
}

export function normalizeUserRole(role) {
  return normalizeAccessRole(role)
}

function normalizeRecordSubstationId(record = {}) {
  return String(
    record.substationId ??
      record.substation_id ??
      record.substation ??
      record.stationId ??
      '',
  ).trim()
}

function filterMasterRecordsByAccess(type, records, profile, masters) {
  if (!profile) {
    return records
  }

  const cachedSubstations = readReferenceCache().substations || []
  const mappings = readMappings()
  const allowedSubstationIds = getAllowedSubstationIdsForUser({
    profile,
    substations: cachedSubstations,
    mappings,
  })

  if (allowedSubstationIds === null) {
    return records
  }

  const filterByAllowedSubstations = (collection = []) =>
    collection.filter((item) => {
      const substationId = normalizeRecordSubstationId(item)
      return substationId ? allowedSubstationIds.includes(substationId) : false
    })

  if (type === 'divisions') {
    const actorProfileId = String(profile?.id || '').trim()
    const actorAuthUserId = String(profile?.auth_user_id || profile?.firebase_uid || '').trim()
    const allowedBatterySets = filterByAllowedSubstations(masters?.batterySets || [])
    const allowedDivisionIds = new Set(
      allowedBatterySets
        .map((item) => String(item?.divisionId || item?.division_id || '').trim())
        .filter(Boolean),
    )

    const filtered = records.filter((item) => {
      const divisionId = String(item?.id || '').trim()
      const directSubstationId = normalizeRecordSubstationId(item)
      const matchesByBattery = allowedDivisionIds.has(divisionId)
      const matchesByDirectSubstation = directSubstationId
        ? allowedSubstationIds.includes(directSubstationId)
        : false
      const creatorCandidates = [
        item?.createdBy,
        item?.created_by,
        item?.ownerUserId,
        item?.owner_user_id,
      ]
        .map((value) => String(value || '').trim())
        .filter(Boolean)
      const matchesCreator =
        (actorProfileId && creatorCandidates.includes(actorProfileId)) ||
        (actorAuthUserId && creatorCandidates.includes(actorAuthUserId))
      return matchesByBattery || matchesByDirectSubstation || matchesCreator
    })
    console.info('[access:masters-filter]', {
      type,
      role: normalizeUserRole(profile?.role),
      profileId: profile?.id || profile?.auth_user_id,
      allowedSubstationIds,
      beforeCount: records.length,
      afterCount: filtered.length,
    })
    return filtered
  }

  const filtered = filterByAllowedSubstations(records)
  console.info('[access:masters-filter]', {
    type,
    role: normalizeUserRole(profile?.role),
    profileId: profile?.id || profile?.auth_user_id,
    allowedSubstationIds,
    beforeCount: records.length,
    afterCount: filtered.length,
  })
  return filtered
}

export function listMasterRecords(type, options = {}) {
  const masters = readMasters()
  const records = masters[type] || []
  const profile = options?.profile || (options?.role ? options : null)
  return filterMasterRecordsByAccess(type, records, profile, masters)
}

export async function loadWorkspaceConfiguration(actor) {
  if (isLocalSqlMode && (actor?.auth_user_id || actor?.id)) {
    try {
      const config = await localGetWorkspaceConfig()
      writeMasters({
        ...cloneValue(defaultMasterCollections),
        ...(config.masters || {}),
      })
      writeSettings({
        ...cloneValue(defaultSettings),
        ...(config.settings || {}),
      })
      return {
        masters: readMasters(),
        settings: readSettings(),
      }
    } catch {
      return {
        masters: readMasters(),
        settings: readSettings(),
      }
    }
  }

  return {
    masters: readMasters(),
    settings: readSettings(),
  }
}

export async function saveMasterRecord(type, record, actor) {
  const actorRole = normalizeUserRole(actor?.role)
  const actorSubstationId = String(actor?.substation_id || actor?.substationId || '').trim()
  const incomingSubstationId = normalizeRecordSubstationId(record)
  const fallbackAllowedSubstationId = (() => {
    const cachedSubstations = readReferenceCache().substations || []
    const mappings = readMappings()
    const allowed = getAllowedSubstationIdsForUser({
      profile: actor,
      substations: cachedSubstations,
      mappings,
    })
    return Array.isArray(allowed) && allowed.length ? String(allowed[0] || '').trim() : ''
  })()
  const scopedRecord =
    type === 'divisions' && actorRole !== 'super_admin'
      ? {
          ...record,
          substationId: incomingSubstationId || actorSubstationId || fallbackAllowedSubstationId || '',
          substation_id: incomingSubstationId || actorSubstationId || fallbackAllowedSubstationId || '',
        }
      : record

  if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
    const savedRecord = await localSaveMasterRecord(type, {
      ...scopedRecord,
      createdBy: scopedRecord.createdBy || actor?.auth_user_id || actor?.id || '',
    })

    const masters = readMasters()
    const collection = masters[type] || []
    const nextCollection = upsertCollectionRecord(collection, savedRecord, type.slice(0, 3)).nextCollection

    writeMasters({
      ...masters,
      [type]: nextCollection,
    })

    recordAuditEvent('master_saved', actor, {
      type,
      recordId: savedRecord.id,
    })

    return savedRecord
  }

  const masters = readMasters()
  const collection = masters[type] || []
  const { record: savedRecord, nextCollection } = upsertCollectionRecord(
    collection,
    {
      ...scopedRecord,
      createdBy: scopedRecord.createdBy || actor?.auth_user_id || actor?.id || '',
    },
    type.slice(0, 3),
  )

  writeMasters({
    ...masters,
    [type]: nextCollection,
  })

  recordAuditEvent('master_saved', actor, {
    type,
    recordId: savedRecord.id,
  })

  return savedRecord
}

export async function deleteMasterRecord(type, recordId, actor) {
  if (type === 'feeders') {
    await cascadeDeleteFeederData(recordId)
  } else if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
    await localDeleteMasterRecord(type, recordId)
  }

  const masters = readMasters()
  const collection = masters[type] || []

  writeMasters({
    ...masters,
    [type]: collection.filter((item) => item.id !== recordId),
  })

  recordAuditEvent('master_deleted', actor, {
    type,
    recordId,
  })
}

export async function listSubstations(actor) {
  if (isLocalSqlMode) {
    try {
      const rows = await localListSubstations({ actor })
      const cache = readReferenceCache()
      writeReferenceCache({
        ...cache,
        substations: rows,
        updatedAt: getNowIso(),
      })
      return rows
    } catch {
      return readReferenceCache().substations || []
    }
  }
  return readReferenceCache().substations || []
}

export async function saveSubstation(data, actor) {
  const isUpdate = Boolean(data?.id)
  const saved = isUpdate
    ? await localUpdateSubstation(data.id, data, actor)
    : await localCreateSubstation(data, actor)

  const cache = readReferenceCache()
  const substations = isUpdate
    ? (cache.substations || []).map((item) => (item.id === saved.id ? { ...item, ...saved } : item))
    : [...(cache.substations || []), saved]
  writeReferenceCache({
    ...cache,
    substations,
    updatedAt: getNowIso(),
  })

  recordAuditEvent(isUpdate ? 'substation_updated' : 'substation_created', actor, {
    substationId: saved.id,
  })

  return saved
}

export async function deleteSubstation(substationId, actor) {
  if (isLocalSqlMode) {
    await localDeleteSubstation(substationId, actor)
  } else {
    await cascadeDeleteSubstationData(substationId, { scheduleSync: false })
  }

  const cache = readReferenceCache()
  writeReferenceCache({
    ...cache,
    substations: (cache.substations || []).filter((item) => item.id !== substationId),
    employees: (cache.employees || []).filter(
      (item) => String(item.substation_id || item.substationId || '') !== String(substationId),
    ),
    updatedAt: getNowIso(),
  })

  recordAuditEvent('substation_deleted', actor, {
    substationId,
  })
}

export function getSettingsBundle() {
  return readSettings()
}

export async function saveSettingsBundle(nextSettings, actor) {
  if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
    const savedSettings = await localSaveSettingsBundle(nextSettings)
    writeSettings({
      ...cloneValue(defaultSettings),
      ...(savedSettings || {}),
    })

    recordAuditEvent('settings_saved', actor, {
      keys: Object.keys(savedSettings || {}),
    })
    return
  }

  writeSettings(nextSettings)

  recordAuditEvent('settings_saved', actor, {
    keys: Object.keys(nextSettings || {}),
  })
}

export function listUserSubstationMappings() {
  return readMappings()
}

export async function loadUserSubstationMappings(actor) {
  if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
    try {
      const mappings = await localListUserSubstationMappings()
      writeMappings(mappings)
      return mappings
    } catch {
      return readMappings()
    }
  }

  return readMappings()
}

export async function saveUserSubstationMapping(mapping, actor) {
  if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
    const savedMapping = await localSaveUserSubstationMapping(mapping)
    const nextCollection = upsertCollectionRecord(readMappings(), savedMapping, 'map').nextCollection
    writeMappings(nextCollection)

    recordAuditEvent('user_mapping_saved', actor, {
      mappingId: savedMapping.id,
      userId: savedMapping.userId,
      substationId: savedMapping.substationId,
    })

    return savedMapping
  }

  const { record, nextCollection } = upsertCollectionRecord(
    readMappings(),
    mapping,
    'map',
  )

  writeMappings(nextCollection)

  recordAuditEvent('user_mapping_saved', actor, {
    mappingId: record.id,
    userId: record.userId,
    substationId: record.substationId,
  })

  return record
}

export async function deleteUserSubstationMapping(mappingId, actor) {
  if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
    await localDeleteUserSubstationMapping(mappingId)
    writeMappings(readMappings().filter((item) => item.id !== mappingId))

    recordAuditEvent('user_mapping_deleted', actor, {
      mappingId,
    })

    return
  }

  writeMappings(readMappings().filter((item) => item.id !== mappingId))

  recordAuditEvent('user_mapping_deleted', actor, {
    mappingId,
  })
}

export function getAllowedSubstationIds(profile, substations = null) {
  const resolvedSubstations = Array.isArray(substations) ? substations : readReferenceCache().substations || []
  const mappings = readMappings()
  const allowed = getAllowedSubstationIdsForUser({
    profile,
    substations: resolvedSubstations,
    mappings,
  })
  return allowed
}

export function assertSubstationAccess(profile, substationId) {
  if (!substationId || !profile) {
    return
  }
  const substations = readReferenceCache().substations || []
  const mappings = readMappings()
  const allowedSubstationIds = getAllowedSubstationIdsForUser({ profile, substations, mappings })
  if (allowedSubstationIds !== null && !allowedSubstationIds.includes(substationId)) {
    console.warn('[access:block]', {
      role: normalizeUserRole(profile?.role),
      profileId: profile?.id || profile?.auth_user_id,
      allowedSubstationIds,
      selectedSubstationId: substationId,
    })
    throw new Error('Ya substation sathi access available nahi.')
  }
}

export function getAllowedSubstationsForUser(profile, substations = [], mappings = []) {
  return getAllowedSubstationsForUserFromScope({
    profile,
    substations,
    mappings,
  })
}

export function canAccessSubstation(profile, substationId, substations = [], mappings = []) {
  return canAccessSubstationForUser({
    profile,
    substationId,
    substations,
    mappings,
  })
}

function isNoticeVisibleForProfile(notice, profile) {
  if (!notice) {
    return false
  }

  if (isAdminRole(normalizeUserRole(profile?.role))) {
    return true
  }

  if (notice.status !== 'active') {
    return false
  }

  const now = Date.now()
  const publishFrom = notice.publishFrom ? new Date(notice.publishFrom).getTime() : null
  const publishTo = notice.publishTo ? new Date(notice.publishTo).getTime() : null

  if (publishFrom && publishFrom > now) {
    return false
  }

  if (publishTo && publishTo < now) {
    return false
  }

  const allowedSubstationIds = getAllowedSubstationIds(profile)
  if (!allowedSubstationIds) {
    return true
  }
  const noticeSubstationId = String(notice.substationId || '').trim()
  return noticeSubstationId ? allowedSubstationIds.includes(noticeSubstationId) : false
}

export async function refreshFromCloudForProfile(profile) {
  writeReferenceCache({ substations: [], employees: [], updatedAt: getNowIso() })
  const { refreshFromCloudForProfile: refreshBootstrap } = await import('./cloudBootstrap')
  await refreshBootstrap(profile)
  return loadReferenceData(profile)
}

export async function loadReferenceData(profile) {
  const cached = readReferenceCache()
  let substations = cached.substations || []
  let employees = cached.employees || []

  if (isLocalSqlMode) {
    try {
      const role = normalizeAccessRole(profile?.role)
      const isSuperAdmin = role === 'super_admin'
      const canBootstrap =
        typeof navigator !== 'undefined' &&
        navigator.onLine &&
        (isSuperAdmin || profile?.substation_id)

      if (canBootstrap && !(cached.substations || []).length) {
        await bootstrapCloudWorkspaceForProfile(profile, { force: isSuperAdmin })
      }

      const [substationRows, employeeRows, config] = await Promise.all([
        localListSubstations({ actor: profile }),
        localListEmployees({ actor: profile }),
        localGetWorkspaceConfig(),
      ])

      if (canBootstrap && !substationRows.length) {
        await bootstrapCloudWorkspaceForProfile(profile, { force: true })
        substations = await localListSubstations({ actor: profile })
      } else {
        substations = substationRows
      }
      employees = employeeRows
      writeMasters({
        ...cloneValue(defaultMasterCollections),
        ...(config.masters || {}),
      })
      writeSettings({
        ...cloneValue(defaultSettings),
        ...(config.settings || {}),
      })
      writeReferenceCache({
        substations,
        employees,
        updatedAt: getNowIso(),
      })
    } catch {
      // Cache fallback is deliberate so reports stay usable when API access is unavailable.
    }
  }

  const mappings = readMappings()
  const allowedSubstationIds = getAllowedSubstationIdsForUser({
    profile,
    substations,
    mappings,
  })
  const visibleSubstations = getAllowedSubstationsForUserFromScope({
    profile,
    substations,
    mappings,
  })

  const visibleEmployees = allowedSubstationIds
    ? employees.filter((item) => allowedSubstationIds.includes(item.substation_id))
    : employees

  console.info('[access:reference-data]', {
    role: normalizeUserRole(profile?.role),
    profileId: profile?.id || profile?.auth_user_id,
    allowedSubstationIds,
  })

  return {
    substations: visibleSubstations,
    employees: visibleEmployees,
    cachedAt: cached.updatedAt,
  }
}

export function listAttendanceDocuments(filters = {}) {
  const allowedSubstationIds = filters.profile
    ? getAllowedSubstationIds(filters.profile)
    : null

  return readAttendanceDocuments()
    .filter((item) => !filters.sheetType || item.sheetType === filters.sheetType)
    .filter((item) => !filters.monthKey || item.monthKey === filters.monthKey)
    .filter((item) => !filters.substationId || item.substationId === filters.substationId)
    .filter((item) => !filters.ownerUserId || item.ownerUserId === filters.ownerUserId)
    .filter((item) => {
      if (!allowedSubstationIds) return true
      const substationId = String(item.substationId || '').trim()
      return substationId ? allowedSubstationIds.includes(substationId) : false
    })
}

export async function loadAttendanceDocuments(filters = {}) {
  if (isLocalSqlMode) {
    try {
      const documents = await localListAttendanceSheets(filters)
      writeAttendanceDocuments(mergeCollectionRecords(readAttendanceDocuments(), documents))
      return listAttendanceDocuments(filters)
    } catch {
      return listAttendanceDocuments(filters)
    }
  }

  return listAttendanceDocuments(filters)
}

export async function saveAttendanceDocument(document, actor) {
  assertSubstationAccess(actor, document.substationId)

  if (isLocalSqlMode) {
    const savedRecord = await localSaveAttendanceSheet({
      ...document,
      ownerUserId:
        document.ownerUserId || actor?.auth_user_id || actor?.id || 'local-user',
    })

    writeAttendanceDocuments(
      mergeCollectionRecords(readAttendanceDocuments(), [savedRecord]),
    )

    recordAuditEvent('attendance_saved', actor, {
      documentId: savedRecord.id,
      sheetType: savedRecord.sheetType,
      monthKey: savedRecord.monthKey,
    })

    return savedRecord
  }

  const { record, nextCollection } = upsertCollectionRecord(
    readAttendanceDocuments(),
    {
      ...document,
      ownerUserId:
        document.ownerUserId || actor?.auth_user_id || actor?.id || 'local-user',
    },
    'att',
  )

  writeAttendanceDocuments(nextCollection)

  recordAuditEvent('attendance_saved', actor, {
    documentId: record.id,
    sheetType: record.sheetType,
    monthKey: record.monthKey,
  })

  return record
}

export async function deleteAttendanceDocument(documentId, actor) {
  const existing = readAttendanceDocuments().find((item) => item.id === documentId)

  if (existing) {
    assertSubstationAccess(actor, existing.substationId)
  }

  if (isLocalSqlMode) {
    await localDeleteAttendanceSheet(documentId)
  }

  writeAttendanceDocuments(
    readAttendanceDocuments().filter((item) => item.id !== documentId),
  )

  recordAuditEvent('attendance_deleted', actor, {
    documentId,
  })
}

export function listDlrRecords(filters = {}) {
  const allowedSubstationIds = filters.profile
    ? getAllowedSubstationIds(filters.profile)
    : null
  const fallbackSubstationIds = Array.isArray(allowedSubstationIds) ? allowedSubstationIds : []
  if (filters.profile) {
    console.info('[access:listDlrRecords]', {
      role: normalizeUserRole(filters.profile?.role),
      profileId: filters.profile?.id || filters.profile?.auth_user_id,
      allowedSubstationIds,
      queryFilters: {
        moduleName: filters.moduleName || '',
        substationId: filters.substationId || '',
        operationalDate: filters.operationalDate || '',
        monthKey: filters.monthKey || '',
      },
    })
  }

  const masters = readMasters()
  const substations = readReferenceCache().substations || []
  const rawRecords = readDlrRecords()
  const normalizedRecords = rawRecords.map((item) =>
    normalizeDlrRecordForList(item, { substations, fallbackSubstationIds }),
  )

  const listed = normalizedRecords
    .filter(
      (item) =>
        !filters.moduleName || resolveDlrModuleName(item) === normalizeModuleToken(filters.moduleName),
    )
    .filter((item) => {
      if (!filters.substationId) {
        return true
      }
      const recordSubstationId = resolveDlrSubstationId(item, {
        substations,
        fallbackSubstationIds,
      })
      return recordSubstationId === String(filters.substationId || '').trim()
    })
    .filter((item) => !filters.ownerUserId || item.ownerUserId === filters.ownerUserId)
    .filter((item) => {
      if (!filters.operationalDate) {
        return true
      }
      return resolveDlrOperationalDate(item) === String(filters.operationalDate || '').trim()
    })
    .filter((item) => {
      if (!filters.monthKey) {
        return true
      }
      return String(resolveDlrOperationalDate(item) || '').startsWith(String(filters.monthKey))
    })
    .filter((item) => {
      if (!allowedSubstationIds) {
        return true
      }
      const substationId = resolveDlrSubstationId(item, {
        substations,
        fallbackSubstationIds,
      })
      if (!substationId) {
        if (import.meta.env?.DEV) {
          console.warn('[access:block:listDlrRecords:missing-substationId]', {
            role: normalizeUserRole(filters.profile?.role),
            profileId: filters.profile?.id || filters.profile?.auth_user_id,
            recordId: item.id,
            moduleName: resolveDlrModuleName(item),
            operationalDate: resolveDlrOperationalDate(item),
          })
        }
        return false
      }
      return allowedSubstationIds.includes(substationId)
    })
    .map((item) =>
      enrichDlrRecordDisplayNames(item, {
        substations,
        feeders: masters.feeders || [],
      }),
    )

  if (filters.moduleName === 'daily_log') {
    logDailyLogListDebug({
      selectedMonth: filters.monthKey || '',
      rawRecords,
      listedRecords: listed,
      profile: filters.profile,
      allowedSubstationIds,
      substations,
    })
  }

  return listed
}

function normalizeModuleToken(value = '') {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/-/g, '_')
}

export async function loadDlrRecords(filters = {}) {
  if (isLocalSqlMode) {
    const substations = readReferenceCache().substations || []
    const allowedSubstationIds = filters.profile
      ? getAllowedSubstationIds(filters.profile)
      : null
    const fallbackSubstationIds = Array.isArray(allowedSubstationIds) ? allowedSubstationIds : []
    const normalizeOptions = { substations, fallbackSubstationIds }

    try {
      const records = await localListDlrRecords(filters)
      const normalizedRecords = records.map((item) =>
        normalizeDlrRecordForList(item, normalizeOptions),
      )
      writeDlrRecords(mergeCollectionRecords(readDlrRecords(), normalizedRecords))
      return listDlrRecords(filters)
    } catch {
      return listDlrRecords(filters)
    }
  }

  return listDlrRecords(filters)
}

export async function saveDlrRecord(record, actor) {
  assertSubstationAccess(actor, record.substationId)

  const existingRecords = isLocalSqlMode
    ? await localListDlrRecords()
    : readDlrRecords()
  const substations = readReferenceCache().substations || []
  const allowedSubstationIds = actor ? getAllowedSubstationIds(actor, substations) : null
  const { record: resolvedRecord } = resolveDlrRecordForDuplicateSafeSave(
    record,
    existingRecords,
    {
      substations,
      fallbackSubstationIds: Array.isArray(allowedSubstationIds) ? allowedSubstationIds : [],
    },
  )

  if (isLocalSqlMode) {
    const savedRecord = await localSaveDlrRecord({
      ...resolvedRecord,
      ownerUserId:
        resolvedRecord.ownerUserId ||
        actor?.auth_user_id ||
        actor?.id ||
        'local-user',
    })

    writeDlrRecords(
      mergeCollectionRecords(readDlrRecords(), [savedRecord]),
    )

    recordAuditEvent('dlr_saved', actor, {
      recordId: savedRecord.id,
      moduleName: savedRecord.moduleName,
      operationalDate: savedRecord.operationalDate,
    })

    return savedRecord
  }

  const { record: savedRecord, nextCollection } = upsertCollectionRecord(
    readDlrRecords(),
    {
      ...resolvedRecord,
      ownerUserId:
        resolvedRecord.ownerUserId ||
        actor?.auth_user_id ||
        actor?.id ||
        'local-user',
    },
    'dlr',
  )

  writeDlrRecords(nextCollection)

  recordAuditEvent('dlr_saved', actor, {
    recordId: savedRecord.id,
    moduleName: savedRecord.moduleName,
    operationalDate: savedRecord.operationalDate,
  })

  return savedRecord
}

export async function deleteDlrRecord(recordId, actor) {
  const existing = readDlrRecords().find((item) => item.id === recordId)

  if (existing) {
    assertSubstationAccess(actor, existing.substationId)
  }

  if (isLocalSqlMode) {
    await localDeleteDlrRecord(recordId)
  }

  writeDlrRecords(readDlrRecords().filter((item) => item.id !== recordId))

  recordAuditEvent('dlr_deleted', actor, {
    recordId,
  })
}

export function listHistoryRegisterEntries(filters = {}) {
  return listDlrRecords(filters)
    .map((item) => ({
      id: item.id,
      moduleName: item.moduleName,
      substationId: item.substationId,
      operationalDate: item.operationalDate,
      title:
        item.title ||
        item.payload?.title ||
        item.payload?.workDetail ||
        item.payload?.remarks ||
        item.moduleName,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      payload: item.payload || {},
    }))
    .sort((left, right) => {
      const dateDifference =
        new Date(right.operationalDate || 0).getTime() -
        new Date(left.operationalDate || 0).getTime()

      if (dateDifference !== 0) {
        return dateDifference
      }

      return new Date(right.updatedAt || 0).getTime() - new Date(left.updatedAt || 0).getTime()
    })
}

export function recordAuditEvent(action, actor, context = {}) {
  const events = readAuditEvents()
  const event = {
    id: createLocalId('aud'),
    action,
    actorId: actor?.auth_user_id || actor?.id || '',
    actorEmail: actor?.email || '',
    context,
    createdAt: getNowIso(),
  }

  events.unshift(event)
  writeAuditEvents(events.slice(0, 300))

  if (isLocalSqlMode && (actor?.auth_user_id || actor?.id)) {
    void localCreateAppAuditEvent(event).catch(() => {})
  }

  return event
}

export function listAuditEvents() {
  return readAuditEvents()
}

export async function loadAuditEvents(actor) {
  if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
    try {
      const events = await localListAppAuditEvents()
      writeAuditEvents(events)
      return events
    } catch {
      return readAuditEvents()
    }
  }

  return readAuditEvents()
}

export function listReportSnapshots(filters = {}) {
  const allowedSubstationIds = filters.profile
    ? getAllowedSubstationIds(filters.profile)
    : null
  const adminUser = isAdminRole(normalizeUserRole(filters.profile?.role))
  const visibleOwnerId = filters.profile?.auth_user_id || filters.profile?.id

  return readReportSnapshots()
    .filter((item) => !filters.reportType || item.reportType === filters.reportType)
    .filter((item) => !filters.filenameBase || item.filenameBase === filters.filenameBase)
    .filter((item) => adminUser || !visibleOwnerId || item.ownerUserId === visibleOwnerId)
    .filter((item) => {
      if (!allowedSubstationIds) return true
      const substationId = String(item.substationId || '').trim()
      return substationId ? allowedSubstationIds.includes(substationId) : false
    })
}

export async function loadReportSnapshots(filters = {}) {
  if (isLocalSqlMode && (filters.profile?.auth_user_id || filters.profile?.id)) {
    try {
      const snapshots = await localListReportSnapshots(filters)
      writeReportSnapshots(mergeCollectionRecords(readReportSnapshots(), snapshots).slice(0, 150))
      return listReportSnapshots(filters)
    } catch {
      return listReportSnapshots(filters)
    }
  }

  return listReportSnapshots(filters)
}

export async function saveReportSnapshot(snapshot, actor) {
  if (isLocalSqlMode && (actor?.auth_user_id || actor?.id)) {
    const savedSnapshot = await localSaveReportSnapshot({
      ...snapshot,
      ownerUserId: actor?.auth_user_id || actor?.id || '',
    })

    writeReportSnapshots(
      mergeCollectionRecords(readReportSnapshots(), [savedSnapshot]).slice(0, 150),
    )
    recordAuditEvent('report_snapshot_saved', actor, {
      reportType: savedSnapshot.reportType,
      filenameBase: savedSnapshot.filenameBase,
      exportType: savedSnapshot.exportType,
    })
    return savedSnapshot
  }

  const { record, nextCollection } = upsertCollectionRecord(
    readReportSnapshots(),
    {
      ...snapshot,
      ownerUserId: actor?.auth_user_id || actor?.id || '',
    },
    'rpt',
  )

  writeReportSnapshots(nextCollection.slice(0, 150))
  recordAuditEvent('report_snapshot_saved', actor, {
    reportType: record.reportType,
    filenameBase: record.filenameBase,
    exportType: record.exportType,
  })
  return record
}

export function listNotices(filters = {}) {
  return readNotices()
    .filter((item) => !filters.status || item.status === filters.status)
    .filter((item) => !filters.substationId || item.substationId === filters.substationId)
    .filter((item) => !filters.profile || isNoticeVisibleForProfile(item, filters.profile))
}

export async function loadNotices(filters = {}) {
  if (isLocalSqlMode && filters.profile?.auth_user_id) {
    try {
      const notices = await localListNotices(filters)
      writeNotices(mergeCollectionRecords(readNotices(), notices))
      return listNotices(filters)
    } catch {
      return listNotices(filters)
    }
  }

  return listNotices(filters)
}

export async function saveNotice(notice, actor) {
  if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
    const savedNotice = await localSaveNotice(notice)
    writeNotices(mergeCollectionRecords(readNotices(), [savedNotice]))
    recordAuditEvent('notice_saved', actor, {
      noticeId: savedNotice.id,
      title: savedNotice.title,
    })
    return savedNotice
  }

  const { record, nextCollection } = upsertCollectionRecord(
    readNotices(),
    {
      ...notice,
      ownerUserId: notice.ownerUserId || actor?.auth_user_id || actor?.id || '',
    },
    'ntc',
  )
  writeNotices(nextCollection)
  recordAuditEvent('notice_saved', actor, {
    noticeId: record.id,
    title: record.title,
  })
  return record
}

export async function deleteNotice(noticeId, actor) {
  if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
    await localDeleteNotice(noticeId)
  }

  writeNotices(readNotices().filter((item) => item.id !== noticeId))
  recordAuditEvent('notice_deleted', actor, {
    noticeId,
  })
}

export function listFeedbackEntries(filters = {}) {
  const adminUser = isAdminRole(normalizeUserRole(filters.profile?.role))
  const actorId = filters.profile?.auth_user_id || filters.profile?.id

  return readFeedbackEntries()
    .filter((item) => !filters.moduleName || item.moduleName === filters.moduleName)
    .filter((item) => !filters.status || item.status === filters.status)
    .filter((item) => adminUser || !actorId || item.ownerUserId === actorId)
}

export async function loadFeedbackEntries(filters = {}) {
  if (isLocalSqlMode && filters.profile?.auth_user_id) {
    try {
      const entries = await localListFeedbackEntries(filters)
      writeFeedbackEntries(mergeCollectionRecords(readFeedbackEntries(), entries))
      return listFeedbackEntries(filters)
    } catch {
      return listFeedbackEntries(filters)
    }
  }

  return listFeedbackEntries(filters)
}

export async function saveFeedbackEntry(entry, actor) {
  if (isLocalSqlMode && actor?.auth_user_id) {
    const savedEntry = await localSaveFeedbackEntry({
      ...entry,
      ownerUserId: actor?.auth_user_id || actor?.id || '',
    })
    writeFeedbackEntries(mergeCollectionRecords(readFeedbackEntries(), [savedEntry]))
    recordAuditEvent('feedback_saved', actor, {
      feedbackId: savedEntry.id,
      moduleName: savedEntry.moduleName,
    })
    return savedEntry
  }

  const { record, nextCollection } = upsertCollectionRecord(
    readFeedbackEntries(),
    {
      ...entry,
      ownerUserId: entry.ownerUserId || actor?.auth_user_id || actor?.id || '',
    },
    'fdb',
  )
  writeFeedbackEntries(nextCollection)
  recordAuditEvent('feedback_saved', actor, {
    feedbackId: record.id,
    moduleName: record.moduleName,
  })
  return record
}

export async function updateFeedbackEntry(entryId, patch, actor) {
  if (isLocalSqlMode && actor?.auth_user_id) {
    const savedEntry = await localUpdateFeedbackEntry(entryId, patch)
    writeFeedbackEntries(mergeCollectionRecords(readFeedbackEntries(), [savedEntry]))
    recordAuditEvent('feedback_updated', actor, {
      feedbackId: savedEntry.id,
      status: savedEntry.status,
    })
    return savedEntry
  }

  const collection = readFeedbackEntries()
  const existing = collection.find((item) => item.id === entryId)

  if (!existing) {
    throw new Error('Feedback entry sapadli nahi.')
  }

  const { record, nextCollection } = upsertCollectionRecord(
    collection,
    {
      ...existing,
      ...patch,
      id: entryId,
    },
    'fdb',
  )
  writeFeedbackEntries(nextCollection)
  recordAuditEvent('feedback_updated', actor, {
    feedbackId: record.id,
    status: record.status,
  })
  return record
}

export async function loadSessionActivity(actor) {
  if (isLocalSqlMode && actor?.auth_user_id) {
    return localGetSessionActivity()
  }

  return {
    currentSession: null,
    activeSessions: [],
    recentLoginAudit: [],
    recentAppAudit: [],
  }
}

function collectLocalStorageBackupData() {
  const referenceCache = readReferenceCache()
  return buildCanonicalBackupData({
    masters: readMasters(),
    substations: referenceCache.substations || [],
    employees: referenceCache.employees || [],
    settings: readSettings(),
    userSubstationMappings: readMappings(),
    attendanceDocuments: readAttendanceDocuments(),
    dlrRecords: readDlrRecords(),
    reportSnapshots: readReportSnapshots(),
    notices: readNotices(),
    feedbackEntries: readFeedbackEntries(),
    auditEvents: readAuditEvents(),
    assetMaster: readScope(ASSET_MASTER_SCOPE, []),
    assetHistory: readScope(ASSET_HISTORY_SCOPE, []),
    referenceCache,
  })
}

function applyCanonicalDataToLocalStorage(data, { mode = 'merge' } = {}) {
  const current = collectLocalStorageBackupData()
  const incoming = buildCanonicalBackupData(data)
  const resolved = mode === 'merge' ? mergeBackupData(current, incoming) : incoming

  writeMasters({
    ...cloneValue(defaultMasterCollections),
    ...(resolved.masters || {}),
  })
  writeSettings({
    ...cloneValue(defaultSettings),
    ...(resolved.settings || {}),
  })
  writeMappings(resolved.userSubstationMappings || [])
  writeAttendanceDocuments(resolved.attendanceDocuments || [])
  writeDlrRecords(resolved.dlrRecords || [])
  writeReportSnapshots(resolved.reportSnapshots || [])
  writeNotices(resolved.notices || [])
  writeFeedbackEntries(resolved.feedbackEntries || [])
  writeAuditEvents(resolved.auditEvents || [])
  writeScope(ASSET_MASTER_SCOPE, resolved.assetMaster || [])
  writeScope(ASSET_HISTORY_SCOPE, resolved.assetHistory || [])
  writeReferenceCache(
    resolved.referenceCache || {
      substations: resolved.substations || [],
      employees: resolved.employees || [],
      updatedAt: getNowIso(),
    },
  )
}

async function collectBackupData(actor) {
  if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
    return collectIdbBackupData()
  }
  return collectLocalStorageBackupData()
}

export function inspectBackupSnapshot(snapshot) {
  return validateBackupSnapshot(snapshot)
}

export { IMPORT_PLAN_MODES, planBackupSnapshotImport, planWorkspaceImport }

/**
 * Validate-only import plan for JSON backup (and future Excel).
 * Does not write data; apply remains importBackupSnapshot.
 */
export async function previewBackupImport(snapshot, actor, options = {}) {
  const current = options.current || (await collectBackupData(actor))
  return planBackupSnapshotImport(snapshot, actor, {
    ...options,
    current,
  })
}

export { canApplyPlannedImport }

/**
 * Preview Excel modular source or JSON backup through the import planner.
 */
export async function previewWorkspaceImport(source, actor, options = {}) {
  const current = options.current || (await collectBackupData(actor))
  const mode =
    options.mode === IMPORT_PLAN_MODES.SAFE_MERGE
      ? IMPORT_PLAN_MODES.SAFE_MERGE
      : IMPORT_PLAN_MODES.VALIDATE_ONLY
  return planWorkspaceImport({
    source,
    profile: actor,
    mode,
    workspace: options.workspace || {},
    current,
    confirmUnknownSubstations: Boolean(options.confirmUnknownSubstations),
  })
}

async function applyMergedCanonicalData(mergedData, actor, meta = {}) {
  if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
    await applyBackupDataToIdb(mergedData, { mode: 'merge', profile: actor })
    await loadWorkspaceConfiguration(actor)
    const referenceData = await loadReferenceData(actor)
    applyCanonicalDataToLocalStorage(
      {
        ...mergedData,
        substations: referenceData.substations,
        employees: referenceData.employees,
        referenceCache: {
          substations: referenceData.substations,
          employees: referenceData.employees,
          updatedAt: getNowIso(),
        },
      },
      { mode: 'full' },
    )
    if (actor && isProfileSyncReady(actor)) {
      const substationName = await resolveSubstationNameForProfile(actor)
      await repairPendingImportOwnership(actor, { substationName })
      await stabilizeSyncForProfile(actor)
    }
  } else {
    applyCanonicalDataToLocalStorage(mergedData, { mode: 'merge' })
  }

  recordAuditEvent('backup_imported', actor, {
    importMode: meta.importMode || 'safe_merge',
    plannerTotals: meta.plannerTotals || null,
    importedAt: getNowIso(),
  })

  return { ok: true, importMode: meta.importMode || 'safe_merge' }
}

/**
 * Apply planner-gated Safe Merge (Excel modular source or JSON backup).
 */
export async function applyPlannedImport(source, actor, options = {}) {
  const current = options.current || (await collectBackupData(actor))

  return applySafeMergeImport({
    source,
    profile: actor,
    workspace: options.workspace || {},
    current,
    confirmUnknownSubstations: Boolean(options.confirmUnknownSubstations),
    applyBackupFn: async (partial, meta) => {
      const merged = mergeBackupData(current, partial)
      return applyMergedCanonicalData(merged, actor, meta)
    },
  })
}

export async function buildBackupSnapshot(actor) {
  const deviceInfo = {
    platform:
      typeof navigator !== 'undefined'
        ? navigator.platform || 'unknown'
        : 'unknown',
    userAgent:
      typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '',
  }

  const data = await collectBackupData(actor)
  return wrapBackupSnapshot(data, {
    exportedAt: getNowIso(),
    appVersion: APP_VERSION_NAME,
    deviceInfo,
  })
}

export async function importBackupSnapshot(snapshot, actor, options = {}) {
  const mode = options.mode === 'full' ? 'full' : 'merge'
  const useLegacyMerge = options.useLegacyMerge === true

  if (mode === 'merge' && !useLegacyMerge) {
    return applyPlannedImport(snapshot, actor, {
      workspace: options.workspace,
      confirmUnknownSubstations: Boolean(options.confirmUnknownSubstations),
      current: options.current,
    })
  }

  const validation = validateBackupSnapshot(snapshot)

  if (!validation.ok) {
    throw new Error(validation.errors.join(' '))
  }

  const incomingData = validation.data
  let rollbackData = null

  if (mode === 'full') {
    rollbackData = await collectBackupData(actor)
  }

  try {
    if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
      const currentData = await collectIdbBackupData()
      const resolvedData =
        mode === 'merge' ? mergeBackupData(currentData, incomingData) : incomingData
      await applyBackupDataToIdb(resolvedData, { mode, profile: actor })
      await loadWorkspaceConfiguration(actor)
      const referenceData = await loadReferenceData(actor)
      applyCanonicalDataToLocalStorage(
        {
          ...resolvedData,
          substations: referenceData.substations,
          employees: referenceData.employees,
          referenceCache: {
            substations: referenceData.substations,
            employees: referenceData.employees,
            updatedAt: getNowIso(),
          },
        },
        { mode: 'full' },
      )
      if (actor && isProfileSyncReady(actor)) {
        const substationName = await resolveSubstationNameForProfile(actor)
        await repairPendingImportOwnership(actor, { substationName })
        await stabilizeSyncForProfile(actor)
      }
    } else {
      applyCanonicalDataToLocalStorage(incomingData, { mode })
    }

    recordAuditEvent('backup_imported', actor, {
      exportedAt: snapshot.exportedAt || snapshot.created_at || '',
      backupVersion: snapshot.backupVersion || 'legacy',
      importMode: mode,
      importedAt: getNowIso(),
    })
  } catch (error) {
    if (rollbackData) {
      try {
        if (isLocalSqlMode && isAdminRole(normalizeUserRole(actor?.role))) {
          await applyBackupDataToIdb(rollbackData, { mode: 'full' })
          await loadWorkspaceConfiguration(actor)
        }
        applyCanonicalDataToLocalStorage(rollbackData, { mode: 'full' })
      } catch {
        // Rollback best-effort; original import error is rethrown.
      }
    }
    throw error
  }
}
