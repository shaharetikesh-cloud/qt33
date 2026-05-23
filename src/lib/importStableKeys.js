/**
 * Deterministic stable keys for import planning (Excel + JSON).
 * Prefer existing record ids when present; stable keys prevent duplicate creates.
 */

export const IMPORT_MODULE_IDS = [
  'substations',
  'feeders',
  'daily_log',
  'interruptions',
  'maintenance',
  'faults',
  'battery',
  'charge_handover',
  'feeder_history_account',
  'asset_history_account',
  'settings_mappings',
  'notices',
]

const REQUIRED_STABLE_FIELDS = {
  substations: ['substationKey'],
  feeders: ['substationKey', 'feederKey'],
  daily_log: ['substationKey', 'logDate'],
  interruptions: ['substationKey', 'logDate', 'fromTime', 'toTime'],
  maintenance: ['substationKey', 'entryDate', 'workType'],
  faults: ['substationKey', 'faultDate', 'faultTime', 'faultType'],
  battery: ['substationKey', 'entryDate'],
  charge_handover: ['substationKey', 'entryDate'],
  feeder_history_account: ['substationKey', 'feederKey', 'entryDate', 'eventType'],
  asset_history_account: ['substationKey', 'assetKey', 'entryDate', 'eventType'],
  settings_mappings: ['settingGroup', 'settingKey'],
  notices: ['titleKey', 'noticeDate'],
}

function toText(value) {
  return String(value ?? '').trim()
}

export function normalizeText(value) {
  return toText(value)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9/_\-. ]+/g, '')
}

export function normalizeDateKey(value) {
  const text = toText(value)
  if (!text) {
    return ''
  }
  const isoMatch = text.match(/^(\d{4}-\d{2}-\d{2})/)
  if (isoMatch) {
    return isoMatch[1]
  }
  const parsed = Date.parse(text)
  if (Number.isFinite(parsed)) {
    const date = new Date(parsed)
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${month}-${day}`
  }
  return normalizeText(text)
}

export function normalizeTimeKey(value) {
  const text = toText(value)
  if (!text) {
    return ''
  }
  const match = text.match(/^(\d{1,2}):(\d{2})/)
  if (!match) {
    return normalizeText(text)
  }
  return `${String(match[1]).padStart(2, '0')}:${match[2]}`
}

export function buildSubstationKey({ id = '', code = '', name = '' } = {}) {
  const recordId = toText(id)
  if (recordId) {
    return `id:${recordId}`
  }
  const codeKey = normalizeText(code)
  const nameKey = normalizeText(name)
  if (codeKey) {
    return `code:${codeKey}`
  }
  if (nameKey) {
    return `name:${nameKey}`
  }
  return ''
}

export function buildFeederKey({
  substationKey = '',
  feederName = '',
  name = '',
  voltage = '',
  category = '',
  feederType = '',
  id = '',
} = {}) {
  const recordId = toText(id)
  if (recordId) {
    return `id:${recordId}`
  }
  const station = toText(substationKey)
  const label = normalizeText(feederName || name)
  if (!station || !label) {
    return ''
  }
  const voltageKey = normalizeText(voltage || category || feederType)
  return voltageKey
    ? `${station}|${label}|${voltageKey}`
    : `${station}|${label}`
}

function joinKey(parts = []) {
  return parts.map((part) => toText(part)).filter(Boolean).join('::')
}

export function getRequiredStableFields(moduleId) {
  return REQUIRED_STABLE_FIELDS[moduleId] || []
}

export function validateStableKeyFields(moduleId, parts = {}) {
  const required = getRequiredStableFields(moduleId)
  const missing = required.filter((field) => !toText(parts[field]))
  return {
    ok: missing.length === 0,
    missing,
  }
}

/**
 * Build stable key parts + composite key for a normalized import row.
 */
export function buildModuleStableKey(moduleId, record = {}, context = {}) {
  const substationKey =
    record.substationKey ||
    buildSubstationKey({
      id: record.substationId || record.substation_id,
      code: record.substationCode || record.code,
      name: record.substationName || record.substation,
    }) ||
    context.resolveSubstationKey?.(record) ||
    ''

  const feederKey =
    record.feederKey ||
    buildFeederKey({
      substationKey,
      feederName: record.feederName || record.feeder_name || record.feeder,
      name: record.feederName || record.feeder_name,
      voltage: record.voltage || record.voltageLevel || record.voltage_level,
      category: record.category || record.feederType || record.feeder_type,
      id: record.feederId || record.feeder_id,
    })

  const logDate = normalizeDateKey(
    record.logDate || record.operationalDate || record.operational_date || record.date,
  )
  const entryDate = normalizeDateKey(record.entryDate || record.operationalDate || record.date)
  const faultDate = normalizeDateKey(record.faultDate || record.operationalDate || record.date)
  const noticeDate = normalizeDateKey(record.noticeDate || record.date || record.publishedAt)

  const parts = {
    substationKey,
    feederKey,
    logDate,
    entryDate,
    faultDate,
    noticeDate,
    hourSlot: normalizeText(record.hourSlot || record.hour_slot || record.hour || ''),
    fromTime: normalizeTimeKey(record.fromTime || record.from_time || record.time),
    toTime: normalizeTimeKey(record.toTime || record.to_time),
    reason: normalizeText(record.reason || record.eventType || record.event_type || record.type),
    workType: normalizeText(
      record.workType || record.work_type || record.maintenanceType || record.maintenance_type,
    ),
    faultType: normalizeText(record.faultType || record.fault_type),
    faultTime: normalizeTimeKey(record.faultTime || record.fault_time || record.time),
    batterySet: normalizeText(record.batterySet || record.battery_set || record.section || ''),
    shift: normalizeText(record.shift || record.shiftName || record.shift_name || ''),
    person: normalizeText(record.person || record.handoverBy || record.handover_by || ''),
    assetKey: normalizeText(record.assetKey || record.assetId || record.asset_id || record.assetName),
    eventType: normalizeText(record.eventType || record.event_type),
    settingGroup: normalizeText(record.settingGroup || record.setting_group || record.group || 'settings'),
    settingKey: normalizeText(record.settingKey || record.setting_key || record.key || record.id),
    titleKey: normalizeText(record.titleKey || record.title),
    recordId: toText(record.id),
  }

  let stableKey = ''
  switch (moduleId) {
    case 'substations':
      stableKey = parts.substationKey
      break
    case 'feeders':
      stableKey = joinKey([parts.substationKey, parts.feederKey])
      break
    case 'daily_log':
      stableKey = joinKey([parts.substationKey, parts.logDate])
      break
    case 'interruptions':
      stableKey = joinKey([
        parts.substationKey,
        parts.feederKey,
        parts.logDate,
        parts.fromTime,
        parts.toTime,
        parts.reason,
      ])
      break
    case 'maintenance':
    case 'feeder_history_account':
      stableKey = joinKey([
        parts.substationKey,
        parts.feederKey || parts.assetKey,
        parts.entryDate,
        parts.workType || parts.eventType,
      ])
      break
    case 'faults':
      stableKey = joinKey([
        parts.substationKey,
        parts.feederKey,
        parts.faultDate,
        parts.faultTime,
        parts.faultType,
      ])
      break
    case 'battery':
      stableKey = joinKey([parts.substationKey, parts.entryDate, parts.batterySet])
      break
    case 'charge_handover':
      stableKey = joinKey([parts.substationKey, parts.entryDate, parts.shift, parts.person])
      break
    case 'asset_history_account':
      stableKey = joinKey([parts.substationKey, parts.assetKey, parts.entryDate, parts.eventType])
      break
    case 'settings_mappings':
      stableKey = joinKey([parts.substationKey || 'global', parts.settingGroup, parts.settingKey])
      break
    case 'notices':
      stableKey = joinKey([parts.substationKey || 'global', parts.titleKey, parts.noticeDate])
      break
    default:
      stableKey = parts.recordId ? `id:${parts.recordId}` : ''
  }

  const validation = validateStableKeyFields(moduleId, parts)
  if (!stableKey && parts.recordId) {
    stableKey = `id:${parts.recordId}`
    return { stableKey, parts, validation: { ok: true, missing: [] } }
  }

  return { stableKey, parts, validation }
}

/**
 * Planner/import stable key: composite key when possible; id fallback with warning when id present.
 */
export function buildImportStableKey(moduleId, record = {}, context = {}) {
  const base = buildModuleStableKey(moduleId, record, context)
  const recordId = toText(record.id)

  if (base.validation.ok || moduleId === 'settings_mappings') {
    return {
      stableKey: base.stableKey,
      parts: base.parts,
      validation: base.validation,
      warnings: [],
      usedIdFallback: false,
    }
  }

  if (recordId) {
    return {
      stableKey: `id:${recordId}`,
      parts: base.parts,
      validation: { ok: true, missing: [] },
      warnings: [
        {
          code: 'stable_key_id_fallback',
          message: `Stable key fields missing (${base.validation.missing.join(', ')}); using id:${recordId}.`,
          missing: base.validation.missing,
        },
      ],
      usedIdFallback: true,
    }
  }

  return {
    stableKey: base.stableKey,
    parts: base.parts,
    validation: base.validation,
    warnings: [],
    usedIdFallback: false,
  }
}
