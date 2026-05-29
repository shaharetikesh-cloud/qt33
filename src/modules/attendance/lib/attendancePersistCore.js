import {
  buildAttendanceRecordDate,
  buildAttendanceRecordId,
  resolveEmployeeAttendanceKey,
} from './attendanceRecordId.js'
import { ATTENDANCE_SYNC_STATUS } from './attendanceConfig.js'

/**
 * Local-first attendance cell persist orchestration (dependency-injected for tests).
 */
export async function persistAttendanceCellChangeCore(input, userCtx = {}, deps = {}) {
  const substationId = String(input.substationId || userCtx.substationId || '').trim()
  const employee = input.employee || {}
  const employeeKey = resolveEmployeeAttendanceKey(employee)
  const recordDate = buildAttendanceRecordDate(input.year, input.month, input.day)
  const channel = input.channel === 'shiftchart' ? 'shiftchart' : 'cells'
  const id = buildAttendanceRecordId({
    date: recordDate,
    substationId,
    shift: channel,
    cpfOrEmployeeName: employeeKey,
  })

  const record = {
    id,
    substation_id: substationId,
    record_date: recordDate,
    shift: channel,
    employee_key: employeeKey,
    employee_id: String(employee.id || input.employeeId || '').trim(),
    month_record_id: String(input.monthRecordId || '').trim(),
    value: input.value ?? '',
    channel,
  }

  const saveLocal = deps.saveAttendanceLocalRecord
  if (!saveLocal) {
    throw new Error('saveAttendanceLocalRecord dependency required')
  }

  await saveLocal(record, {
    sync_status: ATTENDANCE_SYNC_STATUS.PENDING,
    updated_by: userCtx?.userId || '',
    device_id: deps.deviceId || '',
  })

  let cloudResult = { skipped: true }
  if (deps.cloudAllowed) {
    try {
      const upsert = deps.upsertAttendanceToSupabase
      if (!upsert) {
        throw new Error('upsertAttendanceToSupabase dependency required')
      }
      cloudResult = await upsert(record, userCtx, deps)
      if (cloudResult?.synced) {
        const patch = deps.patchAttendanceLocalSyncStatus
        if (patch) {
          await patch(id, {
            sync_status: ATTENDANCE_SYNC_STATUS.SYNCED,
            updated_by: userCtx?.userId || '',
            device_id: deps.deviceId || '',
          })
        }
      }
    } catch {
      const patch = deps.patchAttendanceLocalSyncStatus
      if (patch) {
        await patch(id, {
          sync_status: ATTENDANCE_SYNC_STATUS.FAILED,
          updated_by: userCtx?.userId || '',
          device_id: deps.deviceId || '',
        })
      }
      cloudResult = { synced: false, failed: true }
    }
  }

  if (deps.flushAttendanceSyncQueue) {
    void deps.flushAttendanceSyncQueue(userCtx, deps).catch(() => {})
  }

  return { id, record, cloudResult }
}
