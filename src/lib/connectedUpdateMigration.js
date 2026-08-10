import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { APP_VERSION_CODE, APP_VERSION_NAME } from './appVersion'
import { isConnectedAppProfile } from './appProfile'
import { ensureFirebaseIdToken } from './authSession'
import { firebaseAuth } from './firebase'
import {
  IDB_SCHEMA_VERSION,
  idbCleanupSyncedOutbox,
  idbDeleteMetaByPrefix,
  openOfflineDb,
} from './indexedDb'
import { readScope, writeScope } from './storageAdapter'

const VERSION_NAME_KEY = 'umsw.connected.last-app-version-name'
const VERSION_CODE_KEY = 'umsw.connected.last-app-version-code'
const SCHEMA_VERSION_KEY = 'umsw.connected.last-schema-version'
const BUILD_MARKER_KEY = 'umsw.connected.last-build-marker'
const PENDING_BOOTSTRAP_KEY = 'umsw.connected.pending-cloud-bootstrap'
const NATIVE_SW_CLEANUP_KEY = 'native-sw-cleanup-complete'

const CACHE_SCOPES = [
  'reference-cache',
  'masters',
  'settings',
  'dlr-records',
  'user-substation-mappings',
  'attendance-documents',
  'notice-board',
  'report-snapshots',
  'feedback-entries',
  'audit-events',
  'asset-master',
  'asset-history',
]

function getStorage() {
  if (typeof window === 'undefined') {
    return null
  }
  return window.localStorage
}

function readStoredVersionInfo() {
  const storage = getStorage()
  if (!storage) {
    return {
      versionName: '',
      versionCode: 0,
      schemaVersion: 0,
      buildMarker: '',
    }
  }

  return {
    versionName: String(storage.getItem(VERSION_NAME_KEY) || '').trim(),
    versionCode: Number.parseInt(String(storage.getItem(VERSION_CODE_KEY) || ''), 10) || 0,
    schemaVersion: Number.parseInt(String(storage.getItem(SCHEMA_VERSION_KEY) || ''), 10) || 0,
    buildMarker: String(storage.getItem(BUILD_MARKER_KEY) || '').trim(),
  }
}

function writeStoredVersionInfo(info) {
  const storage = getStorage()
  if (!storage) {
    return
  }
  storage.setItem(VERSION_NAME_KEY, String(info.versionName || ''))
  storage.setItem(VERSION_CODE_KEY, String(info.versionCode || 0))
  storage.setItem(SCHEMA_VERSION_KEY, String(info.schemaVersion || 0))
  storage.setItem(BUILD_MARKER_KEY, String(info.buildMarker || ''))
}

export async function resolveCurrentAppVersionInfo() {
  const fallback = {
    versionName: APP_VERSION_NAME,
    versionCode: APP_VERSION_CODE,
    schemaVersion: IDB_SCHEMA_VERSION,
    buildMarker: String(import.meta.env.VITE_APP_BUILD_PROFILE || import.meta.env.MODE || '').trim(),
    source: 'bundle',
  }

  if (!Capacitor.isNativePlatform()) {
    return fallback
  }

  try {
    const info = await App.getInfo()
    return {
      versionName: String(info?.version || APP_VERSION_NAME).trim() || APP_VERSION_NAME,
      versionCode: Number.parseInt(String(info?.build || APP_VERSION_CODE), 10) || APP_VERSION_CODE,
      schemaVersion: IDB_SCHEMA_VERSION,
      buildMarker: fallback.buildMarker,
      source: 'native',
    }
  } catch {
    return fallback
  }
}

export function detectAppUpdate(previous, current) {
  if (!previous.versionName && !previous.versionCode && !previous.schemaVersion) {
    return { changed: false, firstRun: true, reasons: [] }
  }

  const reasons = []
  if (previous.versionCode && current.versionCode && previous.versionCode !== current.versionCode) {
    reasons.push('version-code')
  }
  if (
    previous.versionName &&
    current.versionName &&
    previous.versionName !== current.versionName
  ) {
    reasons.push('version-name')
  }
  if (
    previous.schemaVersion &&
    current.schemaVersion &&
    previous.schemaVersion !== current.schemaVersion
  ) {
    reasons.push('schema-version')
  }

  return {
    changed: reasons.length > 0,
    firstRun: false,
    reasons,
  }
}

export function markPendingCloudBootstrap() {
  const storage = getStorage()
  if (storage) {
    storage.setItem(PENDING_BOOTSTRAP_KEY, '1')
  }
}

export function consumePendingCloudBootstrap() {
  const storage = getStorage()
  if (!storage) {
    return false
  }
  const pending = storage.getItem(PENDING_BOOTSTRAP_KEY) === '1'
  if (pending) {
    storage.removeItem(PENDING_BOOTSTRAP_KEY)
  }
  return pending
}

export function peekPendingCloudBootstrap() {
  const storage = getStorage()
  return storage?.getItem(PENDING_BOOTSTRAP_KEY) === '1'
}

async function clearWebShellCache() {
  if (typeof window === 'undefined') {
    return { serviceWorkers: 0, caches: 0 }
  }

  const storage = getStorage()
  storage?.removeItem(NATIVE_SW_CLEANUP_KEY)

  let serviceWorkers = 0
  let cachesCleared = 0

  if ('serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations()
    serviceWorkers = registrations.length
    await Promise.all(registrations.map((registration) => registration.unregister()))
  }

  if ('caches' in window) {
    const cacheKeys = await caches.keys()
    cachesCleared = cacheKeys.length
    await Promise.all(cacheKeys.map((cacheKey) => caches.delete(cacheKey)))
  }

  return { serviceWorkers, caches: cachesCleared }
}

async function checkAuthSessionCache() {
  const user = firebaseAuth?.currentUser
  if (!user) {
    return { hasUser: false, tokenValid: false, signedOut: false }
  }

  const offline = typeof navigator !== 'undefined' && navigator.onLine === false

  try {
    const token = await ensureFirebaseIdToken(user, { forceRefresh: !offline })
    if (token) {
      return { hasUser: true, tokenValid: true, signedOut: false }
    }
  } catch {
    // Fall through to sign-out below.
  }

  if (offline) {
    return { hasUser: true, tokenValid: false, signedOut: false, offline: true }
  }

  try {
    const { signOut } = await import('firebase/auth')
    await signOut(firebaseAuth)
  } catch {
    // Ignore sign-out failures; bootstrap will treat user as logged out.
  }

  return { hasUser: true, tokenValid: false, signedOut: true }
}

function clearSessionStorageCache() {
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return
  }
  try {
    window.sessionStorage.clear()
  } catch {
    // Ignore storage failures.
  }
}

function clearWorkspaceReferenceCache() {
  writeScope('reference-cache', { substations: [], employees: [], updatedAt: '' })

  for (const scope of CACHE_SCOPES) {
    if (scope === 'reference-cache') {
      continue
    }
    const storage = getStorage()
    if (storage) {
      storage.removeItem(`umsw.v1.${scope}`)
    }
  }
}

async function clearBootstrapAndSyncMeta() {
  await Promise.all([
    idbDeleteMetaByPrefix('bootstrap_cursor:'),
    idbDeleteMetaByPrefix('sync_cursor:'),
  ])
}

async function clearTempSyncState() {
  await idbCleanupSyncedOutbox(0)
}

async function ensureIndexedDbSchemaCompatibility() {
  await openOfflineDb()
}

async function runRepairSteps() {
  const shell = await clearWebShellCache()
  console.info('[connected:auth-cache-check]', { stage: 'start' })
  const auth = await checkAuthSessionCache()
  console.info('[connected:auth-cache-check]', auth)

  clearSessionStorageCache()
  clearWorkspaceReferenceCache()
  await clearBootstrapAndSyncMeta()
  await clearTempSyncState()
  await ensureIndexedDbSchemaCompatibility()

  return { shell, auth }
}

export async function repairAppAfterUpdate({ reason = 'manual' } = {}) {
  if (!isConnectedAppProfile) {
    return { ok: false, skipped: true, reason: 'not-connected' }
  }

  console.info('[connected:migration:start]', { reason, manual: reason === 'manual' })

  try {
    const repair = await runRepairSteps()
    markPendingCloudBootstrap()
    console.info('[connected:workspace-refresh]', { scheduled: true, reason })
    console.info('[connected:migration:complete]', { reason, repair })
    return { ok: true, pendingCloudBootstrap: true, repair }
  } catch (error) {
    console.error('[connected:migration:error]', {
      reason,
      message: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}

export async function runConnectedUpdateMigrationIfNeeded() {
  if (!isConnectedAppProfile) {
    return { ok: true, skipped: true }
  }

  const previous = readStoredVersionInfo()
  const current = await resolveCurrentAppVersionInfo()
  const update = detectAppUpdate(previous, current)

  if (update.firstRun) {
    writeStoredVersionInfo(current)
    return { ok: true, firstRun: true, current }
  }

  if (!update.changed) {
    return { ok: true, changed: false, current }
  }

  console.info('[connected:update-detected]', {
    previous,
    current,
    reasons: update.reasons,
  })
  console.info('[connected:migration:start]', { reasons: update.reasons })

  try {
    const repair = await runRepairSteps()
    markPendingCloudBootstrap()
    writeStoredVersionInfo(current)
    console.info('[connected:workspace-refresh]', {
      scheduled: true,
      reasons: update.reasons,
    })
    console.info('[connected:migration:complete]', {
      reasons: update.reasons,
      repair,
    })
    return { ok: true, changed: true, reasons: update.reasons, repair, pendingCloudBootstrap: true }
  } catch (error) {
    console.error('[connected:migration:error]', {
      reasons: update.reasons,
      message: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}

export function readConnectedMigrationStateForDebug() {
  return {
    stored: readStoredVersionInfo(),
    pendingCloudBootstrap: peekPendingCloudBootstrap(),
    referenceCacheEmpty: !(readScope('reference-cache', {})?.substations || []).length,
  }
}
