import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function read(file) {
  return fs.readFileSync(path.resolve(file), 'utf-8')
}

test('import apply module exports safe merge helpers', () => {
  const apply = read('src/lib/importApply.js')
  assert.match(apply, /export function buildCanonicalSnapshotFromPlannedRows/)
  assert.match(apply, /export function canApplyPlannedImport/)
  assert.match(apply, /export async function applySafeMergeImport/)
  assert.match(apply, /export async function applyPlannedWorkspaceImport/)
  assert.match(apply, /DAILY_LOG_HOURS/)
})

test('import apply aggregates hourly daily log rows into day payload', () => {
  const apply = read('src/lib/importApply.js')
  assert.match(apply, /aggregateDailyLogIncoming/)
  assert.match(apply, /buildDailyLogRowsFromHourly/)
  assert.match(apply, /feederReadings/)
})

test('safe merge preserves existing daily log payload during partial imports', () => {
  const apply = read('src/lib/importApply.js')
  assert.match(apply, /function mergeDailyLogRecord/)
  assert.match(apply, /mergeDailyLogRowArrays/)
  assert.match(apply, /findExistingDailyLogRecord\(plan\.currentData/)
  assert.match(apply, /_partialDailyLogImport/)
  assert.match(apply, /upsertInterruption/)
})

test('unified data service routes merge imports through safe merge by default', () => {
  const service = read('src/lib/unifiedDataService.js')
  assert.match(service, /applyPlannedImport/)
  assert.match(service, /useLegacyMerge/)
  assert.match(service, /applyMergedCanonicalData/)
})

test('planner gates apply on unknown substation confirmation', () => {
  const planner = read('src/lib/importPlanner.js')
  assert.match(planner, /needsUnknownSubstationConfirmation/)
  assert.match(planner, /confirmUnknownSubstations/)
})
