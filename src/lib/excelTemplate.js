/**
 * QT33 Excel import workbook template (Phase 3 — generate only, no parse/apply).
 * Column keys align with importPlanner / importStableKeys for a future Excel parser.
 *
 * Styling: SheetJS community (xlsx) supports column widths, freeze panes, and autofilter.
 * Rich cell colors/fonts require SheetJS Pro; required fields are marked with * in headers.
 */

import * as XLSX from 'xlsx'
import { IMPORT_MODULE_IDS } from './importStableKeys.js'

/** Matches dailyLog.js DAILY_LOG_HOURS (00:00 … 24:00) without importing the full module. */
const DAILY_LOG_HOUR_LABELS = Array.from({ length: 25 }, (_, index) =>
  `${String(index).padStart(2, '0')}:00`,
)

export const QT33_IMPORT_TEMPLATE_VERSION = '1'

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

const DATE_FORMAT = 'yyyy-mm-dd'
const TIME_FORMAT = 'hh:mm'
const NUM_FORMAT = '0.00'

const DAILY_LOG_HOUR_EXAMPLES = `${DAILY_LOG_HOUR_LABELS[0]}, ${DAILY_LOG_HOUR_LABELS[6]}, ${DAILY_LOG_HOUR_LABELS[12]}, ${DAILY_LOG_HOUR_LABELS[24]} (25 slots 00:00–24:00)`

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

function applyColumnWidths(worksheet, widths = []) {
  worksheet['!cols'] = widths.map((width) => ({
    wch: Math.max(8, Math.min(48, width)),
  }))
}

function applyFreezeAndFilter(worksheet, { headerRowIndex, colCount, dataRowCount = 500 }) {
  const lastCol = colIndexToLetter(Math.max(0, colCount - 1))
  const headerRow = headerRowIndex + 1
  const filterEndRow = headerRow + dataRowCount

  worksheet['!views'] = [
    {
      state: 'frozen',
      xSplit: 0,
      ySplit: headerRow,
      topLeftCell: `A${headerRow + 1}`,
      activeCell: `A${headerRow + 1}`,
    },
  ]
  worksheet['!autofilter'] = {
    ref: `A${headerRow}:${lastCol}${filterEndRow}`,
  }
}

function applyCellFormats(worksheet, formats = []) {
  for (const { rowIndex, colIndex, type, format } of formats) {
    const ref = encodeCellRef(rowIndex, colIndex)
    const cell = worksheet[ref]
    if (!cell) {
      continue
    }
    if (type === 'date') {
      cell.t = 'd'
      cell.z = format || DATE_FORMAT
    } else if (type === 'time') {
      cell.t = 's'
      cell.z = format || TIME_FORMAT
    } else if (type === 'number') {
      cell.t = 'n'
      cell.z = format || NUM_FORMAT
    }
  }
}

/**
 * @param {Array<{ key: string, header: string, required?: boolean, type?: string, sample?: string, hidden?: boolean, plannerField?: string }>} columns
 */
function buildDataSheetAoA({ title, moduleId, notes = [], columns = [] }) {
  const plannerNote = `Planner module: ${moduleId} | Maps to importStableKeys / importPlanner (future Excel import).`
  const headerRow = columns.map((column) => `${column.header}${column.required ? ' *' : ''}`)
  const keyRow = columns.map((column) => column.key)
  const sampleRow = columns.map((column) =>
    column.sample === undefined ? '' : String(column.sample),
  )

  const noteCount = notes.length
  const keyRowIndex = 3 + noteCount
  const headerRowIndex = keyRowIndex + 1
  const sampleRowIndex = headerRowIndex + 1

  return {
    rows: [
      [title],
      ...notes.map((line) => [line]),
      [plannerNote],
      keyRow,
      headerRow,
      sampleRow,
    ],
    keyRowIndex,
    headerRowIndex,
    sampleRowIndex,
    columns,
    keyRow,
  }
}

function appendSheetFromDefinition(workbook, sheetName, definition) {
  const { rows, headerRowIndex, sampleRowIndex, columns } = buildDataSheetAoA(definition)
  const worksheet = XLSX.utils.aoa_to_sheet(rows)

  const widths = columns.map((column) =>
    Math.max(String(column.header).length + (column.required ? 2 : 0), 12),
  )
  applyColumnWidths(worksheet, widths)

  columns.forEach((column, colIndex) => {
    if (column.hidden) {
      worksheet['!cols'][colIndex] = { ...(worksheet['!cols'][colIndex] || {}), hidden: true }
    }
  })

  applyFreezeAndFilter(worksheet, {
    headerRowIndex,
    colCount: columns.length,
  })

  const formatCells = []
  for (const rowIndex of [sampleRowIndex]) {
    columns.forEach((column, colIndex) => {
      if (column.type && column.type !== 'text') {
        formatCells.push({ rowIndex, colIndex, type: column.type })
      }
    })
  }
  applyCellFormats(worksheet, formatCells)

  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName)
}

function buildInstructionsSheet(workbook) {
  const rows = [
    ['QT33 Excel Import Template'],
    [`Version: ${QT33_IMPORT_TEMPLATE_VERSION}`],
    [''],
    ['How to use'],
    ['1. Fill data sheets starting below the SAMPLE row (do not change header row).'],
    ['2. Required columns are marked with * in the header row.'],
    ['3. Use substation_code_or_name that matches 01_Substations (code or name).'],
    ['4. Use feeder_code_or_name that matches 02_Feeders for that substation.'],
    ['5. Dates: YYYY-MM-DD (example 2026-05-21). Times: HH:MM (example 08:30).'],
    ['6. One logical record per row; duplicates are detected via stable keys at import preview.'],
    [''],
    ['Daily log note'],
    [`App stores day-level DLR records with an hourly grid. Each Excel row is one hour slot for a feeder on a date. Hour examples: ${DAILY_LOG_HOUR_EXAMPLES}.`],
    [''],
    ['Scope rules (import preview — apply coming later)'],
    ['Main admin: can plan import for all substations.'],
    ['Substation admin: import limited to assigned substation scope.'],
    ['Normal user: cannot create unknown substations via import.'],
    ['Offline app: may create substations locally (no login/sync).'],
    [''],
    ['Warnings'],
    ['Do NOT rename sheet tabs unless QT33 documentation instructs you.'],
    ['Do NOT delete or reorder header rows.'],
    ['Import preview will show create / update / duplicate / error before any apply.'],
    ['Employees sheet is intentionally omitted from this template.'],
    [''],
    ['Sheets → planner modules'],
    ...Object.entries(EXCEL_SHEET_TO_MODULE_ID).map(([sheet, moduleId]) => [`${sheet}`, moduleId]),
    [''],
    ['Supported modules', IMPORT_MODULE_IDS.join(', ')],
  ]

  const worksheet = XLSX.utils.aoa_to_sheet(rows)
  applyColumnWidths(worksheet, [36, 52])
  XLSX.utils.book_append_sheet(workbook, worksheet, '00_Instructions')
}

export function getDataSheetDefinitions() {
  return [
    {
      sheetName: '01_Substations',
      moduleId: 'substations',
      title: 'Substations — master list',
      notes: [
        'Create substations first. substation_name * is required for new rows.',
        'substation_code helps matching on other sheets (stable key: code or name).',
      ],
      columns: [
        { key: 'substation_code', header: 'substation_code', plannerField: 'substationCode', sample: 'BAM-01' },
        { key: 'substation_name', header: 'substation_name', required: true, plannerField: 'substationName', sample: 'Bamni SS' },
        { key: 'voltage_level', header: 'voltage_level', plannerField: 'voltageLevel', sample: '33' },
        { key: 'address_location', header: 'address/location', sample: 'Taluka Road' },
        { key: 'status', header: 'status', sample: 'active' },
        { key: 'notes', header: 'notes', sample: 'EXAMPLE — delete or replace' },
      ],
    },
    {
      sheetName: '02_Feeders',
      moduleId: 'feeders',
      title: 'Feeders — per substation',
      notes: [
        'substation_code_or_name * must match 01_Substations.',
        'feeder_name * plus voltage/category reduce duplicate feeder ambiguity.',
      ],
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', required: true, plannerField: 'substationName', sample: 'BAM-01' },
        { key: 'feeder_code', header: 'feeder_code', sample: 'FDR-11-01' },
        { key: 'feeder_name', header: 'feeder_name', required: true, plannerField: 'feederName', sample: 'Town Feeder' },
        { key: 'voltage_level', header: 'voltage_level', plannerField: 'voltageLevel', sample: '11' },
        { key: 'feeder_type_category', header: 'feeder_type/category', plannerField: 'feederType', sample: 'distribution' },
        { key: 'status', header: 'status', sample: 'active' },
        { key: 'notes', header: 'notes', sample: 'EXAMPLE row' },
      ],
    },
    {
      sheetName: '03_Daily_Log',
      moduleId: 'daily_log',
      title: 'Daily log — hourly feeder readings',
      notes: [
        'One row = one hour slot for one feeder on log_date *.',
        `hour_slot * examples: ${DAILY_LOG_HOUR_EXAMPLES}.`,
        'Stable key (day): substation + log_date; include hour/feeder to avoid duplicate rows.',
      ],
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', required: true, plannerField: 'substationName', sample: 'BAM-01' },
        { key: 'log_date', header: 'log_date', required: true, type: 'date', plannerField: 'operationalDate', sample: '2026-05-21' },
        { key: 'feeder_code_or_name', header: 'feeder_code_or_name', required: true, plannerField: 'feederName', sample: 'Town Feeder' },
        { key: 'hour_slot', header: 'hour_slot/time', required: true, type: 'time', plannerField: 'hourSlot', sample: '08:00' },
        { key: 'kwh_reading', header: 'kwh_reading', type: 'number', sample: '12540.5' },
        { key: 'amp_r', header: 'amp_r', type: 'number', sample: '120' },
        { key: 'amp_y', header: 'amp_y', type: 'number', sample: '118' },
        { key: 'amp_b', header: 'amp_b', type: 'number', sample: '119' },
        { key: 'voltage', header: 'voltage', type: 'number', plannerField: 'kv', sample: '11.2' },
        { key: 'power_factor', header: 'power_factor', type: 'number', sample: '0.92' },
        { key: 'remarks', header: 'remarks', sample: 'EXAMPLE — normal load' },
        { key: 'record_id_optional', header: 'record_id (optional)', hidden: true, plannerField: 'id', sample: '' },
      ],
    },
    {
      sheetName: '04_Interruptions',
      moduleId: 'interruptions',
      title: 'Interruptions',
      notes: [
        'Stable key uses substation, feeder, date, from_time, to_time, and reason/type.',
        'duration_minutes optional if from/to times are filled.',
      ],
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', required: true, sample: 'BAM-01' },
        { key: 'feeder_code_or_name', header: 'feeder_code_or_name', required: true, plannerField: 'feederName', sample: 'Town Feeder' },
        { key: 'interruption_date', header: 'interruption_date', required: true, type: 'date', plannerField: 'operationalDate', sample: '2026-05-21' },
        { key: 'from_time', header: 'from_time', required: true, type: 'time', plannerField: 'fromTime', sample: '10:15' },
        { key: 'to_time', header: 'to_time', required: true, type: 'time', plannerField: 'toTime', sample: '11:00' },
        { key: 'duration_minutes', header: 'duration_minutes', type: 'number', sample: '45' },
        { key: 'reason_type', header: 'reason/type', plannerField: 'eventType', sample: 'LS' },
        { key: 'load_shedding_flag', header: 'load_shedding_flag', sample: 'Y' },
        { key: 'remarks', header: 'remarks', sample: 'EXAMPLE' },
      ],
    },
    {
      sheetName: '05_Maintenance',
      moduleId: 'maintenance',
      title: 'Maintenance',
      notes: ['work_type * is used in stable key with substation, asset/feeder, and date.'],
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', required: true, sample: 'BAM-01' },
        { key: 'feeder_or_asset_name', header: 'feeder_or_asset_name', required: true, plannerField: 'feederName', sample: 'Town Feeder' },
        { key: 'maintenance_date', header: 'maintenance_date', required: true, type: 'date', plannerField: 'entryDate', sample: '2026-05-20' },
        { key: 'work_type', header: 'work_type', required: true, plannerField: 'workType', sample: 'preventive' },
        { key: 'description', header: 'description', sample: 'Oil top-up' },
        { key: 'done_by', header: 'done_by', sample: 'Team A' },
        { key: 'status', header: 'status', sample: 'completed' },
        { key: 'remarks', header: 'remarks', sample: 'EXAMPLE' },
      ],
    },
    {
      sheetName: '06_Faults',
      moduleId: 'faults',
      title: 'Faults',
      notes: ['fault_type * and fault_date * required; fault_time recommended for uniqueness.'],
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', required: true, sample: 'BAM-01' },
        { key: 'feeder_or_asset_name', header: 'feeder_or_asset_name', required: true, plannerField: 'feederName', sample: 'Town Feeder' },
        { key: 'fault_date', header: 'fault_date', required: true, type: 'date', plannerField: 'faultDate', sample: '2026-05-19' },
        { key: 'fault_time', header: 'fault_time', type: 'time', plannerField: 'faultTime', sample: '14:30' },
        { key: 'fault_type', header: 'fault_type', required: true, plannerField: 'faultType', sample: 'earth fault' },
        { key: 'cause', header: 'cause', sample: 'cable damage' },
        { key: 'action_taken', header: 'action_taken', sample: 'section isolated' },
        { key: 'status', header: 'status', sample: 'restored' },
        { key: 'remarks', header: 'remarks', sample: 'EXAMPLE' },
      ],
    },
    {
      sheetName: '07_Battery',
      moduleId: 'battery',
      title: 'Battery log',
      notes: ['entry_date * per substation; battery_set helps separate multiple sets.'],
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', required: true, sample: 'BAM-01' },
        { key: 'entry_date', header: 'entry_date', required: true, type: 'date', plannerField: 'entryDate', sample: '2026-05-21' },
        { key: 'battery_set_section', header: 'battery_set/section', plannerField: 'batterySet', sample: 'Set-1' },
        { key: 'voltage', header: 'voltage', type: 'number', sample: '52.4' },
        { key: 'specific_gravity', header: 'specific_gravity', type: 'number', sample: '1.250' },
        { key: 'charger_status', header: 'charger_status', sample: 'float' },
        { key: 'remarks', header: 'remarks', sample: 'EXAMPLE' },
      ],
    },
    {
      sheetName: '08_Charge_Handover',
      moduleId: 'charge_handover',
      title: 'Charge handover',
      notes: ['shift/time and handed_by help stable key with date and substation.'],
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', required: true, sample: 'BAM-01' },
        { key: 'handover_date', header: 'handover_date', required: true, type: 'date', plannerField: 'entryDate', sample: '2026-05-21' },
        { key: 'shift_time', header: 'shift/time', type: 'time', plannerField: 'shift', sample: '08:00' },
        { key: 'handed_by', header: 'handed_by', plannerField: 'handoverBy', sample: 'Operator A' },
        { key: 'taken_by', header: 'taken_by', sample: 'Operator B' },
        { key: 'details', header: 'details', sample: 'Shift charge accepted' },
        { key: 'remarks', header: 'remarks', sample: 'EXAMPLE' },
      ],
    },
    {
      sheetName: '09_Feeder_History',
      moduleId: 'feeder_history_account',
      title: 'Feeder history account',
      notes: ['event_type * with feeder and entry_date *; maps to feeder_history_account module.'],
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', required: true, sample: 'BAM-01' },
        { key: 'feeder_code_or_name', header: 'feeder_code_or_name', required: true, plannerField: 'feederName', sample: 'Town Feeder' },
        { key: 'entry_date', header: 'entry_date', required: true, type: 'date', plannerField: 'entryDate', sample: '2026-05-18' },
        { key: 'event_type', header: 'event_type', required: true, plannerField: 'eventType', sample: 'meter_change' },
        { key: 'details', header: 'details', sample: 'Meter replaced' },
        { key: 'remarks', header: 'remarks', sample: 'EXAMPLE' },
      ],
    },
    {
      sheetName: '10_Asset_History',
      moduleId: 'asset_history_account',
      title: 'Asset history account',
      notes: ['asset_name * identifies asset; asset_type optional category.'],
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', required: true, sample: 'BAM-01' },
        { key: 'asset_name', header: 'asset_name', required: true, plannerField: 'assetName', sample: 'Power Transformer T1' },
        { key: 'asset_type', header: 'asset_type', sample: 'transformer' },
        { key: 'entry_date', header: 'entry_date', required: true, type: 'date', plannerField: 'entryDate', sample: '2026-05-17' },
        { key: 'event_type', header: 'event_type', required: true, plannerField: 'eventType', sample: 'inspection' },
        { key: 'details', header: 'details', sample: 'Annual inspection done' },
        { key: 'remarks', header: 'remarks', sample: 'EXAMPLE' },
      ],
    },
    {
      sheetName: '11_Settings_Mappings',
      moduleId: 'settings_mappings',
      title: 'Settings and mappings',
      notes: [
        'setting_group * + setting_key * form stable key (substation optional for global settings).',
        'Leave substation_code_or_name blank for global app settings rows.',
      ],
      columns: [
        { key: 'substation_code_or_name', header: 'substation_code_or_name', sample: '' },
        { key: 'setting_group', header: 'setting_group', required: true, plannerField: 'settingGroup', sample: 'ui' },
        { key: 'setting_key', header: 'setting_key', required: true, plannerField: 'settingKey', sample: 'theme' },
        { key: 'setting_value', header: 'setting_value', required: true, sample: 'light' },
        { key: 'remarks', header: 'remarks', sample: 'EXAMPLE' },
      ],
    },
    {
      sheetName: '12_Notices',
      moduleId: 'notices',
      title: 'Notices',
      notes: [
        'Use substation_code_or_name_or_global for station-specific or GLOBAL notices.',
        'title * + notice_date * used in stable key.',
      ],
      columns: [
        { key: 'substation_code_or_name_or_global', header: 'substation_code_or_name_or_global', sample: 'GLOBAL' },
        { key: 'notice_date', header: 'notice_date', required: true, type: 'date', plannerField: 'noticeDate', sample: '2026-05-21' },
        { key: 'title', header: 'title', required: true, plannerField: 'title', sample: 'Scheduled maintenance' },
        { key: 'message', header: 'message', required: true, sample: 'Outage planned 10:00–12:00' },
        { key: 'priority', header: 'priority', sample: 'high' },
        { key: 'active_from', header: 'active_from', type: 'date', sample: '2026-05-21' },
        { key: 'active_to', header: 'active_to', type: 'date', sample: '2026-05-22' },
        { key: 'remarks', header: 'remarks', sample: 'EXAMPLE' },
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
  const workbookArray = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })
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
