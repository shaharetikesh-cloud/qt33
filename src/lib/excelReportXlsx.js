/**
 * Style-capable XLSX writer for QT33 report exports and import templates.
 * Excel import parser keeps using community `xlsx` for reads.
 */
import XLSX from 'xlsx-js-style'

export default XLSX

/** @param {import('xlsx-js-style').WorkBook} workbook */
export function writeStyledWorkbookToArray(workbook) {
  return XLSX.write(workbook, {
    type: 'array',
    bookType: 'xlsx',
    cellStyles: true,
  })
}

/** @param {import('xlsx-js-style').WorkBook} workbook */
export function writeReportWorkbookToArray(workbook) {
  return writeStyledWorkbookToArray(workbook)
}

/** @param {import('xlsx-js-style').WorkBook} workbook */
export function writeImportTemplateWorkbookToArray(workbook) {
  return writeStyledWorkbookToArray(workbook)
}

export const reportXlsxUtils = XLSX.utils
