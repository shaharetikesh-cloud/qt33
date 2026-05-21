/**
 * QT33 Excel report export presentation (SheetJS community).
 * Column widths, merges, freeze, autofilter, number formats, page setup.
 * Rich fonts/fills require SheetJS Pro — structure and spacing carry readability.
 */

import * as XLSX from 'xlsx'

const QT33_BRAND = 'QT33'
const DATE_FORMAT = 'yyyy-mm-dd'
const TIME_FORMAT = 'hh:mm'
const NUM_FORMAT = '0.00'
const INT_FORMAT = '0'
const EXCEL_INVALID_SHEET_CHARS = /[\\/?*[\]:]/g
const MAX_SHEET_NAME_LENGTH = 31

export function colIndexToLetter(index) {
  let n = index + 1
  let label = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    label = String.fromCharCode(65 + rem) + label
    n = Math.floor((n - 1) / 26)
  }
  return label
}

export function encodeCellRef(rowIndex, colIndex) {
  return `${colIndexToLetter(colIndex)}${rowIndex + 1}`
}

/**
 * Excel worksheet tab names: max 31 chars, no \\ / ? * [ ] :
 */
export function formatReportSheetName(name, fallback = 'Sheet') {
  const raw = String(name || fallback).trim() || fallback
  const cleaned = raw
    .replace(EXCEL_INVALID_SHEET_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SHEET_NAME_LENGTH)
  return cleaned || fallback.slice(0, MAX_SHEET_NAME_LENGTH)
}

export function normalizeExcelCellValue(value) {
  if (value === null || value === undefined) {
    return ''
  }
  if (value instanceof Date) {
    return value
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  return String(value)
}

export function humanizeColumnHeader(key) {
  const text = String(key || '').trim()
  if (!text) {
    return ''
  }
  return text
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

function formatGeneratedTimestamp(date = new Date()) {
  try {
    return date.toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  } catch {
    return date.toISOString()
  }
}

/**
 * Build workbook-level metadata from report JSON or export context.
 * @param {object|Array|null} reportContext
 * @param {{ filenameBase?: string, orientation?: string, source?: string }} [options]
 */
export function deriveReportWorkbookContext(reportContext, options = {}) {
  const generatedAt = formatGeneratedTimestamp()
  const filenameBase = options.filenameBase || ''

  if (Array.isArray(reportContext)) {
    const firstSection = reportContext[0]
    const sectionMeta = Array.isArray(firstSection?.metadata) ? firstSection.metadata : []
    const pickMeta = (pattern) =>
      sectionMeta.find(([label]) => pattern.test(String(label || '')))?.[1] || ''

    return {
      brand: QT33_BRAND,
      title: options.title || 'Month-End Pack',
      reportType: options.source || 'Month-End Pack',
      source: options.source || 'Month-End Pack',
      substation: options.substation || pickMeta(/^substation$/i) || '',
      period:
        options.period || pickMeta(/^month$/i) || pickMeta(/^period$/i) || '',
      generatedAt,
      metadataPairs: [
        ['Report', options.title || 'Month-End Pack'],
        ['Sections', String(reportContext.length)],
        ...sectionMeta.filter(
          ([label]) => !/^(generated|generated on)$/i.test(String(label || '')),
        ),
        ['Generated', generatedAt],
        ...(filenameBase ? [['Export file', filenameBase]] : []),
      ],
      orientation: options.orientation || 'landscape',
      includeSummarySheet: reportContext.length > 1,
    }
  }

  const report = reportContext && typeof reportContext === 'object' ? reportContext : {}
  const metadataPairs = Array.isArray(report.metadata)
    ? report.metadata.map(([label, value]) => [String(label || ''), normalizeExcelCellValue(value)])
    : []

  const substationEntry = metadataPairs.find(([label]) => /^substation$/i.test(label))
  const periodEntry = metadataPairs.find(([label]) =>
    /^(month|period|date range|operational date|date)$/i.test(label),
  )

  if (!metadataPairs.some(([label]) => /^generated/i.test(label))) {
    metadataPairs.push(['Generated', generatedAt])
  }

  return {
    brand: QT33_BRAND,
    title: report.title || options.title || filenameBase || 'Report',
    subtitle: report.subtitle || '',
    reportType: report.title || options.source || 'Report',
    source: options.source || report.title || 'Report Center',
    substation: substationEntry?.[1] || '',
    period: periodEntry?.[1] || '',
    generatedAt,
    metadataPairs,
    summaryCards: report.summaryCards || [],
    notes: report.notes || [],
    orientation: options.orientation || report.orientation || 'landscape',
    includeSummarySheet: false,
  }
}

function collectHeaders(rows) {
  return Array.from(
    (rows || []).reduce((set, row) => {
      Object.keys(row || {}).forEach((key) => set.add(key))
      return set
    }, new Set()),
  )
}

function rowsToDataAoA(rows) {
  const normalizedRows = Array.isArray(rows) ? rows : []
  if (!normalizedRows.length) {
    return { headers: [], aoa: [['No data available for this section.']], dataRowCount: 1 }
  }

  const headers = collectHeaders(normalizedRows)
  const displayHeaders = headers.map(humanizeColumnHeader)
  const aoa = [
    displayHeaders,
    ...normalizedRows.map((row) =>
      headers.map((header) => normalizeExcelCellValue(row?.[header])),
    ),
  ]
  return { headers, aoa, dataRowCount: normalizedRows.length }
}

/**
 * @param {Array<[string, string]>} pairs
 */
export function buildMetadataBlockRows(context = {}, sheetTitle = '') {
  const rows = []
  const title = sheetTitle || context.title || 'Report'
  rows.push([`${QT33_BRAND} — ${title}`])
  if (context.subtitle) {
    rows.push([String(context.subtitle)])
  }
  if (context.substation) {
    rows.push(['Substation', String(context.substation)])
  }
  if (context.period) {
    rows.push(['Period', String(context.period)])
  }
  rows.push(['Generated', context.generatedAt || formatGeneratedTimestamp()])
  if (context.source) {
    rows.push(['Source', String(context.source)])
  }
  if (context.reportType && context.reportType !== title) {
    rows.push(['Report type', String(context.reportType)])
  }

  const pairs = context.metadataPairs || []
  for (const [label, value] of pairs) {
    if (!label) {
      continue
    }
    const lower = label.toLowerCase()
    if (
      lower === 'substation' &&
      context.substation &&
      String(value) === String(context.substation)
    ) {
      continue
    }
    if (lower === 'generated' || lower === 'generated on') {
      continue
    }
    if (
      (lower === 'month' || lower === 'period' || lower === 'date') &&
      context.period &&
      String(value) === String(context.period)
    ) {
      continue
    }
    rows.push([label, normalizeExcelCellValue(value)])
  }

  rows.push([''])
  return rows
}

export function autoWidthColumns(aoa, { minWidth = 10, maxWidth = 42 } = {}) {
  const rowCount = aoa.length
  const colCount = aoa.reduce((max, row) => Math.max(max, row?.length || 0), 0)
  const widths = Array.from({ length: colCount }, () => minWidth)

  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    const row = aoa[rowIndex] || []
    for (let colIndex = 0; colIndex < colCount; colIndex += 1) {
      const cell = row[colIndex]
      const length = String(cell ?? '').length
      const weighted = colIndex === 0 && rowIndex < 8 ? Math.min(length + 4, maxWidth) : length + 2
      widths[colIndex] = Math.max(widths[colIndex], weighted)
    }
  }

  return widths.map((width) => ({
    wch: Math.max(minWidth, Math.min(maxWidth, width)),
  }))
}

function inferColumnFormats(headers, aoa, headerRowIndex) {
  const formats = []
  const dataStart = headerRowIndex + 1

  headers.forEach((header, colIndex) => {
    const key = String(header || '').toLowerCase()
    let type = null

    if (/date/.test(key) && !/update/.test(key)) {
      type = 'date'
    } else if (/(^|_)(hour|time)(_|$)/.test(key) || key.endsWith('time')) {
      type = 'time'
    } else if (
      /(units|consumption|load|voltage|amount|rate|percent|mf|amp|kv|sentout|difference|opening|closing|diff|night|present|absent)/i.test(
        key,
      )
    ) {
      type = 'number'
    } else if (/(count|no$|srno|serial)/i.test(key)) {
      type = 'integer'
    }

    if (!type) {
      const samples = []
      for (let row = dataStart; row < Math.min(dataStart + 12, aoa.length); row += 1) {
        const value = aoa[row]?.[colIndex]
        if (value !== '' && value !== null && value !== undefined) {
          samples.push(value)
        }
      }
      if (samples.every((value) => typeof value === 'number' && Number.isFinite(value))) {
        type = samples.some((value) => !Number.isInteger(value)) ? 'number' : 'integer'
      }
    }

    if (!type) {
      return
    }

    for (let row = dataStart; row < aoa.length; row += 1) {
      formats.push({ rowIndex: row, colIndex, type })
    }
    formats.push({ rowIndex: headerRowIndex, colIndex, type: 'text' })
  })

  return formats
}

function applyCellFormats(worksheet, formats = []) {
  for (const { rowIndex, colIndex, type } of formats) {
    const ref = encodeCellRef(rowIndex, colIndex)
    const cell = worksheet[ref]
    if (!cell) {
      continue
    }
    if (type === 'date') {
      cell.t = typeof cell.v === 'number' || cell.v instanceof Date ? 'd' : 's'
      cell.z = DATE_FORMAT
    } else if (type === 'time') {
      cell.t = 's'
      cell.z = TIME_FORMAT
    } else if (type === 'number') {
      if (typeof cell.v === 'number') {
        cell.t = 'n'
        cell.z = NUM_FORMAT
      }
    } else if (type === 'integer') {
      if (typeof cell.v === 'number') {
        cell.t = 'n'
        cell.z = INT_FORMAT
      }
    }
  }
}

export function applyWorksheetPresentation(worksheet, options = {}) {
  const {
    aoa = [],
    headerRowIndex = 0,
    orientation = 'landscape',
    freezeHeader = true,
    enableAutofilter = true,
  } = options

  const colCount = aoa.reduce((max, row) => Math.max(max, row?.length || 0), 0)
  if (colCount < 1) {
    return worksheet
  }

  worksheet['!cols'] = autoWidthColumns(aoa)

  const headerExcelRow = headerRowIndex + 1
  const lastCol = colIndexToLetter(colCount - 1)
  const lastRow = Math.max(aoa.length, headerExcelRow + 1)
  const dataRowCount = Math.max(50, lastRow - headerExcelRow + 20)

  if (freezeHeader && headerRowIndex >= 0) {
    worksheet['!views'] = [
      {
        state: 'frozen',
        xSplit: 0,
        ySplit: headerExcelRow,
        topLeftCell: `A${headerExcelRow + 1}`,
        activeCell: `A${headerExcelRow + 1}`,
      },
    ]
  }

  if (enableAutofilter && aoa.length > headerRowIndex) {
    worksheet['!autofilter'] = {
      ref: `A${headerExcelRow}:${lastCol}${headerExcelRow + dataRowCount}`,
    }
  }

  worksheet['!margins'] = {
    left: 0.5,
    right: 0.5,
    top: 0.6,
    bottom: 0.6,
    header: 0.25,
    footer: 0.25,
  }
  worksheet['!pageSetup'] = {
    orientation: orientation === 'portrait' ? 'portrait' : 'landscape',
    paperSize: 9,
    fitToWidth: 1,
    fitToHeight: 0,
    scale: 100,
  }

  const metaRowCount = Math.min(headerRowIndex, 6)
  if (metaRowCount > 0) {
    worksheet['!rows'] = Array.from({ length: aoa.length }, (_, index) => {
      if (index === 0) {
        return { hpt: 22 }
      }
      if (index < metaRowCount) {
        return { hpt: 16 }
      }
      if (index === headerRowIndex) {
        return { hpt: 18 }
      }
      return { hpt: 15 }
    })
  }

  if (!worksheet['!merges']) {
    worksheet['!merges'] = []
  }
  const titleMergeEnd = Math.min(3, colCount - 1)
  if (titleMergeEnd > 0 && !worksheet['!merges'].some((merge) => merge.s.r === 0 && merge.s.c === 0)) {
    worksheet['!merges'].push({
      s: { r: 0, c: 0 },
      e: { r: 0, c: titleMergeEnd },
    })
  }

  return worksheet
}

/**
 * @param {{ rows?: object[], name?: string, title?: string, metadata?: object }} sheetSpec
 * @param {ReturnType<typeof deriveReportWorkbookContext>} workbookContext
 */
export function buildProfessionalWorksheet(sheetSpec, workbookContext = {}) {
  const sheetTitle = sheetSpec.title || sheetSpec.name || 'Data'
  const context = {
    ...workbookContext,
    ...(sheetSpec.metadata || {}),
    title: sheetTitle,
  }

  const metaRows = buildMetadataBlockRows(context, sheetTitle)
  const { headers, aoa: dataAoA, dataRowCount } = rowsToDataAoA(sheetSpec.rows || [])
  const aoa = [...metaRows, ...dataAoA]
  const headerRowIndex = metaRows.length
  const worksheet = XLSX.utils.aoa_to_sheet(aoa)

  applyWorksheetPresentation(worksheet, {
    aoa,
    headerRowIndex,
    orientation: sheetSpec.orientation || workbookContext.orientation,
  })

  const formats = inferColumnFormats(headers, aoa, headerRowIndex)
  applyCellFormats(worksheet, formats)

  return {
    worksheet,
    sheetTitle,
    rowCount: dataRowCount,
    headerRowIndex,
  }
}

export function buildReportSummaryWorksheet(workbookContext, sheetSummaries = []) {
  const rows = [
    [`${QT33_BRAND} — Report Summary`],
    ['Report', workbookContext.title || ''],
    ['Substation', workbookContext.substation || ''],
    ['Period', workbookContext.period || ''],
    ['Generated', workbookContext.generatedAt || formatGeneratedTimestamp()],
    ['Source', workbookContext.source || ''],
    [''],
    ['Sheet', 'Rows', 'Section'],
  ]

  for (const summary of sheetSummaries) {
    rows.push([
      summary.sheetName || '',
      String(summary.rowCount ?? 0),
      summary.sheetTitle || '',
    ])
  }

  if (workbookContext.summaryCards?.length) {
    rows.push([''], ['Summary metrics'])
    for (const card of workbookContext.summaryCards) {
      rows.push([card.label || '', normalizeExcelCellValue(card.value)])
    }
  }

  if (workbookContext.notes?.length) {
    rows.push([''], ['Notes'])
    for (const note of workbookContext.notes) {
      rows.push([normalizeExcelCellValue(note)])
    }
  }

  const worksheet = XLSX.utils.aoa_to_sheet(rows)
  applyWorksheetPresentation(worksheet, {
    aoa: rows,
    headerRowIndex: 7,
    orientation: workbookContext.orientation,
    enableAutofilter: false,
    freezeHeader: true,
  })
  worksheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 2 } }]
  return worksheet
}

export function applyReportWorkbookMetadata(workbook, context = {}) {
  if (!workbook) {
    return workbook
  }
  workbook.Props = {
    Title: context.title || 'QT33 Report',
    Subject: context.reportType || context.title || 'QT33 Report',
    Author: QT33_BRAND,
    Company: context.substation ? String(context.substation) : QT33_BRAND,
    CreatedDate: new Date(),
  }
  return workbook
}

/**
 * @param {Array<{ name?: string, rows?: object[], title?: string, metadata?: object, orientation?: string }>} sheets
 * @param {object} [options]
 */
export function buildStyledReportWorkbook(sheets, options = {}) {
  const workbookContext = deriveReportWorkbookContext(options.reportContext, {
    filenameBase: options.filenameBase,
    orientation: options.orientation,
    source: options.source,
    title: options.title,
    substation: options.substation,
    period: options.period,
  })

  const workbook = XLSX.utils.book_new()
  const normalizedSheets = Array.isArray(sheets) ? sheets : []
  const sheetSummaries = []
  const usedNames = new Set()

  function allocateSheetName(baseName) {
    let candidate = formatReportSheetName(baseName)
    let suffix = 2
    while (usedNames.has(candidate.toLowerCase())) {
      const stem = candidate.slice(0, Math.max(1, MAX_SHEET_NAME_LENGTH - 2))
      candidate = formatReportSheetName(`${stem}${suffix}`)
      suffix += 1
    }
    usedNames.add(candidate.toLowerCase())
    return candidate
  }

  const builtSheets = []

  for (const sheetSpec of normalizedSheets) {
    const { worksheet, sheetTitle, rowCount } = buildProfessionalWorksheet(
      sheetSpec,
      workbookContext,
    )
    const tabName = allocateSheetName(sheetSpec.name || sheetTitle)
    builtSheets.push({ worksheet, tabName, sheetTitle, rowCount })
    sheetSummaries.push({ sheetName: tabName, sheetTitle, rowCount })
  }

  const showSummary =
    (options.includeSummarySheet ?? workbookContext.includeSummarySheet) &&
    builtSheets.length > 1

  if (showSummary) {
    const summaryName = allocateSheetName('Summary')
    XLSX.utils.book_append_sheet(
      workbook,
      buildReportSummaryWorksheet(workbookContext, sheetSummaries),
      summaryName,
    )
  }

  for (const { worksheet, tabName } of builtSheets) {
    XLSX.utils.book_append_sheet(workbook, worksheet, tabName)
  }

  applyReportWorkbookMetadata(workbook, workbookContext)
  return workbook
}
