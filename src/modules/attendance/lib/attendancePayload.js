export function toAttendanceLocalPayload(record = {}) {
  return {
    id: record.id,
    substation_id: record.substation_id || record.substationId || '',
    record_date: record.record_date || record.recordDate || '',
    shift: record.shift || 'cells',
    employee_key: record.employee_key || record.employeeKey || '',
    employee_id: record.employee_id || record.employeeId || '',
    month_record_id: record.month_record_id || record.monthRecordId || '',
    value: record.value ?? '',
    channel: record.channel || record.shift || 'cells',
    ...record.payload,
  }
}
