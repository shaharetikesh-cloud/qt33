import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  buildModuleStableKey,
  buildSubstationKey,
  normalizeDateKey,
  normalizeText,
} from '../src/lib/importStableKeys.js'

function read(file) {
  return fs.readFileSync(path.resolve(file), 'utf-8')
}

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

test('missing stable key fields fail validation', () => {
  const faults = buildModuleStableKey('faults', {
    substationKey: 'id:sub-1',
  })
  assert.equal(faults.validation.ok, false)
  assert.ok(faults.validation.missing.includes('faultDate'))
})

test('normalizeText and normalizeDateKey are stable', () => {
  assert.equal(normalizeText('  Bamni  SS '), 'bamni ss')
  assert.equal(normalizeDateKey('2026-05-03T10:00:00'), '2026-05-03')
})

test('import planner modules exist with required exports', () => {
  const planner = read('src/lib/importPlanner.js')
  const scope = read('src/lib/importScopeValidator.js')
  const preview = read('src/lib/importPreview.js')

  assert.match(planner, /export function planWorkspaceImport/)
  assert.match(planner, /export function planBackupSnapshotImport/)
  assert.match(planner, /extractModuleRecordsFromCanonical/)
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
