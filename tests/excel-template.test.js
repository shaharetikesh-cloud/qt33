import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import XLSX from 'xlsx-js-style'
import { writeImportTemplateWorkbookToArray } from '../src/lib/excelReportXlsx.js'
import {
  EXCEL_DATA_ENTRY_MARKER,
  EXCEL_HELPER_SHEET_NAME,
  EXCEL_INVALID_BLANK_CELL_MARKERS,
  EXCEL_SHEET_TO_MODULE_ID,
  EXCEL_TEMPLATE_DATA_ENTRY_ROWS,
  EXCEL_TEMPLATE_FULL_SHEET_ORDER,
  EXCEL_TEMPLATE_SHEET_ORDER,
  EXCEL_SYSTEM_KEY_ROW_LABEL,
  EXCEL_SAMPLE_ROW_LABEL,
  QT33_IMPORT_TEMPLATE_VERSION,
  buildQt33ImportTemplateBlob,
  buildQt33ImportTemplateWorkbook,
  getQt33ImportTemplateFilename,
  listTemplateDataSheetNames,
} from '../src/lib/excelTemplate.js'
import { templateCellFillRgb, TEMPLATE_COLORS } from '../src/lib/excelImportTemplateStyling.js'
import { IMPORT_MODULE_IDS } from '../src/lib/importStableKeys.js'

function normalizeRgb(value) {
  const raw = String(value || '')
    .toUpperCase()
    .replace(/[^0-9A-F]/g, '')
  if (raw.length === 8) {
    return raw.slice(2)
  }
  return raw
}

test('template workbook has 13 main sheets plus helper lists tab', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  assert.deepEqual(workbook.SheetNames, [...EXCEL_TEMPLATE_FULL_SHEET_ORDER])
  assert.equal(workbook.SheetNames.length, 14)
  assert.deepEqual(workbook.SheetNames.slice(0, 13), [...EXCEL_TEMPLATE_SHEET_ORDER])
  assert.equal(workbook.SheetNames.at(-1), EXCEL_HELPER_SHEET_NAME)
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
  assert.ok(blob.size > 4000)
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
})

test('filename includes version and optional date', () => {
  assert.match(getQt33ImportTemplateFilename(), /qt33-import-template-v1\.xlsx$/)
  assert.match(
    getQt33ImportTemplateFilename(new Date('2026-05-21T12:00:00Z')),
    /qt33-import-template-v1-2026-05-21\.xlsx$/,
  )
})

test('instructions sheet uses topic/detail columns', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets['00_Instructions'], {
    header: 1,
    defval: '',
  })
  const text = rows.flat().join(' ')
  assert.match(text, /Start Here/)
  assert.match(text, /Professional import workbook/)
  assert.match(text, /Quick start/)
  assert.match(text, /Safe Merge/)
  assert.match(text, /Template purpose/)
  assert.match(text, /आवश्यक/)
  assert.match(text, /नमुना/)
  assert.match(text, /99_Lists/)
  assert.match(text, /hidden system\/key rows/)
})

test('data sheet header row has style before write', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const sheet = workbook.Sheets['01_Substations']
  const headerCell = sheet.A7
  assert.ok(headerCell?.s, 'expected header cell style object')
  assert.equal(normalizeRgb(templateCellFillRgb(headerCell)), normalizeRgb(TEMPLATE_COLORS.headerBg))
})

test('data sheet includes freeze pane and autofilter metadata', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const sheet = workbook.Sheets['01_Substations']
  assert.ok(sheet['!views']?.[0]?.ySplit >= 7)
  assert.ok(sheet['!autofilter']?.ref)
})

test('styled template persists header and sample fills after xlsx-js-style write', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const bytes = writeImportTemplateWorkbookToArray(workbook)
  const roundtrip = XLSX.read(bytes, { type: 'array', cellStyles: true })
  const sheet = roundtrip.Sheets['01_Substations']
  assert.equal(normalizeRgb(templateCellFillRgb(sheet.A7)), normalizeRgb(TEMPLATE_COLORS.headerBg))
  assert.ok(
    normalizeRgb(templateCellFillRgb(sheet.A8)).endsWith('F2CC'),
    'sample row should keep yellow highlight fill',
  )
})

test('substations sheet has human headers, system tag, sample, and entry rows', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets['01_Substations'], {
    header: 1,
    defval: '',
  })
  const flat = rows.flat().join('|')
  assert.match(flat, /Substation name \*/)
  assert.match(flat, /Bamni SS/)
  assert.match(flat, new RegExp(EXCEL_SYSTEM_KEY_ROW_LABEL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert.match(flat, /substation_code/)
  assert.match(flat, new RegExp(EXCEL_SAMPLE_ROW_LABEL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert.match(flat, new RegExp(EXCEL_DATA_ENTRY_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert.equal(rows.length, 8 + EXCEL_TEMPLATE_DATA_ENTRY_ROWS)
})

function collectWorksheetCellTexts(sheet) {
  const values = []
  for (const ref of Object.keys(sheet)) {
    if (ref.startsWith('!')) {
      continue
    }
    const cell = sheet[ref]
    values.push(String(cell?.w ?? cell?.v ?? ''))
  }
  return values
}

function assertNoInvalidBlankMarkers(values, context) {
  for (const marker of EXCEL_INVALID_BLANK_CELL_MARKERS) {
    assert.ok(
      !values.some((value) => value.includes(marker)),
      `${context} contains "${marker}"`,
    )
  }
}

test('daily log first blank entry row has no NaN or invalid date text', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const bytes = writeImportTemplateWorkbookToArray(workbook)
  const roundtrip = XLSX.read(bytes, { type: 'array', cellStyles: true })
  const sheet = roundtrip.Sheets['03_Daily_Log']
  const logDateBlank = sheet.B9
  assert.ok(!logDateBlank || isBlankStyledCell(logDateBlank), 'log date blank cell should be empty styled cell')
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true })
  const firstBlank = rows[8] || []
  assertNoInvalidBlankMarkers(firstBlank.map((value) => String(value)), '03_Daily_Log row 9')
  assert.ok(firstBlank.every((value) => value === '' || value === null || value === undefined))
})

function isBlankStyledCell(cell) {
  const value = cell?.v
  return (
    (value === undefined || value === '' || value === null) &&
    !String(cell?.w ?? '').includes('NaN')
  )
}

test('all data sheets avoid NaN and excel error tokens in cells', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  for (const sheetName of listTemplateDataSheetNames()) {
    const values = collectWorksheetCellTexts(workbook.Sheets[sheetName])
    assertNoInvalidBlankMarkers(values, sheetName)
  }
})

test('daily log sheet documents 25 hour slots in instructions', () => {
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

test('99_Lists helper contains pick-list buckets', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[EXCEL_HELPER_SHEET_NAME], {
    header: 1,
    defval: '',
  })
  const text = rows.flat().join('|')
  assert.match(text, /status/)
  assert.match(text, /active/)
  assert.match(text, /voltage_level/)
})

test('MastersPage exposes Excel template download action', () => {
  const page = fs.readFileSync('src/pages/MastersPage.jsx', 'utf-8')
  assert.match(page, /handleDownloadImportTemplate/)
  assert.match(page, /Download Excel import template/)
  assert.match(page, /buildQt33ImportTemplateBlob/)
})
