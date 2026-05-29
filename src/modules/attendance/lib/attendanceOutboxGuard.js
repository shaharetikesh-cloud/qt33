import { ATTENDANCE_SYNC_STATUS } from './attendanceConfig.js'

export function isStaleSyncedAttendanceOutboxOperation(localRow, operation) {
  if (!localRow || localRow.sync_status !== ATTENDANCE_SYNC_STATUS.SYNCED) {
    return false
  }

  const localClientUpdatedAt = String(localRow.client_updated_at || '').trim()
  const operationClientUpdatedAt = String(operation.client_updated_at || '').trim()
  if (localClientUpdatedAt && operationClientUpdatedAt) {
    return localClientUpdatedAt !== operationClientUpdatedAt
  }

  const localUpdatedAt = Date.parse(String(localRow.updated_at || '')) || 0
  const operationUpdatedAt = Date.parse(String(operation.updated_at || '')) || 0
  return operationUpdatedAt > 0 && localUpdatedAt > operationUpdatedAt
}
