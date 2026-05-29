/**
 * Stable attendance record id:
 * attendance-{date}-{substationId}-{shift}-{cpfOrEmployeeName}
 */

export function slugAttendanceKey(value = '') {
  const raw = String(value || '').trim().toLowerCase()
  if (!raw) {
    return 'unknown'
  }
  const slug = raw
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return slug || 'unknown'
}

export function resolveEmployeeAttendanceKey(employee = {}) {
  const cpf = String(employee.cpf || employee.employeeCode || '').trim()
  if (cpf) {
    return slugAttendanceKey(cpf)
  }
  return slugAttendanceKey(employee.name || employee.full_name || employee.id || 'unknown')
}

/**
 * @param {object} params
 * @param {string} params.date - YYYY-MM-DD
 * @param {string} params.substationId
 * @param {string} params.shift - channel e.g. cells | shiftchart
 * @param {string} params.cpfOrEmployeeName
 */
export function buildAttendanceRecordId({
  date,
  substationId,
  shift,
  cpfOrEmployeeName,
}) {
  const datePart = String(date || '').trim()
  const substationPart = slugAttendanceKey(substationId)
  const shiftPart = slugAttendanceKey(shift || 'cells')
  const employeePart = slugAttendanceKey(cpfOrEmployeeName)
  return `attendance-${datePart}-${substationPart}-${shiftPart}-${employeePart}`
}

export function buildAttendanceRecordDate(year, monthIndex, day) {
  const y = Number(year)
  const m = Number(monthIndex)
  const d = Number(day)
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return ''
  }
  const month = String(m + 1).padStart(2, '0')
  const dayText = String(d).padStart(2, '0')
  return `${y}-${month}-${dayText}`
}
