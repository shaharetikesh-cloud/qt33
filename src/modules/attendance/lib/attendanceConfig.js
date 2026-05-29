const buildProfileHint = String(
  typeof import.meta !== 'undefined' ? import.meta.env?.VITE_APP_BUILD_PROFILE || '' : '',
)
  .trim()
  .toLowerCase()
const runtimeProfileEnv = String(
  typeof import.meta !== 'undefined' ? import.meta.env?.VITE_RUNTIME_PROFILE || 'standard' : 'standard',
)
  .trim()
  .toLowerCase()

const isOfflineAppProfile =
  buildProfileHint === 'offline' || runtimeProfileEnv === 'offline-local-single-user'
const isConnectedAppProfile =
  buildProfileHint === 'connected' || runtimeProfileEnv === 'connected-live-multi-user'

export const ATTENDANCE_RECORDS_SCOPE = 'attendance_records'

export const ATTENDANCE_SYNC_STATUS = Object.freeze({
  PENDING: 'pending',
  SYNCED: 'synced',
  FAILED: 'failed',
})

export function isAttendanceModuleEnabled() {
  return import.meta.env.VITE_ENABLE_ATTENDANCE_MODULE === 'true'
}

export function isAttendanceSupabaseSyncEnabled() {
  return (
    isAttendanceModuleEnabled() &&
    import.meta.env.VITE_ATTENDANCE_USE_SUPABASE === 'true'
  )
}

export function isAttendanceOfflineNoLoginAllowed() {
  return import.meta.env.VITE_ATTENDANCE_ALLOW_OFFLINE_NO_LOGIN === 'true'
}

/** Cloud sync requires login on Connected; Offline stays local-only. */
export function canAttendanceUseCloudSync(userCtx = {}) {
  if (!isAttendanceSupabaseSyncEnabled()) {
    return false
  }
  if (isOfflineAppProfile) {
    return false
  }
  if (isConnectedAppProfile) {
    return Boolean(userCtx?.ready && userCtx?.userId && !userCtx?.isOfflineMode)
  }
  return Boolean(userCtx?.ready && userCtx?.userId)
}

export function isAttendanceSyncOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine
}
