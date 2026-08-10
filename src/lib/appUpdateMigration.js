import { Capacitor } from '@capacitor/core'
import { isConnectedAppProfile } from './appProfile'
import { BACKUP_IDB_SCOPES } from './backupRestore'
import { APP_VERSION_CODE, APP_VERSION_NAME } from './appVersion'
import { normalizeDlrRecordForList } from './dlrRecordNormalize'
import { idbGetMeta, idbListRecords, idbPutRecord, idbSetMeta } from './indexedDb'
import { migrateLegacyLocalScopesToIndexedDb } from './legacyMigration'
import { getNowIso, readScope, writeScope } from './storageAdapter'

export const CURRENT_APP_DATA_SCHEMA_VERSION = 1

const LOG = {
  updateDetected: '[app:update-detected]',
  start: '[app:migration:start]',
  cacheClear: '[app:migration:cache-clear]',
  schemaRepair: '[app:migration:schema-repair]',
  complete: '[app:migration:complete]',
  error: '[app:migration:error]',
}

const META_KEYS = {
  installedVersionCode: 'app.installed_version_code',
  installedVersionName: 'app.installed_version_name',
  dataSchemaVersion: 'app_data_schema_version',
  migrationCompletedAt: 'migration_guard_completed_at',
  migrationInitialized: 'migration_guard_initialized',
}

const LOCAL_STORAGE_VERSION_KEY = 'umsw.app.installed_version'
const NATIVE_SW_CLEANUP_KEY = 'native-sw-cleanup-complete'

const CRASH_STORAGE_KEYS = ['offline-app-last-crash']

const IDB_TO_LOCAL_STORAGE_SCOPE = {
  substations: 'substations',
  employees: 'employees',
  'workspace-settings': 'settings',
  'user-substation-mappings': 'user-substation-mappings',
  'attendance-sheets': 'attendance-documents',
  'dlr-records': 'dlr-records',
  'report-snapshots': 'report-snapshots',
  notices: 'notice-board',
  feedback: 'feedback-entries',
  'audit-events': 'audit-events',
  'asset-master': 'asset-master',
  'asset-history': 'asset-history',
}

function toId(value) {
  return String(value || '').trim()
}

function unwrapIdbRow(row) {
  if (!row || row.deleted) {
    return null
  }

  return {
    ...row.payload,
    id: row.id,
    updated_at: row.updated_at,
    updatedAt: row.updated_at,
    device_id: row.device_id || row.payload?.device_id || '',
    updated_by: row.updated_by || row.payload?.updated_by || '',
    client_updated_at: row.client_updated_at || row.updated_at,
    server_received_at: row.server_received_at || row.updated_at,
    version: row.version || 1,
  }
}

async function readInstalledVersion() {
  const codeMeta = await idbGetMeta(META_KEYS.installedVersionCode, null)
  const nameMeta = await idbGetMeta(META_KEYS.installedVersionName, null)
  const schemaVersion = Number(await idbGetMeta(META_KEYS.dataSchemaVersion, 0))

  if (codeMeta !== null || nameMeta) {
    return {
      code: codeMeta !== null ? Number(codeMeta) : null,
      name: nameMeta || null,
      schemaVersion,
    }
  }

  if (typeof window === 'undefined' || !window.localStorage) {
    return { code: null, name: null, schemaVersion: 0 }
  }

  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_VERSION_KEY)
    if (!raw) {
      return { code: null, name: null, schemaVersion: 0 }
    }
    const parsed = JSON.parse(raw)
    return {
      code: parsed?.code !== undefined && parsed?.code !== null ? Number(parsed.code) : null,
      name: parsed?.name || null,
      schemaVersion: Number(parsed?.schemaVersion || 0),
    }
  } catch {
    return { code: null, name: null, schemaVersion: 0 }
  }
}

async function writeInstalledVersion({ code, name, schemaVersion }) {
  await idbSetMeta(META_KEYS.installedVersionCode, code)
  await idbSetMeta(META_KEYS.installedVersionName, name)
  await idbSetMeta(META_KEYS.dataSchemaVersion, schemaVersion)
  await idbSetMeta(META_KEYS.migrationCompletedAt, new Date().toISOString())
  await idbSetMeta(META_KEYS.migrationInitialized, true)

  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(
      LOCAL_STORAGE_VERSION_KEY,
      JSON.stringify({ code, name, schemaVersion }),
    )
  }
}

async function hasExistingUserData() {
  const dlrRows = await idbListRecords('dlr-records')
  if (dlrRows.some((row) => !row.deleted)) {
    return true
  }

  const localDlr = readScope('dlr-records', [])
  return Array.isArray(localDlr) && localDlr.length > 0
}

export async function detectAppUpdateContext() {
  const previous = await readInstalledVersion()
  const current = {
    code: APP_VERSION_CODE,
    name: APP_VERSION_NAME,
    schemaVersion: CURRENT_APP_DATA_SCHEMA_VERSION,
  }
  const initialized = Boolean(await idbGetMeta(META_KEYS.migrationInitialized, false))

  let updateDetected = false
  let legacyUpgrade = false

  if (previous.code !== null && previous.code !== current.code) {
    updateDetected = true
  } else if (previous.name && previous.name !== current.name) {
    updateDetected = true
  } else if (!initialized) {
    legacyUpgrade = await hasExistingUserData()
    updateDetected = legacyUpgrade
  } else if (previous.schemaVersion < current.schemaVersion) {
    updateDetected = true
  }

  return {
    updateDetected,
    legacyUpgrade,
    previous,
    current,
    initialized,
  }
}

export async function clearUnsafeCacheAndSessionData({ reason = 'migration' } = {}) {
  console.info(LOG.cacheClear, { reason })

  if (typeof window === 'undefined') {
    return { clearedCaches: 0, unregisteredWorkers: 0 }
  }

  let unregisteredWorkers = 0
  let clearedCaches = 0

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations()
      unregisteredWorkers = registrations.length
      await Promise.all(registrations.map((registration) => registration.unregister()))
    }
  } catch (error) {
    console.warn(LOG.error, 'service worker cleanup failed', error)
  }

  try {
    if ('caches' in window) {
      const cacheKeys = await caches.keys()
      clearedCaches = cacheKeys.length
      await Promise.all(cacheKeys.map((cacheKey) => caches.delete(cacheKey)))
    }
  } catch (error) {
    console.warn(LOG.error, 'cache storage cleanup failed', error)
  }

  try {
    window.localStorage.removeItem(NATIVE_SW_CLEANUP_KEY)
    for (const key of CRASH_STORAGE_KEYS) {
      window.localStorage.removeItem(key)
    }
    writeScope('reference-cache', { substations: [], employees: [], updatedAt: '' })
  } catch (error) {
    console.warn(LOG.error, 'local storage cleanup failed', error)
  }

  try {
    window.sessionStorage.clear()
  } catch (error) {
    console.warn(LOG.error, 'session storage cleanup failed', error)
  }

  return { clearedCaches, unregisteredWorkers }
}

function repairFeederReferences(feeders = [], substations = []) {
  const substationIds = new Set(substations.map((item) => toId(item.id)).filter(Boolean))
  const substationByName = new Map(
    substations
      .map((item) => [toId(item.name).toLowerCase(), toId(item.id)])
      .filter(([name]) => name),
  )

  let repairedCount = 0

  const nextFeeders = feeders.map((feeder) => {
    const substationId = toId(feeder.substationId || feeder.substation_id)
    if (substationId && substationIds.has(substationId)) {
      if (!feeder.substationId || !feeder.substation_id) {
        repairedCount += 1
        return {
          ...feeder,
          substationId,
          substation_id: substationId,
        }
      }
      return feeder
    }

    const nameKey = toId(feeder.substationName || feeder.substation_name).toLowerCase()
    const resolvedId = nameKey ? substationByName.get(nameKey) : ''
    if (resolvedId) {
      repairedCount += 1
      return {
        ...feeder,
        substationId: resolvedId,
        substation_id: resolvedId,
      }
    }

    return feeder
  })

  return { feeders: nextFeeders, repairedCount }
}

async function repairDlrRecordsInIdb(substations = []) {
  const rows = await idbListRecords('dlr-records')
  const fallbackSubstationIds = substations.map((item) => toId(item.id)).filter(Boolean)
  let repairedCount = 0

  for (const row of rows) {
    if (row.deleted) {
      continue
    }

    const normalized = normalizeDlrRecordForList(
      {
        id: row.id,
        payload: row.payload || {},
        ...row.payload,
      },
      { substations, fallbackSubstationIds },
    )

    const nextPayload = normalized.payload || {}
    const payloadChanged = JSON.stringify(row.payload || {}) !== JSON.stringify(nextPayload)

    if (payloadChanged) {
      repairedCount += 1
      await idbPutRecord('dlr-records', {
        id: row.id,
        payload: nextPayload,
        sync_status: row.sync_status || 'pending',
        updated_at: row.updated_at || new Date().toISOString(),
        client_updated_at: row.client_updated_at || row.updated_at,
        server_received_at: row.server_received_at || '',
        updated_by: row.updated_by || '',
        device_id: row.device_id || '',
        version: row.version || 1,
        deleted: Boolean(row.deleted),
      })
    }
  }

  return repairedCount
}

async function refreshLocalStorageMirrorFromIdb() {
  const masterCollections = {
    divisions: [],
    feeders: [],
    batterySets: [],
    transformers: [],
  }

  for (const idbScope of BACKUP_IDB_SCOPES) {
    if (idbScope.startsWith('masters:')) {
      const collectionKey = idbScope.split(':')[1]
      const rows = await idbListRecords(idbScope)
      masterCollections[collectionKey] = rows
        .map((row) => unwrapIdbRow(row))
        .filter(Boolean)
      continue
    }

    const localScope = IDB_TO_LOCAL_STORAGE_SCOPE[idbScope]
    if (!localScope) {
      continue
    }

    const rows = await idbListRecords(idbScope)
    const mirroredRows = rows.map((row) => unwrapIdbRow(row)).filter(Boolean)
    const existingLocalRows = readScope(localScope, [])
    if (mirroredRows.length === 0 && Array.isArray(existingLocalRows) && existingLocalRows.length > 0) {
      continue
    }
    writeScope(
      localScope,
      mirroredRows,
    )
  }

  writeScope('masters', masterCollections)
}

async function refreshReferenceCacheFromIdb() {
  const substationRows = await idbListRecords('substations')
  const employeeRows = await idbListRecords('employees')

  writeScope('reference-cache', {
    substations: substationRows.map((row) => unwrapIdbRow(row)).filter(Boolean),
    employees: employeeRows.map((row) => unwrapIdbRow(row)).filter(Boolean),
    updatedAt: getNowIso(),
  })
}

async function repairMasterFeederReferences() {
  const substationRows = await idbListRecords('substations')
  const substations = substationRows.map((row) => unwrapIdbRow(row)).filter(Boolean)
  const feederRows = await idbListRecords('masters:feeders')
  const feeders = feederRows.map((row) => unwrapIdbRow(row)).filter(Boolean)
  const { feeders: repairedFeeders, repairedCount } = repairFeederReferences(feeders, substations)

  if (repairedCount === 0) {
    return 0
  }

  for (const feeder of repairedFeeders) {
    const existing = feederRows.find((row) => row.id === feeder.id)
    await idbPutRecord('masters:feeders', {
      id: feeder.id,
      payload: feeder,
      sync_status: existing?.sync_status || 'pending',
      updated_at: existing?.updated_at || new Date().toISOString(),
      client_updated_at: existing?.client_updated_at || existing?.updated_at,
      server_received_at: existing?.server_received_at || '',
      updated_by: existing?.updated_by || '',
      device_id: existing?.device_id || '',
      version: existing?.version || 1,
      deleted: Boolean(existing?.deleted),
    })
  }

  return repairedCount
}

export async function runAppDataSchemaRepair() {
  console.info(LOG.schemaRepair)

  const substationRows = await idbListRecords('substations')
  const substations = substationRows.map((row) => unwrapIdbRow(row)).filter(Boolean)

  const dlrRepaired = await repairDlrRecordsInIdb(substations)
  const feederRepaired = await repairMasterFeederReferences()

  await refreshLocalStorageMirrorFromIdb()
  await refreshReferenceCacheFromIdb()

  return {
    dlrRepaired,
    feederRepaired,
  }
}

export async function runAppUpdateMigrationGuard() {
  if (isConnectedAppProfile) {
    return { migrated: false, skipped: true, reason: 'connected-profile' }
  }

  const context = await detectAppUpdateContext()

  if (!context.updateDetected) {
    await writeInstalledVersion(context.current)
    return { migrated: false, ...context }
  }

  console.info(LOG.updateDetected, {
    previous: context.previous,
    current: context.current,
    legacyUpgrade: context.legacyUpgrade,
    native: Capacitor.isNativePlatform(),
  })
  console.info(LOG.start, context.current)

  try {
    await migrateLegacyLocalScopesToIndexedDb()
    await clearUnsafeCacheAndSessionData({
      reason: context.legacyUpgrade ? 'legacy-upgrade' : 'app-update',
    })

    const repairStats = await runAppDataSchemaRepair()
    await writeInstalledVersion(context.current)

    console.info(LOG.complete, {
      ...repairStats,
      version: context.current,
    })

    return {
      migrated: true,
      ...context,
      repairStats,
    }
  } catch (error) {
    console.error(LOG.error, error)
    throw error
  }
}

export async function repairAppAfterUpdate() {
  console.info(LOG.start, { manual: true })

  try {
    await migrateLegacyLocalScopesToIndexedDb()
    await clearUnsafeCacheAndSessionData({ reason: 'manual-recovery' })
    const repairStats = await runAppDataSchemaRepair()
    await writeInstalledVersion({
      code: APP_VERSION_CODE,
      name: APP_VERSION_NAME,
      schemaVersion: CURRENT_APP_DATA_SCHEMA_VERSION,
    })

    console.info(LOG.complete, { manual: true, ...repairStats })
    return repairStats
  } catch (error) {
    console.error(LOG.error, error)
    throw error
  }
}
