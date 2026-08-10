import {
  buildCanonicalBackupData,
  extractBackupPayload,
  validateBackupSnapshot,
} from './backupRestore.js'
import {
  buildFeederKey,
  buildImportStableKey,
  buildModuleStableKey,
  buildSubstationKey,
  IMPORT_MODULE_IDS,
} from './importStableKeys.js'
import {
  resolveDlrModuleName,
  resolveDlrOperationalDate,
  resolveDlrSubstationId,
} from './dlrRecordNormalize.js'
import {
  buildImportAccessContext,
  canRecreateDeletedMaster,
  resolveUnknownSubstationAction,
  validateImportScope,
} from './importScopeValidator.js'
import {
  buildImportPreviewSummary,
  createEmptyModulePreview,
  IMPORT_PLAN_MODES,
} from './importPreview.js'

export { IMPORT_PLAN_MODES, IMPORT_MODULE_IDS }

const MODULE_LABELS = {
  substations: 'Substations',
  feeders: 'Feeders',
  daily_log: 'Daily Log',
  interruptions: 'Interruptions',
  maintenance: 'Maintenance',
  faults: 'Faults',
  battery: 'Battery',
  charge_handover: 'Charge Handover',
  feeder_history_account: 'Feeder History Account',
  asset_history_account: 'Asset History Account',
  settings_mappings: 'Settings/Mappings',
  notices: 'Notices',
}

const DLR_MODULE_NAMES = {
  daily_log: 'daily_log',
  maintenance: 'maintenance',
  faults: 'fault',
  battery: 'battery',
  charge_handover: 'charge_handover',
}

const DLR_IMPORT_MODULE_IDS = new Set([
  'daily_log',
  'interruptions',
  'maintenance',
  'faults',
  'battery',
  'charge_handover',
  'feeder_history_account',
])

function toText(value) {
  return String(value ?? '').trim()
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function recordPayload(record) {
  return record?.payload && isPlainObject(record.payload) ? record.payload : record
}

function mapResolvedDlrModuleToImportModule(moduleName) {
  const token = toText(moduleName).toLowerCase().replace(/-/g, '_')
  if (token === 'daily_log' || token === 'dailylog') {
    return 'daily_log'
  }
  const targetModule = Object.entries(DLR_MODULE_NAMES).find(([, value]) => value === token)?.[0]
  return targetModule || ''
}

function normalizeDlrImportRow(moduleId, rawRecord = {}, context = {}) {
  const record = { ...rawRecord }
  const payload = recordPayload(record)
  const merged = {
    ...record,
    ...payload,
    id: toText(record.id || payload.id),
  }

  const substationId = resolveDlrSubstationId(merged, {
    substations: context.substations || [],
  })
  const operationalDate = resolveDlrOperationalDate(merged)
  const moduleName = resolveDlrModuleName(merged) || toText(merged.moduleName)

  const base = {
    ...merged,
    substationId,
    substation_id: substationId,
    operationalDate,
    operational_date: operationalDate,
    logDate: operationalDate,
    entryDate: operationalDate,
    faultDate: operationalDate,
    moduleName,
    substationCode: toText(merged.substationCode || merged.code || merged.substation_code),
    substationName: toText(
      merged.substationName || merged.substation_name || merged.substation,
    ),
    feederId: toText(merged.feederId || merged.feeder_id || context.feederId),
    feederName: toText(merged.feederName || merged.feeder_name || merged.feeder),
    faultType: toText(merged.faultType || merged.fault_type || payload.faultType),
    faultTime: toText(merged.faultTime || merged.fault_time || payload.faultTime || merged.time),
    workType: toText(
      merged.workType ||
        merged.work_type ||
        merged.maintenanceType ||
        merged.maintenance_type ||
        merged.eventType,
    ),
  }

  if (moduleId === 'interruptions') {
    return {
      ...base,
      substationId: substationId || toText(context.substationId),
      operationalDate: operationalDate || toText(context.operationalDate),
      logDate: operationalDate || toText(context.operationalDate),
      feederId: base.feederId || toText(context.feederId),
      fromTime: toText(
        merged.fromTime || merged.from_time || payload.fromTime || payload.time || context.fromTime,
      ),
      toTime: toText(merged.toTime || merged.to_time || payload.toTime || context.toTime),
      eventType: toText(
        merged.eventType || merged.event_type || payload.eventType || payload.reason,
      ),
      parentRecordId: toText(context.parentRecordId),
    }
  }

  return base
}

function normalizeImportRow(moduleId, rawRecord = {}, context = {}) {
  if (DLR_IMPORT_MODULE_IDS.has(moduleId)) {
    return normalizeDlrImportRow(moduleId, rawRecord, context)
  }

  const record = { ...rawRecord }
  const payload = recordPayload(record)

  return {
    ...record,
    ...payload,
    id: record.id || payload.id || '',
    substationId: record.substationId || record.substation_id || payload.substationId || '',
    substationCode: record.substationCode || record.code || payload.substationCode || '',
    substationName: record.substationName || record.substation || payload.substationName || '',
    feederId: record.feederId || record.feeder_id || payload.feederId || '',
    feederName: record.feederName || record.feeder_name || payload.feederName || '',
    operationalDate: record.operationalDate || record.operational_date || payload.operationalDate || '',
    moduleName: record.moduleName || payload.moduleName || '',
  }
}

/**
 * Normalize JSON backup envelopes, raw canonical objects, or future Excel row batches.
 */
export function normalizeImportSource(source) {
  if (!source) {
    return { ok: false, errors: ['Import source is empty.'], data: buildCanonicalBackupData() }
  }

  if (source?.modules && typeof source.modules === 'object') {
    return {
      ok: true,
      sourceType: source.sourceType || 'modular',
      data: buildCanonicalBackupData(source.modules),
      modular: source.modules,
      errors: [],
    }
  }

  if (source?.data || source?.snapshotPayload || source?.backupVersion) {
    const validation = validateBackupSnapshot(source)
    return {
      ok: validation.ok,
      sourceType: 'json_backup',
      data: validation.data || buildCanonicalBackupData(extractBackupPayload(source) || {}),
      validation,
      errors: validation.errors || [],
    }
  }

  return {
    ok: true,
    sourceType: 'canonical',
    data: buildCanonicalBackupData(source),
    errors: [],
  }
}

export function extractModuleRecordsFromCanonical(data = {}) {
  const masters = data.masters || {}
  const substations = data.substations || []
  const dlrContext = { substations }
  const feeders = masters.feeders || []
  const dlrRecords = data.dlrRecords || []
  const notices = data.notices || []
  const assetHistory = data.assetHistory || []
  const mappings = data.userSubstationMappings || []
  const settings = data.settings || {}

  const byModule = {
    substations: substations.map((row) => normalizeImportRow('substations', row)),
    feeders: feeders.map((row) => normalizeImportRow('feeders', row)),
    daily_log: [],
    interruptions: [],
    maintenance: [],
    faults: [],
    battery: [],
    charge_handover: [],
    feeder_history_account: [],
    asset_history_account: assetHistory.map((row) => normalizeImportRow('asset_history_account', row)),
    settings_mappings: [],
    notices: notices.map((row) => normalizeImportRow('notices', row)),
  }

  for (const record of dlrRecords) {
    const resolvedModule = resolveDlrModuleName(record)
    const importModule = mapResolvedDlrModuleToImportModule(resolvedModule)

    if (importModule === 'daily_log') {
      const dailyRow = normalizeImportRow('daily_log', record, dlrContext)
      byModule.daily_log.push(dailyRow)
      const payload = recordPayload(record)
      const interruptions = Array.isArray(payload?.interruptions) ? payload.interruptions : []
      for (const interruption of interruptions) {
        byModule.interruptions.push(
          normalizeImportRow('interruptions', interruption, {
            ...dlrContext,
            substationId: dailyRow.substationId,
            operationalDate: dailyRow.operationalDate,
            parentRecordId: dailyRow.id,
          }),
        )
      }
      continue
    }

    if (importModule && byModule[importModule]) {
      byModule[importModule].push(normalizeImportRow(importModule, record, dlrContext))
      if (importModule === 'maintenance') {
        byModule.feeder_history_account.push(
          normalizeImportRow('feeder_history_account', record, dlrContext),
        )
      }
    }
  }

  const settingsRows = []
  if (isPlainObject(settings)) {
    for (const [key, value] of Object.entries(settings)) {
      if (isPlainObject(value)) {
        for (const [childKey, childValue] of Object.entries(value)) {
          settingsRows.push({
            settingGroup: key,
            settingKey: childKey,
            value: childValue,
            substationId: '',
          })
        }
      } else {
        settingsRows.push({
          settingGroup: 'settings',
          settingKey: key,
          value,
          substationId: '',
        })
      }
    }
  }

  byModule.settings_mappings = [
    ...settingsRows.map((row) => normalizeImportRow('settings_mappings', row)),
    ...mappings.map((row) =>
      normalizeImportRow('settings_mappings', {
        ...row,
        settingGroup: 'user_substation_mappings',
        settingKey: row.id || `${row.userId || row.user_id}-${row.substationId || row.substation_id}`,
      }),
    ),
  ]

  return byModule
}

function extractModuleRecordsFromModular(modular = {}) {
  return Object.fromEntries(
    IMPORT_MODULE_IDS.map((moduleId) => {
      const rows = Array.isArray(modular[moduleId]) ? modular[moduleId] : []
      return [moduleId, rows.map((row) => normalizeImportRow(moduleId, row))]
    }),
  )
}

function buildExistingIndex(records = [], moduleId, resolver = {}) {
  const byId = new Map()
  const byStableKey = new Map()

  for (const raw of records) {
    const row = normalizeImportRow(moduleId, raw, resolver)
    const id = toText(row.id)
    const substationKey = buildSubstationKey({
      id: row.substationId,
      code: row.substationCode,
      name: row.substationName,
    })
    const { stableKey } = buildImportStableKey(moduleId, { ...row, substationKey }, resolver)
    if (id) {
      byId.set(id, row)
    }
    if (stableKey) {
      byStableKey.set(stableKey, row)
    }
  }

  return { byId, byStableKey }
}

export function compareExistingRecord({ moduleId, incoming, existing, mode = IMPORT_PLAN_MODES.SAFE_MERGE }) {
  if (!existing) {
    return { action: 'create', conflict: false, reason: 'not_found' }
  }

  const incomingId = toText(incoming?.id)
  const existingId = toText(existing?.id)
  const substationKey = buildSubstationKey({
    id: incoming?.substationId,
    code: incoming?.substationCode,
    name: incoming?.substationName,
  })
  const incomingStable = buildModuleStableKey(moduleId, { ...incoming, substationKey }).stableKey
  const existingStable = buildModuleStableKey(moduleId, {
    ...existing,
    substationKey: buildSubstationKey({
      id: existing?.substationId,
      code: existing?.substationCode,
      name: existing?.substationName,
    }),
  }).stableKey

  if (incomingId && existingId && incomingId === existingId) {
    if (incomingStable && existingStable && incomingStable !== existingStable) {
      return { action: 'error', conflict: true, reason: 'id_stable_key_mismatch' }
    }
    return { action: mode === IMPORT_PLAN_MODES.SAFE_MERGE ? 'update' : 'skip', conflict: false, reason: 'same_id' }
  }

  if (incomingStable && existingStable && incomingStable === existingStable) {
    if (incomingId && existingId && incomingId !== existingId) {
      return { action: 'error', conflict: true, reason: 'stable_key_id_collision' }
    }
    return { action: mode === IMPORT_PLAN_MODES.SAFE_MERGE ? 'update' : 'skip', conflict: false, reason: 'same_stable_key' }
  }

  return { action: 'skip', conflict: true, reason: 'different_identity' }
}

function trackUnknownSubstation(registry, context, { substationKey, substationLabel, substationId }) {
  const key = substationKey || buildSubstationKey({ id: substationId })
  if (!key || registry.has(key)) {
    return
  }
  const resolution = resolveUnknownSubstationAction(context, { substationKey: key, substationId })
  registry.set(key, {
    substationKey: key,
    label: substationLabel || key,
    suggestedAction: resolution.action,
    eligible: resolution.eligible,
    needsCreateConfirmation: Boolean(resolution.needsCreateConfirmation),
  })
}

function trackUnknownFeeder(registry, { feederKey, feederLabel, substationKey }) {
  const key = feederKey || feederLabel
  if (!key || registry.has(key)) {
    return
  }
  registry.set(key, {
    feederKey: key,
    label: feederLabel || key,
    substationKey: substationKey || '',
    suggestedAction: 'map_to_existing',
  })
}

function planModuleImport({
  moduleId,
  incomingRows = [],
  existingRows = [],
  context,
  mode = IMPORT_PLAN_MODES.VALIDATE_ONLY,
  feederIndex = new Map(),
}) {
  const preview = createEmptyModulePreview(moduleId, MODULE_LABELS[moduleId] || moduleId)
  const existingIndex = buildExistingIndex(existingRows, moduleId, {
    substations: context.substations || [],
  })
  const seenStableKeys = new Map()
  const seenIds = new Map()
  const conflicts = []
  const plannedRows = []

  for (let index = 0; index < incomingRows.length; index += 1) {
    const incoming = incomingRows[index]
    const substationKey = buildSubstationKey({
      id: incoming.substationId,
      code: incoming.substationCode,
      name: incoming.substationName,
    })
    const {
      stableKey,
      validation,
      warnings: stableKeyWarnings = [],
    } = buildImportStableKey(moduleId, { ...incoming, substationKey })

    const scope = validateImportScope(context, {
      substationId: incoming.substationId,
      substationKey,
      moduleId,
      allowUnknownSubstation: moduleId === 'substations',
    })

    const rowRef = {
      moduleId,
      index,
      id: incoming.id || '',
      stableKey,
      substationKey,
      substationId: scope.unknown?.resolvedSubstationId || incoming.substationId || '',
    }

    if (!validation.ok && moduleId !== 'settings_mappings') {
      preview.error += 1
      if (preview.sampleErrors.length < 5) {
        preview.sampleErrors.push({
          ref: rowRef,
          message: `Missing stable key fields: ${validation.missing.join(', ')}`,
        })
      }
      plannedRows.push({ ...rowRef, action: 'error', issues: [{ code: 'missing_stable_key', missing: validation.missing }] })
      continue
    }

    for (const warning of stableKeyWarnings) {
      preview.warning += 1
      if (preview.sampleWarnings.length < 5) {
        preview.sampleWarnings.push({
          ref: rowRef,
          message: warning.message || 'Stable key id fallback used.',
        })
      }
    }

    if (!scope.ok) {
      preview.error += 1
      if (preview.sampleErrors.length < 5) {
        preview.sampleErrors.push({
          ref: rowRef,
          message: scope.issues[0]?.message || 'Scope validation failed.',
        })
      }
      plannedRows.push({ ...rowRef, action: 'error', issues: scope.issues })
      continue
    }

    for (const issue of scope.issues) {
      if (issue.severity === 'warning') {
        preview.warning += 1
        if (preview.sampleWarnings.length < 5) {
          preview.sampleWarnings.push({ ref: rowRef, message: issue.message })
        }
      }
    }

    if (stableKey && seenStableKeys.has(stableKey)) {
      preview.duplicate += 1
      plannedRows.push({ ...rowRef, action: 'duplicate', duplicateOf: seenStableKeys.get(stableKey) })
      continue
    }

    const incomingId = toText(incoming.id)
    if (incomingId && seenIds.has(incomingId)) {
      preview.duplicate += 1
      plannedRows.push({ ...rowRef, action: 'duplicate', duplicateOf: seenIds.get(incomingId) })
      continue
    }

    if (stableKey) {
      seenStableKeys.set(stableKey, rowRef)
    }
    if (incomingId) {
      seenIds.set(incomingId, rowRef)
    }

    const existing =
      (incomingId && existingIndex.byId.get(incomingId)) ||
      (stableKey && existingIndex.byStableKey.get(stableKey)) ||
      null

    const comparison = compareExistingRecord({ moduleId, incoming, existing, mode })
    if (comparison.conflict) {
      preview.conflicts += 1
      conflicts.push({
        moduleId,
        stableKey,
        incomingId,
        existingId: existing?.id || '',
        reason: comparison.reason,
      })
      preview.error += 1
      if (preview.sampleErrors.length < 5) {
        preview.sampleErrors.push({
          ref: rowRef,
          message: `Conflict (${comparison.reason}) for stable key ${stableKey || incomingId}.`,
        })
      }
      plannedRows.push({ ...rowRef, action: 'error', conflict: comparison })
      continue
    }

    if (moduleId === 'feeders' || moduleId === 'interruptions' || moduleId === 'faults' || moduleId === 'maintenance') {
      const feederId = toText(incoming.feederId)
      const feederStable = buildFeederKey({
        substationKey,
        feederName: incoming.feederName,
        id: feederId,
      })
      if (feederId && feederIndex && !feederIndex.has(feederId, feederStable)) {
        trackUnknownFeeder(context.unknownFeeders, {
          feederKey: feederStable || feederId,
          feederLabel: incoming.feederName || feederId,
          substationKey,
        })
      }
    }

    if (!existing && incomingId && !existingIndex.byId.has(incomingId)) {
      const recreateEligible = canRecreateDeletedMaster(context, {
        entityType: moduleId === 'feeders' ? 'feeder' : 'record',
        substationId: rowRef.substationId,
      })
      if (recreateEligible) {
        rowRef.recreateEligible = true
      }
    }

    preview[comparison.action] += 1
    plannedRows.push({ ...rowRef, action: comparison.action, existingId: existing?.id || '' })
  }

  return { moduleId, preview, plannedRows, conflicts }
}

function buildFeederIndex(feeders = [], substations = []) {
  const byId = new Map()
  const byStable = new Map()
  for (const feeder of feeders) {
    const substationKey = buildSubstationKey({ id: feeder.substationId || feeder.substation_id })
    const stable = buildFeederKey({
      substationKey,
      feederName: feeder.name,
      voltage: feeder.voltage || feeder.voltageLevel,
      id: feeder.id,
    })
    if (feeder.id) {
      byId.set(feeder.id, feeder)
    }
    if (stable) {
      byStable.set(stable, feeder)
    }
  }
  void substations
  return {
    byId,
    byStable,
    has(feederId, feederStable = '') {
      return Boolean(
        (feederId && byId.has(feederId)) ||
          (feederStable && byStable.has(feederStable)),
      )
    },
  }
}

/**
 * Plan a workspace import without writing data.
 * Apply via applySafeMergeImport / applyPlannedWorkspaceImport (Phase 4).
 */
export function planWorkspaceImport({
  source,
  current = null,
  profile = null,
  mode = IMPORT_PLAN_MODES.VALIDATE_ONLY,
  workspace = {},
  confirmUnknownSubstations = false,
  simulateOfflineProfile = false,
} = {}) {
  const normalized = normalizeImportSource(source)
  const incomingData = normalized.data || buildCanonicalBackupData()
  const currentData = buildCanonicalBackupData(
    current || {
      substations: workspace.substations || [],
      masters: workspace.masters || { feeders: workspace.feeders || [] },
      settings: workspace.settings || {},
      userSubstationMappings: workspace.userSubstationMappings || [],
      dlrRecords: workspace.dlrRecords || [],
      notices: workspace.notices || [],
      assetHistory: workspace.assetHistory || [],
    },
  )

  const context = buildImportAccessContext(
    profile,
    {
      substations: [
        ...(currentData.substations || []),
        ...(workspace.substations || []),
      ],
      userSubstationMappings: currentData.userSubstationMappings || [],
    },
    { offlineLocalSingleUser: simulateOfflineProfile },
  )
  context.unknownSubstations = new Map()
  context.unknownFeeders = new Map()

  const incomingModules = normalized.modular
    ? extractModuleRecordsFromModular(normalized.modular)
    : extractModuleRecordsFromCanonical(incomingData)
  const existingModules = extractModuleRecordsFromCanonical(currentData)
  const feederIndex = buildFeederIndex(
    [...(currentData.masters?.feeders || []), ...(incomingModules.feeders || [])],
    currentData.substations || [],
  )

  const modulePlans = []
  const allConflicts = []

  for (const moduleId of IMPORT_MODULE_IDS) {
    const incomingRows = incomingModules[moduleId] || []
    if (!incomingRows.length) {
      continue
    }

    for (const row of incomingRows) {
      const substationKey = buildSubstationKey({
        id: row.substationId,
        code: row.substationCode,
        name: row.substationName,
      })
      if (moduleId !== 'substations' && substationKey && !context.substationKeyToId.get(substationKey)) {
        trackUnknownSubstation(context.unknownSubstations, context, {
          substationKey,
          substationLabel: row.substationName || row.substationCode || substationKey,
          substationId: row.substationId,
        })
      }
    }

    const plan = planModuleImport({
      moduleId,
      incomingRows,
      existingRows: existingModules[moduleId] || [],
      context,
      mode,
      feederIndex,
    })
    modulePlans.push(plan)
    allConflicts.push(...plan.conflicts)
  }

  const blockingErrorCount = modulePlans.reduce((sum, plan) => sum + plan.preview.error, 0)
  const unknownSubstations = Array.from(context.unknownSubstations.values())
  const needsUnknownSubstationConfirmation = unknownSubstations.some(
    (item) => item.needsCreateConfirmation,
  )
  const confirmUnknown = Boolean(confirmUnknownSubstations)
  const canApply =
    blockingErrorCount === 0 &&
    normalized.ok &&
    (!needsUnknownSubstationConfirmation || confirmUnknown)

  const summary = buildImportPreviewSummary(modulePlans.map((plan) => plan.preview), {
    mode,
    sourceType: normalized.sourceType,
    unknownSubstations,
    unknownFeeders: Array.from(context.unknownFeeders.values()),
    conflicts: allConflicts,
    blockingErrorCount,
    needsUnknownSubstationConfirmation,
    canApply,
    applyNote:
      mode === IMPORT_PLAN_MODES.VALIDATE_ONLY
        ? 'Validate-only preview. Confirm to apply Safe Merge when ready.'
        : canApply
          ? 'Safe merge ready — use Apply Safe Merge to write planned creates/updates.'
          : needsUnknownSubstationConfirmation
            ? 'Confirm unknown substation creation before apply.'
            : 'Resolve blocking errors before apply.',
  })

  return {
    ok: summary.ok && normalized.ok,
    mode,
    sourceType: normalized.sourceType,
    normalized,
    incomingData,
    currentData,
    modulePlans,
    plannedRows: modulePlans.flatMap((plan) => plan.plannedRows),
    preview: summary,
    unknownSubstations: summary.unknownSubstations,
    unknownFeeders: summary.unknownFeeders,
    conflicts: summary.conflicts,
    canApply: summary.canApply,
    needsUnknownSubstationConfirmation,
    validationErrors: normalized.errors || [],
  }
}

/**
 * Build planner preview for JSON backup files (MastersPage / future Excel).
 */
export function planBackupSnapshotImport(snapshot, profile, options = {}) {
  const mode = options.mode === IMPORT_PLAN_MODES.SAFE_MERGE
    ? IMPORT_PLAN_MODES.SAFE_MERGE
    : IMPORT_PLAN_MODES.VALIDATE_ONLY

  return planWorkspaceImport({
    source: snapshot,
    profile,
    mode,
    workspace: options.workspace || {},
    current: options.current || null,
  })
}
