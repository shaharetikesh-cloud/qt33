import test from 'node:test'
import assert from 'node:assert/strict'
import XLSX from 'xlsx-js-style'
import {
  autoWidthColumns,
  buildOfficialTitleBlockRows,
  buildProfessionalWorksheet,
  buildStyledReportWorkbook,
  classifyCellDisplayStyle,
  deriveReportWorkbookContext,
  formatReportSheetName,
  humanizeColumnHeader,
  normalizeExcelCellValue,
} from '../src/lib/excelReportStyling.js'
import { buildWorkbookBlob } from '../src/lib/exportUtils.js'
import { writeReportWorkbookToArray } from '../src/lib/excelReportXlsx.js'

function cellFillRgb(cell) {
  return cell?.s?.fill?.fgColor?.rgb || cell?.s?.fgColor?.rgb || ''
}

test('formatReportSheetName removes invalid characters and caps length', () => {
  assert.equal(formatReportSheetName('Monthly Consumption'), 'Monthly Consumption')
  assert.equal(formatReportSheetName('Bad/Name?*'), 'Bad Name')
  assert.equal(formatReportSheetName('').length > 0, true)
  const longName = 'A'.repeat(40)
  assert.equal(formatReportSheetName(longName).length, 31)
})

test('formatReportSheetName deduplicates via workbook builder', () => {
  const workbook = buildStyledReportWorkbook(
    [
      { name: 'Consumption', rows: [{ a: 1 }] },
      { name: 'Consumption', rows: [{ a: 2 }] },
    ],
    { reportContext: { title: 'Test' } },
  )
  const names = workbook.SheetNames.filter((name) => name.startsWith('Consumption'))
  assert.equal(names.length, 2)
  assert.notEqual(names[0], names[1])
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

test('classifyCellDisplayStyle detects warnings and loss', () => {
  assert.equal(classifyCellDisplayStyle('Missing Opening'), 'warning')
  assert.equal(classifyCellDisplayStyle('Missing Closing'), 'warning')
  assert.equal(classifyCellDisplayStyle('Pending gaps', { headerKey: 'status' }), 'pending')
  assert.equal(classifyCellDisplayStyle('Error in meter'), 'error')
  assert.equal(classifyCellDisplayStyle(-12, { headerKey: 'lossProfit' }), 'loss')
  assert.equal(classifyCellDisplayStyle(0, { headerKey: 'consumption' }), 'zero')
})

test('autoWidthColumns returns bounded column widths', () => {
  const widths = autoWidthColumns([
    ['QT33 — MSEDCL Substation Record'],
    ['Substation', 'Bamni SS'],
    ['feederName', 'units'],
    ['Town Feeder', 12345.67],
  ])
  assert.ok(widths.length >= 2)
  assert.ok(widths.every((column) => column.wch >= 8 && column.wch <= 42))
})

test('official title block includes MSEDCL banner and generated line', () => {
  const rows = buildOfficialTitleBlockRows(
    {
      title: 'Daily Log Report',
      substation: '33/11 Kv Sub-Station Sawangi Mha',
      period: '21/05/2026',
      generatedAt: '21 May 2026, 8:35 am',
      source: 'DLR Daily Log Report',
    },
    'Daily Log',
  )
  const flat = rows.flat().join('|')
  assert.match(flat, /MSEDCL Substation Record/)
  assert.match(flat, /Daily Log/)
  assert.match(flat, /Sawangi/)
  assert.match(flat, /Generated:/)
  assert.match(flat, /Source:/)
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
  assert.match(String(aoa[0]?.[0] || ''), /MSEDCL Substation Record/)
  assert.equal(aoa[headerRowIndex][0], 'Feeder Name')
  assert.equal(aoa[headerRowIndex + 1][0], 'F1')
  assert.ok(worksheet['!cols']?.length >= 2)
  assert.ok(worksheet['!autofilter']?.ref)
  assert.ok(worksheet['!views']?.[0]?.ySplit >= headerRowIndex)
  const hasStyledCell = Object.keys(worksheet).some(
    (ref) => ref[0] !== '!' && worksheet[ref]?.s,
  )
  assert.ok(hasStyledCell, 'expected at least one styled cell')
})

test('no-data sheet shows professional message block', () => {
  const { worksheet, isNoData } = buildProfessionalWorksheet(
    { name: 'Faults', rows: [] },
    deriveReportWorkbookContext({ title: 'Fault Report', metadata: [['Substation', 'SS-1']] }),
  )
  assert.equal(isNoData, true)
  const text = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' }).flat().join(' ')
  assert.match(text, /No records found for the selected period/)
  assert.match(text, /generated from QT33 data/i)
  assert.match(text, /Verify source entries/)
})

test('daily log wide sheet uses landscape freeze and hour column width', () => {
  const headers = ['Hour', 'TotalAmp']
  for (let index = 0; index < 12; index += 1) {
    headers.push(`Feeder${index}Amp`)
  }
  const rows = [
    Object.fromEntries(headers.map((header, index) => [header, index === 0 ? '08:00' : index])),
  ]
  const { worksheet, presentation } = buildProfessionalWorksheet(
    { name: 'Daily Log', rows },
    deriveReportWorkbookContext({ title: 'DLR Daily Log Report' }),
  )
  assert.equal(presentation, 'daily_log_wide')
  assert.equal(worksheet['!pageSetup']?.orientation, 'landscape')
  assert.equal(worksheet['!views']?.[0]?.xSplit, 1)
  const hourCol = worksheet['!cols']?.[0]
  assert.ok(hourCol?.wch <= 10)
})

test('buildStyledReportWorkbook summary dashboard has Status column', () => {
  const workbook = buildStyledReportWorkbook(
    [
      { name: 'Consumption', rows: [{ feederName: 'A', units: 1 }] },
      { name: 'Faults', rows: [] },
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
  const summaryAoA = XLSX.utils.sheet_to_json(workbook.Sheets.Summary, {
    header: 1,
    defval: '',
  })
  const summaryText = summaryAoA.flat().join(' ')
  assert.match(summaryText, /Report Summary Dashboard/)
  assert.match(summaryText, /SECTION INDEX/)
  assert.match(summaryText, /Sr No/)
  assert.match(summaryText, /Status/)
  assert.match(summaryText, /OK/)
  assert.match(summaryText, /No Data/)
  assert.match(summaryText, /Total data rows/)
  assert.match(summaryText, /Generated by QT33/)
  assert.ok(workbook.Props?.Author === 'QT33')
})

test('warning values receive style on data cells', () => {
  const { worksheet, headerRowIndex } = buildProfessionalWorksheet(
    {
      name: 'Feeder Summary',
      rows: [{ feederName: 'F1', status: 'Missing Opening' }],
    },
    { title: 'Feeder Summary' },
  )
  const dataRow = headerRowIndex + 1
  const styledCell = Object.keys(worksheet).find((ref) => {
    const cell = worksheet[ref]
    return cell?.v === 'Missing Opening' && cell?.s
  })
  assert.ok(styledCell, 'expected styled warning cell')
})

test('buildWorkbookBlob produces non-empty styled xlsx', () => {
  const blob = buildWorkbookBlob(
    [{ name: 'Daily Log', rows: [{ Hour: '08:00', TotalAmp: 120, Feeder1Amp: 10 }] }],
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
})

test('exported workbook persists cell fills freeze filter and column widths', () => {
  const workbook = buildStyledReportWorkbook(
    [
      {
        name: 'Monthly Consumption',
        rows: [
          { feederName: 'Town Feeder', status: 'Missing Opening', units: 100, mf: 1.5 },
        ],
      },
      { name: 'Faults', rows: [] },
    ],
    {
      reportContext: {
        title: 'Month-End Pack',
        metadata: [
          ['Substation', 'Sawangi SS'],
          ['Month', '2026-05'],
        ],
      },
      includeSummarySheet: true,
    },
  )

  const beforeWrite = workbook.Sheets['Monthly Consumption']
  assert.ok(cellFillRgb(beforeWrite.A1))
  assert.ok(beforeWrite['!views']?.[0]?.ySplit >= 1)
  assert.ok(beforeWrite['!merges']?.length >= 1)

  const bytes = writeReportWorkbookToArray(workbook)
  const buffer = Buffer.from(bytes)
  assert.ok(buffer.includes(Buffer.from('sheetViews')), 'freeze pane XML expected')
  assert.ok(buffer.includes(Buffer.from('fills')), 'style fills XML expected')

  const reopened = XLSX.read(buffer, { type: 'buffer', cellStyles: true })
  const dataSheet = reopened.Sheets['Monthly Consumption']
  assert.ok(cellFillRgb(dataSheet.A1), 'title fill should round-trip')
  assert.ok(dataSheet['!cols']?.length >= 2, 'column widths should persist')
  assert.ok(dataSheet['!autofilter']?.ref, 'autofilter should persist')
  assert.ok(dataSheet['!merges']?.length >= 1, 'merges should persist')

  const warningRef = Object.keys(dataSheet).find((ref) => dataSheet[ref]?.v === 'Missing Opening')
  assert.ok(warningRef && cellFillRgb(dataSheet[warningRef]), 'warning fill expected')
})
