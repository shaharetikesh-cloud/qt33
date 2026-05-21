import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import {
  autoWidthColumns,
  buildMetadataBlockRows,
  buildProfessionalWorksheet,
  buildStyledReportWorkbook,
  deriveReportWorkbookContext,
  formatReportSheetName,
  humanizeColumnHeader,
  normalizeExcelCellValue,
} from '../src/lib/excelReportStyling.js'
import { buildWorkbookBlob } from '../src/lib/exportUtils.js'

test('formatReportSheetName removes invalid characters and caps length', () => {
  assert.equal(formatReportSheetName('Monthly Consumption'), 'Monthly Consumption')
  assert.equal(formatReportSheetName('Bad/Name?*'), 'Bad Name')
  assert.equal(formatReportSheetName('').length > 0, true)
  const longName = 'A'.repeat(40)
  assert.equal(formatReportSheetName(longName).length, 31)
})

test('humanizeColumnHeader converts camelCase keys', () => {
  assert.equal(humanizeColumnHeader('feederName'), 'Feeder Name')
  assert.equal(humanizeColumnHeader('totalCount'), 'Total Count')
})

test('normalizeExcelCellValue handles primitives', () => {
  assert.equal(normalizeExcelCellValue(null), '')
  assert.equal(normalizeExcelCellValue(true), 'Yes')
  assert.equal(normalizeExcelCellValue(12.5), 12.5)
})

test('autoWidthColumns returns bounded column widths', () => {
  const widths = autoWidthColumns([
    ['QT33 — Report'],
    ['Substation', 'Bamni SS'],
    ['feederName', 'units'],
    ['Town Feeder', 12345.67],
  ])
  assert.ok(widths.length >= 2)
  assert.ok(widths.every((column) => column.wch >= 10 && column.wch <= 42))
})

test('buildMetadataBlockRows includes title and generated stamp', () => {
  const rows = buildMetadataBlockRows(
    {
      title: 'Monthly Consumption Report',
      substation: 'Bamni SS',
      period: 'May 2026',
      generatedAt: '21 May 2026, 10:00 am',
      source: 'Report Center',
    },
    'Monthly Consumption',
  )
  const flat = rows.flat().join('|')
  assert.match(flat, /QT33/)
  assert.match(flat, /Bamni SS/)
  assert.match(flat, /May 2026/)
  assert.match(flat, /21 May 2026/)
})

test('buildProfessionalWorksheet places metadata before table headers', () => {
  const { worksheet, headerRowIndex } = buildProfessionalWorksheet(
    {
      name: 'Units',
      rows: [{ feederName: 'F1', consumption: 100 }],
    },
    deriveReportWorkbookContext({
      title: 'Daily Feeder Analysis',
      metadata: [
        ['Substation', 'Test SS'],
        ['Month', '2026-05'],
      ],
    }),
  )

  const aoa = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' })
  assert.ok(headerRowIndex >= 4)
  assert.match(String(aoa[0]?.[0] || ''), /QT33/)
  assert.equal(aoa[headerRowIndex][0], 'Feeder Name')
  assert.equal(aoa[headerRowIndex + 1][0], 'F1')
  assert.ok(worksheet['!cols']?.length >= 2)
  assert.ok(worksheet['!autofilter']?.ref)
  assert.ok(worksheet['!views']?.[0]?.ySplit >= headerRowIndex)
})

test('buildStyledReportWorkbook adds Summary sheet for multi-section exports', () => {
  const workbook = buildStyledReportWorkbook(
    [
      { name: 'Consumption', rows: [{ feederName: 'A', units: 1 }] },
      { name: 'Interruptions', rows: [{ feederName: 'B', totalNo: 2 }] },
    ],
    {
      reportContext: {
        title: 'Month-End Pack',
        metadata: [
          ['Substation', 'SS-1'],
          ['Month', '2026-05'],
        ],
      },
      includeSummarySheet: true,
    },
  )

  assert.equal(workbook.SheetNames[0], 'Summary')
  assert.equal(workbook.SheetNames.length, 3)
  const summaryAoA = XLSX.utils.sheet_to_json(workbook.Sheets.Summary, {
    header: 1,
    defval: '',
  })
  const summaryText = summaryAoA.flat().join(' ')
  assert.match(summaryText, /Report Summary/)
  assert.match(summaryText, /Consumption/)
  assert.match(summaryText, /Interruptions/)
})

test('buildWorkbookBlob produces non-empty styled xlsx', () => {
  const blob = buildWorkbookBlob(
    [{ name: 'Daily Log', rows: [{ hour: '08:00', loadAmp: 120 }] }],
    {
      reportContext: {
        title: 'Daily Log',
        metadata: [
          ['Substation', 'Demo'],
          ['Operational Date', '2026-05-21'],
        ],
      },
      orientation: 'landscape',
    },
  )
  assert.ok(blob.size > 1500)
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')

  const workbook = buildStyledReportWorkbook(
    [{ name: 'Daily Log', rows: [{ hour: '08:00', loadAmp: 120 }] }],
    {
      reportContext: {
        title: 'Daily Log',
        metadata: [
          ['Substation', 'Demo'],
          ['Operational Date', '2026-05-21'],
        ],
      },
    },
  )
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })
  assert.match(rows.flat().join(' '), /QT33/)
  assert.match(rows.flat().join(' '), /Demo/)
})
