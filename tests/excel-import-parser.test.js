import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import {
  buildQt33ImportTemplateWorkbook,
  EXCEL_SHEET_TO_MODULE_ID,
} from '../src/lib/excelTemplate.js'
import { parseExcelImportWorkbook } from '../src/lib/excelImportParser.js'

test('parse template workbook yields modular rows and ignores instructions', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const sheet = workbook.Sheets['01_Substations']
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })
  rows.push(['IMP-01', 'Import Test SS', '33', 'Test address', 'active', 'production row'])
  workbook.Sheets['01_Substations'] = XLSX.utils.aoa_to_sheet(rows)

  const parsed = parseExcelImportWorkbook(workbook)

  assert.equal(parsed.sourceType, 'excel')
  assert.ok(parsed.modules.substations?.length >= 1)
  assert.equal(parsed.modules.substations?.[0]?.substationName, 'Import Test SS')
  assert.equal(parsed.warnings.length, 0)
})

test('99_Lists helper sheet is ignored without warning', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const parsed = parseExcelImportWorkbook(workbook)
  assert.ok(!parsed.warnings.some((line) => line.includes('99_Lists')))
  assert.equal(parsed.modules.substations?.length, 0)
})

test('unknown sheet produces warning without crashing', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const extra = XLSX.utils.aoa_to_sheet([['extra']])
  XLSX.utils.book_append_sheet(workbook, extra, '99_Unknown')
  const parsed = parseExcelImportWorkbook(workbook)
  assert.ok(parsed.warnings.some((line) => line.includes('99_Unknown')))
})

test('user row below sample parses on daily_log sheet', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets['03_Daily_Log'], { header: 1, defval: '' })
  rows[6] = ['BAM-02', '2026-06-01', 'Rural Feeder', '09:00', '100', '10', '11', '12', '11.0', '0.9', 'live row']
  workbook.Sheets['03_Daily_Log'] = XLSX.utils.aoa_to_sheet(rows)
  const parsed = parseExcelImportWorkbook(workbook)
  const daily = parsed.modules.daily_log || []
  assert.ok(daily.some((row) => row.feederName === 'Rural Feeder' && row.operationalDate === '2026-06-01'))
})

test('example rows are skipped', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const sheet = workbook.Sheets['01_Substations']
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })
  rows.push(['NEW-01', 'Example Only SS', '', '', '', 'EXAMPLE — delete this row'])
  const rebuilt = XLSX.utils.aoa_to_sheet(rows)
  workbook.Sheets['01_Substations'] = rebuilt
  const parsed = parseExcelImportWorkbook(workbook)
  assert.ok(
    !parsed.modules.substations.some((row) => row.substationName === 'Example Only SS'),
  )
})

test('all template data sheets map to planner modules', () => {
  const workbook = buildQt33ImportTemplateWorkbook()
  const parsed = parseExcelImportWorkbook(workbook)
  for (const [sheet, moduleId] of Object.entries(EXCEL_SHEET_TO_MODULE_ID)) {
    assert.ok(Array.isArray(parsed.modules[moduleId]), `missing module ${moduleId} for ${sheet}`)
  }
})
