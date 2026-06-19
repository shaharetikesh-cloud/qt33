import {
  idbCleanupSyncedOutbox,
  idbGetMeta,
  idbRequeueFailedOutbox,
  idbRequeueOutboxByStatus,
  idbGetOutboxBlockedRecordKeys,
  idbGetSyncCounts,
  idbListOutbox,
  idbListPendingOutbox,
  idbPutRecord,
  idbSetMeta,
  idbUpdateOutboxStatus,
} from './indexedDb'
import {
  getSupabaseAccessToken,
  getSupabaseAuthDiagnostics,
  hasSupabaseAccessTokenProvider,
  supabase,
  supabaseUsesAccessTokenAuth,
} from './supabase'
import { firebaseAuth } from './firebase'
import { ensureFirebaseIdToken, waitForSupabaseAccessToken } from './authSession'
import { isWebAppProfile } from './appProfile'
import {
  buildImportOwnershipContext,
  extractRowOwnershipForDiagnostics,
  normalizePayloadForOwnership,
  repairPendingImportOwnership,
  resolveSubstationNameForProfile,
} from './importOwnershipRepair'
import { toErpIdbRecord } from './dlrRecordNormalize'
import { normalizeAccessRole } from './substationAccess'

const listeners = new Set()
let syncInFlight = false
let syncTimer = null
let cloudSyncAvailable = null
let cloudProbeInFlight = null
let cloudProbeAuthBackoffUntil = 0
let cloudProbeAuthFailureCount = 0
let realtimeChannels = []
let realtimeFlushTimer = null
let boundSyncProfile = null
let syncAuthBound = false
let syncPaused = false
let syncPauseReason = ''
let auth401Latch = false
let pendingAuthResume = false
let loginStabilized = false
let rlsRepairAttempted = false
let rlsDiagnosticLogged = false
const realtimeChangedScopes = new Set()
const REALTIME_FLUSH_DEBOUNCE_MS = 450
const REALTIME_BATCH_LIMIT = 12
const SYNCED_OUTBOX_RETENTION_MS = 24 * 60 * 60 * 1000

export const SYNC_PAUSE_REASONS = {
  AUTH_SESSION_MISSING: 'AUTH_SESSION_MISSING',
  AUTH_401: 'AUTH_401',
  AUTH_403: 'AUTH_403',
  RLS_403: 'RLS_403',
  LOGIN_REQUIRED: 'LOGIN_REQUIRED',
  PROFILE_SETUP_REQUIRED: 'PROFILE_SETUP_REQUIRED',
  SYNC_INITIALIZING: 'SYNC_INITIALIZING',
  SYNC_AUTH_CLIENT_MODE_ERROR: 'SYNC_AUTH_CLIENT_MODE_ERROR',
}

const NON_AUTH_PAUSE_REASONS = new Set([
  SYNC_PAUSE_REASONS.PROFILE_SETUP_REQUIRED,
  SYNC_PAUSE_REASONS.SYNC_INITIALIZING,
])

const SYNC_PAUSE_MESSAGES = {
  [SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING]:
    'Sync paused: login session not attached to sync engine. Please refresh or login again.',
  [SYNC_PAUSE_REASONS.AUTH_401]:
    'Sync paused: login session not attached to sync engine. Please refresh or login again.',
  [SYNC_PAUSE_REASONS.AUTH_403]:
    'Sync paused: substation access policy blocked cloud sync (HTTP 403).',
  [SYNC_PAUSE_REASONS.RLS_403]:
    'Sync paused: imported records need substation ownership repair.',
  [SYNC_PAUSE_REASONS.LOGIN_REQUIRED]:
    'Sync paused: login required for cloud sync.',
  [SYNC_PAUSE_REASONS.PROFILE_SETUP_REQUIRED]:
    'Cloud sync is waiting for profile setup (substation assignment or approval).',
  [SYNC_PAUSE_REASONS.SYNC_INITIALIZING]:
    'Cloud sync is starting…',
  [SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR]:
    'Sync paused: cloud auth client mode mismatch. Please refresh or login again.',
}

function isAuthPauseReason(reason = '') {
  const normalized = String(reason || '').trim()
  return Boolean(normalized) && !NON_AUTH_PAUSE_REASONS.has(normalized)
}

export function isSyncPauseAuthError(reason = '') {
  return isAuthPauseReason(reason)
}

let syncAuthProvider = null

export function setSyncAuthProvider(provider) {
  syncAuthProvider = provider || null
}

const syncState = {
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  pending: 0,
  failed: 0,
  authErrors: 0,
  synced: 0,
  syncing: false,
  conflicts: 0,
  lastSyncAt: '',
  runTotal: 0,
  runProcessed: 0,
  runPulled: 0,
  runPushed: 0,
  health: 'healthy',
  firebaseJwtAccepted: null,
  realtimeConnected: false,
  realtimePauseReason: '',
  lastError: '',
  lastConflictAt: '',
  pauseReason: '',
  pauseMessage: '',
  lastAuthStatusCode: 0,
  authBound: false,
}

function normalizeSyncCursor(cursorValue) {
  const fallback = '1970-01-01T00:00:00.000Z'
  const parsed = Date.parse(String(cursorValue || ''))
  if (!Number.isFinite(parsed)) {
    return fallback
  }
  // Guard against device clock drift that writes cursor into future and blocks pulls.
  if (parsed > Date.now() + 5 * 60 * 1000) {
    return fallback
  }
  return new Date(parsed).toISOString()
}

function isMissingErpRecordsError(error) {
  const status = Number(error?.status || error?.statusCode || 0)
  const code = String(error?.code || '').toUpperCase()
  const message = String(error?.message || '').toLowerCase()
  return (
    status === 404 ||
    code === '42P01' ||
    code === 'PGRST205' ||
    message.includes("could not find the table 'public.erp_records'") ||
    (message.includes('relation') &&
      message.includes('erp_records') &&
      message.includes('does not exist'))
  )
}

function getSyncErrorStatus(error) {
  const direct = Number(error?.status || error?.statusCode || 0)
  if (direct) {
    return direct
  }

  const code = String(error?.code || '').toUpperCase()
  if (code === 'PGRST301' || code === '401') {
    return 401
  }
  if (code === '42501' || code === '403') {
    return 403
  }

  const message = String(error?.message || error?.details || error?.hint || '').toLowerCase()
  if (
    message.includes('jwt') ||
    message.includes('not authenticated') ||
    message.includes('invalid token') ||
    message.includes('missing authorization')
  ) {
    return 401
  }
  if (message.includes('row-level security') || message.includes('permission denied')) {
    return 403
  }
  if (/\b401\b/.test(message)) {
    return 401
  }
  if (/\b403\b/.test(message)) {
    return 403
  }

  return 0
}

function isAuth401SyncError(error) {
  return getSyncErrorStatus(error) === 401
}

function isAuth403SyncError(error) {
  const status = getSyncErrorStatus(error)
  const code = String(error?.code || '').toUpperCase()
  return status === 403 || code === '42501'
}

function isAuthorizationSyncError(error) {
  return isAuth401SyncError(error) || isAuth403SyncError(error)
}

function isAccessTokenClientAuthError(error) {
  const message = String(error?.message || error || '').toLowerCase()
  return message.includes('accesstoken option') && message.includes('getsession')
}

function classifyAuthSyncError(error) {
  if (isAccessTokenClientAuthError(error)) {
    return SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR
  }
  if (isAuth401SyncError(error)) {
    return SYNC_PAUSE_REASONS.AUTH_401
  }
  if (isAuth403SyncError(error)) {
    return SYNC_PAUSE_REASONS.RLS_403
  }
  return ''
}

function pauseSyncForAuthBlock(reason, error) {
  if (auth401Latch && syncPauseReason === reason) {
    return
  }
  auth401Latch = true
  const statusCode = getSyncErrorStatus(error) || (reason === SYNC_PAUSE_REASONS.RLS_403 ? 403 : 401)
  pauseSync(reason, {
    statusCode,
    message: SYNC_PAUSE_MESSAGES[reason] || syncState.lastError,
  })
  console.warn('[sync] paused-auth-block', {
    reason,
    status: statusCode,
    message: String(error?.message || ''),
  })
}

function handleSyncEngineError(error, context = 'sync') {
  const reason = classifyAuthSyncError(error)
  const message = error instanceof Error ? error.message : String(error || 'Sync error')
  console.warn('[sync] engine-error', { context, reason: reason || 'unknown', message })

  if (reason === SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR) {
    pauseSyncForAuthBlock(reason, error)
    return false
  }
  if (reason === SYNC_PAUSE_REASONS.AUTH_401) {
    pauseSyncForAuth401(error)
    return false
  }
  if (reason === SYNC_PAUSE_REASONS.RLS_403) {
    pauseSyncForAuthBlock(reason, error)
    return false
  }

  if (isAccessTokenClientAuthError(error)) {
    pauseSyncForAuthBlock(SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR, error)
    return false
  }

  syncState.lastError = message
  emitSyncState()
  return false
}

export function isProfileSyncReady(profile) {
  if (!profile) {
    return false
  }
  if (profile.is_active !== true) {
    return false
  }
  if (String(profile.approval_status || '').trim().toLowerCase() !== 'approved') {
    return false
  }
  if (!profile.id || !profile.role) {
    return false
  }
  const role = String(profile.role || '').trim().toLowerCase()
  const globalRoles = new Set(['owner', 'main_admin', 'super_admin'])
  if (!globalRoles.has(role) && !String(profile.substation_id || '').trim()) {
    return false
  }
  return true
}

export function isSyncEnginePaused() {
  return syncPaused
}

export function getSyncPauseState() {
  return {
    paused: syncPaused,
    reason: syncPauseReason,
    message: syncState.pauseMessage,
    lastAuthStatusCode: syncState.lastAuthStatusCode,
  }
}

async function tryReadSupabaseAuthSession() {
  if (supabaseUsesAccessTokenAuth || !supabase?.auth?.getSession) {
    return null
  }
  const { data, error } = await supabase.auth.getSession()
  if (error) {
    if (isAccessTokenClientAuthError(error)) {
      throw error
    }
    return null
  }
  return data?.session || null
}

async function getSyncAuthState({ forceRefresh = false, waitForToken = false } = {}) {
  const authMode = supabaseUsesAccessTokenAuth ? 'accessToken-client' : 'supabase-auth'
  const diagnostics = getSupabaseAuthDiagnostics()
  const firebaseUser = firebaseAuth?.currentUser
  const profile = syncAuthProvider?.getProfile?.() || boundSyncProfile || null
  const providerAuthenticated = Boolean(syncAuthProvider?.isAuthenticated?.())

  let authUserId = String(
    syncAuthProvider?.getAuthUserId?.() ||
      diagnostics.userId ||
      firebaseUser?.uid ||
      profile?.auth_user_id ||
      profile?.firebase_uid ||
      '',
  ).trim()

  let tokenExpiresAt = ''
  try {
    if (syncAuthProvider?.getTokenExpiresAt) {
      tokenExpiresAt = await syncAuthProvider.getTokenExpiresAt({ forceRefresh })
    } else if (firebaseUser) {
      const tokenResult = await firebaseUser.getIdTokenResult()
      tokenExpiresAt = tokenResult?.expirationTime || ''
    }
  } catch {
    tokenExpiresAt = ''
  }

  let supabaseSession = null
  if (!supabaseUsesAccessTokenAuth) {
    supabaseSession = await tryReadSupabaseAuthSession()
    if (!authUserId) {
      authUserId = String(supabaseSession?.user?.id || '').trim()
    }
    if (!tokenExpiresAt && supabaseSession?.expires_at) {
      tokenExpiresAt = new Date(supabaseSession.expires_at * 1000).toISOString()
    }
  }

  const resolveToken = async () => {
    if (syncAuthProvider?.getAccessToken) {
      const providerToken = await syncAuthProvider.getAccessToken({ forceRefresh })
      if (providerToken) {
        return providerToken
      }
    }
    const providerToken = await getSupabaseAccessToken({ forceRefresh })
    if (providerToken) {
      return providerToken
    }
    return ensureFirebaseIdToken(firebaseUser, { forceRefresh })
  }

  let accessToken = null
  if (waitForToken) {
    accessToken =
      (await waitForSupabaseAccessToken({ forceRefresh })) ||
      (await resolveToken()) ||
      null
  } else {
    accessToken = (await resolveToken()) || null
  }

  if (!accessToken && !supabaseUsesAccessTokenAuth && supabaseSession?.access_token) {
    accessToken = normalizeAuthTokenValue(supabaseSession.access_token)
  }

  const isAuthenticated =
    providerAuthenticated || Boolean(firebaseUser) || Boolean(supabaseSession?.user)
  const hasAccessTokenProvider = hasSupabaseAccessTokenProvider()

  return {
    authMode,
    isAuthenticated,
    authUserId,
    accessToken,
    tokenExpiresAt,
    profile,
    hasSession: Boolean(isAuthenticated && authUserId && accessToken),
    hasFirebaseUser: diagnostics.hasFirebaseUser,
    hasSupabaseSession: Boolean(supabaseSession),
    hasAccessTokenProvider,
    clientModeError: false,
  }
}

async function safeGetSyncAuthState(options = {}) {
  try {
    return await getSyncAuthState(options)
  } catch (error) {
    if (isAccessTokenClientAuthError(error)) {
      return {
        authMode: 'accessToken-client',
        isAuthenticated: false,
        authUserId: '',
        accessToken: null,
        tokenExpiresAt: '',
        profile: boundSyncProfile,
        hasSession: false,
        hasFirebaseUser: getSupabaseAuthDiagnostics().hasFirebaseUser,
        hasSupabaseSession: false,
        hasAccessTokenProvider: hasSupabaseAccessTokenProvider(),
        clientModeError: true,
        errorReason: SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR,
      }
    }
    throw error
  }
}

export async function getSyncAuthStateSnapshot(options = {}) {
  return safeGetSyncAuthState(options)
}

function normalizeAuthTokenValue(token) {
  const value = String(token || '').trim()
  return value || null
}

function pauseSync(reason, { statusCode = 0, message = '' } = {}) {
  syncPaused = true
  syncPauseReason = reason
  syncState.pauseReason = reason
  syncState.pauseMessage = message || SYNC_PAUSE_MESSAGES[reason] || syncState.lastError || ''
  syncState.lastAuthStatusCode = statusCode
  syncState.realtimePauseReason = isAuthPauseReason(reason) ? reason : 'PAUSED'
  syncState.lastError = syncState.pauseMessage
  syncState.health = isAuthPauseReason(reason) ? 'auth_error' : 'waiting'
  clearRealtimeChannels()
  emitSyncState()
}

function clearSyncPause({ keepAuth401Latch = false } = {}) {
  syncPaused = false
  syncPauseReason = ''
  syncState.pauseReason = ''
  syncState.pauseMessage = ''
  syncState.lastAuthStatusCode = 0
  syncState.realtimePauseReason = ''
  if (!keepAuth401Latch) {
    auth401Latch = false
  }
}

export function bindSyncAuthContext({ profile } = {}) {
  boundSyncProfile = profile || null
  syncAuthBound = isProfileSyncReady(boundSyncProfile)
  syncState.authBound = syncAuthBound
  if (!profile) {
    pauseSync(SYNC_PAUSE_REASONS.LOGIN_REQUIRED)
    return false
  }
  if (!syncAuthBound) {
    pauseSync(SYNC_PAUSE_REASONS.PROFILE_SETUP_REQUIRED)
    return false
  }
  clearSyncPause()
  cloudSyncAvailable = null
  cloudProbeAuthBackoffUntil = 0
  cloudProbeAuthFailureCount = 0
  emitSyncState()
  return true
}

export function stopSyncEngine() {
  boundSyncProfile = null
  syncAuthBound = false
  syncState.authBound = false
  loginStabilized = false
  rlsRepairAttempted = false
  rlsDiagnosticLogged = false
  pendingAuthResume = false
  if (syncTimer) {
    clearTimeout(syncTimer)
    syncTimer = null
  }
  cloudSyncAvailable = null
  cloudProbeAuthBackoffUntil = 0
  cloudProbeAuthFailureCount = 0
  auth401Latch = false
  pauseSync(SYNC_PAUSE_REASONS.LOGIN_REQUIRED)
}

function pauseSyncForAuth401(error) {
  if (auth401Latch) {
    return
  }
  auth401Latch = true
  const statusCode = getSyncErrorStatus(error) || 401
  pauseSync(SYNC_PAUSE_REASONS.AUTH_401, {
    statusCode,
    message: SYNC_PAUSE_MESSAGES[SYNC_PAUSE_REASONS.AUTH_401],
  })
  console.warn('[sync] paused-auth-401', {
    status: statusCode,
    code: String(error?.code || ''),
    message: String(error?.message || ''),
  })
}

async function logSyncAuthSummary(context = {}) {
  try {
    const state = await safeGetSyncAuthState({ waitForToken: false })
    const pending = await idbListPendingOutbox(1)
    const profile = state.profile || boundSyncProfile || {}
    console.info('[sync:auth]', {
      context,
      authMode: state.authMode,
      isAuthenticated: state.isAuthenticated,
      authUserId: state.authUserId,
      profileId: profile.id || '',
      role: profile.role || '',
      substationId: profile.substation_id || '',
      hasAccessTokenProvider: state.hasAccessTokenProvider,
      hasSession: state.hasSession,
      tokenExpiresAt: state.tokenExpiresAt || '',
      pendingCount: syncState.pending,
      firstPendingRecordId: pending[0]?.id || '',
      pauseReason: syncPauseReason || '',
      lastAuthStatusCode: syncState.lastAuthStatusCode || 0,
      clientModeError: state.clientModeError,
    })
  } catch (error) {
    handleSyncEngineError(error, 'log_sync_auth_summary')
  }
}

async function assertSyncAuthReady(context = 'erp_records_write') {
  try {
    const session = await safeGetSyncAuthState({ waitForToken: true })
    if (session.clientModeError || session.errorReason) {
      pauseSyncForAuthBlock(
        SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR,
        new Error('Supabase accessToken client cannot use auth.getSession()'),
      )
      await logSyncAuthSummary({ context, reason: SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR })
      return { ok: false, reason: SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR, session }
    }
    if (supabaseUsesAccessTokenAuth && !session.hasAccessTokenProvider) {
      pauseSync(SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING)
      await logSyncAuthSummary({ context, reason: 'missing_access_token_provider' })
      return { ok: false, reason: SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING, session }
    }
    if (!session.isAuthenticated || !session.authUserId) {
      pauseSync(SYNC_PAUSE_REASONS.LOGIN_REQUIRED)
      return { ok: false, reason: SYNC_PAUSE_REASONS.LOGIN_REQUIRED, session }
    }
    if (!session.hasSession || !session.accessToken) {
      pauseSync(SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING)
      await logSyncAuthSummary({ context, reason: SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING })
      return { ok: false, reason: SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING, session }
    }
    if (!syncAuthBound || !isProfileSyncReady(boundSyncProfile)) {
      if (session.isAuthenticated && session.authUserId) {
        pauseSync(SYNC_PAUSE_REASONS.PROFILE_SETUP_REQUIRED)
        return { ok: false, reason: SYNC_PAUSE_REASONS.PROFILE_SETUP_REQUIRED, session }
      }
      pauseSync(SYNC_PAUSE_REASONS.LOGIN_REQUIRED)
      return { ok: false, reason: SYNC_PAUSE_REASONS.LOGIN_REQUIRED, session }
    }
    if (syncPaused && auth401Latch) {
      return { ok: false, reason: syncPauseReason || SYNC_PAUSE_REASONS.AUTH_401, session }
    }
    return { ok: true, session }
  } catch (error) {
    handleSyncEngineError(error, context)
    const session = await safeGetSyncAuthState()
    return {
      ok: false,
      reason: classifyAuthSyncError(error) || SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING,
      session,
    }
  }
}

export async function verifySyncAuthPath() {
  try {
    const session = await safeGetSyncAuthState({ waitForToken: true, forceRefresh: true })
    const profile = session.profile || boundSyncProfile || {}
    if (session.clientModeError) {
      return {
        session,
        profileId: profile.id || '',
        role: profile.role || '',
        substationId: profile.substation_id || '',
        selectOk: false,
        selectStatus: 0,
        selectError: 'accessToken client mode',
        upsertOk: false,
        upsertStatus: 0,
        upsertError: 'accessToken client mode',
      }
    }
    const probe = supabase
      ? await supabase.from('erp_records').select('id').limit(1)
      : { data: null, error: { message: 'Supabase not configured', status: 0 } }
    const selectStatus = getSyncErrorStatus(probe.error)
    let upsertOk = null
    let upsertStatus = 0
    let upsertError = ''

    if (supabase && session.hasSession && session.accessToken && isProfileSyncReady(profile)) {
      const probeId = `sync-auth-probe-${profile.id || 'user'}`
      const { error: upsertProbeError } = await supabase
        .from('erp_records')
        .upsert(
          {
            id: probeId,
            scope: 'sync-auth-probe',
            payload: { probe: true, at: new Date().toISOString() },
            updated_at: new Date().toISOString(),
            client_updated_at: new Date().toISOString(),
            updated_by: session.authUserId || null,
            substation_id: profile.substation_id || null,
            owner_user_id: session.authUserId || null,
            version: 1,
            deleted: true,
          },
          { onConflict: 'id' },
        )
      upsertOk = !upsertProbeError
      upsertStatus = getSyncErrorStatus(upsertProbeError)
      upsertError = upsertProbeError?.message || ''
    }

    return {
      session,
      profileId: profile.id || '',
      role: profile.role || '',
      substationId: profile.substation_id || '',
      selectOk: !probe.error,
      selectStatus,
      selectError: probe.error?.message || '',
      upsertOk,
      upsertStatus,
      upsertError,
    }
  } catch (error) {
    handleSyncEngineError(error, 'verify_sync_auth_path')
    return {
      session: await safeGetSyncAuthState(),
      selectOk: false,
      selectStatus: getSyncErrorStatus(error),
      selectError: error instanceof Error ? error.message : 'verify failed',
      upsertOk: false,
      upsertStatus: getSyncErrorStatus(error),
      upsertError: error instanceof Error ? error.message : 'verify failed',
    }
  }
}

function logStabilizePhase(phase, detail = {}) {
  console.info('[sync:stabilize:phase]', { phase, ...detail })
}

export async function stabilizeSyncForProfile(profile) {
  try {
    logStabilizePhase('auth')
    bindSyncAuthContext({ profile })
    if (!isProfileSyncReady(profile)) {
      return false
    }
    const role = normalizeAccessRole(profile?.role)
    if (role !== 'super_admin') {
      logStabilizePhase('bootstrap', { step: 'ownership-repair' })
      const substationName = await resolveSubstationNameForProfile(profile)
      await repairPendingImportOwnership(profile, { substationName })
    }

    const session = await safeGetSyncAuthState({ forceRefresh: true, waitForToken: true })
    if (session.clientModeError) {
      pauseSyncForAuthBlock(
        SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR,
        new Error('accessToken client auth mode'),
      )
      return false
    }
    if (!session.hasSession || !session.accessToken) {
      pauseSync(SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING)
      await logSyncAuthSummary({ context: 'stabilize_sync_for_profile' })
      return false
    }

    loginStabilized = true

    logStabilizePhase('bootstrap', { role })
    try {
      const cloudBootstrap = await import('./cloudBootstrap')
      const bootstrapFn = cloudBootstrap?.bootstrapCloudWorkspaceForProfile
      if (typeof bootstrapFn !== 'function') {
        throw new TypeError('bootstrapCloudWorkspaceForProfile is not a function')
      }
      await bootstrapFn(profile, { force: false })
    } catch (bootstrapError) {
      console.warn('[sync:stabilize:phase]', {
        phase: 'bootstrap',
        failed: true,
        message: bootstrapError instanceof Error ? bootstrapError.message : String(bootstrapError),
      })
    }

    clearSyncPause()
    cloudSyncAvailable = null
    cloudProbeAuthBackoffUntil = 0
    cloudProbeAuthFailureCount = 0
    auth401Latch = false
    pendingAuthResume = true

    logStabilizePhase('verify')
    try {
      if (isWebAppProfile()) {
        const verify = await verifySyncAuthPath()
        if (verify.selectStatus === 401 || verify.upsertStatus === 401) {
          pauseSyncForAuth401({
            status: verify.upsertStatus || verify.selectStatus,
            message: verify.upsertError || verify.selectError || 'Unauthorized',
          })
          return false
        }
        if (verify.selectStatus === 403 || verify.upsertStatus === 403) {
          pauseSyncForAuthBlock(SYNC_PAUSE_REASONS.RLS_403, {
            status: verify.upsertStatus || verify.selectStatus,
            message: verify.upsertError || verify.selectError || 'Forbidden',
          })
          return false
        }
      }
    } catch (verifyError) {
      console.warn('[sync:stabilize:phase]', {
        phase: 'verify',
        failed: true,
        message: verifyError instanceof Error ? verifyError.message : String(verifyError),
      })
    }

    logStabilizePhase('schedule')
    scheduleSync(120)
    return true
  } catch (error) {
    return handleSyncEngineError(error, 'stabilize_sync_for_profile')
  }
}

export function handleSyncAuthEvent(event, options = {}) {
  const normalized = String(event || '').trim().toUpperCase()
  if (normalized === 'SIGNED_OUT' || normalized === 'LOGOUT') {
    stopSyncEngine()
    return
  }

  if (options.profile) {
    bindSyncAuthContext({ profile: options.profile })
  }

  if (
    normalized === 'SIGNED_IN' ||
    normalized === 'TOKEN_REFRESHED' ||
    normalized === 'USER_UPDATED' ||
    normalized === 'LOGIN_STABILIZED' ||
    normalized === 'INITIAL_SESSION'
  ) {
    if (!boundSyncProfile) {
      return
    }

    if (normalized === 'LOGIN_STABILIZED' || normalized === 'SIGNED_IN' || normalized === 'INITIAL_SESSION') {
      void stabilizeSyncForProfile(boundSyncProfile)
      return
    }

    if (!syncAuthBound || !isProfileSyncReady(boundSyncProfile)) {
      return
    }

    clearSyncPause({ keepAuth401Latch: false })
    cloudSyncAvailable = null
    cloudProbeAuthBackoffUntil = 0
    pendingAuthResume = true
    void safeGetSyncAuthState({ forceRefresh: true, waitForToken: true })
      .then((session) => {
        if (session.clientModeError) {
          pauseSyncForAuthBlock(
            SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR,
            new Error('accessToken client auth mode'),
          )
          return
        }
        if (!session.hasSession || !session.accessToken) {
          pauseSync(SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING)
          return
        }
        if (loginStabilized && !syncPaused) {
          scheduleSync(120)
        }
      })
      .catch((error) => {
        handleSyncEngineError(error, 'token_refreshed')
      })
    return
  }

  if (normalized === 'PASSWORD_RECOVERY') {
    return
  }

  if (pendingAuthResume && syncAuthBound && loginStabilized && !syncPaused) {
    scheduleSync(120)
  }
}

async function canRunCloudSync() {
  const session = await safeGetSyncAuthState()
  if (session.clientModeError) {
    return {
      ...getSupabaseAuthDiagnostics(),
      hasFirebaseToken: false,
      hasToken: false,
      tokenExpiresAt: '',
      ready: false,
      clientModeError: true,
    }
  }
  return {
    ...getSupabaseAuthDiagnostics(),
    hasFirebaseToken: Boolean(session.accessToken),
    hasToken: Boolean(session.accessToken),
    tokenExpiresAt: session.tokenExpiresAt,
    ready:
      syncAuthBound &&
      isProfileSyncReady(boundSyncProfile) &&
      session.hasSession &&
      Boolean(session.accessToken) &&
      !syncPaused,
  }
}

async function ensureCloudSyncAvailability() {
  if (!supabase) {
    return false
  }
  const now = Date.now()
  if (cloudProbeAuthBackoffUntil > now) {
    return false
  }
  if (cloudSyncAvailable !== null) {
    return cloudSyncAvailable
  }
  const authStatus = await canRunCloudSync()
  if (!authStatus.ready) {
    return false
  }
  if (cloudProbeInFlight) {
    return cloudProbeInFlight
  }
  cloudProbeInFlight = (async () => {
    const { error } = await supabase.from('erp_records').select('id', { head: true, count: 'exact' })
    if (error) {
      if (isAuthorizationSyncError(error)) {
        syncState.firebaseJwtAccepted = false
        syncState.lastAuthStatusCode = getSyncErrorStatus(error)
        if (isAuth401SyncError(error)) {
          pauseSyncForAuth401(error)
        } else if (isAuth403SyncError(error)) {
          pauseSyncForAuthBlock(SYNC_PAUSE_REASONS.RLS_403, error)
        }
        cloudProbeAuthFailureCount += 1
        const backoffMs = Math.min(30_000 * (2 ** (cloudProbeAuthFailureCount - 1)), 5 * 60 * 1000)
        cloudProbeAuthBackoffUntil = Date.now() + backoffMs
        emitSyncState()
        console.info('[sync] cloud-probe-auth-rejected', {
          status: getSyncErrorStatus(error),
          backoffMs,
          pauseReason: syncPauseReason,
        })
      }
      cloudSyncAvailable = !isMissingErpRecordsError(error)
      return cloudSyncAvailable
    }
    syncState.firebaseJwtAccepted = true
    cloudProbeAuthFailureCount = 0
    cloudProbeAuthBackoffUntil = 0
    cloudSyncAvailable = true
    return true
  })()
  try {
    return await cloudProbeInFlight
  } finally {
    cloudProbeInFlight = null
  }
}

function emitSyncState() {
  for (const listener of listeners) {
    listener({ ...syncState })
  }
}

export function emitSyncStateSnapshot() {
  emitSyncState()
}

export function setOnlineState(nextOnline) {
  syncState.online = Boolean(nextOnline)
}

async function refreshCounters() {
  const counts = await idbGetSyncCounts()
  syncState.pending = counts.pending
  syncState.failed = counts.failed
  syncState.authErrors = counts.auth_errors || 0
  syncState.synced = counts.synced
  syncState.conflicts = counts.conflicts || 0
  syncState.health =
    syncPaused && (isAuthPauseReason(syncPauseReason) || syncState.authErrors > 0)
      ? 'auth_error'
      : syncPaused
        ? 'waiting'
        : syncState.authErrors > 0
          ? 'auth_error'
          : syncState.failed > 0
            ? 'degraded'
            : syncState.pending > 0
              ? 'pending'
              : 'healthy'
  emitSyncState()
}

export function getSyncUiPresentation(state = syncState, { session, profile, authBusy } = {}) {
  const authenticated = Boolean(
    session?.user ||
      profile?.id ||
      syncAuthProvider?.isAuthenticated?.(),
  )
  const profileReady = isProfileSyncReady(profile)
  const pauseReason = String(state.pauseReason || '').trim()
  const authPause = isAuthPauseReason(pauseReason)

  let tone = 'neutral'
  if (!state.online) {
    tone = 'neutral'
  } else if (state.syncing || pauseReason === SYNC_PAUSE_REASONS.SYNC_INITIALIZING) {
    tone = 'warning'
  } else if (state.health === 'auth_error' && authPause) {
    tone = 'error'
  } else if (state.health === 'degraded' || state.failed > 0 || state.conflicts > 0) {
    tone = 'error'
  } else if (state.health === 'pending' || state.health === 'waiting' || state.pending > 0) {
    tone = 'warning'
  } else if (state.health === 'healthy') {
    tone = 'success'
  }

  const healthLabel =
    !state.online
      ? 'Offline'
      : authBusy
        ? 'Checking session…'
        : !authenticated
          ? 'Sign in required'
          : !profileReady
            ? 'Profile setup required'
            : pauseReason === SYNC_PAUSE_REASONS.PROFILE_SETUP_REQUIRED
              ? 'Awaiting setup'
              : state.health === 'auth_error'
                ? pauseReason === SYNC_PAUSE_REASONS.RLS_403 ||
                    pauseReason === SYNC_PAUSE_REASONS.AUTH_403
                  ? 'Access restricted'
                  : pauseReason === SYNC_PAUSE_REASONS.AUTH_401
                    ? 'Session expired'
                    : 'Sync authentication issue'
                : state.conflicts > 0
                  ? `${state.conflicts} sync conflict${state.conflicts === 1 ? '' : 's'}`
                  : state.health === 'degraded'
                    ? 'Needs attention'
                    : state.health === 'pending' || state.pending > 0
                    ? state.syncing
                      ? 'Syncing'
                      : 'Pending upload'
                    : state.health === 'waiting'
                      ? 'Paused'
                      : 'Healthy'

  const realtimeLabel = !state.online
    ? 'Offline'
    : !loginStabilized
      ? 'Connecting'
      : state.realtimeConnected
        ? 'Connected'
        : pauseReason === SYNC_PAUSE_REASONS.PROFILE_SETUP_REQUIRED
          ? 'Waiting for setup'
          : syncPaused && authPause
            ? 'Disconnected'
            : 'Disconnected'

  const syncStatusLabel = !state.online
    ? 'Offline'
    : state.syncing
      ? 'Syncing'
      : syncPaused
        ? healthLabel
        : state.pending > 0
          ? `${state.pending} pending`
          : 'Up to date'

  const showLoginHint =
    !authenticated &&
    Boolean(state.pauseMessage) &&
    (pauseReason === SYNC_PAUSE_REASONS.LOGIN_REQUIRED ||
      pauseReason === SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING ||
      pauseReason === SYNC_PAUSE_REASONS.AUTH_401)

  const showSetupHint =
    authenticated &&
    (!profileReady ||
      pauseReason === SYNC_PAUSE_REASONS.PROFILE_SETUP_REQUIRED ||
      pauseReason === SYNC_PAUSE_REASONS.SYNC_INITIALIZING)

  return {
    tone,
    healthLabel,
    realtimeLabel,
    syncStatusLabel,
    showLoginHint,
    showSetupHint,
    showConflictHint: state.conflicts > 0,
    conflictCount: state.conflicts || 0,
    authenticated,
    profileReady,
  }
}

function listChangedFields(current = {}, incoming = {}) {
  const fields = new Set([...Object.keys(current), ...Object.keys(incoming)])
  return [...fields].filter((field) => JSON.stringify(current[field]) !== JSON.stringify(incoming[field]))
}

function buildErpRecordRow(operation, authReady, mergedPayload) {
  const profile = boundSyncProfile || {}
  const context = buildImportOwnershipContext(profile)
  const authUserId = String(authReady.session?.authUserId || context.authUserId || '').trim()
  const payload = normalizePayloadForOwnership(mergedPayload || {}, context)
  const substation_id = context.isGlobalAdmin
    ? String(
        context.substationId ||
          payload.substation_id ||
          payload.substationId ||
          '',
      ).trim() || null
    : String(context.substationId || '').trim() || null

  return {
    id: operation.id,
    scope: operation.entity_type || operation.scope,
    payload,
    updated_at: new Date().toISOString(),
    client_updated_at: operation.client_updated_at || operation.updated_at,
    updated_by: authUserId || null,
    device_id: operation.device_id || null,
    substation_id,
    owner_user_id: authUserId || null,
    version: Number(operation.version || 1),
    deleted: false,
  }
}

async function logPreSyncRlsDiagnostics(operation, row) {
  if (rlsDiagnosticLogged) {
    return
  }
  rlsDiagnosticLogged = true
  const profile = boundSyncProfile || {}
  const context = buildImportOwnershipContext(profile)
  const details = extractRowOwnershipForDiagnostics(operation, row, context)
  console.info('[sync:rls-pre-upsert]', details)
}

async function tryRepairImportOwnershipOnRls() {
  if (rlsRepairAttempted || !boundSyncProfile) {
    return { repaired: 0 }
  }
  rlsRepairAttempted = true
  const substationName = await resolveSubstationNameForProfile(boundSyncProfile)
  const result = await repairPendingImportOwnership(boundSyncProfile, { substationName })
  if (result.repaired > 0) {
    console.info('[sync] import-ownership-repair', result)
    clearSyncPause({ keepAuth401Latch: false })
    auth401Latch = false
    cloudSyncAvailable = null
    cloudProbeAuthBackoffUntil = 0
    rlsDiagnosticLogged = false
    await idbRequeueOutboxByStatus(['auth_error', 'failed'])
    scheduleSync(200)
  }
  return result
}

export async function repairImportOwnershipAndRetrySync() {
  if (!boundSyncProfile || !isProfileSyncReady(boundSyncProfile)) {
    return { repaired: 0, ok: false }
  }
  try {
    rlsRepairAttempted = false
    rlsDiagnosticLogged = false
    const substationName = await resolveSubstationNameForProfile(boundSyncProfile)
    const result = await repairPendingImportOwnership(boundSyncProfile, { substationName })
    clearSyncPause({ keepAuth401Latch: false })
    auth401Latch = false
    cloudSyncAvailable = null
    cloudProbeAuthBackoffUntil = 0
    loginStabilized = true
    await idbRequeueOutboxByStatus(['auth_error', 'failed'])
    scheduleSync(120)
    emitSyncState()
    return { ...result, ok: true }
  } catch (error) {
    handleSyncEngineError(error, 'repair_import_ownership')
    return { repaired: 0, ok: false }
  }
}

async function detectAndMergeConflict(existing, operation) {
  const existingPayload = existing?.payload || {}
  const incomingPayload = operation.payload || {}
  const changedFields = listChangedFields(existingPayload, incomingPayload)
  if (!existing) {
    return { conflict: false, mergedPayload: incomingPayload, mergedVersion: 1 }
  }

  const staleByServerTime =
    operation.base_server_updated_at &&
    existing.updated_at &&
    new Date(existing.updated_at).getTime() > new Date(operation.base_server_updated_at).getTime()

  if (!staleByServerTime) {
    return {
      conflict: false,
      mergedPayload: { ...existingPayload, ...incomingPayload },
      mergedVersion: Number(existing.version || 0) + 1,
    }
  }

  const serverMeta = existingPayload.__sync_meta || {}
  const serverDevice = serverMeta.device_id || existing.device_id || ''
  const overlap = changedFields.filter((field) => field !== '__sync_meta')

  if (!overlap.length || serverDevice === operation.device_id) {
    return {
      conflict: false,
      mergedPayload: { ...existingPayload, ...incomingPayload },
      mergedVersion: Number(existing.version || 0) + 1,
    }
  }

  return { conflict: true, mergedPayload: null, mergedVersion: Number(existing.version || 1) }
}

async function applyUpsert(operation) {
  const authReady = await assertSyncAuthReady('erp_records_upsert')
  if (!authReady.ok) {
    const authError = new Error(authReady.reason || SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING)
    authError.status = authReady.reason === SYNC_PAUSE_REASONS.AUTH_403 ? 403 : 401
    throw authError
  }
  await logSyncAuthSummary({ operation: 'upsert', recordId: operation.id })

  const { data: existing } = await supabase
    .from('erp_records')
    .select('id, payload, updated_at, version, device_id')
    .eq('id', operation.id)
    .maybeSingle()

  const mergeResult = await detectAndMergeConflict(existing, operation)
  if (mergeResult.conflict) {
    syncState.lastConflictAt = new Date().toISOString()
    await idbUpdateOutboxStatus(operation.queue_id, 'conflict', {
      retry_count: operation.retry_count || 0,
      last_error: 'Conflict detected: newer server write exists on overlapping fields.',
      next_retry_at: Date.now() + 5 * 60 * 1000,
    })
    return { applied: false, conflict: true }
  }

  const payload = {
    ...mergeResult.mergedPayload,
    __sync_meta: {
      ...(mergeResult.mergedPayload?.__sync_meta || {}),
      updated_by: authReady.session?.authUserId || operation.updated_by || '',
      device_id: operation.device_id || '',
      client_updated_at: operation.client_updated_at || operation.updated_at,
      base_server_updated_at: operation.base_server_updated_at || '',
      operation_type: operation.operation_type,
    },
  }
  const row = buildErpRecordRow(operation, authReady, payload)
  row.version = mergeResult.mergedVersion
  await logPreSyncRlsDiagnostics(operation, row)
  const { data, error } = await supabase
    .from('erp_records')
    .upsert(row, { onConflict: 'id' })
    .select('updated_at,client_updated_at,updated_by,device_id,version')
    .single()
  if (error) throw error
  return { applied: true, conflict: false, serverRow: data || null }
}

async function applyDelete(operation) {
  const authReady = await assertSyncAuthReady('erp_records_delete')
  if (!authReady.ok) {
    const authError = new Error(authReady.reason || SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING)
    authError.status = authReady.reason === SYNC_PAUSE_REASONS.AUTH_403 ? 403 : 401
    throw authError
  }
  await logSyncAuthSummary({ operation: 'delete', recordId: operation.id })

  const scope = operation.entity_type || operation.scope
  const { data, error } = await supabase
    .from('erp_records')
    .upsert(
      {
        id: operation.id,
        scope,
        payload: {},
        updated_at: new Date().toISOString(),
        client_updated_at: operation.client_updated_at || operation.updated_at,
        updated_by: operation.updated_by || null,
        device_id: operation.device_id || null,
        deleted: true,
      },
      { onConflict: 'id' },
    )
    .select('updated_at,client_updated_at,updated_by,device_id,version')
    .single()
  if (error) throw error
  return { serverRow: data || null }
}

function nextBackoffDelayMs(retryCount) {
  const base = 1000
  const max = 2 * 60 * 1000
  return Math.min(base * (2 ** retryCount), max)
}

export function scheduleSync(delayMs = 350) {
  if (syncPaused || auth401Latch) {
    return
  }
  if (!loginStabilized || !syncAuthBound || !isProfileSyncReady(boundSyncProfile)) {
    return
  }
  if (syncTimer) {
    clearTimeout(syncTimer)
  }
  syncTimer = setTimeout(() => {
    syncTimer = null
    void triggerSync().catch((error) => {
      handleSyncEngineError(error, 'scheduled_trigger_sync')
    })
  }, delayMs)
}

export async function triggerSync() {
  try {
  if (!supabase || syncInFlight || !syncState.online) {
    return
  }
  if (syncPaused || auth401Latch || !loginStabilized) {
    await refreshCounters()
    emitSyncState()
    return
  }
  const authStatus = await canRunCloudSync()
  if (authStatus.clientModeError) {
    pauseSyncForAuthBlock(
      SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR,
      new Error('accessToken client auth mode'),
    )
    await refreshCounters()
    emitSyncState()
    return
  }
  if (!authStatus.ready) {
    await idbRequeueOutboxByStatus(['syncing'])
    if (!authStatus.hasToken) {
      pauseSync(SYNC_PAUSE_REASONS.AUTH_SESSION_MISSING)
    } else if (!syncAuthBound) {
      pauseSync(SYNC_PAUSE_REASONS.LOGIN_REQUIRED)
    }
    await refreshCounters()
    emitSyncState()
    if (!authStatus.hasFirebaseUser || !authStatus.hasToken) {
      console.info('[sync] paused-login-required', {
        userId: authStatus.userId || '',
        hasFirebaseUser: authStatus.hasFirebaseUser,
        hasFirebaseToken: authStatus.hasFirebaseToken,
        authBound: syncAuthBound,
        pending: syncState.pending,
        pauseReason: syncPauseReason,
        lastError: syncState.lastError,
      })
    }
    return
  }
  pendingAuthResume = false
  if (!(await ensureCloudSyncAvailability())) {
    return
  }
  await idbRequeueOutboxByStatus(['auth_error'])

  rlsDiagnosticLogged = false
  syncInFlight = true
  syncState.syncing = true
  syncState.runTotal = 0
  syncState.runProcessed = 0
  syncState.runPulled = 0
  syncState.runPushed = 0
  emitSyncState()
  try {
    const operations = await idbListPendingOutbox(120)
    syncState.runTotal = operations.length
    emitSyncState()
    for (const operation of operations) {
      try {
        await idbUpdateOutboxStatus(operation.queue_id, 'syncing', {
          sync_attempted_at: new Date().toISOString(),
        })
        if (operation.operation_type === 'delete') {
          await applyDelete(operation)
          syncState.runPushed += 1
        } else {
          const result = await applyUpsert(operation)
          if (result.conflict) {
            syncState.runProcessed += 1
            emitSyncState()
            continue
          }
          await idbPutRecord(operation.entity_type || operation.scope, {
            id: operation.id,
            payload: operation.payload,
            sync_status: 'synced',
            updated_at: result.serverRow?.updated_at || operation.updated_at,
            client_updated_at:
              result.serverRow?.client_updated_at || operation.client_updated_at,
            updated_by: result.serverRow?.updated_by || operation.updated_by,
            device_id: result.serverRow?.device_id || operation.device_id,
            version: Number(result.serverRow?.version || 1),
            deleted: false,
          })
          syncState.runPushed += 1
        }
        await idbUpdateOutboxStatus(operation.queue_id, 'synced', {
          synced_at: new Date().toISOString(),
          last_error: '',
          next_retry_at: Date.now(),
        })
      } catch (error) {
        if (isMissingErpRecordsError(error)) {
          cloudSyncAvailable = false
          return
        }
        if (isAuthorizationSyncError(error) || isAccessTokenClientAuthError(error)) {
          const authReason = classifyAuthSyncError(error)
          syncState.lastAuthStatusCode = getSyncErrorStatus(error)
          const authMessage = `${authReason || 'AUTH'} HTTP ${syncState.lastAuthStatusCode || 'unknown'}: ${
            error instanceof Error ? error.message : 'Authorization failed'
          }`
          if (
            authReason === SYNC_PAUSE_REASONS.RLS_403 &&
            !rlsRepairAttempted &&
            boundSyncProfile
          ) {
            const repair = await tryRepairImportOwnershipOnRls()
            if (repair.repaired > 0) {
              break
            }
          }
          if (authReason === SYNC_PAUSE_REASONS.SYNC_AUTH_CLIENT_MODE_ERROR) {
            pauseSyncForAuthBlock(authReason, error)
          } else if (isAuth401SyncError(error)) {
            pauseSyncForAuth401(error)
          } else if (authReason) {
            pauseSyncForAuthBlock(authReason, error)
          }
          await idbUpdateOutboxStatus(operation.queue_id, 'auth_error', {
            retry_count: operation.retry_count || 0,
            next_retry_at: Date.now() + 30 * 60 * 1000,
            last_error: authMessage,
          })
          syncState.lastError = syncState.pauseMessage || authMessage
          console.warn('[sync] auth-error-paused', {
            reason: authReason,
            status: syncState.lastAuthStatusCode,
            hasFirebaseUser: Boolean(firebaseAuth?.currentUser),
            firebaseJwtAccepted: syncState.firebaseJwtAccepted,
          })
          break
        }
        const retryCount = (operation.retry_count || 0) + 1
        const delay = nextBackoffDelayMs(retryCount)
        await idbUpdateOutboxStatus(
          operation.queue_id,
          retryCount >= 8 ? 'failed' : 'pending',
          {
            retry_count: retryCount,
            next_retry_at: Date.now() + delay,
            last_error: error instanceof Error ? error.message : 'Sync failed',
          },
        )
        syncState.lastError = error instanceof Error ? error.message : 'Sync failed'
      } finally {
        syncState.runProcessed += 1
        emitSyncState()
      }
    }

    const pulledCount = await pullServerUpdatesIncremental()
    syncState.runPulled = pulledCount
    syncState.lastSyncAt = new Date().toISOString()
    if (syncState.runPushed > 0 || pulledCount > 0) {
      syncState.lastError = ''
      syncState.firebaseJwtAccepted = true
    }
    await idbCleanupSyncedOutbox(SYNCED_OUTBOX_RETENTION_MS)
  } finally {
    syncInFlight = false
    syncState.syncing = false
    await refreshCounters()
  }
  } catch (error) {
    handleSyncEngineError(error, 'trigger_sync')
    syncInFlight = false
    syncState.syncing = false
    await refreshCounters()
    emitSyncState()
  }
}

async function pullServerUpdatesIncremental() {
  if (!supabase || !syncState.online) {
    return 0
  }
  if (!(await ensureCloudSyncAvailability())) {
    return 0
  }
  let pulledRows = 0
  const scopes = [
    'attendance-sheets',
    'dlr-records',
    'feedback',
    'notices',
    'report-snapshots',
    'employees',
    'user-substation-mappings',
    'workspace-masters',
    'workspace-settings',
    'masters:divisions',
    'masters:feeders',
    'masters:batterySets',
    'masters:transformers',
    'substations',
    'audit-events',
    'asset-master',
    'asset-history',
  ]

  const blockedRecordKeys = await idbGetOutboxBlockedRecordKeys()

  for (const scope of scopes) {
    let cursor = normalizeSyncCursor(
      await idbGetMeta(`sync_cursor:${scope}`, '1970-01-01T00:00:00.000Z'),
    )
    let keepFetching = true
    while (keepFetching) {
      const { data, error } = await supabase
        .from('erp_records')
        .select(
          'id, scope, payload, substation_id, deleted, updated_at, client_updated_at, updated_by, device_id, version',
        )
        .eq('scope', scope)
        .gt('updated_at', cursor)
        .order('updated_at', { ascending: true })
        .limit(300)
      if (error) {
        if (isMissingErpRecordsError(error)) {
          cloudSyncAvailable = false
        }
        keepFetching = false
        continue
      }
      if (!data?.length) {
        keepFetching = false
        continue
      }

      for (const row of data) {
        const idbRecord = toErpIdbRecord(row)
        if (!idbRecord) {
          continue
        }
        const recordKey = `${scope}:${idbRecord.id}`
        if (blockedRecordKeys.has(recordKey)) {
          continue
        }
        await idbPutRecord(scope, idbRecord)
        pulledRows += 1
      }

      cursor = data[data.length - 1].updated_at
      await idbSetMeta(`sync_cursor:${scope}`, cursor)
      keepFetching = data.length === 300
    }
  }
  return pulledRows
}

export async function runManualSyncNow() {
  await idbRequeueFailedOutbox()
  await triggerSync()
  return { ...syncState }
}

export async function runForceSyncNow() {
  const session = await safeGetSyncAuthState({ forceRefresh: true, waitForToken: true })
  if (session.hasSession && syncAuthBound && isProfileSyncReady(boundSyncProfile)) {
    loginStabilized = true
    clearSyncPause()
    auth401Latch = false
    cloudSyncAvailable = null
    cloudProbeAuthBackoffUntil = 0
  }
  await idbRequeueOutboxByStatus(['failed', 'auth_error'])
  await triggerSync()
  return { ...syncState }
}

export async function getSyncDiagnostics(limit = 250) {
  const [counts, outboxRows] = await Promise.all([idbGetSyncCounts(), idbListOutbox(limit)])
  return {
    counts,
    outboxRows,
    state: { ...syncState },
  }
}

export async function retryOutboxStatuses(statuses = ['failed', 'auth_error']) {
  const changed = await idbRequeueOutboxByStatus(statuses)
  if (changed > 0) {
    scheduleSync(80)
  }
  await refreshCounters()
  return changed
}

export async function syncScope(scope) {
  if (!supabase || !syncState.online || syncPaused || !loginStabilized) {
    return
  }
  const authReady = await assertSyncAuthReady(`pull_scope:${scope}`)
  if (!authReady.ok) {
    return
  }
  if (!(await ensureCloudSyncAvailability())) {
    return
  }
  let cursor = normalizeSyncCursor(
    await idbGetMeta(`sync_cursor:${scope}`, '1970-01-01T00:00:00.000Z'),
  )
  const blockedRecordKeys = await idbGetOutboxBlockedRecordKeys()
  let keepFetching = true
  while (keepFetching) {
    const { data, error } = await supabase
      .from('erp_records')
      .select(
        'id, scope, payload, substation_id, deleted, updated_at, client_updated_at, updated_by, device_id, version',
      )
      .eq('scope', scope)
      .gt('updated_at', cursor)
      .order('updated_at', { ascending: true })
      .limit(300)
    if (error) {
      if (isMissingErpRecordsError(error)) {
        cloudSyncAvailable = false
      }
      return
    }
    for (const row of data || []) {
      const idbRecord = toErpIdbRecord(row)
      if (!idbRecord) {
        continue
      }
      const recordKey = `${scope}:${idbRecord.id}`
      if (blockedRecordKeys.has(recordKey)) {
        continue
      }
      await idbPutRecord(scope, idbRecord)
    }
    if (data?.length) {
      cursor = data[data.length - 1].updated_at
      await idbSetMeta(`sync_cursor:${scope}`, cursor)
    }
    keepFetching = Boolean(data?.length === 300)
  }
}

export function subscribeSyncState(listener) {
  listeners.add(listener)
  listener({ ...syncState })
  return () => listeners.delete(listener)
}

function clearRealtimeChannels() {
  for (const channel of realtimeChannels) {
    try {
      supabase?.removeChannel(channel)
    } catch {
      // best effort
    }
  }
  realtimeChannels = []
  syncState.realtimeConnected = false
}

function scheduleRealtimeFlush() {
  if (realtimeFlushTimer) {
    clearTimeout(realtimeFlushTimer)
  }
  realtimeFlushTimer = setTimeout(() => {
    realtimeFlushTimer = null
    const scopes = [...realtimeChangedScopes]
    realtimeChangedScopes.clear()
    if (!scopes.length) {
      return
    }
    void (async () => {
      const limited = scopes.slice(0, REALTIME_BATCH_LIMIT)
      for (const scope of limited) {
        await syncScope(scope)
      }
      if (scopes.length > REALTIME_BATCH_LIMIT) {
        scheduleSync(120)
      } else {
        emitSyncState()
      }
    })()
  }, REALTIME_FLUSH_DEBOUNCE_MS)
}

function onRealtimeErpRecord(payload) {
  const nextScope =
    payload?.new?.scope ||
    payload?.old?.scope ||
    ''
  if (!nextScope) {
    return
  }
  realtimeChangedScopes.add(nextScope)
  scheduleRealtimeFlush()
}

export function configureRealtimeSync({ profile, allowedSubstationIds = [], isMainAdmin = false } = {}) {
  if (!supabase || !profile) {
    clearRealtimeChannels()
    syncState.realtimePauseReason = ''
    emitSyncState()
    return
  }
  if (!loginStabilized) {
    clearRealtimeChannels()
    syncState.realtimePauseReason = SYNC_PAUSE_REASONS.SYNC_INITIALIZING
    emitSyncState()
    return
  }
  if (!isProfileSyncReady(profile)) {
    clearRealtimeChannels()
    syncState.realtimePauseReason = SYNC_PAUSE_REASONS.PROFILE_SETUP_REQUIRED
    emitSyncState()
    return
  }
  if (syncPaused) {
    clearRealtimeChannels()
    syncState.realtimePauseReason = isAuthPauseReason(syncPauseReason)
      ? syncPauseReason || SYNC_PAUSE_REASONS.AUTH_401
      : 'PAUSED'
    emitSyncState()
    return
  }
  syncState.realtimePauseReason = ''
  clearRealtimeChannels()
  const channelSpecs = []
  if (isMainAdmin) {
    channelSpecs.push({ name: 'erp_records_all', filter: null })
  } else {
    for (const substationId of allowedSubstationIds || []) {
      if (!substationId) continue
      channelSpecs.push({
        name: `erp_records_substation_${substationId}`,
        filter: `substation_id=eq.${substationId}`,
      })
    }
  }
  if (!channelSpecs.length) {
    emitSyncState()
    return
  }
  realtimeChannels = channelSpecs.map((spec) => {
    const channel = supabase.channel(spec.name)
    channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'erp_records',
        ...(spec.filter ? { filter: spec.filter } : {}),
      },
      onRealtimeErpRecord,
    )
    channel.subscribe((status) => {
      syncState.realtimeConnected = status === 'SUBSCRIBED'
      emitSyncState()
    })
    return channel
  })
  if (syncAuthBound && !syncPaused) {
    scheduleSync(30)
  }
}

export async function initializeSyncEngine() {
  syncState.online = typeof navigator !== 'undefined' ? navigator.onLine : true
  await refreshCounters()
  if (typeof window === 'undefined') {
    return
  }
  window.addEventListener('online', () => {
    syncState.online = true
    emitSyncState()
    if (!syncPaused) {
      scheduleSync(50)
    }
  })
  window.addEventListener('offline', () => {
    syncState.online = false
    emitSyncState()
  })
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !syncPaused && loginStabilized) {
      scheduleSync(80)
    }
  })
  console.info('[sync] startup', {
    userId: getSupabaseAuthDiagnostics().userId || '',
    hasFirebaseUser: getSupabaseAuthDiagnostics().hasFirebaseUser,
    pending: syncState.pending,
    authBound: syncAuthBound,
    paused: syncPaused,
    lastError: syncState.lastError || '',
  })
  window.setInterval(() => {
    void idbCleanupSyncedOutbox(SYNCED_OUTBOX_RETENTION_MS).catch(() => {})
  }, 10 * 60 * 1000)
}
