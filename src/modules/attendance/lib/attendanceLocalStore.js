import {
  idbListRecords,
  idbPutRecord,
  idbQueueUpsert,
} from '../../../lib/indexedDb'
import { getDeviceId } from '../../../lib/clientIdentity'
import {
  ATTENDANCE_RECORDS_SCOPE,
  ATTENDANCE_SYNC_STATUS,
} from './attendanceConfig'
import { toAttendanceLocalPayload } from './attendancePayload.js'

export { toAttendanceLocalPayload }

export function fromAttendanceIdbRow(row) {
  if (!row) {
    return null
  }
  const payload = row.payload || {}
  return {
    id: row.id,
    substation_id: payload.substation_id || '',
    record_date: payload.record_date || '',
    shift: payload.shift || 'cells',
    employee_key: payload.employee_key || '',
    employee_id: payload.employee_id || '',
    month_record_id: payload.month_record_id || '',
    value: payload.value ?? '',
    sync_status: row.sync_status || ATTENDANCE_SYNC_STATUS.PENDING,
    updated_at: row.updated_at || '',
    client_updated_at: row.client_updated_at || row.updated_at || '',
    version: Number(row.version || 1),
    deleted: Boolean(row.deleted),
    payload,
  }
}

export async function listAttendanceLocalRecords(filters = {}) {
  const rows = await idbListRecords(ATTENDANCE_RECORDS_SCOPE)
  const records = rows.map(fromAttendanceIdbRow).filter(Boolean)
  const substationId = String(filters.substationId || '').trim()
  const dateFrom = String(filters.dateFrom || '').trim()
  const dateTo = String(filters.dateTo || '').trim()

  return records.filter((record) => {
    if (substationId && record.substation_id !== substationId) {
      return false
    }
    if (dateFrom && String(record.record_date) < dateFrom) {
      return false
    }
    if (dateTo && String(record.record_date) > dateTo) {
      return false
    }
    return !record.deleted
  })
}

export async function saveAttendanceLocalRecord(record, options = {}) {
  const now = new Date().toISOString()
  const payload = toAttendanceLocalPayload(record)
  const syncStatus = options.sync_status || ATTENDANCE_SYNC_STATUS.PENDING
  const deviceId = options.device_id || getDeviceId()
  const updatedBy = options.updated_by || ''

  await idbPutRecord(ATTENDANCE_RECORDS_SCOPE, {
    id: record.id,
    payload,
    sync_status: syncStatus,
    updated_at: now,
    client_updated_at: now,
    updated_by: updatedBy,
    device_id: deviceId,
    version: Number(record.version || 1),
    deleted: Boolean(record.deleted),
  })

  await idbQueueUpsert(ATTENDANCE_RECORDS_SCOPE, {
    id: record.id,
    payload,
    updated_at: now,
    client_updated_at: now,
    updated_by: updatedBy,
    device_id: deviceId,
    operation_type: record.deleted ? 'delete' : 'update',
  })

  return {
    ...record,
    payload,
    sync_status: syncStatus,
    updated_at: now,
    client_updated_at: now,
  }
}

/** Update IndexedDB row sync metadata without enqueueing another outbox item. */
export async function patchAttendanceLocalSyncStatus(id, patch = {}) {
  const rows = await idbListRecords(ATTENDANCE_RECORDS_SCOPE)
  const existing = rows.find((row) => row.id === id)
  if (!existing) {
    return null
  }
  const now = new Date().toISOString()
  await idbPutRecord(ATTENDANCE_RECORDS_SCOPE, {
    id,
    payload: existing.payload || {},
    sync_status: patch.sync_status || existing.sync_status,
    updated_at: patch.updated_at || existing.updated_at || now,
    client_updated_at: existing.client_updated_at || now,
    updated_by: patch.updated_by || existing.updated_by || '',
    device_id: patch.device_id || existing.device_id || getDeviceId(),
    version: Number(existing.version || 1),
    deleted: Boolean(existing.deleted),
  })
  return existing
}

export async function mergeAttendanceCloudRows(cloudRows = []) {
  const existing = await idbListRecords(ATTENDANCE_RECORDS_SCOPE)
  const byId = new Map(existing.map((row) => [row.id, row]))
  let merged = 0

  for (const cloud of cloudRows) {
    const id = String(cloud.id || '').trim()
    if (!id) {
      continue
    }
    const local = byId.get(id)
    const cloudUpdated = Date.parse(cloud.updated_at || '') || 0
    const localUpdated = Date.parse(local?.updated_at || '') || 0
    const localPending = local?.sync_status === ATTENDANCE_SYNC_STATUS.PENDING

    if (localPending && localUpdated >= cloudUpdated) {
      continue
    }
    if (local && localUpdated > cloudUpdated && local.sync_status === ATTENDANCE_SYNC_STATUS.SYNCED) {
      continue
    }

    await idbPutRecord(ATTENDANCE_RECORDS_SCOPE, {
      id,
      payload: cloud.payload || {},
      sync_status: ATTENDANCE_SYNC_STATUS.SYNCED,
      updated_at: cloud.updated_at || new Date().toISOString(),
      client_updated_at: cloud.client_updated_at || cloud.updated_at || new Date().toISOString(),
      updated_by: cloud.updated_by || '',
      device_id: cloud.device_id || '',
      version: Number(cloud.version || 1),
      deleted: Boolean(cloud.deleted),
    })
    merged += 1
  }

  return merged
}
