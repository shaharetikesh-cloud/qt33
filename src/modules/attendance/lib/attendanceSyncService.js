import { supabase } from '../../../lib/supabase'
import { getSupabaseAccessToken } from '../../../lib/supabase'
import { getDeviceId } from '../../../lib/clientIdentity'
import {
  idbDeleteOutboxItem,
  idbListRecords,
  idbListPendingOutbox,
  idbUpdateOutboxStatus,
} from '../../../lib/indexedDb'
import {
  ATTENDANCE_RECORDS_SCOPE,
  ATTENDANCE_SYNC_STATUS,
  canAttendanceUseCloudSync,
  isAttendanceSyncOnline,
} from './attendanceConfig'
import {
  mergeAttendanceCloudRows,
  patchAttendanceLocalSyncStatus,
} from './attendanceLocalStore'
import {
  buildAttendanceSupabaseUpsertRow,
  normalizeCloudAttendanceRow,
} from './attendanceSupabaseRow.js'
import { isStaleSyncedAttendanceOutboxOperation } from './attendanceOutboxGuard.js'

export { buildAttendanceSupabaseUpsertRow, normalizeCloudAttendanceRow }

export const ATTENDANCE_RECORDS_SELECT_COLUMNS =
  'id, substation_id, record_date, shift, employee_key, payload, updated_at, client_updated_at, device_id, version, deleted'

function buildSupabaseRow(record, userCtx, options = {}) {
  return buildAttendanceSupabaseUpsertRow(record, {
    deviceId: options.deviceId || getDeviceId(),
    ownerUserId: userCtx?.userId || '',
    authUserId: userCtx?.authUserId || userCtx?.supabaseAuthUserId || '',
  })
}

export async function upsertAttendanceToSupabase(record, userCtx, deps = {}) {
  const client = deps.supabaseClient ?? supabase
  if (!client) {
    throw new Error('Supabase client unavailable')
  }
  if (!deps.forceCloudSync && !canAttendanceUseCloudSync(userCtx)) {
    return { skipped: true, reason: 'login_required' }
  }
  if (!deps.forceOnline && !isAttendanceSyncOnline()) {
    return { skipped: true, reason: 'offline' }
  }

  const token = deps.getAccessToken
    ? await deps.getAccessToken()
    : await getSupabaseAccessToken()
  if (!token) {
    throw new Error('Login required for attendance cloud sync')
  }

  const row = deps.buildSupabaseRow
    ? deps.buildSupabaseRow(record, userCtx)
    : buildSupabaseRow(record, userCtx)

  const { data, error } = await client
    .from('attendance_records')
    .upsert(row, { onConflict: 'id' })
    .select('id, updated_at, client_updated_at, version')
    .single()

  if (error) {
    throw error
  }

  return { synced: true, serverRow: data || null, row }
}

export async function pullAttendanceFromSupabase(userCtx, filters = {}, deps = {}) {
  const client = deps.supabaseClient ?? supabase
  if (!client || !canAttendanceUseCloudSync(userCtx) || !isAttendanceSyncOnline()) {
    return { pulled: 0, skipped: true }
  }

  const token = deps.getAccessToken
    ? await deps.getAccessToken()
    : await getSupabaseAccessToken()
  if (!token) {
    return { pulled: 0, skipped: true, reason: 'login_required' }
  }

  const substationId = String(filters.substationId || userCtx.substationId || '').trim()
  const dateFrom = String(filters.dateFrom || '').trim()
  const dateTo = String(filters.dateTo || '').trim()

  let query = client
    .from('attendance_records')
    .select(ATTENDANCE_RECORDS_SELECT_COLUMNS)

  if (substationId) {
    query = query.eq('substation_id', substationId)
  }
  if (dateFrom) {
    query = query.gte('record_date', dateFrom)
  }
  if (dateTo) {
    query = query.lte('record_date', dateTo)
  }

  const { data, error } = await query.order('updated_at', { ascending: false }).limit(5000)
  if (error) {
    throw error
  }

  const normalize = deps.normalizeCloudAttendanceRow || normalizeCloudAttendanceRow
  const rows = (data || []).map((row) => normalize(row))

  const merged = await mergeAttendanceCloudRows(rows)
  return { pulled: rows.length, merged }
}

export async function flushAttendanceSyncQueue(userCtx, deps = {}) {
  if (!canAttendanceUseCloudSync(userCtx) || !isAttendanceSyncOnline()) {
    return { processed: 0, skipped: true }
  }

  const pending = await idbListPendingOutbox(200)
  const attendanceOps = pending.filter((op) => op.entity_type === ATTENDANCE_RECORDS_SCOPE)
  const localRows = await idbListRecords(ATTENDANCE_RECORDS_SCOPE)
  const localById = new Map(localRows.map((row) => [row.id, row]))
  let processed = 0
  let failed = 0
  let skippedStale = 0

  for (const operation of attendanceOps) {
    try {
      const local = localById.get(operation.id)
      if (isStaleSyncedAttendanceOutboxOperation(local, operation)) {
        await idbUpdateOutboxStatus(operation.queue_id, 'synced', {
          last_error: '',
          synced_at: new Date().toISOString(),
        })
        await idbDeleteOutboxItem(operation.queue_id)
        skippedStale += 1
        continue
      }
      const record = {
        id: operation.id,
        deleted: operation.operation_type === 'delete',
        payload: operation.payload || {},
        client_updated_at: operation.client_updated_at || operation.updated_at,
        version: Number(operation.payload?.version || 1),
      }
      await upsertAttendanceToSupabase(record, userCtx, deps)
      await idbUpdateOutboxStatus(operation.queue_id, 'synced')
      await patchAttendanceLocalSyncStatus(operation.id, {
        sync_status: ATTENDANCE_SYNC_STATUS.SYNCED,
        updated_by: operation.updated_by || userCtx?.userId || '',
        device_id: operation.device_id || getDeviceId(),
      })
      await idbDeleteOutboxItem(operation.queue_id)
      processed += 1
    } catch (error) {
      failed += 1
      await idbUpdateOutboxStatus(operation.queue_id, 'failed', {
        retry_count: Number(operation.retry_count || 0) + 1,
        last_error: error instanceof Error ? error.message : String(error),
        next_retry_at: Date.now() + 60_000,
      })
      await patchAttendanceLocalSyncStatus(operation.id, {
        sync_status: ATTENDANCE_SYNC_STATUS.FAILED,
        updated_by: operation.updated_by || userCtx?.userId || '',
        device_id: operation.device_id || getDeviceId(),
      })
    }
  }

  return { processed, failed, skippedStale }
}
