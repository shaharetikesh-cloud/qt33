import { IMPORT_MODULE_IDS } from './importStableKeys.js'

export const IMPORT_PLAN_MODES = {
  VALIDATE_ONLY: 'validate_only',
  SAFE_MERGE: 'safe_merge',
}

export function createEmptyModulePreview(moduleId, label = '') {
  return {
    moduleId,
    label: label || moduleId,
    create: 0,
    update: 0,
    skip: 0,
    duplicate: 0,
    error: 0,
    warning: 0,
    conflicts: 0,
    sampleErrors: [],
    sampleWarnings: [],
    rows: [],
  }
}

export function formatModulePreviewLine(preview) {
  const name = preview.label || preview.moduleId
  return `${name}: ${preview.create} create, ${preview.update} update, ${preview.skip} skip, ${preview.duplicate} duplicate, ${preview.error} error`
}

/**
 * Aggregate per-module planner output into a UI/report friendly summary.
 */
export function buildImportPreviewSummary(modulePlans = [], meta = {}) {
  const modules = {}
  for (const moduleId of IMPORT_MODULE_IDS) {
    modules[moduleId] = createEmptyModulePreview(moduleId)
  }

  for (const plan of modulePlans) {
    const moduleId = plan.moduleId
    if (!modules[moduleId]) {
      modules[moduleId] = createEmptyModulePreview(moduleId, plan.label)
    }
    const bucket = modules[moduleId]
    bucket.label = plan.label || bucket.label
    bucket.create += plan.create || 0
    bucket.update += plan.update || 0
    bucket.skip += plan.skip || 0
    bucket.duplicate += plan.duplicate || 0
    bucket.error += plan.error || 0
    bucket.warning += plan.warning || 0
    bucket.conflicts += plan.conflicts || 0
    if (plan.sampleErrors?.length) {
      bucket.sampleErrors.push(...plan.sampleErrors.slice(0, 3))
    }
    if (plan.sampleWarnings?.length) {
      bucket.sampleWarnings.push(...plan.sampleWarnings.slice(0, 3))
    }
  }

  const moduleSummaries = IMPORT_MODULE_IDS.map((moduleId) => {
    const preview = modules[moduleId]
    return {
      moduleId,
      label: preview.label,
      line: formatModulePreviewLine(preview),
      ...preview,
      sampleErrors: preview.sampleErrors.slice(0, 5),
      sampleWarnings: preview.sampleWarnings.slice(0, 5),
    }
  }).filter((item) => {
    const total =
      item.create +
      item.update +
      item.skip +
      item.duplicate +
      item.error +
      item.warning
    return total > 0
  })

  const totals = moduleSummaries.reduce(
    (acc, item) => {
      acc.create += item.create
      acc.update += item.update
      acc.skip += item.skip
      acc.duplicate += item.duplicate
      acc.error += item.error
      acc.warning += item.warning
      acc.conflicts += item.conflicts
      return acc
    },
    { create: 0, update: 0, skip: 0, duplicate: 0, error: 0, warning: 0, conflicts: 0 },
  )

  return {
    mode: meta.mode || IMPORT_PLAN_MODES.VALIDATE_ONLY,
    sourceType: meta.sourceType || 'json_backup',
    ok: (meta.blockingErrorCount || totals.error) === 0,
    totals,
    modules: moduleSummaries,
    lines: moduleSummaries.map((item) => item.line),
    unknownSubstations: meta.unknownSubstations || [],
    unknownFeeders: meta.unknownFeeders || [],
    conflicts: meta.conflicts || [],
    conflictCount: (meta.conflicts || []).length,
    needsUnknownSubstationConfirmation: Boolean(meta.needsUnknownSubstationConfirmation),
    canApply: Boolean(meta.canApply),
    applyNote: meta.applyNote || '',
  }
}
