import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildImportStableKey,
  buildModuleStableKey,
  buildSubstationKey,
  normalizeDateKey,
  normalizeText,
} from '../src/lib/importStableKeys.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function read(file) {
  return fs.readFileSync(path.resolve(projectRoot, file), 'utf-8')
}

function buildCanonicalBackupData(overrides = {}) {
  return {
    masters: {
      divisions: [],
      feeders: [],
      batterySets: [],
      transformers: [],
      ...(overrides.masters || {}),
    },
    substations: overrides.substations || [],
    employees: overrides.employees || [],
    settings: overrides.settings || {},
    userSubstationMappings: overrides.userSubstationMappings || [],
    attendanceDocuments: overrides.attendanceDocuments || [],
    dlrRecords: overrides.dlrRecords || [],
    reportSnapshots: overrides.reportSnapshots || [],
    notices: overrides.notices || [],
    feedbackEntries: overrides.feedbackEntries || [],
    auditEvents: overrides.auditEvents || [],
    assetMaster: overrides.assetMaster || [],
    assetHistory: overrides.assetHistory || [],
    referenceCache: overrides.referenceCache || null,
  }
}

function webShapedSnapshot(overrides = {}) {
  const data = buildCanonicalBackupData({
    substations: [
      { id: 'sub-web-1', code: 'WEB-01', name: 'Web Substation', updatedAt: '2026-05-01T00:00:00.000Z' },
    ],
    masters: {
      feeders: [{ id: 'fdr-web-1', substationId: 'sub-web-1', name: 'Feeder A', updatedAt: '2026-05-01' }],
    },
    dlrRecords: [
      {
        id: 'dlr-web-nested-1',
        payload: {
          moduleName: 'daily_log',
          operational_date: '2026-05-10',
          substation_id: 'sub-web-1',
          manualRows: [{ hour: '08:00', feederReadings: {} }],
        },
      },
    ],
    ...overrides,
  })
  return {
    backupVersion: '3',
    schemaVersion: 'erp-records-v1',
    exportedAt: '2026-05-10T12:00:00.000Z',
    appVersion: '1.0.3-test',
    data,
    snapshotPayload: data,
  }
}

let viteServer = null
let importPlanner = null
let importPreview = null
let importScopeValidator = null

test.before(async () => {
  const { createServer } = await import('vite')
  viteServer = await createServer({
    root: projectRoot,
    configFile: path.join(projectRoot, 'vite.config.js'),
    logLevel: 'error',
  })
  importPlanner = await viteServer.ssrLoadModule('/src/lib/importPlanner.js')
  importPreview = await viteServer.ssrLoadModule('/src/lib/importPreview.js')
  importScopeValidator = await viteServer.ssrLoadModule('/src/lib/importScopeValidator.js')
})

test.after(async () => {
  await viteServer?.close()
})

test('stable keys are deterministic for substation and daily log', () => {
  const substationKey = buildSubstationKey({ code: 'BAM-01', name: 'Bamni' })
  assert.equal(substationKey, 'code:bam-01')

  const daily = buildModuleStableKey('daily_log', {
    substationKey,
    operationalDate: '2026-05-01',
  })
  assert.match(daily.stableKey, /2026-05-01/)
  assert.equal(daily.validation.ok, true)
})

test('interruption stable key includes time range and reason', () => {
  const key = buildModuleStableKey('interruptions', {
    substationKey: 'id:sub-1',
    feederKey: 'id:fd-1',
    operationalDate: '2026-05-02',
    fromTime: '08:00',
    toTime: '09:15',
    eventType: 'LS',
  })
  assert.equal(key.validation.ok, true)
  assert.match(key.stableKey, /08:00/)
  assert.match(key.stableKey, /ls/)
})

test('missing stable key fields fail validation on buildModuleStableKey', () => {
  const faults = buildModuleStableKey('faults', {
    substationKey: 'id:sub-1',
  })
  assert.equal(faults.validation.ok, false)
  assert.ok(faults.validation.missing.includes('faultDate'))
})

test('buildImportStableKey uses id fallback with warning when composite fields missing', () => {
  const result = buildImportStableKey('faults', {
    id: 'fault-record-99',
    substationKey: 'id:sub-1',
  })
  assert.equal(result.stableKey, 'id:fault-record-99')
  assert.equal(result.validation.ok, true)
  assert.equal(result.usedIdFallback, true)
  assert.ok(result.warnings.some((item) => item.code === 'stable_key_id_fallback'))
})

test('buildImportStableKey blocks when neither id nor composite fields exist', () => {
  const result = buildImportStableKey('faults', {
    substationKey: 'id:sub-1',
  })
  assert.equal(result.validation.ok, false)
  assert.equal(result.usedIdFallback, false)
})

test('normalizeText and normalizeDateKey are stable', () => {
  assert.equal(normalizeText('  Bamni  SS '), 'bamni ss')
  assert.equal(normalizeDateKey('2026-05-03T10:00:00'), '2026-05-03')
})

test('DLR nested payload resolves operationalDate and substationId for daily_log stable key', () => {
  const modules = importPlanner.extractModuleRecordsFromCanonical(
    buildCanonicalBackupData({
      substations: [{ id: 'sub-web-1', code: 'WEB-01', name: 'Web Substation' }],
      dlrRecords: [
        {
          id: 'dlr-nested',
          payload: {
            module_name: 'daily_log',
            operational_date: '2026-05-10',
            substation_id: 'sub-web-1',
            manualRows: [{ hour: '08:00' }],
          },
        },
      ],
    }),
  )

  assert.equal(modules.daily_log.length, 1)
  assert.equal(modules.daily_log[0].operationalDate, '2026-05-10')
  assert.equal(modules.daily_log[0].substationId, 'sub-web-1')

  const stable = buildImportStableKey('daily_log', modules.daily_log[0])
  assert.equal(stable.validation.ok, true)
  assert.match(stable.stableKey, /2026-05-10/)
  assert.equal(stable.usedIdFallback, false)
})

test('web-shaped wrapBackupSnapshot plans without blocking errors on offline profile', () => {
  const snapshot = webShapedSnapshot()
  const plan = importPlanner.planWorkspaceImport({
    source: snapshot,
    profile: { role: 'substation_user', substation_id: 'sub-web-1' },
    mode: importPreview.IMPORT_PLAN_MODES.SAFE_MERGE,
    workspace: { substations: [], feeders: [] },
    current: buildCanonicalBackupData(),
    simulateOfflineProfile: true,
  })

  assert.equal(plan.preview.totals.error, 0)
  assert.equal(plan.canApply, true)
  assert.ok(plan.preview.totals.create > 0 || plan.preview.totals.update > 0)
})

test('global admin requires unknown substation confirmation then can apply', () => {
  const snapshot = webShapedSnapshot()
  const withoutConfirm = importPlanner.planWorkspaceImport({
    source: snapshot,
    profile: { role: 'super_admin' },
    mode: importPreview.IMPORT_PLAN_MODES.SAFE_MERGE,
    workspace: { substations: [], feeders: [] },
    current: buildCanonicalBackupData(),
  })

  assert.equal(withoutConfirm.preview.totals.error, 0)
  assert.equal(withoutConfirm.canApply, false)
  assert.equal(withoutConfirm.needsUnknownSubstationConfirmation, true)

  const withConfirm = importPlanner.planWorkspaceImport({
    source: snapshot,
    profile: { role: 'super_admin' },
    mode: importPreview.IMPORT_PLAN_MODES.SAFE_MERGE,
    workspace: { substations: [], feeders: [] },
    current: buildCanonicalBackupData(),
    confirmUnknownSubstations: true,
  })

  assert.equal(withConfirm.canApply, true)
})

test('substation-scoped connected user gets substation_scope_denied for outside-scope rows', () => {
  const snapshot = webShapedSnapshot()
  const plan = importPlanner.planWorkspaceImport({
    source: snapshot,
    profile: { role: 'substation_user', id: 'user-1', substation_id: 'sub-local-only' },
    mode: importPreview.IMPORT_PLAN_MODES.SAFE_MERGE,
    workspace: {
      substations: [{ id: 'sub-local-only', code: 'LOC-01', name: 'Local SS' }],
      feeders: [],
      userSubstationMappings: [],
    },
    current: buildCanonicalBackupData({
      substations: [{ id: 'sub-local-only', code: 'LOC-01', name: 'Local SS' }],
    }),
  })

  assert.ok(plan.preview.totals.error > 0)
  assert.equal(plan.canApply, false)
  const dailyPlan = plan.modulePlans.find((item) => item.moduleId === 'daily_log')
  assert.ok(dailyPlan)
  assert.ok(
    dailyPlan.plannedRows.some((row) =>
      row.issues?.some((issue) => issue.code === 'substation_scope_denied'),
    ),
  )
})

test('compareExistingRecord keeps id_stable_key_mismatch and stable_key_id_collision blocking', () => {
  const incoming = {
    id: 'same-id',
    substationId: 'sub-1',
    operationalDate: '2026-05-01',
  }
  const existingSameId = {
    id: 'same-id',
    substationId: 'sub-1',
    operationalDate: '2026-05-02',
  }
  const mismatch = importPlanner.compareExistingRecord({
    moduleId: 'daily_log',
    incoming,
    existing: existingSameId,
    mode: importPreview.IMPORT_PLAN_MODES.SAFE_MERGE,
  })
  assert.equal(mismatch.reason, 'id_stable_key_mismatch')
  assert.equal(mismatch.action, 'error')

  const incomingB = { id: 'id-a', substationId: 'sub-1', operationalDate: '2026-05-03' }
  const existingB = { id: 'id-b', substationId: 'sub-1', operationalDate: '2026-05-03' }
  const collision = importPlanner.compareExistingRecord({
    moduleId: 'daily_log',
    incoming: incomingB,
    existing: existingB,
    mode: importPreview.IMPORT_PLAN_MODES.SAFE_MERGE,
  })
  assert.equal(collision.reason, 'stable_key_id_collision')
  assert.equal(collision.action, 'error')
})

test('import planner modules exist with required exports', () => {
  const planner = read('src/lib/importPlanner.js')
  const scope = read('src/lib/importScopeValidator.js')
  const preview = read('src/lib/importPreview.js')

  assert.match(planner, /export function planWorkspaceImport/)
  assert.match(planner, /export function planBackupSnapshotImport/)
  assert.match(planner, /extractModuleRecordsFromCanonical/)
  assert.match(planner, /resolveDlrOperationalDate/)
  assert.match(scope, /export function canCreateUnknownSubstation/)
  assert.match(scope, /export function canRecreateDeletedMaster/)
  assert.match(scope, /needsCreateConfirmation/)
  assert.match(preview, /export function buildImportPreviewSummary/)
})

test('scope validator encodes role rules for cloud vs offline', () => {
  const scope = read('src/lib/importScopeValidator.js')
  assert.match(scope, /isOfflineLocalSingleUserProfile/)
  assert.match(scope, /unknown_substation_blocked/)
  assert.match(scope, /substation_scope_denied/)
})

test('offline context allows unknown substation without rejection', () => {
  const context = importScopeValidator.buildImportAccessContext(
    { role: 'substation_user' },
    { substations: [] },
    { offlineLocalSingleUser: true },
  )
  const scope = importScopeValidator.validateImportScope(context, {
    substationKey: 'code:web-only',
    substationId: '',
    moduleId: 'daily_log',
  })
  assert.equal(scope.ok, true)
  assert.ok(scope.issues.every((issue) => issue.severity !== 'error'))
})

test('unifiedDataService exposes preview and safe merge apply helpers', () => {
  const service = read('src/lib/unifiedDataService.js')
  assert.match(service, /export async function previewBackupImport/)
  assert.match(service, /export async function previewWorkspaceImport/)
  assert.match(service, /export async function applyPlannedImport/)
  assert.match(service, /export async function importBackupSnapshot/)
})

test('Phase 4 parser and apply modules exist', () => {
  assert.match(read('src/lib/excelImportParser.js'), /export function parseExcelImportWorkbook/)
  assert.match(read('src/lib/importApply.js'), /export function buildCanonicalSnapshotFromPlannedRows/)
  assert.match(read('src/lib/importApply.js'), /export async function applySafeMergeImport/)
})

test('planner uses modular Excel rows directly for preview', () => {
  const planner = read('src/lib/importPlanner.js')
  assert.match(planner, /function extractModuleRecordsFromModular/)
  assert.match(planner, /normalized\.modular\s*\?\s*extractModuleRecordsFromModular\(normalized\.modular\)/)
  assert.match(planner, /rows\.map\(\(row\) => normalizeImportRow\(moduleId, row\)\)/)
})

test('MastersPage wires Excel import and Safe Merge apply', () => {
  const page = read('src/pages/MastersPage.jsx')
  assert.match(page, /parseExcelImportFile/)
  assert.match(page, /handleExcelImportChange/)
  assert.match(page, /Apply Safe Merge/)
  assert.match(page, /applyPlannedImport/)
  assert.match(page, /mode: IMPORT_PLAN_MODES\.SAFE_MERGE/)
})
