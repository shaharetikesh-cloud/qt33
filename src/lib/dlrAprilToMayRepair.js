/**
 * April → May DLR date correction (wrong-month repair).
 * Read-only audit / dry-run by default. Local apply writes new clone ids only.
 * Does not delete source April records.
 */
import {
  resolveDlrManualRows,
  resolveDlrModuleName,
  resolveDlrOperationalDate,
  resolveDlrSubstationId,
} from './dlrRecordNormalize.js'

export const REPAIR_REASON = 'wrong-month-april-to-may'

/** @type {Record<string, string>} */
export const APRIL_TO_MAY_SHIFT_MAP = {
  '2026-04-01': '2026-05-01',
  '2026-04-02': '2026-05-02',
  '2026-04-03': '2026-05-03',
  '2026-04-04': '2026-05-04',
}

export const DEFAULT_AUDIT_DATES = [
  '2026-04-01',
  '2026-04-02',
  '2026-04-03',
  '2026-04-04',
  '2026-05-01',
  '2026-05-02',
  '2026-05-03',
  '2026-05-04',
  '2026-05-22',
]

const MIN_NON_EMPTY_HOURS_FOR_SAVED = 2

function toId(value) {
  return String(value || '').trim()
}

function hasFilledValue(value) {
  if (value === null || value === undefined) {
    return false
  }
  if (typeof value === 'string') {
    return value.trim() !== ''
  }
  return true
}

function getPayload(record = {}) {
  return record?.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
    ? record.payload
    : record
}

export function getHourRows(record = {}) {
  return resolveDlrManualRows(record)
}

export function countHourStats(record = {}) {
  const rows = getHourRows(record)
  let nonEmptyHourCount = 0
  let carryForwardOnlyHours = 0

  for (const row of rows) {
    const readings = row?.feederReadings || {}
    const values = Object.values(readings)
    const hasKwh = values.some(
      (reading) => reading?.kwh !== '' && reading?.kwh != null && reading?.kwh !== undefined,
    )
    const hasAmpKv = values.some(
      (reading) => hasFilledValue(reading?.amp) || hasFilledValue(reading?.kv),
    )
    const hasBattery = (row?.batteryVoltages || []).some((value) => hasFilledValue(value))
    const hasTransformer =
      (row?.transformerTaps || []).some((value) => hasFilledValue(value)) ||
      (row?.transformerTemperatures || []).some((value) => hasFilledValue(value))

    if (!hasKwh && !hasAmpKv && !hasBattery && !hasTransformer && !hasFilledValue(row?.remark)) {
      continue
    }

    nonEmptyHourCount += 1
    const onlyCarryForward = values.every((reading) => {
      const mode = reading?.metadata?.entryMode || reading?.metadata?.sourceType || ''
      const source = String(reading?.metadata?.source || '')
      if (mode === 'carry_forward' || source.startsWith('carry_forward:')) {
        return hasKwh || hasAmpKv
      }
      return false
    })
    if (onlyCarryForward && nonEmptyHourCount === 1) {
      carryForwardOnlyHours += 1
    }
  }

  return {
    hourRowCount: rows.length,
    nonEmptyHourCount,
    carryForwardOnlyHours,
  }
}

/**
 * @returns {'full_saved' | 'prefill_only' | 'empty' | 'not_daily_log'}
 */
export function classifyDailyLogRecord(record = {}) {
  if (resolveDlrModuleName(record) !== 'daily_log') {
    return 'not_daily_log'
  }
  const { nonEmptyHourCount, hourRowCount, carryForwardOnlyHours } = countHourStats(record)
  if (nonEmptyHourCount === 0 || hourRowCount === 0) {
    return 'empty'
  }
  if (nonEmptyHourCount < MIN_NON_EMPTY_HOURS_FOR_SAVED) {
    return 'prefill_only'
  }
  if (nonEmptyHourCount === 1 && carryForwardOnlyHours === 1) {
    return 'prefill_only'
  }
  return 'full_saved'
}

function matchesSubstation(record, substationId) {
  if (!substationId) {
    return true
  }
  return resolveDlrSubstationId(record) === substationId
}

function pickLatestByDate(records = []) {
  if (!records.length) {
    return null
  }
  return [...records].sort((left, right) => {
    const leftTime = new Date(
      left.updated_at || left.updatedAt || left.client_updated_at || 0,
    ).getTime()
    const rightTime = new Date(
      right.updated_at || right.updatedAt || right.client_updated_at || 0,
    ).getTime()
    return rightTime - leftTime
  })[0]
}

export function auditDlrRecords(records = [], options = {}) {
  const substationId = toId(options.substationId)
  const dates = options.dates || DEFAULT_AUDIT_DATES
  const dailyLogs = (records || []).filter(
    (record) =>
      resolveDlrModuleName(record) === 'daily_log' && matchesSubstation(record, substationId),
  )

  const byDate = {}
  for (const date of dates) {
    const matches = dailyLogs.filter(
      (record) => resolveDlrOperationalDate(record) === date,
    )
    const latest = pickLatestByDate(matches)
    const classification = latest ? classifyDailyLogRecord(latest) : 'empty'
    const stats = latest ? countHourStats(latest) : { hourRowCount: 0, nonEmptyHourCount: 0 }

    byDate[date] = {
      date,
      found: Boolean(latest),
      classification,
      recordId: latest?.id || '',
      substationId: latest ? resolveDlrSubstationId(latest) : '',
      moduleName: latest ? resolveDlrModuleName(latest) : '',
      updated_at: latest?.updated_at || latest?.updatedAt || '',
      server_received_at: latest?.server_received_at || '',
      sync_status: latest?.sync_status || '',
      hourRowCount: stats.hourRowCount,
      nonEmptyHourCount: stats.nonEmptyHourCount,
      duplicateCount: matches.length,
      allRecordIds: matches.map((record) => record.id),
    }
  }

  return {
    substationId: substationId || '(all)',
    dates: byDate,
    summary: {
      fullSavedDates: dates.filter((date) => byDate[date].classification === 'full_saved'),
      prefillOnlyDates: dates.filter((date) => byDate[date].classification === 'prefill_only'),
      emptyDates: dates.filter((date) => byDate[date].classification === 'empty'),
    },
  }
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value))
}

function replaceIsoDateTokens(value, sourceDate, targetDate) {
  if (typeof value === 'string') {
    return value.split(sourceDate).join(targetDate)
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaceIsoDateTokens(item, sourceDate, targetDate))
  }
  if (value && typeof value === 'object') {
    const next = {}
    for (const [key, child] of Object.entries(value)) {
      next[key] = replaceIsoDateTokens(child, sourceDate, targetDate)
    }
    return next
  }
  return value
}

function createRepairId(targetDate) {
  const random =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `dlr-repair-${targetDate}-${random}`
}

export function cloneDailyLogRecordForTargetDate(sourceRecord, targetDate, repairedAt) {
  const sourceDate = resolveDlrOperationalDate(sourceRecord)
  const substationId = resolveDlrSubstationId(sourceRecord)
  const payload = deepClone(getPayload(sourceRecord))

  payload.operationalDate = targetDate
  payload.operational_date = targetDate
  payload.log_date = targetDate
  payload.logDate = targetDate
  if (payload.date) {
    payload.date = targetDate
  }
  payload.moduleName = 'daily_log'
  payload.module_name = 'daily_log'
  if (substationId) {
    payload.substationId = substationId
    payload.substation_id = substationId
  }

  const shiftedPayload = replaceIsoDateTokens(payload, sourceDate, targetDate)
  shiftedPayload.repairSourceDate = sourceDate
  shiftedPayload.repairSourceRecordId = sourceRecord.id
  shiftedPayload.repairReason = REPAIR_REASON
  shiftedPayload.repairedAt = repairedAt

  const newId = createRepairId(targetDate)

  return {
    ...deepClone(sourceRecord),
    id: newId,
    moduleName: 'daily_log',
    module_name: 'daily_log',
    operationalDate: targetDate,
    operational_date: targetDate,
    log_date: targetDate,
    logDate: targetDate,
    substationId,
    substation_id: substationId,
    payload: shiftedPayload,
    repairSourceDate: sourceDate,
    repairSourceRecordId: sourceRecord.id,
    repairReason: REPAIR_REASON,
    repairedAt,
    sync_status: 'pending',
    server_received_at: '',
    updated_at: repairedAt,
    updatedAt: repairedAt,
    client_updated_at: repairedAt,
    clientUpdatedAt: repairedAt,
  }
}

function findTargetConflict(records, targetDate, substationId) {
  const matches = (records || []).filter(
    (record) =>
      resolveDlrModuleName(record) === 'daily_log' &&
      resolveDlrOperationalDate(record) === targetDate &&
      matchesSubstation(record, substationId),
  )
  const latest = pickLatestByDate(matches)
  if (!latest) {
    return { conflict: false, existing: null, classification: 'empty' }
  }
  const classification = classifyDailyLogRecord(latest)
  return {
    conflict: classification === 'full_saved',
    existing: latest,
    classification,
    allRecordIds: matches.map((record) => record.id),
  }
}

/**
 * @returns {{ actions: Array, skipped: Array, audit: object }}
 */
export function planAprilToMayRepair(records = [], options = {}) {
  const substationId = toId(options.substationId)
  const shiftMap = options.shiftMap || APRIL_TO_MAY_SHIFT_MAP
  const repairedAt = options.repairedAt || new Date().toISOString()
  const audit = auditDlrRecords(records, { substationId, dates: DEFAULT_AUDIT_DATES })

  const actions = []
  const skipped = []

  for (const [sourceDate, targetDate] of Object.entries(shiftMap)) {
    const sourceAudit = audit.dates[sourceDate]
    if (!sourceAudit?.found || sourceAudit.classification !== 'full_saved') {
      skipped.push({
        sourceDate,
        targetDate,
        reason: sourceAudit?.found
          ? `source-not-full-saved:${sourceAudit.classification}`
          : 'source-missing',
        sourceRecordId: sourceAudit?.recordId || '',
      })
      continue
    }

    const sourceRecord = (records || []).find((record) => record.id === sourceAudit.recordId)
    if (!sourceRecord) {
      skipped.push({
        sourceDate,
        targetDate,
        reason: 'source-record-not-in-collection',
        sourceRecordId: sourceAudit.recordId,
      })
      continue
    }

    const targetCheck = findTargetConflict(records, targetDate, substationId)
    if (targetCheck.conflict) {
      skipped.push({
        sourceDate,
        targetDate,
        reason: 'target-full-saved-exists',
        sourceRecordId: sourceRecord.id,
        targetRecordId: targetCheck.existing?.id || '',
        targetClassification: targetCheck.classification,
        targetRecordIds: targetCheck.allRecordIds,
      })
      continue
    }

    const clone = cloneDailyLogRecordForTargetDate(sourceRecord, targetDate, repairedAt)
    const stats = countHourStats(clone)

    actions.push({
      sourceDate,
      targetDate,
      sourceRecordId: sourceRecord.id,
      newRecordId: clone.id,
      substationId: resolveDlrSubstationId(clone),
      hourRowCount: stats.hourRowCount,
      nonEmptyHourCount: stats.nonEmptyHourCount,
      targetExistingClassification: targetCheck.classification,
      targetExistingRecordId: targetCheck.existing?.id || '',
      clone,
    })
  }

  return { actions, skipped, audit }
}

export function dryRunAprilToMayRepair(records = [], options = {}) {
  const plan = planAprilToMayRepair(records, options)
  return {
    mode: 'dry-run',
    substationId: toId(options.substationId) || '(all)',
    plannedCopies: plan.actions.length,
    skippedCount: plan.skipped.length,
    actions: plan.actions.map((action) => ({
      sourceDate: action.sourceDate,
      targetDate: action.targetDate,
      sourceRecordId: action.sourceRecordId,
      newRecordId: action.newRecordId,
      substationId: action.substationId,
      hourRowCount: action.hourRowCount,
      nonEmptyHourCount: action.nonEmptyHourCount,
      targetExistingClassification: action.targetExistingClassification,
      targetExistingRecordId: action.targetExistingRecordId,
    })),
    skipped: plan.skipped,
    audit: plan.audit,
  }
}

export function applyAprilToMayRepairToCollection(records = [], options = {}) {
  const plan = planAprilToMayRepair(records, options)
  const clones = plan.actions.map((action) => action.clone)
  const merged = [...(records || [])]

  for (const clone of clones) {
    const existingIndex = merged.findIndex((record) => record.id === clone.id)
    if (existingIndex >= 0) {
      merged[existingIndex] = clone
    } else {
      merged.push(clone)
    }
  }

  return {
    records: merged,
    created: clones.map((clone) => ({
      id: clone.id,
      operationalDate: resolveDlrOperationalDate(clone),
      repairSourceRecordId: clone.repairSourceRecordId,
      repairSourceDate: clone.repairSourceDate,
    })),
    skipped: plan.skipped,
    audit: plan.audit,
    plan,
  }
}

export function buildSupabaseSelectExportSql(substationId = '') {
  const substationFilter = substationId
    ? `\n  and substation_id = '${substationId.replace(/'/g, "''")}'`
    : ''
  return `-- Read-only export before April→May repair. Run in Supabase SQL Editor.
select
  id,
  scope,
  substation_id,
  payload->>'substationId' as payload_substation_id,
  payload->>'operationalDate' as operational_date,
  payload->>'log_date' as log_date,
  owner_user_id,
  updated_by,
  updated_at,
  deleted
from public.erp_records
where scope = 'dlr-records'
  and deleted is not true
  and (
    payload::text like '%2026-04-01%'
    or payload::text like '%2026-04-02%'
    or payload::text like '%2026-04-03%'
    or payload::text like '%2026-04-04%'
    or payload::text like '%2026-05-01%'
    or payload::text like '%2026-05-02%'
    or payload::text like '%2026-05-03%'
    or payload::text like '%2026-05-04%'
    or payload::text like '%2026-05-22%'
  )${substationFilter}
order by updated_at asc;`
}
