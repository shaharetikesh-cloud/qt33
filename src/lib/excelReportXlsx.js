/**
 * Style-capable XLSX writer for QT33 report exports only.
 * Excel import/template/parser keep using community `xlsx` (no cell styles on write).
 */
import XLSX from 'xlsx-js-style'

export default XLSX

/** @param {import('xlsx-js-style').WorkBook} workbook */
export function writeReportWorkbookToArray(workbook) {
  return XLSX.write(workbook, {
    type: 'array',
    bookType: 'xlsx',
    cellStyles: true,
  })
}

export const reportXlsxUtils = XLSX.utils
