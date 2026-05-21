import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as XLSX from 'xlsx'
import {
  EXCEL_SHEET_TO_MODULE_ID,
  EXCEL_TEMPLATE_SHEET_ORDER,
  QT33_IMPORT_TEMPLATE_VERSION,
  buildQt33ImportTemplateBlob,
  buildQt33ImportTemplateWorkbook,
  getQt33ImportTemplateFilename,
  listTemplateDataSheetNames,
} from '../src/lib/excelTemplate.js'
import { IMPORT_MODULE_IDS } from '../src/lib/importStableKeys.js'

test('template workbook has all sheets in order without employees', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  assert.deepEqual(workbook.SheetNames, [...EXCEL_TEMPLATE_SHEET_ORDER])
  assert.equal(workbook.SheetNames.length, 13)
  assert.equal(workbook.SheetNames.some((name) => /employee/i.test(name)), false)
})

test('data sheets map to import planner module ids', () => {
  const dataSheets = listTemplateDataSheetNames()
  const mappedModules = new Set(Object.values(EXCEL_SHEET_TO_MODULE_ID))
  for (const sheet of dataSheets) {
    assert.ok(EXCEL_SHEET_TO_MODULE_ID[sheet], `missing module map for ${sheet}`)
  }
  for (const moduleId of IMPORT_MODULE_IDS) {
    assert.ok(mappedModules.has(moduleId), `template missing module ${moduleId}`)
  }
})

test('template blob is non-empty xlsx', () => {
  const blob = buildQt33ImportTemplateBlob()
  assert.ok(blob.size > 2000)
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
})

test('filename includes version and optional date', () => {
  assert.match(getQt33ImportTemplateFilename(), /qt33-import-template-v1\.xlsx$/)
  assert.match(
    getQt33ImportTemplateFilename(new Date('2026-05-21T12:00:00Z')),
    /qt33-import-template-v1-2026-05-21\.xlsx$/,
  )
})

test('substations sheet has required header markers and sample row', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const sheet = workbook.Sheets['01_Substations']
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })
  const flat = rows.flat().join('|')
  assert.match(flat, /substation_name \*/)
  assert.match(flat, /Bamni SS/)
  assert.match(flat, /substation_code/)
})

test('daily log sheet references 25 hour slots in instructions content', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const instructions = XLSX.utils.sheet_to_json(workbook.Sheets['00_Instructions'], {
    header: 1,
    defval: '',
  })
  const text = instructions.flat().join(' ')
  assert.match(text, /00:00/)
  assert.match(text, /24:00/)
  assert.match(text, /25/)
})

test('MastersPage exposes Excel template download action', () => {
  const page = fs.readFileSync('src/pages/MastersPage.jsx', 'utf-8')
  assert.match(page, /handleDownloadImportTemplate/)
  assert.match(page, /Download Excel import template/)
  assert.match(page, /buildQt33ImportTemplateBlob/)
})
