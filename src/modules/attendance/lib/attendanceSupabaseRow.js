import { getDeviceId } from '../../../lib/clientIdentity.js'
import { toAttendanceLocalPayload } from './attendancePayload.js'

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isAttendanceAuthUuid(value = '') {
  return UUID_RE.test(String(value || '').trim())
}

/**
 * Build a schema-safe upsert row for public.attendance_records (Connected sync).
 * Omits legacy-only columns (date, employee_name) and non-UUID created_by/updated_by.
 */
export function buildAttendanceSupabaseUpsertRow(record, options = {}) {
  const payload = toAttendanceLocalPayload(record)
  const now = new Date().toISOString()
  const deviceId = options.deviceId || getDeviceId()

  const row = {
    id: String(record.id || '').trim(),
    substation_id: String(payload.substation_id || '').trim(),
    record_date: String(payload.record_date || '').trim(),
    shift: String(payload.shift || payload.channel || 'cells').trim() || 'cells',
    employee_key: String(payload.employee_key || '').trim(),
    payload,
    device_id: deviceId,
    client_updated_at: record.client_updated_at || now,
    version: Number(record.version || 1),
    deleted: Boolean(record.deleted),
    source: 'connected_app',
  }

  const ownerUserId = String(options.ownerUserId || '').trim()
  if (ownerUserId) {
    row.owner_user_id = ownerUserId
  }

  const authUserId = String(options.authUserId || '').trim()
  if (isAttendanceAuthUuid(authUserId)) {
    row.created_by = authUserId
    row.updated_by = authUserId
  }

  return row
}

/** Normalize a Supabase row for local merge (record_date is canonical). */
export function normalizeCloudAttendanceRow(row = {}) {
  const payload =
    row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
      ? row.payload
      : {}

  const recordDate = String(
    row.record_date ||
      row.date ||
      payload.record_date ||
      payload.recordDate ||
      '',
  ).trim()

  return {
    id: row.id,
    payload: {
      ...payload,
      substation_id: String(row.substation_id || payload.substation_id || '').trim(),
      record_date: recordDate,
      shift: String(row.shift || payload.shift || payload.channel || 'cells').trim() || 'cells',
      employee_key: String(row.employee_key || payload.employee_key || '').trim(),
      employee_id: String(payload.employee_id || payload.employeeId || '').trim(),
      month_record_id: String(payload.month_record_id || payload.monthRecordId || '').trim(),
      value: payload.value ?? '',
      channel: String(payload.channel || row.shift || 'cells').trim() || 'cells',
    },
    updated_at: row.updated_at,
    client_updated_at: row.client_updated_at,
    updated_by: row.updated_by,
    device_id: row.device_id,
    version: row.version,
    deleted: row.deleted,
  }
}
