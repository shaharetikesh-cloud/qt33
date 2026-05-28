import { normalizeDateKey } from './importStableKeys.js'

function toId(value) {
  return String(value || '').trim()
}

function normalizeModuleToken(value = '') {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/-/g, '_')
}

export function resolveDlrModuleName(record = {}) {
  const payload = record?.payload || {}
  const explicit = toId(
    record?.moduleName ||
      record?.module_name ||
      payload?.moduleName ||
      payload?.module_name ||
      payload?.module ||
      '',
  )

  if (explicit) {
    const token = normalizeModuleToken(explicit)
    if (token === 'daily_log' || token === 'dailylog') {
      return 'daily_log'
    }
    return explicit
  }

  if (
    Array.isArray(record?.manualRows) ||
    Array.isArray(record?.rows) ||
    Array.isArray(record?.hourlyRows) ||
    Array.isArray(payload?.rows) ||
    Array.isArray(payload?.manualRows) ||
    Array.isArray(payload?.hourlyRows)
  ) {
    return 'daily_log'
  }
  if (payload?.faultType || payload?.fault_time || payload?.faultTime) {
    return 'fault'
  }
  if (payload?.maintenanceType || payload?.workType) {
    return 'maintenance'
  }
  if (payload?.batterySetId || payload?.battery_set_section) {
    return 'battery'
  }
  if (payload?.handoverBy || payload?.handover_by) {
    return 'charge_handover'
  }

  return ''
}

export function resolveDlrOperationalDate(record = {}) {
  const payload = record?.payload || {}
  const raw =
    record?.operationalDate ||
    record?.operational_date ||
    record?.logDate ||
    record?.log_date ||
    payload?.operationalDate ||
    payload?.operational_date ||
    payload?.logDate ||
    payload?.log_date ||
    payload?.date ||
    ''

  return normalizeDateKey(raw) || toId(raw)
}

/**
 * Resolve hourly grid rows from flattened local records or nested payload.
 * Order: top-level manualRows/rows, then payload, then hourlyRows aliases.
 */
export function resolveDlrManualRows(record = {}) {
  if (!record || typeof record !== 'object') {
    return []
  }
  const payload =
    record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
      ? record.payload
      : {}

  if (Array.isArray(record.manualRows)) {
    return record.manualRows
  }
  if (Array.isArray(record.rows)) {
    return record.rows
  }
  if (Array.isArray(payload.manualRows)) {
    return payload.manualRows
  }
  if (Array.isArray(payload.rows)) {
    return payload.rows
  }
  if (Array.isArray(payload.hourlyRows)) {
    return payload.hourlyRows
  }
  if (Array.isArray(record.hourlyRows)) {
    return record.hourlyRows
  }
  return []
}

export function hasDlrStoredRows(record = {}) {
  if (!record || typeof record !== 'object') {
    return false
  }
  const payload =
    record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
      ? record.payload
      : {}

  return (
    Array.isArray(record.manualRows) ||
    Array.isArray(record.rows) ||
    Array.isArray(payload.manualRows) ||
    Array.isArray(payload.rows) ||
    Array.isArray(payload.hourlyRows) ||
    Array.isArray(record.hourlyRows)
  )
}

export function hasDlrManualRows(record = {}) {
  const payload =
    record?.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
      ? record.payload
      : {}
  return Array.isArray(record?.manualRows) || Array.isArray(payload.manualRows)
}

export function resolveDlrSubstationId(record = {}, { substations = [], fallbackSubstationIds = [] } = {}) {
  const payload = record?.payload || {}
  const direct = toId(
    record?.substationId ||
      record?.substation_id ||
      payload?.substationId ||
      payload?.substation_id ||
      payload?.substation ||
      '',
  )

  if (direct) {
    return direct
  }

  const name = String(
    record?.substationName ||
      record?.substation_snapshot?.name ||
      payload?.substationName ||
      payload?.substation_name ||
      payload?.substation ||
      '',
  )
    .trim()
    .toLowerCase()

  if (name) {
    const match = (substations || []).find((item) => {
      const candidates = [item?.name, item?.code, item?.substation_name]
        .map((value) => String(value || '').trim().toLowerCase())
        .filter(Boolean)
      return candidates.includes(name)
    })
    if (match?.id) {
      return toId(match.id)
    }
  }

  if (fallbackSubstationIds.length === 1) {
    return toId(fallbackSubstationIds[0])
  }

  return ''
}

/** Modules where one record per substation + operational date is enforced at save time. */
export const DLR_DUPLICATE_GUARD_MODULES = new Set(['daily_log'])

export function buildDlrLogicalRecordKey(record = {}, options = {}) {
  const substationId = resolveDlrSubstationId(record, options)
  const moduleName = resolveDlrModuleName(record)
  const operationalDate = resolveDlrOperationalDate(record)

  if (!substationId || !moduleName || !operationalDate) {
    return ''
  }

  return `${substationId}|${moduleName}|${operationalDate}`
}

export function findDlrRecordByLogicalKey(records = [], record = {}, { excludeId = '', ...options } = {}) {
  const logicalKey = buildDlrLogicalRecordKey(record, options)
  const moduleName = resolveDlrModuleName(record)

  if (!logicalKey || !DLR_DUPLICATE_GUARD_MODULES.has(moduleName)) {
    return null
  }

  const excludedId = toId(excludeId)
  let bestMatch = null
  let bestUpdatedAt = ''

  for (const candidate of records || []) {
    if (!candidate || typeof candidate !== 'object') {
      continue
    }
    if (excludedId && toId(candidate.id) === excludedId) {
      continue
    }
    if (buildDlrLogicalRecordKey(candidate, options) !== logicalKey) {
      continue
    }

    const updatedAt = String(candidate.updatedAt || candidate.updated_at || '')
    if (!bestMatch || updatedAt.localeCompare(bestUpdatedAt) > 0) {
      bestMatch = candidate
      bestUpdatedAt = updatedAt
    }
  }

  return bestMatch
}

/**
 * Resolve id/recordKey before save so daily_log does not create duplicate rows per day.
 * Import Safe Merge keeps explicit ids; this only affects runtime saves without a valid id.
 */
export function resolveDlrRecordForDuplicateSafeSave(record = {}, records = [], options = {}) {
  const moduleName = resolveDlrModuleName(record)

  if (!DLR_DUPLICATE_GUARD_MODULES.has(moduleName)) {
    return { record, existing: null }
  }

  const logicalKey = buildDlrLogicalRecordKey(record, options)
  if (!logicalKey) {
    return { record, existing: null }
  }

  const recordId = toId(record.id)
  const existingById = recordId
    ? (records || []).find((item) => toId(item?.id) === recordId) || null
    : null
  const existingByLogical = findDlrRecordByLogicalKey(records, record, {
    excludeId: recordId,
    ...options,
  })

  if (existingById && buildDlrLogicalRecordKey(existingById, options) === logicalKey) {
    return {
      record: {
        ...record,
        id: existingById.id,
        recordKey: toId(record.recordKey || record.record_key) || logicalKey,
      },
      existing: existingById,
    }
  }

  if (existingByLogical) {
    return {
      record: {
        ...record,
        id: existingByLogical.id,
        recordKey: logicalKey,
      },
      existing: existingByLogical,
    }
  }

  if (existingById) {
    const recordWithoutConflictingId = { ...record }
    delete recordWithoutConflictingId.id
    delete recordWithoutConflictingId.recordKey
    delete recordWithoutConflictingId.record_key
    return {
      record: {
        ...recordWithoutConflictingId,
        recordKey: logicalKey,
      },
      existing: null,
    }
  }

  return {
    record: {
      ...record,
      recordKey: toId(record.recordKey || record.record_key) || logicalKey,
    },
    existing: null,
  }
}

export function enrichPayloadForIdbFromErpRow(row = {}) {
  const payload = { ...(row.payload || {}) }
  const substationId = toId(
    row.substation_id || payload.substation_id || payload.substationId,
  )
  if (substationId) {
    payload.substation_id = substationId
    payload.substationId = substationId
  }

  const operationalDate = resolveDlrOperationalDate({ ...row, payload })
  if (operationalDate) {
    payload.operationalDate = operationalDate
    payload.operational_date = operationalDate
  }

  const moduleName = resolveDlrModuleName({ ...row, payload })
  if (moduleName) {
    payload.moduleName = moduleName
    payload.module_name = moduleName
  }

  return payload
}

export function toErpIdbRecord(row = {}) {
  const scope = String(row.scope || '').trim()
  if (!scope) {
    return null
  }

  return {
    id: row.id,
    payload: enrichPayloadForIdbFromErpRow(row),
    sync_status: 'synced',
    updated_at: row.updated_at,
    client_updated_at: row.client_updated_at || row.updated_at,
    server_received_at: row.updated_at,
    updated_by: row.updated_by || '',
    device_id: row.device_id || '',
    version: Number(row.version || 1),
    deleted: Boolean(row.deleted),
  }
}

export function normalizeDlrRecordForList(
  record = {},
  { substations = [], fallbackSubstationIds = [] } = {},
) {
  if (!record?.id) {
    return record
  }

  const payload = record.payload || {}
  const operationalDate = resolveDlrOperationalDate(record)
  const moduleName = resolveDlrModuleName(record)
  const substationId = resolveDlrSubstationId(record, {
    substations,
    fallbackSubstationIds,
  })

  return {
    ...record,
    payload: {
      ...payload,
      ...(operationalDate
        ? { operationalDate, operational_date: operationalDate, log_date: operationalDate }
        : {}),
      ...(moduleName ? { moduleName, module_name: moduleName } : {}),
      ...(substationId ? { substationId, substation_id: substationId } : {}),
    },
    moduleName: moduleName || record.moduleName || '',
    operationalDate: operationalDate || record.operationalDate || '',
    substationId: substationId || record.substationId || '',
    substation_id: substationId || record.substation_id || '',
  }
}

export function logDailyLogLoadDraftDebug({
  selectedDate = '',
  existingRecord = null,
  resolvedManualRows = [],
} = {}) {
  if (!import.meta.env?.DEV) {
    return
  }

  console.info('[daily-log:load-draft-debug]', {
    selectedDate,
    foundRecordId: existingRecord?.id || '',
    topLevelManualRows: Array.isArray(existingRecord?.manualRows)
      ? existingRecord.manualRows.length
      : 0,
    payloadManualRows: Array.isArray(existingRecord?.payload?.manualRows)
      ? existingRecord.payload.manualRows.length
      : 0,
    resolvedManualRows: Array.isArray(resolvedManualRows) ? resolvedManualRows.length : 0,
  })
}

export function logDailyLogListDebug({
  selectedMonth = '',
  rawRecords = [],
  listedRecords = [],
  profile = null,
  allowedSubstationIds = null,
  substations = [],
} = {}) {
  if (!import.meta.env?.DEV) {
    return
  }

  const fallbackSubstationIds = Array.isArray(allowedSubstationIds) ? allowedSubstationIds : []
  const normalized = (rawRecords || []).map((record) =>
    normalizeDlrRecordForList(record, { substations, fallbackSubstationIds }),
  )
  const dailyLogCandidates = normalized.filter(
    (record) => resolveDlrModuleName(record) === 'daily_log',
  )
  const afterScope = dailyLogCandidates.filter((record) => {
    if (!allowedSubstationIds) {
      return true
    }
    const substationId = resolveDlrSubstationId(record, { substations, fallbackSubstationIds })
    return substationId ? allowedSubstationIds.includes(substationId) : false
  })
  const afterDate = selectedMonth
    ? afterScope.filter((record) => String(record.operationalDate || '').startsWith(selectedMonth))
    : afterScope

  const availableDates = [
    ...new Set(afterScope.map((record) => record.operationalDate).filter(Boolean)),
  ].sort()

  const excludedSample = normalized
    .filter((record) => resolveDlrModuleName(record) === 'daily_log')
    .filter((record) => !afterScope.some((item) => item.id === record.id))
    .slice(0, 5)
    .map((record) => ({
      id: record.id,
      operationalDate: record.operationalDate,
      substationId: record.substationId,
      moduleName: resolveDlrModuleName(record),
      reason:
        allowedSubstationIds && !resolveDlrSubstationId(record, { substations, fallbackSubstationIds })
          ? 'missing-or-denied-substation'
          : resolveDlrModuleName(record) !== 'daily_log'
            ? 'not-daily-log-module'
            : 'unknown',
    }))

  console.info('[daily-log:list-debug]', {
    selectedMonth,
    totalLocal: rawRecords.length,
    dailyLogCandidates: dailyLogCandidates.length,
    afterScope: afterScope.length,
    afterDate: afterDate.length,
    listedRecords: listedRecords.length,
    availableDates,
    excludedSample,
    profileId: profile?.id || profile?.auth_user_id || '',
  })
}
