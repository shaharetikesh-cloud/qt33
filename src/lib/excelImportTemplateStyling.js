/**
 * Visual styling for QT33 Excel import templates (xlsx-js-style).
 * Parser continues to use community `xlsx` for reads.
 */

import { encodeCellRef } from './excelReportStyling.js'

export const TEMPLATE_COLORS = {
  titleBg: 'FF0B3A66',
  titleText: 'FFFFFFFF',
  subtitleBg: 'FFD9EAF7',
  subtitleText: 'FF0B3A66',
  guideBg: 'FFD9EAF7',
  guideText: 'FF0B3A66',
  cautionBg: 'FFFEF3C7',
  cautionText: 'FF78350F',
  entryMarkerBg: 'FFDCFCE7',
  entryMarkerText: 'FF14532D',
  systemBg: 'FFE5E7EB',
  systemText: 'FF475569',
  headerBg: 'FF0B3A66',
  headerText: 'FFFFFFFF',
  sampleBg: 'FFFFF2CC',
  sampleText: 'FF7F6000',
  dataBg: 'FFFFFFFF',
  topicLabelBg: 'FFEAF4FB',
  topicDetailBg: 'FFEAF4FB',
  topicText: 'FF0B3A66',
  border: 'FF8EA9DB',
}

function thinBorder() {
  const edge = { style: 'thin', color: { rgb: TEMPLATE_COLORS.border } }
  return { top: edge, bottom: edge, left: edge, right: edge }
}

export const IMPORT_TEMPLATE_STYLES = {
  sheetTitle: {
    font: { bold: true, sz: 14, color: { rgb: TEMPLATE_COLORS.titleText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.titleBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  sheetSubtitle: {
    font: { sz: 11, italic: true, color: { rgb: TEMPLATE_COLORS.subtitleText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.subtitleBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  guide: {
    font: { sz: 10, color: { rgb: TEMPLATE_COLORS.guideText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.guideBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  caution: {
    font: { sz: 10, color: { rgb: TEMPLATE_COLORS.cautionText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.cautionBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  entryMarker: {
    font: { bold: true, sz: 10, color: { rgb: TEMPLATE_COLORS.entryMarkerText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.entryMarkerBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  system: {
    font: { sz: 9, italic: true, color: { rgb: TEMPLATE_COLORS.systemText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.systemBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  tableHeader: {
    font: { bold: true, sz: 10, color: { rgb: TEMPLATE_COLORS.headerText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.headerBg } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  sample: {
    font: { sz: 10, color: { rgb: TEMPLATE_COLORS.sampleText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.sampleBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  dataEntry: {
    font: { sz: 10, color: { rgb: 'FF0F172A' } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.dataBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  instructionsTitle: {
    font: { bold: true, sz: 16, color: { rgb: TEMPLATE_COLORS.titleText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.titleBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  instructionsVersion: {
    font: { bold: true, sz: 11, color: { rgb: TEMPLATE_COLORS.titleText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.titleBg } },
    alignment: { horizontal: 'right', vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  instructionsSubtitle: {
    font: { sz: 11, color: { rgb: TEMPLATE_COLORS.subtitleText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.subtitleBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  topicLabel: {
    font: { bold: true, sz: 10, color: { rgb: TEMPLATE_COLORS.topicText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.topicLabelBg } },
    alignment: { vertical: 'top', wrapText: true },
    border: thinBorder(),
  },
  topicDetail: {
    font: { sz: 10, color: { rgb: TEMPLATE_COLORS.topicText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.topicDetailBg } },
    alignment: { vertical: 'top', wrapText: true },
    border: thinBorder(),
  },
  listTitle: {
    font: { bold: true, sz: 12, color: { rgb: TEMPLATE_COLORS.titleText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.titleBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
  listGuide: {
    font: { sz: 10, color: { rgb: TEMPLATE_COLORS.guideText } },
    fill: { fgColor: { rgb: TEMPLATE_COLORS.guideBg } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  },
}

function setCellStyle(worksheet, rowIndex, colIndex, style) {
  const ref = encodeCellRef(rowIndex, colIndex)
  const cell = worksheet[ref]
  if (!cell) {
    worksheet[ref] = { t: 's', v: '', s: style }
    return
  }
  cell.s = style
}

function styleRowSpan(worksheet, rowIndex, colCount, style) {
  for (let colIndex = 0; colIndex < colCount; colIndex += 1) {
    setCellStyle(worksheet, rowIndex, colIndex, style)
  }
}

function applyRowMerges(worksheet, rowIndexes = [], colCount) {
  if (colCount < 2) {
    return
  }
  const merges = rowIndexes.map((rowIndex) => ({
    s: { r: rowIndex, c: 0 },
    e: { r: rowIndex, c: colCount - 1 },
  }))
  worksheet['!merges'] = [...(worksheet['!merges'] || []), ...merges]
}

/**
 * @param {object} layout
 * @param {number} layout.colCount
 * @param {number} layout.titleRowIndex
 * @param {number} layout.guideRowIndex
 * @param {number} layout.cautionRowIndex
 * @param {number} layout.entryMarkerRowIndex
 * @param {number} layout.systemTagRowIndex
 * @param {number} layout.keyRowIndex
 * @param {number} layout.headerRowIndex
 * @param {number} layout.sampleRowIndex
 * @param {number} layout.firstDataRowIndex
 * @param {number} layout.dataEntryRowCount
 */
export function applyImportDataSheetStyles(worksheet, layout) {
  const { colCount } = layout

  styleRowSpan(worksheet, layout.titleRowIndex, colCount, IMPORT_TEMPLATE_STYLES.sheetTitle)
  styleRowSpan(worksheet, layout.guideRowIndex, colCount, IMPORT_TEMPLATE_STYLES.guide)
  styleRowSpan(worksheet, layout.cautionRowIndex, colCount, IMPORT_TEMPLATE_STYLES.caution)
  styleRowSpan(worksheet, layout.entryMarkerRowIndex, colCount, IMPORT_TEMPLATE_STYLES.entryMarker)
  styleRowSpan(worksheet, layout.systemTagRowIndex, colCount, IMPORT_TEMPLATE_STYLES.system)
  styleRowSpan(worksheet, layout.keyRowIndex, colCount, IMPORT_TEMPLATE_STYLES.system)
  styleRowSpan(worksheet, layout.headerRowIndex, colCount, IMPORT_TEMPLATE_STYLES.tableHeader)
  styleRowSpan(worksheet, layout.sampleRowIndex, colCount, IMPORT_TEMPLATE_STYLES.sample)

  for (
    let rowIndex = layout.firstDataRowIndex;
    rowIndex < layout.firstDataRowIndex + layout.dataEntryRowCount;
    rowIndex += 1
  ) {
    for (let colIndex = 0; colIndex < colCount; colIndex += 1) {
      const ref = encodeCellRef(rowIndex, colIndex)
      const existing = worksheet[ref]
      if (existing && existing.v !== undefined && existing.v !== null && String(existing.v) !== '') {
        setCellStyle(worksheet, rowIndex, colIndex, IMPORT_TEMPLATE_STYLES.dataEntry)
        continue
      }
      worksheet[ref] = { t: 's', v: '', s: IMPORT_TEMPLATE_STYLES.dataEntry }
    }
  }

  applyRowMerges(worksheet, [
    layout.titleRowIndex,
    layout.guideRowIndex,
    layout.cautionRowIndex,
    layout.entryMarkerRowIndex,
  ], colCount)
}

/**
 * @param {Array<[string, string]>} sections
 */
export function applyImportInstructionsSheetStyles(worksheet, sections) {
  const colCount = 2

  sections.forEach((row, rowIndex) => {
    const topic = row[0]
    const detail = row[1]

    if (rowIndex === 0) {
      setCellStyle(worksheet, 0, 0, IMPORT_TEMPLATE_STYLES.instructionsTitle)
      setCellStyle(worksheet, 0, 1, IMPORT_TEMPLATE_STYLES.instructionsVersion)
      return
    }
    if (rowIndex === 1) {
      styleRowSpan(worksheet, 1, colCount, IMPORT_TEMPLATE_STYLES.instructionsSubtitle)
      worksheet['!merges'] = [{ s: { r: 1, c: 0 }, e: { r: 1, c: 1 } }]
      if (topic) {
        const cell = worksheet.A2
        if (cell) {
          cell.v = topic
        }
      }
      return
    }
    if (!topic && !detail) {
      styleRowSpan(worksheet, rowIndex, colCount, IMPORT_TEMPLATE_STYLES.instructionsSubtitle)
      return
    }
    if (topic === 'Sheet') {
      setCellStyle(worksheet, rowIndex, 0, IMPORT_TEMPLATE_STYLES.tableHeader)
      setCellStyle(worksheet, rowIndex, 1, IMPORT_TEMPLATE_STYLES.tableHeader)
      if (detail) {
        setCellStyle(worksheet, rowIndex, 1, IMPORT_TEMPLATE_STYLES.tableHeader)
      }
      return
    }

    setCellStyle(worksheet, rowIndex, 0, IMPORT_TEMPLATE_STYLES.topicLabel)
    setCellStyle(worksheet, rowIndex, 1, IMPORT_TEMPLATE_STYLES.topicDetail)
  })
}

export function applyImportListsSheetStyles(worksheet, rowCount) {
  styleRowSpan(worksheet, 0, 2, IMPORT_TEMPLATE_STYLES.listTitle)
  styleRowSpan(worksheet, 1, 2, IMPORT_TEMPLATE_STYLES.listGuide)
  setCellStyle(worksheet, 2, 0, IMPORT_TEMPLATE_STYLES.tableHeader)
  setCellStyle(worksheet, 2, 1, IMPORT_TEMPLATE_STYLES.tableHeader)

  for (let rowIndex = 3; rowIndex < rowCount; rowIndex += 1) {
    setCellStyle(worksheet, rowIndex, 0, IMPORT_TEMPLATE_STYLES.dataEntry)
    setCellStyle(worksheet, rowIndex, 1, IMPORT_TEMPLATE_STYLES.dataEntry)
  }

  worksheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }]
}

export function templateCellFillRgb(cell) {
  const style = cell?.s
  if (!style) {
    return ''
  }
  return style.fill?.fgColor?.rgb || style.fgColor?.rgb || ''
}
