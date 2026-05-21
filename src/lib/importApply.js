/**
 * Apply planner-approved Safe Merge imports (Excel + JSON modular sources).
 */

import { buildCanonicalBackupData } from './backupRestore.js'
import { IMPORT_PLAN_MODES } from './importPreview.js'
import {
  extractModuleRecordsFromCanonical,
  planWorkspaceImport,
} from './importPlanner.js'
import {
  buildFeederKey,
  buildSubstationKey,
  IMPORT_MODULE_IDS,
  normalizeDateKey,
  normalizeTimeKey,
} from './importStableKeys.js'
import {
  buildImportAccessContext,
  resolveUnknownSubstationAction,
} from './importScopeValidator.js'
import { createLocalId, getNowIso } from './storageAdapter.js'

/** Matches dailyLog hourly grid without importing formula module. */
const DAILY_LOG_HOURS = Array.from({ length: 25 }, (_, index) =>
  `${String(index).padStart(2, '0')}:00`,
)

const DLR_MODULE_NAME = {
  daily_log: 'daily_log',
  maintenance: 'maintenance',
  faults: 'fault',
  battery: 'battery',
  charge_handover: 'charge_handover',
}

function toText(value) {
  return String(value ?? '').trim()
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function recordPayload(record) {
  return record?.payload && isPlainObject(record.payload) ? record.payload : {}
}

function plannedRowMap(plan) {
  const byModule = new Map()
  for (const modulePlan of plan.modulePlans || []) {
    byModule.set(
      modulePlan.moduleId,
      new Map((modulePlan.plannedRows || []).map((row) => [row.index, row])),
    )
  }
  return byModule
}

function resolveSubstationFromRow(row, context, substationIdMap) {
  const substationKey = buildSubstationKey({
    id: row.substationId,
    code: row.substationCode,
    name: row.substationName,
  })
  const resolution = resolveUnknownSubstationAction(context, {
    substationKey,
    substationId: row.substationId,
  })
  const mapped =
    substationIdMap.get(substationKey) ||
    resolution.resolvedSubstationId ||
    row.substationId ||
    ''
  return { substationKey, substationId: mapped, resolution }
}

function buildSubstationRecord(row, substationId) {
  return {
    id: substationId || row.id || createLocalId('sub'),
    code: row.substationCode || row.code || '',
    name: row.substationName || row.name || row.substationCode || 'Imported Substation',
    voltageLevel: row.voltageLevel || row.voltage_level || '',
    address: row.address || row.address_location || '',
    status: row.status || 'active',
    notes: row.notes || '',
    updatedAt: getNowIso(),
  }
}

function buildFeederRecord(row, substationId, feederId) {
  return {
    id: feederId || row.id || createLocalId('fdr'),
    substationId,
    substation_id: substationId,
    name: row.feederName || row.name || 'Imported Feeder',
    code: row.feederCode || '',
    voltageLevel: row.voltageLevel || row.voltage_level || '',
    category: row.feederType || row.category || row.feeder_type_category || '',
    feederType: row.feederType || row.feeder_type_category || '',
    status: row.status || 'active',
    notes: row.notes || '',
    updatedAt: getNowIso(),
  }
}

function resolveFeederId(row, substationId, feederIdMap, existingFeeders = []) {
  const substationKey = buildSubstationKey({ id: substationId })
  const feederKey = buildFeederKey({
    substationKey,
    feederName: row.feederName,
    voltage: row.voltageLevel,
    category: row.feederType,
    id: row.feederId,
  })
  if (row.feederId && feederIdMap.has(row.feederId)) {
    return row.feederId
  }
  if (feederKey && feederIdMap.has(feederKey)) {
    return feederIdMap.get(feederKey)
  }

  const match = existingFeeders.find(
    (feeder) =>
      String(feeder.substationId || feeder.substation_id) === substationId &&
      toText(feeder.name).toLowerCase() === toText(row.feederName).toLowerCase(),
  )
  if (match?.id) {
    return match.id
  }

  const newId = row.feederId || createLocalId('fdr')
  if (feederKey) {
    feederIdMap.set(feederKey, newId)
  }
  return newId
}

function buildDailyLogRowsFromHourly(hourlyEntries = []) {
  const hourIndex = new Map(DAILY_LOG_HOURS.map((hour, index) => [normalizeTimeKey(hour), index]))
  const rows = DAILY_LOG_HOURS.map((hour) => ({
    hour,
    feederReadings: {},
    batteryVoltages: [],
    transformerTaps: [],
    transformerTemperatures: [],
  }))

  for (const entry of hourlyEntries) {
    const slot = normalizeTimeKey(entry.hourSlot || entry.hour)
    const rowIndex = hourIndex.has(slot) ? hourIndex.get(slot) : hourIndex.get('00:00')
    const target = rows[rowIndex ?? 0]
    const feederId = entry.feederId
    if (!feederId) {
      continue
    }
    target.feederReadings[feederId] = {
      kwh: entry.kwh ?? entry.kwh_reading ?? '',
      amp: entry.amp_r || entry.amp || '',
      kv: entry.voltage ?? entry.kv ?? '',
      metadata: {
        entryMode: 'import',
        source: `excel:${entry._sheetRow || ''}`,
      },
    }
  }

  return rows
}

function buildDlrRecord(moduleId, row, { substationId, feederId, existingId }) {
  const moduleName = DLR_MODULE_NAME[moduleId] || moduleId
  const operationalDate =
    normalizeDateKey(row.operationalDate || row.logDate || row.entryDate || row.faultDate) ||
    ''

  const base = {
    id: existingId || row.id || createLocalId('dlr'),
    moduleName,
    substationId,
    operationalDate,
    updatedAt: getNowIso(),
    payload: {},
  }

  if (moduleId === 'daily_log') {
    const existingRows = Array.isArray(row.rows) ? row.rows : []
    const existingManualRows = Array.isArray(row.manualRows) ? row.manualRows : []
    if (existingRows.length || existingManualRows.length) {
      base.payload = {
        shift: row.shift || 'General',
        operatorName: row.operatorName || '',
        inChargeName: row.inChargeName || '',
        approvalStatus: row.approvalStatus || 'draft',
        dayStatus: row.dayStatus || 'draft',
        rows: existingRows.length ? existingRows : existingManualRows,
        manualRows: existingManualRows.length ? existingManualRows : existingRows,
        interruptions: Array.isArray(row.interruptions) ? row.interruptions : [],
      }
      return base
    }

    const hourly = row._hourlyEntries || [row]
    base._partialDailyLogImport = true
    base.payload = {
      shift: row.shift || 'General',
      operatorName: row.operatorName || '',
      inChargeName: row.inChargeName || '',
      approvalStatus: row.approvalStatus || 'draft',
      dayStatus: row.dayStatus || 'draft',
      rows: buildDailyLogRowsFromHourly(hourly),
      manualRows: buildDailyLogRowsFromHourly(hourly),
      interruptions: row.interruptions || [],
    }
    return base
  }

  if (moduleId === 'interruptions') {
    return {
      _interruptionOnly: true,
      substationId,
      operationalDate,
      interruption: {
        id: existingId || row.id || createLocalId('int'),
        feederId: feederId || row.feederId || '',
        feeder_id: feederId || row.feederId || '',
        from_time: row.fromTime || row.from_time || '',
        to_time: row.toTime || row.to_time || '',
        duration_minutes: row.duration_minutes || row.durationMinutes || '',
        event_type: row.eventType || row.reason || '',
        reason: row.eventType || row.reason || '',
        remarks: row.remarks || '',
        load_shedding_flag: row.load_shedding_flag || '',
      },
    }
  }

  if (moduleId === 'maintenance' || moduleId === 'feeder_history_account') {
    base.payload = {
      feederId: feederId || row.feederId || '',
      assetId: row.assetId || '',
      assetName: row.assetName || row.feederName || '',
      maintenanceType: row.workType || row.eventType || row.maintenanceType || '',
      workType: row.workType || row.eventType || '',
      eventType: row.eventType || row.workType || '',
      workDetail: row.description || row.details || '',
      remark: row.remarks || '',
      doneBy: row.done_by || '',
      status: row.status || '',
      fromTime: row.fromTime || '',
      toTime: row.toTime || '',
    }
    return base
  }

  if (moduleId === 'faults') {
    base.payload = {
      feederId: feederId || row.feederId || '',
      faultType: row.faultType || '',
      faultTime: row.faultTime || '',
      cause: row.cause || '',
      actionTaken: row.action_taken || '',
      status: row.status || '',
      remark: row.remarks || '',
    }
    return base
  }

  if (moduleId === 'battery') {
    base.payload = {
      batterySetId: row.batterySet || row.battery_set_section || '',
      voltage: row.voltage || '',
      specificGravity: row.specific_gravity || '',
      chargerStatus: row.charger_status || '',
      remark: row.remarks || '',
    }
    return base
  }

  if (moduleId === 'charge_handover') {
    base.payload = {
      shift: row.shift || '',
      handoverBy: row.handoverBy || row.handed_by || '',
      takenBy: row.taken_by || '',
      details: row.details || '',
      remark: row.remarks || '',
    }
    return base
  }

  return base
}

function aggregateDailyLogIncoming(rows = []) {
  const groups = new Map()
  for (const row of rows) {
    const date = normalizeDateKey(row.operationalDate || row.logDate)
    const stationKey = buildSubstationKey({
      id: row.substationId,
      code: row.substationCode,
      name: row.substationName,
    })
    const groupKey = `${stationKey}::${date}`
    if (!groups.has(groupKey)) {
      groups.set(groupKey, { ...row, operationalDate: date, _hourlyEntries: [] })
    }
    groups.get(groupKey)._hourlyEntries.push(row)
  }
  return Array.from(groups.values())
}

function hasFilledValue(value) {
  if (Array.isArray(value)) {
    return value.some((item) => hasFilledValue(item))
  }
  if (isPlainObject(value)) {
    return Object.keys(value).length > 0
  }
  return value !== undefined && value !== null && String(value).trim() !== ''
}

function mergeArrayValues(existing = [], incoming = []) {
  const next = [...existing]
  incoming.forEach((value, index) => {
    if (hasFilledValue(value)) {
      next[index] = value
    }
  })
  return next.length ? next : incoming
}

function mergeDailyLogRowArrays(existingRows = [], incomingRows = []) {
  if (!incomingRows.length) {
    return existingRows
  }
  if (!existingRows.length) {
    return incomingRows
  }

  const byHour = new Map(existingRows.map((row, index) => [normalizeTimeKey(row?.hour) || `index:${index}`, row]))
  const usedKeys = new Set()
  const mergedRows = existingRows.map((existingRow, index) => {
    const key = normalizeTimeKey(existingRow?.hour) || `index:${index}`
    const incomingRow =
      incomingRows.find((row, rowIndex) => (normalizeTimeKey(row?.hour) || `index:${rowIndex}`) === key) ||
      null
    if (!incomingRow) {
      return existingRow
    }
    usedKeys.add(key)
    const incomingReadings = incomingRow.feederReadings || {}
    const merged = {
      ...existingRow,
      ...incomingRow,
      feederReadings: Object.keys(incomingReadings).length
        ? {
            ...(existingRow.feederReadings || {}),
            ...incomingReadings,
          }
        : existingRow.feederReadings || {},
    }
    for (const keyName of ['batteryVoltages', 'transformerTaps', 'transformerTemperatures']) {
      if (Array.isArray(existingRow[keyName]) || Array.isArray(incomingRow[keyName])) {
        merged[keyName] = mergeArrayValues(existingRow[keyName] || [], incomingRow[keyName] || [])
      }
    }
    return merged
  })

  incomingRows.forEach((row, index) => {
    const key = normalizeTimeKey(row?.hour) || `index:${index}`
    if (!usedKeys.has(key) && !byHour.has(key)) {
      mergedRows.push(row)
    }
  })

  return mergedRows
}

function interruptionKey(interruption = {}) {
  const id = toText(interruption.id)
  if (id) {
    return `id:${id}`
  }
  return [
    toText(interruption.feederId || interruption.feeder_id),
    normalizeTimeKey(interruption.fromTime || interruption.from_time),
    normalizeTimeKey(interruption.toTime || interruption.to_time),
    toText(interruption.eventType || interruption.event_type || interruption.reason).toLowerCase(),
  ]
    .filter(Boolean)
    .join('::')
}

function mergeInterruptions(existing = [], incoming = []) {
  if (!incoming.length) {
    return existing
  }
  const map = new Map()
  const order = []
  for (const item of existing) {
    const key = interruptionKey(item)
    if (!key) {
      order.push(item)
      continue
    }
    map.set(key, item)
    order.push(key)
  }
  for (const item of incoming) {
    const key = interruptionKey(item)
    if (!key) {
      order.push(item)
      continue
    }
    if (!map.has(key)) {
      order.push(key)
    }
    map.set(key, { ...(map.get(key) || {}), ...item })
  }
  return order.map((item) => (typeof item === 'string' ? map.get(item) : item)).filter(Boolean)
}

function mergeDailyLogRecord(existingRecord, incomingRecord) {
  const {
    _partialDailyLogImport: partialDailyLogImport = false,
    ...cleanIncomingRecord
  } = incomingRecord || {}
  if (!existingRecord) {
    return cleanIncomingRecord
  }
  const existingPayload = recordPayload(existingRecord)
  const incomingPayload = recordPayload(cleanIncomingRecord)
  const mergedPayload = {
    ...existingPayload,
    ...incomingPayload,
    rows: mergeDailyLogRowArrays(existingPayload.rows || [], incomingPayload.rows || []),
    manualRows: mergeDailyLogRowArrays(
      existingPayload.manualRows || existingPayload.rows || [],
      incomingPayload.manualRows || incomingPayload.rows || [],
    ),
    interruptions: mergeInterruptions(existingPayload.interruptions || [], incomingPayload.interruptions || []),
  }
  if (partialDailyLogImport) {
    for (const key of ['shift', 'operatorName', 'inChargeName', 'approvalStatus', 'dayStatus']) {
      if (existingPayload[key] !== undefined) {
        mergedPayload[key] = existingPayload[key]
      }
    }
  }
  return {
    ...existingRecord,
    ...cleanIncomingRecord,
    id: cleanIncomingRecord.id || existingRecord.id,
    payload: mergedPayload,
  }
}

function findExistingDailyLogRecord(currentData = {}, { id = '', substationId = '', operationalDate = '' } = {}) {
  const date = normalizeDateKey(operationalDate)
  const records = currentData.dlrRecords || []
  if (id) {
    const byId = records.find((record) => toText(record.id) === toText(id))
    if (byId) {
      return byId
    }
  }
  return records.find((record) => {
    const payload = recordPayload(record)
    const moduleName = toText(record.moduleName || payload.moduleName)
    const looksLikeDailyLog =
      moduleName === 'daily_log' ||
      Array.isArray(payload.rows) ||
      Array.isArray(payload.manualRows)
    return (
      looksLikeDailyLog &&
      toText(record.substationId || payload.substationId) === toText(substationId) &&
      normalizeDateKey(record.operationalDate || payload.operationalDate || payload.date) === date
    )
  })
}

function upsertInterruption(interruptions = [], incoming) {
  return mergeInterruptions(interruptions, incoming ? [incoming] : [])
}

/**
 * Build a partial canonical backup payload containing only planner-approved rows.
 */
export function buildCanonicalSnapshotFromPlannedRows({
  source,
  plan,
  profile = null,
  confirmUnknownSubstations = false,
} = {}) {
  if (!plan?.ok && plan?.preview?.totals?.error) {
    throw new Error('Import plan has blocking errors.')
  }
  if (plan.preview?.needsUnknownSubstationConfirmation && !confirmUnknownSubstations) {
    throw new Error('Confirm unknown substation creation before apply.')
  }

  const normalized = plan.normalized || {}
  const incomingModules =
    source?.modules ||
    (normalized.modular ? normalized.modular : extractModuleRecordsFromCanonical(plan.incomingData))

  const accessContext = buildImportAccessContext(profile, {
    substations: plan.currentData?.substations || [],
    userSubstationMappings: plan.currentData?.userSubstationMappings || [],
  })

  const plannedByModule = plannedRowMap(plan)
  const substationIdMap = new Map(accessContext.substationKeyToId)
  const feederIdMap = new Map()

  const substations = []
  const feeders = []
  const dlrRecords = []
  const notices = []
  const assetHistory = []
  const settings = {}
  const userSubstationMappings = []
  const interruptionBuckets = new Map()

  function includeRow(moduleId, index) {
    const planned = plannedByModule.get(moduleId)?.get(index)
    return planned && (planned.action === 'create' || planned.action === 'update')
  }

  function existingIdFor(moduleId, index) {
    return plannedByModule.get(moduleId)?.get(index)?.existingId || ''
  }

  // Process substations first
  ;(incomingModules.substations || []).forEach((row, index) => {
    if (!includeRow('substations', index)) {
      return
    }
    const { substationKey, substationId, resolution } = resolveSubstationFromRow(
      row,
      accessContext,
      substationIdMap,
    )
    let id = existingIdFor('substations', index) || substationId
    if (!id && resolution.action === 'create') {
      id = row.id || createLocalId('sub')
      substationIdMap.set(substationKey, id)
      if (row.substationCode) {
        substationIdMap.set(buildSubstationKey({ code: row.substationCode }), id)
      }
      if (row.substationName) {
        substationIdMap.set(buildSubstationKey({ name: row.substationName }), id)
      }
    }
    substations.push(buildSubstationRecord(row, id))
  })

  const existingFeeders = plan.currentData?.masters?.feeders || []

  ;(incomingModules.feeders || []).forEach((row, index) => {
    if (!includeRow('feeders', index)) {
      return
    }
    const { substationId } = resolveSubstationFromRow(row, accessContext, substationIdMap)
    const stationId = substationId || substationIdMap.get(buildSubstationKey({
      code: row.substationCode,
      name: row.substationName,
    }))
    if (!stationId) {
      return
    }
    const feederId = existingIdFor('feeders', index) || resolveFeederId(row, stationId, feederIdMap, [
      ...existingFeeders,
      ...feeders,
    ])
    feeders.push(buildFeederRecord(row, stationId, feederId))
    feederIdMap.set(feederId, feederId)
  })

  const dailyLogIncoming = incomingModules.daily_log || []
  const dailyRows = aggregateDailyLogIncoming(dailyLogIncoming)
  dailyRows.forEach((row) => {
    const hourlyEntries = row._hourlyEntries || []
    const shouldApply = hourlyEntries.some((entry) => {
      const index = dailyLogIncoming.indexOf(entry)
      return index >= 0 && includeRow('daily_log', index)
    })
    if (!shouldApply) {
      return
    }
    const firstIndex = dailyLogIncoming.indexOf(hourlyEntries[0])
    const { substationId } = resolveSubstationFromRow(row, accessContext, substationIdMap)
    if (!substationId) {
      return
    }
    for (const hourly of row._hourlyEntries || []) {
      hourly.feederId = resolveFeederId(hourly, substationId, feederIdMap, [...existingFeeders, ...feeders])
      hourly.substationId = substationId
    }
    const existingId = firstIndex >= 0 ? existingIdFor('daily_log', firstIndex) : ''
    const record = buildDlrRecord('daily_log', row, {
      substationId,
      existingId,
    })
    const existingRecord = findExistingDailyLogRecord(plan.currentData, {
      id: existingId,
      substationId,
      operationalDate: record.operationalDate,
    })
    const mergedRecord = mergeDailyLogRecord(existingRecord, record)
    dlrRecords.push(mergedRecord)
    interruptionBuckets.set(`${substationId}::${mergedRecord.operationalDate}`, mergedRecord)
  })

  ;(incomingModules.interruptions || []).forEach((row, index) => {
    if (!includeRow('interruptions', index)) {
      return
    }
    const { substationId } = resolveSubstationFromRow(row, accessContext, substationIdMap)
    if (!substationId) {
      return
    }
    const date = normalizeDateKey(row.operationalDate || row.logDate)
    const bucketKey = `${substationId}::${date}`
    let parent = interruptionBuckets.get(bucketKey)
    if (!parent) {
      const existingParent = findExistingDailyLogRecord(plan.currentData, {
        substationId,
        operationalDate: date,
      })
      parent = buildDlrRecord(
        'daily_log',
        { operationalDate: date, substationId, _hourlyEntries: [] },
        { substationId, existingId: existingParent?.id || '' },
      )
      parent = mergeDailyLogRecord(existingParent, parent)
      dlrRecords.push(parent)
      interruptionBuckets.set(bucketKey, parent)
    }
    const feederId = resolveFeederId(row, substationId, feederIdMap, [...existingFeeders, ...feeders])
    const built = buildDlrRecord('interruptions', { ...row, feederId }, {
      substationId,
      feederId,
      existingId: existingIdFor('interruptions', index),
    })
    parent.payload.interruptions = upsertInterruption(parent.payload.interruptions || [], built.interruption)
  })

  for (const moduleId of ['maintenance', 'faults', 'battery', 'charge_handover', 'feeder_history_account']) {
    ;(incomingModules[moduleId] || []).forEach((row, index) => {
      if (!includeRow(moduleId, index)) {
        return
      }
      const { substationId } = resolveSubstationFromRow(row, accessContext, substationIdMap)
      if (!substationId) {
        return
      }
      const feederId = resolveFeederId(row, substationId, feederIdMap, [...existingFeeders, ...feeders])
      dlrRecords.push(
        buildDlrRecord(moduleId, row, {
          substationId,
          feederId,
          existingId: existingIdFor(moduleId, index),
        }),
      )
    })
  }

  ;(incomingModules.asset_history_account || []).forEach((row, index) => {
    if (!includeRow('asset_history_account', index)) {
      return
    }
    const { substationId } = resolveSubstationFromRow(row, accessContext, substationIdMap)
    assetHistory.push({
      id: existingIdFor('asset_history_account', index) || row.id || createLocalId('ash'),
      substationId,
      assetName: row.assetName || row.assetKey || '',
      assetType: row.assetType || '',
      entryDate: normalizeDateKey(row.entryDate || row.operationalDate),
      eventType: row.eventType || '',
      details: row.details || '',
      remarks: row.remarks || '',
      updatedAt: getNowIso(),
    })
  })

  ;(incomingModules.settings_mappings || []).forEach((row, index) => {
    if (!includeRow('settings_mappings', index)) {
      return
    }
    const group = toText(row.settingGroup)
    const key = toText(row.settingKey)
    if (group === 'user_substation_mappings') {
      userSubstationMappings.push({
        id: existingIdFor('settings_mappings', index) || row.id || createLocalId('map'),
        userId: row.userId || row.user_id || '',
        substationId: row.substationId || '',
        updatedAt: getNowIso(),
      })
      return
    }
    if (!settings[group]) {
      settings[group] = {}
    }
    settings[group][key] = row.value
  })

  ;(incomingModules.notices || []).forEach((row, index) => {
    if (!includeRow('notices', index)) {
      return
    }
    const { substationId } = resolveSubstationFromRow(row, accessContext, substationIdMap)
    notices.push({
      id: existingIdFor('notices', index) || row.id || createLocalId('ntc'),
      substationId: substationId || '',
      title: row.title || '',
      message: row.message || '',
      priority: row.priority || '',
      noticeDate: normalizeDateKey(row.noticeDate),
      activeFrom: normalizeDateKey(row.active_from || row.activeFrom),
      activeTo: normalizeDateKey(row.active_to || row.activeTo),
      remarks: row.remarks || '',
      updatedAt: getNowIso(),
    })
  })

  return buildCanonicalBackupData({
    substations,
    masters: { feeders },
    dlrRecords,
    notices,
    assetHistory,
    settings,
    userSubstationMappings,
  })
}

export function canApplyPlannedImport(plan, { confirmUnknownSubstations = false } = {}) {
  if (!plan?.preview) {
    return false
  }
  if ((plan.preview.totals?.error || 0) > 0) {
    return false
  }
  if (plan.preview.needsUnknownSubstationConfirmation && !confirmUnknownSubstations) {
    return false
  }
  return Boolean(plan.preview.canApply)
}

/**
 * Apply Safe Merge using planner output (no full backup replace).
 */
export async function applyPlannedWorkspaceImport({
  source,
  plan,
  applyBackupFn,
  confirmUnknownSubstations = false,
}) {
  if (!canApplyPlannedImport(plan, { confirmUnknownSubstations })) {
    throw new Error(plan.preview?.applyNote || 'Import cannot be applied.')
  }

  const partial = buildCanonicalSnapshotFromPlannedRows({
    source,
    plan,
    profile: plan.profile || null,
    confirmUnknownSubstations,
  })

  const totals = plan.preview?.totals || {}
  const result = await applyBackupFn(partial, {
    mode: 'merge',
    importMode: 'safe_merge',
    plannerTotals: totals,
  })

  return {
    ...result,
    applied: totals,
    applyMode: 'safe_merge',
    legacyFallbackUsed: false,
  }
}

export async function applySafeMergeImport({
  source,
  profile,
  workspace = {},
  current = null,
  confirmUnknownSubstations = false,
  applyBackupFn,
} = {}) {
  const plan = planWorkspaceImport({
    source,
    profile,
    mode: IMPORT_PLAN_MODES.SAFE_MERGE,
    workspace,
    current,
    confirmUnknownSubstations,
  })
  plan.profile = profile

  if ((source?.parseErrors || []).length) {
    throw new Error('Excel parse errors must be resolved before apply.')
  }

  return applyPlannedWorkspaceImport({
    source,
    plan,
    applyBackupFn,
    confirmUnknownSubstations,
  })
}

export { IMPORT_MODULE_IDS }
