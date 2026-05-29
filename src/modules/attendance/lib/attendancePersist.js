import { getDeviceId } from '../../../lib/clientIdentity'
import {
  canAttendanceUseCloudSync,
  isAttendanceModuleEnabled,
  isAttendanceSupabaseSyncEnabled,
  isAttendanceSyncOnline,
} from './attendanceConfig'
import {
  patchAttendanceLocalSyncStatus,
  saveAttendanceLocalRecord,
} from './attendanceLocalStore'
import {
  flushAttendanceSyncQueue,
  pullAttendanceFromSupabase,
  upsertAttendanceToSupabase,
} from './attendanceSyncService'
import { persistAttendanceCellChangeCore } from './attendancePersistCore'

/**
 * Persist one attendance cell / shift-chart change (local-first + optional cloud).
 */
export async function persistAttendanceCellChange(input, userCtx = {}, deps = {}) {
  const moduleEnabled = deps.forceModuleEnabled ?? isAttendanceModuleEnabled()
  if (!moduleEnabled) {
    return { localOnly: true, skipped: true }
  }

  const supabaseEnabled = deps.forceSupabaseSync ?? isAttendanceSupabaseSyncEnabled()
  const cloudAllowed =
    supabaseEnabled &&
    (deps.forceCloudSync ?? canAttendanceUseCloudSync(userCtx)) &&
    isAttendanceSyncOnline()

  return persistAttendanceCellChangeCore(input, userCtx, {
    deviceId: getDeviceId(),
    cloudAllowed,
    saveAttendanceLocalRecord: deps.saveAttendanceLocalRecord || saveAttendanceLocalRecord,
    patchAttendanceLocalSyncStatus:
      deps.patchAttendanceLocalSyncStatus || patchAttendanceLocalSyncStatus,
    upsertAttendanceToSupabase: deps.upsertAttendanceToSupabase || upsertAttendanceToSupabase,
    flushAttendanceSyncQueue:
      supabaseEnabled && (deps.flushAttendanceSyncQueue || flushAttendanceSyncQueue),
    ...deps,
  })
}

export async function syncAttendanceForSubstation(userCtx, filters = {}, deps = {}) {
  if (!isAttendanceSupabaseSyncEnabled()) {
    return { skipped: true }
  }
  const pull = deps.pullAttendanceFromSupabase || pullAttendanceFromSupabase
  const flush = deps.flushAttendanceSyncQueue || flushAttendanceSyncQueue
  const pullResult = await pull(userCtx, filters, deps)
  const flushResult = await flush(userCtx, deps)
  return { ...pullResult, ...flushResult }
}

export function buildAttendanceDateRange(year, monthIndex) {
  const y = Number(year)
  const m = Number(monthIndex)
  if (!Number.isFinite(y) || !Number.isFinite(m)) {
    return { dateFrom: '', dateTo: '' }
  }
  const month = String(m + 1).padStart(2, '0')
  const lastDay = new Date(y, m + 1, 0).getDate()
  return {
    dateFrom: `${y}-${month}-01`,
    dateTo: `${y}-${month}-${String(lastDay).padStart(2, '0')}`,
  }
}
