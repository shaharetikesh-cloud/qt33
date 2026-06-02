import { resolveEmployeeAttendanceKey } from './attendanceRecordId.js'

function normalizeText(value = '') {
  return String(value || '').trim()
}

function parseRecordDate(value = '') {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(normalizeText(value))
  if (!match) {
    return null
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3]),
  }
}

function localRecordPayload(record = {}) {
  const payload =
    record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
      ? record.payload
      : {}
  return {
    ...payload,
    substation_id: normalizeText(record.substation_id || payload.substation_id),
    record_date: normalizeText(record.record_date || payload.record_date),
    shift: normalizeText(record.shift || payload.shift || payload.channel || 'cells') || 'cells',
    employee_key: normalizeText(record.employee_key || payload.employee_key),
    employee_id: normalizeText(record.employee_id || payload.employee_id),
    value: record.value ?? payload.value ?? '',
  }
}

function resolveEmployeeId(payload, employees) {
  const employeeId = normalizeText(payload.employee_id)
  if (employeeId && employees.some((employee) => employee.id === employeeId)) {
    return employeeId
  }

  const employeeKey = normalizeText(payload.employee_key)
  if (!employeeKey) {
    return ''
  }
  const match = employees.find((employee) => resolveEmployeeAttendanceKey(employee) === employeeKey)
  return match?.id || ''
}

function shouldApplyToMonth(monthRecord, payload, parsedDate, options) {
  if (Number(monthRecord?.year) !== parsedDate.year || Number(monthRecord?.month) !== parsedDate.month) {
    return false
  }

  const cloudSubstationId = normalizeText(payload.substation_id)
  const targetSubstationId = normalizeText(options.substationId)
  if (targetSubstationId) {
    return !cloudSubstationId || cloudSubstationId === targetSubstationId
  }

  const monthSubstationId = normalizeText(monthRecord?.substationId)
  return !cloudSubstationId || !monthSubstationId || cloudSubstationId === monthSubstationId
}

function applyPayloadToMonth(monthRecord, payload, employeeId, day) {
  const dayKey = String(day)
  const value = payload.value ?? ''
  const channel = normalizeText(payload.channel || payload.shift || 'cells')

  if (channel === 'shiftchart') {
    const currentShiftRow = monthRecord.shiftChart?.[employeeId] || {}
    if (currentShiftRow[dayKey] === value) {
      return { monthRecord, changed: false }
    }
    return {
      changed: true,
      monthRecord: {
        ...monthRecord,
        shiftChart: {
          ...(monthRecord.shiftChart || {}),
          [employeeId]: {
            ...currentShiftRow,
            [dayKey]: value,
          },
        },
        manualShiftEdits: {
          ...(monthRecord.manualShiftEdits || {}),
          [`${employeeId}-${dayKey}`]: true,
        },
      },
    }
  }

  let rowChanged = false
  const rows = (monthRecord.rows || []).map((row) => {
    if (row.employeeId !== employeeId) {
      return row
    }
    if (row.cells?.[dayKey] === value) {
      return row
    }
    rowChanged = true
    return {
      ...row,
      cells: {
        ...(row.cells || {}),
        [dayKey]: value,
      },
    }
  })

  if (!rowChanged) {
    return { monthRecord, changed: false }
  }
  return {
    changed: true,
    monthRecord: {
      ...monthRecord,
      rows,
    },
  }
}

export function applyAttendanceLocalRecordsToState(state, localRecords = [], options = {}) {
  if (
    !state ||
    !Array.isArray(state.attendanceMonths) ||
    !Array.isArray(state.employees) ||
    !Array.isArray(localRecords) ||
    localRecords.length === 0
  ) {
    return { state, applied: 0 }
  }

  const payloads = localRecords
    .filter((record) => !record?.deleted)
    .map(localRecordPayload)
    .map((payload) => ({ payload, date: parseRecordDate(payload.record_date) }))
    .filter(({ payload, date }) => date && resolveEmployeeId(payload, state.employees))

  if (payloads.length === 0) {
    return { state, applied: 0 }
  }

  let applied = 0
  const attendanceMonths = state.attendanceMonths.map((monthRecord) => {
    let nextMonth = monthRecord
    for (const { payload, date } of payloads) {
      if (!shouldApplyToMonth(nextMonth, payload, date, options)) {
        continue
      }
      const employeeId = resolveEmployeeId(payload, state.employees)
      const result = applyPayloadToMonth(nextMonth, payload, employeeId, date.day)
      nextMonth = result.monthRecord
      if (result.changed) {
        applied += 1
      }
    }
    return nextMonth
  })

  if (applied === 0) {
    return { state, applied: 0 }
  }

  return {
    state: {
      ...state,
      attendanceMonths,
    },
    applied,
  }
}
