/**
 * QT33 Excel import workbook template (Phase 3 / 3A / 3B styled).
 * Column keys align with importPlanner / importStableKeys; parsed by excelImportParser.
 *
 * Template write uses xlsx-js-style (colors, borders, freeze, autofilter persist).
 * Excel import parser continues to use community `xlsx` for reads.
 */

import XLSX, { writeImportTemplateWorkbookToArray } from './excelReportXlsx.js'
import {
  applyImportDataSheetStyles,
  applyImportInstructionsSheetStyles,
  applyImportListsSheetStyles,
} from './excelImportTemplateStyling.js'
import { IMPORT_MODULE_IDS } from './importStableKeys.js'

/** Matches dailyLog.js DAILY_LOG_HOURS (00:00 … 24:00). */
const DAILY_LOG_HOUR_LABELS = Array.from({ length: 25 }, (_, index) =>
  `${String(index).padStart(2, '0')}:00`,
)

export const QT33_IMPORT_TEMPLATE_VERSION = '1'
export const EXCEL_TEMPLATE_DATA_ENTRY_ROWS = 100
export const EXCEL_SYSTEM_KEY_ROW_LABEL = 'SYSTEM FIELD ROW — DO NOT EDIT'
export const EXCEL_SAMPLE_ROW_LABEL = 'SAMPLE — replace/delete before import'
export const EXCEL_DATA_ENTRY_MARKER = 'DATA ENTRY STARTS BELOW THE SAMPLE ROW'
export const EXCEL_DO_NOT_EDIT_NOTE =
  'Do not edit rows above the SAMPLE row (includes hidden system/key rows).'
export const EXCEL_HELPER_SHEET_NAME = '99_Lists'

/** Values that must not appear in blank entry cells when the workbook is written. */
export const EXCEL_INVALID_BLANK_CELL_MARKERS = [
  'NaN',
  'Invalid Date',
  '#VALUE!',
  '#N/A',
]

/** @type {readonly string[]} */
export const EXCEL_TEMPLATE_SHEET_ORDER = [
  '00_Instructions',
  '01_Substations',
  '02_Feeders',
  '03_Daily_Log',
  '04_Interruptions',
  '05_Maintenance',
  '06_Faults',
  '07_Battery',
  '08_Charge_Handover',
  '09_Feeder_History',
  '10_Asset_History',
  '11_Settings_Mappings',
  '12_Notices',
]

/** Full workbook tab order including helper sheets. */
export const EXCEL_TEMPLATE_FULL_SHEET_ORDER = [
  ...EXCEL_TEMPLATE_SHEET_ORDER,
  EXCEL_HELPER_SHEET_NAME,
]

/** Sheet tab name → importPlanner module id */
export const EXCEL_SHEET_TO_MODULE_ID = {
  '01_Substations': 'substations',
  '02_Feeders': 'feeders',
  '03_Daily_Log': 'daily_log',
  '04_Interruptions': 'interruptions',
  '05_Maintenance': 'maintenance',
  '06_Faults': 'faults',
  '07_Battery': 'battery',
  '08_Charge_Handover': 'charge_handover',
  '09_Feeder_History': 'feeder_history_account',
  '10_Asset_History': 'asset_history_account',
  '11_Settings_Mappings': 'settings_mappings',
  '12_Notices': 'notices',
}

export const EXCEL_LIST_BUCKETS = {
  status: ['active', 'inactive'],
  voltage_level: ['33', '11', '0.415'],
  priority: ['low', 'normal', 'high', 'urgent'],
  load_shedding_flag: ['yes', 'no'],
  work_status: ['pending', 'in_progress', 'completed'],
  event_type: ['installed', 'repaired', 'replaced', 'inspected', 'maintenance', 'fault'],
  charger_status: ['normal', 'fault', 'off', 'charging'],
  feeder_type_category: ['agriculture', 'village', 'industrial', 'express', 'mixed'],
}

const DATE_FORMAT = 'yyyy-mm-dd'
const TIME_FORMAT = 'hh:mm'
const NUM_FORMAT = '0.00'

const DAILY_LOG_HOUR_EXAMPLES = `${DAILY_LOG_HOUR_LABELS[0]}, ${DAILY_LOG_HOUR_LABELS[6]}, ${DAILY_LOG_HOUR_LABELS[12]}, ${DAILY_LOG_HOUR_LABELS[24]} (25 slots 00:00–24:00)`

const DATA_SHEET_GUIDE =
  'Fill this sheet only if you want to import this module. Required columns are marked with * (आवश्यक). Start entering data in the blank rows below the SAMPLE row (नमुना).'

function colIndexToLetter(index) {
  let n = index + 1
  let label = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    label = String.fromCharCode(65 + rem) + label
    n = Math.floor((n - 1) / 26)
  }
  return label
}

function encodeCellRef(rowIndex, colIndex) {
  return `${colIndexToLetter(colIndex)}${rowIndex + 1}`
}

function humanHeader(column) {
  return column.displayHeader || column.header
}

function applyColumnWidths(worksheet, widths = []) {
  worksheet['!cols'] = widths.map((width) => ({
    wch: Math.max(10, Math.min(52, width)),
  }))
}

function applyRowHeights(worksheet, rowHeights = []) {
  worksheet['!rows'] = rowHeights.map((height) => (height ? { hpt: height } : {}))
}

function applyPageSetup(worksheet) {
  worksheet['!pageSetup'] = {
    orientation: 'landscape',
    fitToWidth: 1,
    fitToHeight: 0,
    paperSize: 9,
  }
  worksheet['!margins'] = { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 }
}

function applyFreezeAndFilter(worksheet, { freezeAfterRowIndex, headerRowIndex, colCount }) {
  const lastCol = colIndexToLetter(Math.max(0, colCount - 1))
  const headerExcelRow = headerRowIndex + 1
  const freezeExcelRow = freezeAfterRowIndex + 1
  const filterEndRow = freezeAfterRowIndex + 1 + EXCEL_TEMPLATE_DATA_ENTRY_ROWS + 5

  worksheet['!views'] = [
    {
      state: 'frozen',
      xSplit: 0,
      ySplit: freezeExcelRow,
      topLeftCell: `A${freezeExcelRow + 1}`,
      activeCell: `A${freezeExcelRow + 1}`,
    },
  ]
  worksheet['!autofilter'] = {
    ref: `A${headerExcelRow}:${lastCol}${filterEndRow}`,
  }
}

function isBlankCellValue(value) {
  if (value === null || value === undefined) {
    return true
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return true
  }
  const text = String(value).trim()
  return !text || text.toLowerCase() === 'nan' || text.toLowerCase() === 'invalid date'
}

/**
 * Apply display hints only on cells that already have sample content.
 * Blank entry rows must stay untyped — forcing t:'d' on empty cells causes visible NaN in Excel.
 */
function applyCellFormats(worksheet, formats = []) {
  for (const { rowIndex, colIndex, type, format } of formats) {
    const ref = encodeCellRef(rowIndex, colIndex)
    const cell = worksheet[ref]
    if (!cell || isBlankCellValue(cell.v)) {
      if (cell) {
        delete worksheet[ref]
      }
      continue
    }

    const raw = cell.v
    if (type === 'date' || type === 'time') {
      cell.t = 's'
      cell.v = String(cell.w ?? raw)
      cell.z = format || (type === 'date' ? DATE_FORMAT : TIME_FORMAT)
    } else if (type === 'number') {
      const num = Number(raw)
      if (Number.isFinite(num)) {
        cell.t = 'n'
        cell.v = num
        cell.z = format || NUM_FORMAT
      } else {
        cell.t = 's'
        cell.v = String(raw)
      }
    }
  }
}

/** Remove stray typed empty cells in the data-entry block (defensive after aoa_to_sheet). */
function sanitizeDataEntryCells(worksheet, firstDataRowIndex, colCount) {
  for (
    let rowIndex = firstDataRowIndex;
    rowIndex < firstDataRowIndex + EXCEL_TEMPLATE_DATA_ENTRY_ROWS;
    rowIndex += 1
  ) {
    for (let colIndex = 0; colIndex < colCount; colIndex += 1) {
      const ref = encodeCellRef(rowIndex, colIndex)
      const cell = worksheet[ref]
      if (!cell) {
        continue
      }
      if (isBlankCellValue(cell.v)) {
        delete worksheet[ref]
      }
    }
  }
}

function hideWorksheetRow(worksheet, rowIndex) {
  if (!worksheet['!rows']) {
    worksheet['!rows'] = []
  }
  while (worksheet['!rows'].length <= rowIndex) {
    worksheet['!rows'].push({})
  }
  worksheet['!rows'][rowIndex] = { ...(worksheet['!rows'][rowIndex] || {}), hidden: true }
}

function buildBlankEntryRows(columns, rowCount) {
  return Array.from({ length: rowCount }, () => columns.map(() => ''))
}

/**
 * @param {Array<{ key: string, header: string, displayHeader?: string, required?: boolean, type?: string, sample?: string, hidden?: boolean, plannerField?: string, listBucket?: string, moduleNote?: string }>} columns
 */
function buildDataSheetAoA({ title, columns = [], moduleNote = '' }) {
  const headerRow = columns.map((column) => `${humanHeader(column)}${column.required ? ' *' : ''}`)
  const keyRow = columns.map((column) => column.key)
  const systemTagRow = [
    EXCEL_SYSTEM_KEY_ROW_LABEL,
    ...columns.slice(1).map(() => ''),
  ]

  const sampleRow = columns.map((column, index) => {
    if (index === 0) {
      return EXCEL_SAMPLE_ROW_LABEL
    }
    return column.sample === undefined ? '' : String(column.sample)
  })

  const guideText = moduleNote ? `${DATA_SHEET_GUIDE} ${moduleNote}` : DATA_SHEET_GUIDE

  const titleRowIndex = 0
  const guideRowIndex = 1
  const cautionRowIndex = 2
  const entryMarkerRowIndex = 3
  const systemTagRowIndex = 4
  const keyRowIndex = 5
  const headerRowIndex = 6
  const sampleRowIndex = 7
  const firstDataRowIndex = 8

  return {
    rows: [
      [title],
      [guideText],
      [EXCEL_DO_NOT_EDIT_NOTE],
      [EXCEL_DATA_ENTRY_MARKER],
      systemTagRow,
      keyRow,
      headerRow,
      sampleRow,
      ...buildBlankEntryRows(columns, EXCEL_TEMPLATE_DATA_ENTRY_ROWS),
    ],
    titleRowIndex,
    guideRowIndex,
    cautionRowIndex,
    entryMarkerRowIndex,
    systemTagRowIndex,
    keyRowIndex,
    headerRowIndex,
    sampleRowIndex,
    firstDataRowIndex,
    columns,
    keyRow,
  }
}

function appendSheetFromDefinition(workbook, sheetName, definition) {
  const {
    rows,
    titleRowIndex,
    guideRowIndex,
    cautionRowIndex,
    entryMarkerRowIndex,
    systemTagRowIndex,
    keyRowIndex,
    headerRowIndex,
    sampleRowIndex,
    firstDataRowIndex,
    columns,
  } = buildDataSheetAoA(definition)
  const worksheet = XLSX.utils.aoa_to_sheet(rows)

  const widths = columns.map((column) =>
    Math.max(String(humanHeader(column)).length + (column.required ? 2 : 0), 14),
  )
  applyColumnWidths(worksheet, widths)

  const rowHeights = rows.map((_, index) => {
    if (index === 0) {
      return 28
    }
    if (index === 1) {
      return 40
    }
    if (index === 2 || index === 3) {
      return 20
    }
    if (index === systemTagRowIndex || index === keyRowIndex) {
      return 16
    }
    if (index === headerRowIndex || index === sampleRowIndex) {
      return 22
    }
    return 18
  })
  applyRowHeights(worksheet, rowHeights)
  hideWorksheetRow(worksheet, systemTagRowIndex)
  hideWorksheetRow(worksheet, keyRowIndex)

  columns.forEach((column, colIndex) => {
    if (column.hidden) {
      worksheet['!cols'][colIndex] = { ...(worksheet['!cols'][colIndex] || {}), hidden: true }
    }
  })

  applyFreezeAndFilter(worksheet, {
    freezeAfterRowIndex: sampleRowIndex,
    headerRowIndex,
    colCount: columns.length,
  })
  applyPageSetup(worksheet)

  const formatCells = []
  columns.forEach((column, colIndex) => {
    if (column.type && column.type !== 'text') {
      formatCells.push({ rowIndex: sampleRowIndex, colIndex, type: column.type })
    }
  })
  applyCellFormats(worksheet, formatCells)
  sanitizeDataEntryCells(worksheet, firstDataRowIndex, columns.length)

  applyImportDataSheetStyles(worksheet, {
    colCount: columns.length,
    titleRowIndex,
    guideRowIndex,
    cautionRowIndex,
    entryMarkerRowIndex,
    systemTagRowIndex,
    keyRowIndex,
    headerRowIndex,
    sampleRowIndex,
    firstDataRowIndex,
    dataEntryRowCount: EXCEL_TEMPLATE_DATA_ENTRY_ROWS,
  })

  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName)
}

function buildInstructionsSheet(workbook) {
  const sections = [
    ['QT33 Import Template — Start Here', `Version ${QT33_IMPORT_TEMPLATE_VERSION}`],
    ['Professional import workbook for QT33 data entry', ''],
    ['', ''],
    [
      'Quick start',
      [
        '1) Fill only the sheets you need (01–12).',
        '2) Enter data in rows below the SAMPLE row (नमुना).',
        '3) Save this .xlsx file.',
        '4) In QT33 Masters → Import Excel → review preview.',
        '5) Apply Safe Merge when ready.',
      ].join(' '),
    ],
    ['Template purpose', 'Prepare substation, feeder, and operational records for QT33 import preview and merge.'],
    [
      'How to fill',
      'Open a module sheet → keep headers and SAMPLE row → type one record per row below SAMPLE → import in Masters.',
    ],
    [
      'Required fields',
      'Columns marked with * are required (आवश्यक). Fill all * columns for each row you want imported.',
    ],
    ['Date format', 'YYYY-MM-DD (example: 2026-05-21).'],
    ['Time format', 'HH:MM (example: 08:30).'],
    [
      'Example / sample row',
      'Row starting with "SAMPLE —" is a नमुना only. Replace it or delete it before import; parser skips SAMPLE rows.',
    ],
    [
      'Where to enter data',
      'Use the 100 blank rows below the SAMPLE row on each data sheet. Do not type data above the human header row.',
    ],
    [
      'Duplicate prevention',
      'QT33 builds stable keys from substation, feeder, date, and times. Duplicate rows show as duplicate/error in import preview.',
    ],
    [
      'Import preview',
      'Import shows create / update / duplicate / error before apply. Excel apply uses Safe Merge (existing Phase 4+ behavior).',
    ],
    [
      'Role / scope — main admin',
      'Can plan import for all substations.',
    ],
    [
      'Role / scope — substation admin',
      'Import limited to assigned substation scope.',
    ],
    [
      'Role / scope — normal user',
      'Cannot create unknown substations through import.',
    ],
    [
      'Offline app',
      'Offline APK may create substations locally (no login/sync). Same template format applies.',
    ],
    [
      'What not to change',
      'Do not rename sheet tabs. Do not delete or reorder header rows. Do not edit hidden system/key rows.',
    ],
    [
      'Hidden rows',
      'SYSTEM FIELD ROW and machine key row are hidden for parser use — leave them unchanged.',
    ],
    [
      'Daily log shape',
      `App stores day-level DLR with hourly grid. Each Excel row = one hour slot for one feeder on log_date. Hours: ${DAILY_LOG_HOUR_EXAMPLES}.`,
    ],
    [
      'Pick lists (99_Lists)',
      'Sheet 99_Lists lists allowed values. Community Excel export does not embed dropdowns; type values or copy from 99_Lists.',
    ],
    ['Employees', 'Employees sheet is intentionally omitted.'],
    ['', ''],
    ['Sheet', 'Planner module'],
    ...Object.entries(EXCEL_SHEET_TO_MODULE_ID).map(([sheet, moduleId]) => [sheet, moduleId]),
    ['99_Lists', 'Helper only — ignored by import parser'],
    ['', ''],
    ['Supported modules', IMPORT_MODULE_IDS.join(', ')],
  ]

  const worksheet = XLSX.utils.aoa_to_sheet(sections)
  applyColumnWidths(worksheet, [28, 72])
  applyRowHeights(
    worksheet,
    sections.map((row, index) => {
      if (index === 0) {
        return 32
      }
      if (index === 1) {
        return 24
      }
      if (!row[0] && !row[1]) {
        return 8
      }
      return row[1].length > 90 ? 48 : 26
    }),
  )
  applyPageSetup(worksheet)
  applyImportInstructionsSheetStyles(worksheet, sections)
  XLSX.utils.book_append_sheet(workbook, worksheet, '00_Instructions')
}

function buildListsSheet(workbook) {
  const rows = [
    ['QT33 Import pick lists — system helper sheet'],
    ['Do not rename this tab. Values are for reference; import parser ignores this sheet.'],
    ['list_name', 'value'],
  ]

  for (const [listName, values] of Object.entries(EXCEL_LIST_BUCKETS)) {
    for (const value of values) {
      rows.push([listName, value])
    }
  }

  const worksheet = XLSX.utils.aoa_to_sheet(rows)
  applyColumnWidths(worksheet, [24, 20])
  applyRowHeights(worksheet, [26, 22, 20, ...rows.slice(3).map(() => 18)])
  applyPageSetup(worksheet)
  applyImportListsSheetStyles(worksheet, rows.length)
  worksheet['!state'] = 'hidden'
  XLSX.utils.book_append_sheet(workbook, worksheet, EXCEL_HELPER_SHEET_NAME)
}

export function getDataSheetDefinitions() {
  return [
    {
      sheetName: '01_Substations',
      moduleId: 'substations',
      title: 'Substations — master list',
      columns: [
        { key: 'substation_code', header: 'substation_code', displayHeader: 'Substation code', sample: 'BAM-01', plannerField: 'substationCode' },
        { key: 'substation_name', header: 'substation_name', displayHeader: 'Substation name', required: true, sample: 'Bamni SS', plannerField: 'substationName' },
        { key: 'voltage_level', header: 'voltage_level', displayHeader: 'Voltage level (kV)', listBucket: 'voltage_level', sample: '33', plannerField: 'voltageLevel' },
        { key: 'address_location', header: 'address/location', displayHeader: 'Address / location', sample: 'Taluka Road' },
        { key: 'status', header: 'status', displayHeader: 'Status', listBucket: 'status', sample: 'active' },
        { key: 'notes', header: 'notes', displayHeader: 'Notes', sample: 'नमुना — optional notes' },
      ],
    },
    {
      sheetName: '02_Feeders',
      moduleId: 'feeders',
      title: 'Feeders — per substation',
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', displayHeader: 'Substation code or name', required: true, sample: 'BAM-01', plannerField: 'substationName' },
        { key: 'feeder_code', header: 'feeder_code', displayHeader: 'Feeder code', sample: 'FDR-11-01' },
        { key: 'feeder_name', header: 'feeder_name', displayHeader: 'Feeder name', required: true, sample: 'Town Feeder', plannerField: 'feederName' },
        { key: 'voltage_level', header: 'voltage_level', displayHeader: 'Voltage level (kV)', listBucket: 'voltage_level', sample: '11', plannerField: 'voltageLevel' },
        { key: 'feeder_type_category', header: 'feeder_type/category', displayHeader: 'Feeder type / category', listBucket: 'feeder_type_category', sample: 'village', plannerField: 'feederType' },
        { key: 'status', header: 'status', displayHeader: 'Status', listBucket: 'status', sample: 'active' },
        { key: 'notes', header: 'notes', displayHeader: 'Notes', sample: 'नमुना row' },
      ],
    },
    {
      sheetName: '03_Daily_Log',
      moduleId: 'daily_log',
      title: 'Daily log — hourly feeder readings',
      moduleNote: 'Use hour_slot 00:00 to 24:00 (one row per feeder per hour).',
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', displayHeader: 'Substation code or name', required: true, sample: 'BAM-01', plannerField: 'substationName' },
        { key: 'log_date', header: 'log_date', displayHeader: 'Log date', required: true, type: 'date', sample: '2026-05-21', plannerField: 'operationalDate' },
        { key: 'feeder_code_or_name', header: 'feeder_code_or_name', displayHeader: 'Feeder code or name', required: true, sample: 'Town Feeder', plannerField: 'feederName' },
        { key: 'hour_slot', header: 'hour_slot/time', displayHeader: 'Hour slot (HH:MM)', required: true, type: 'time', sample: '08:00', plannerField: 'hourSlot' },
        { key: 'kwh_reading', header: 'kwh_reading', displayHeader: 'kWh reading', type: 'number', sample: '12540.5' },
        { key: 'amp_r', header: 'amp_r', displayHeader: 'Amps R', type: 'number', sample: '120' },
        { key: 'amp_y', header: 'amp_y', displayHeader: 'Amps Y', type: 'number', sample: '118' },
        { key: 'amp_b', header: 'amp_b', displayHeader: 'Amps B', type: 'number', sample: '119' },
        { key: 'voltage', header: 'voltage', displayHeader: 'Voltage (kV)', type: 'number', plannerField: 'kv', sample: '11.2' },
        { key: 'power_factor', header: 'power_factor', displayHeader: 'Power factor', type: 'number', sample: '0.92' },
        { key: 'remarks', header: 'remarks', displayHeader: 'Remarks', sample: 'नमुना — normal load' },
        { key: 'record_id_optional', header: 'record_id (optional)', displayHeader: 'Record ID (optional)', hidden: true, plannerField: 'id', sample: '' },
      ],
    },
    {
      sheetName: '04_Interruptions',
      moduleId: 'interruptions',
      title: 'Interruptions',
      moduleNote: 'Use from_time and to_time in HH:MM (24-hour).',
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', displayHeader: 'Substation code or name', required: true, sample: 'BAM-01' },
        { key: 'feeder_code_or_name', header: 'feeder_code_or_name', displayHeader: 'Feeder code or name', required: true, sample: 'Town Feeder', plannerField: 'feederName' },
        { key: 'interruption_date', header: 'interruption_date', displayHeader: 'Interruption date', required: true, type: 'date', sample: '2026-05-21', plannerField: 'operationalDate' },
        { key: 'from_time', header: 'from_time', displayHeader: 'From time', required: true, type: 'time', sample: '10:15', plannerField: 'fromTime' },
        { key: 'to_time', header: 'to_time', displayHeader: 'To time', required: true, type: 'time', sample: '11:00', plannerField: 'toTime' },
        { key: 'duration_minutes', header: 'duration_minutes', displayHeader: 'Duration (minutes)', type: 'number', sample: '45' },
        { key: 'reason_type', header: 'reason/type', displayHeader: 'Reason / type', sample: 'LS', plannerField: 'eventType' },
        { key: 'load_shedding_flag', header: 'load_shedding_flag', displayHeader: 'Load shedding (yes/no)', listBucket: 'load_shedding_flag', sample: 'yes' },
        { key: 'remarks', header: 'remarks', displayHeader: 'Remarks', sample: 'नमुना' },
      ],
    },
    {
      sheetName: '05_Maintenance',
      moduleId: 'maintenance',
      title: 'Maintenance',
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', displayHeader: 'Substation code or name', required: true, sample: 'BAM-01' },
        { key: 'feeder_or_asset_name', header: 'feeder_or_asset_name', displayHeader: 'Feeder or asset name', required: true, sample: 'Town Feeder', plannerField: 'feederName' },
        { key: 'maintenance_date', header: 'maintenance_date', displayHeader: 'Maintenance date', required: true, type: 'date', sample: '2026-05-20', plannerField: 'entryDate' },
        { key: 'work_type', header: 'work_type', displayHeader: 'Work type', required: true, sample: 'preventive', plannerField: 'workType' },
        { key: 'description', header: 'description', displayHeader: 'Description', sample: 'Oil top-up' },
        { key: 'done_by', header: 'done_by', displayHeader: 'Done by', sample: 'Team A' },
        { key: 'status', header: 'status', displayHeader: 'Status', listBucket: 'work_status', sample: 'completed' },
        { key: 'remarks', header: 'remarks', displayHeader: 'Remarks', sample: 'नमुना' },
      ],
    },
    {
      sheetName: '06_Faults',
      moduleId: 'faults',
      title: 'Faults',
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', displayHeader: 'Substation code or name', required: true, sample: 'BAM-01' },
        { key: 'feeder_or_asset_name', header: 'feeder_or_asset_name', displayHeader: 'Feeder or asset name', required: true, sample: 'Town Feeder', plannerField: 'feederName' },
        { key: 'fault_date', header: 'fault_date', displayHeader: 'Fault date', required: true, type: 'date', sample: '2026-05-19', plannerField: 'faultDate' },
        { key: 'fault_time', header: 'fault_time', displayHeader: 'Fault time', type: 'time', sample: '14:30', plannerField: 'faultTime' },
        { key: 'fault_type', header: 'fault_type', displayHeader: 'Fault type', required: true, sample: 'earth fault', plannerField: 'faultType' },
        { key: 'cause', header: 'cause', displayHeader: 'Cause', sample: 'cable damage' },
        { key: 'action_taken', header: 'action_taken', displayHeader: 'Action taken', sample: 'section isolated' },
        { key: 'status', header: 'status', displayHeader: 'Status', listBucket: 'work_status', sample: 'completed' },
        { key: 'remarks', header: 'remarks', displayHeader: 'Remarks', sample: 'नमुना' },
      ],
    },
    {
      sheetName: '07_Battery',
      moduleId: 'battery',
      title: 'Battery log',
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', displayHeader: 'Substation code or name', required: true, sample: 'BAM-01' },
        { key: 'entry_date', header: 'entry_date', displayHeader: 'Entry date', required: true, type: 'date', sample: '2026-05-21', plannerField: 'entryDate' },
        { key: 'battery_set_section', header: 'battery_set/section', displayHeader: 'Battery set / section', sample: 'Set-1', plannerField: 'batterySet' },
        { key: 'voltage', header: 'voltage', displayHeader: 'Voltage', type: 'number', sample: '52.4' },
        { key: 'specific_gravity', header: 'specific_gravity', displayHeader: 'Specific gravity', type: 'number', sample: '1.250' },
        { key: 'charger_status', header: 'charger_status', displayHeader: 'Charger status', listBucket: 'charger_status', sample: 'normal' },
        { key: 'remarks', header: 'remarks', displayHeader: 'Remarks', sample: 'नमुना' },
      ],
    },
    {
      sheetName: '08_Charge_Handover',
      moduleId: 'charge_handover',
      title: 'Charge handover',
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', displayHeader: 'Substation code or name', required: true, sample: 'BAM-01' },
        { key: 'handover_date', header: 'handover_date', displayHeader: 'Handover date', required: true, type: 'date', sample: '2026-05-21', plannerField: 'entryDate' },
        { key: 'shift_time', header: 'shift/time', displayHeader: 'Shift / time', type: 'time', sample: '08:00', plannerField: 'shift' },
        { key: 'handed_by', header: 'handed_by', displayHeader: 'Handed by', sample: 'Operator A', plannerField: 'handoverBy' },
        { key: 'taken_by', header: 'taken_by', displayHeader: 'Taken by', sample: 'Operator B' },
        { key: 'details', header: 'details', displayHeader: 'Details', sample: 'Shift charge accepted' },
        { key: 'remarks', header: 'remarks', displayHeader: 'Remarks', sample: 'नमुना' },
      ],
    },
    {
      sheetName: '09_Feeder_History',
      moduleId: 'feeder_history_account',
      title: 'Feeder history account',
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', displayHeader: 'Substation code or name', required: true, sample: 'BAM-01' },
        { key: 'feeder_code_or_name', header: 'feeder_code_or_name', displayHeader: 'Feeder code or name', required: true, sample: 'Town Feeder', plannerField: 'feederName' },
        { key: 'entry_date', header: 'entry_date', displayHeader: 'Entry date', required: true, type: 'date', sample: '2026-05-18', plannerField: 'entryDate' },
        { key: 'event_type', header: 'event_type', displayHeader: 'Event type', required: true, listBucket: 'event_type', sample: 'replaced', plannerField: 'eventType' },
        { key: 'details', header: 'details', displayHeader: 'Details', sample: 'Meter replaced' },
        { key: 'remarks', header: 'remarks', displayHeader: 'Remarks', sample: 'नमुना' },
      ],
    },
    {
      sheetName: '10_Asset_History',
      moduleId: 'asset_history_account',
      title: 'Asset history account',
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', displayHeader: 'Substation code or name', required: true, sample: 'BAM-01' },
        { key: 'asset_name', header: 'asset_name', displayHeader: 'Asset name', required: true, sample: 'Power Transformer T1', plannerField: 'assetName' },
        { key: 'asset_type', header: 'asset_type', displayHeader: 'Asset type', sample: 'transformer' },
        { key: 'entry_date', header: 'entry_date', displayHeader: 'Entry date', required: true, type: 'date', sample: '2026-05-17', plannerField: 'entryDate' },
        { key: 'event_type', header: 'event_type', displayHeader: 'Event type', required: true, listBucket: 'event_type', sample: 'inspected', plannerField: 'eventType' },
        { key: 'details', header: 'details', displayHeader: 'Details', sample: 'Annual inspection done' },
        { key: 'remarks', header: 'remarks', displayHeader: 'Remarks', sample: 'नमुना' },
      ],
    },
    {
      sheetName: '11_Settings_Mappings',
      moduleId: 'settings_mappings',
      title: 'Settings and mappings',
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', displayHeader: 'Substation code or name (blank = global)', sample: '' },
        { key: 'setting_group', header: 'setting_group', displayHeader: 'Setting group', required: true, sample: 'ui', plannerField: 'settingGroup' },
        { key: 'setting_key', header: 'setting_key', displayHeader: 'Setting key', required: true, sample: 'theme', plannerField: 'settingKey' },
        { key: 'setting_value', header: 'setting_value', displayHeader: 'Setting value', required: true, sample: 'light' },
        { key: 'remarks', header: 'remarks', displayHeader: 'Remarks', sample: 'नमुना' },
      ],
    },
    {
      sheetName: '12_Notices',
      moduleId: 'notices',
      title: 'Notices',
      moduleNote: 'Use GLOBAL in substation column for all-substation notices.',
      columns: [
        { key: 'substation_code_or_name_or_global', header: 'substation_code_or_name_or_global', displayHeader: 'Substation or GLOBAL', sample: 'GLOBAL' },
        { key: 'notice_date', header: 'notice_date', displayHeader: 'Notice date', required: true, type: 'date', sample: '2026-05-21', plannerField: 'noticeDate' },
        { key: 'title', header: 'title', displayHeader: 'Title', required: true, sample: 'Scheduled maintenance', plannerField: 'title' },
        { key: 'message', header: 'message', displayHeader: 'Message', required: true, sample: 'Outage planned 10:00–12:00' },
        { key: 'priority', header: 'priority', displayHeader: 'Priority', listBucket: 'priority', sample: 'high' },
        { key: 'active_from', header: 'active_from', displayHeader: 'Active from', type: 'date', sample: '2026-05-21' },
        { key: 'active_to', header: 'active_to', displayHeader: 'Active to', type: 'date', sample: '2026-05-22' },
        { key: 'remarks', header: 'remarks', displayHeader: 'Remarks', sample: 'नमुना' },
      ],
    },
  ]
}

/**
 * Build the QT33 import template workbook (SheetJS workbook object).
 */
export function buildQt33ImportTemplateWorkbook() {
  const workbook = XLSX.utils.book_new()
  buildInstructionsSheet(workbook)

  for (const definition of getDataSheetDefinitions()) {
    appendSheetFromDefinition(workbook, definition.sheetName, definition)
  }

  buildListsSheet(workbook)

  workbook.Props = {
    Title: 'QT33 Import Template',
    Subject: 'QT33 operational data import',
    Author: 'QT33',
    Keywords: `qt33,import,template,v${QT33_IMPORT_TEMPLATE_VERSION}`,
    CreatedDate: new Date(),
  }

  return workbook
}

export function buildQt33ImportTemplateBlob() {
  const workbook = buildQt33ImportTemplateWorkbook()
  const workbookArray = writeImportTemplateWorkbookToArray(workbook)
  return new Blob([workbookArray], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

/**
 * @param {Date} [date] When provided, appends YYYY-MM-DD before the extension.
 */
export function getQt33ImportTemplateFilename(date) {
  if (!date) {
    return `qt33-import-template-v${QT33_IMPORT_TEMPLATE_VERSION}.xlsx`
  }
  const iso =
    date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : ''
  return iso
    ? `qt33-import-template-v${QT33_IMPORT_TEMPLATE_VERSION}-${iso}.xlsx`
    : `qt33-import-template-v${QT33_IMPORT_TEMPLATE_VERSION}.xlsx`
}

export function listTemplateDataSheetNames() {
  return EXCEL_TEMPLATE_SHEET_ORDER.filter((name) => name !== '00_Instructions')
}
