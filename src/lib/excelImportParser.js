/**
 * Parse QT33 Excel import workbooks (Phase 3 template) into modular import rows.
 */

import * as XLSX from 'xlsx'
import {
  EXCEL_HELPER_SHEET_NAME,
  EXCEL_SHEET_TO_MODULE_ID,
  EXCEL_SYSTEM_KEY_ROW_LABEL,
  getDataSheetDefinitions,
} from './excelTemplate.js'
import { normalizeDateKey, normalizeText, normalizeTimeKey } from './importStableKeys.js'

const EXAMPLE_MARKERS = [
  'example',
  'delete or replace',
  'sample row',
  'sample —',
  'sample -',
  'replace/delete',
  'नमुना',
]

const IGNORED_SHEETS = new Set(['00_Instructions', EXCEL_HELPER_SHEET_NAME])

function toText(value) {
  return String(value ?? '').trim()
}

function isExampleRow(cells = []) {
  const first = toText(cells[0]).toLowerCase()
  if (first.startsWith('sample')) {
    return true
  }
  const blob = cells.map((cell) => toText(cell).toLowerCase()).join(' ')
  return EXAMPLE_MARKERS.some((marker) => blob.includes(marker))
}

function isRowEmpty(cells = []) {
  return cells.every((cell) => !toText(cell))
}

function normalizeSheetCellValue(value, column) {
  if (value === null || value === undefined) {
    return ''
  }
  if (column?.type === 'date' && value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10)
  }
  if (typeof value === 'number' && column?.type === 'time') {
    const hours = Math.floor(value * 24)
    const minutes = Math.round((value * 24 - hours) * 60)
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
  }
  return toText(value)
}

function buildHeaderMaps(columns = [], keyRow = [], headerRow = []) {
  const keyByIndex = new Map()
  const fieldByKey = new Map(columns.map((column) => [column.key, column.plannerField || column.key]))

  keyRow.forEach((key, index) => {
    const normalizedKey = normalizeText(key).replace(/\s+/g, '_').replace(/[*]/g, '')
    if (normalizedKey) {
      keyByIndex.set(index, normalizedKey)
    }
  })

  if (!keyByIndex.size) {
    headerRow.forEach((header, index) => {
      const normalizedHeader = normalizeText(header)
        .replace(/\s+/g, '_')
        .replace(/[*]/g, '')
        .replace(/\//g, '_')
      if (normalizedHeader) {
        const matched = columns.find(
          (column) =>
            normalizeText(column.header).replace(/\s+/g, '_').replace(/[*]/g, '').replace(/\//g, '_') ===
            normalizedHeader,
        )
        if (matched) {
          keyByIndex.set(index, matched.key)
        }
      }
    })
  }

  return { keyByIndex, fieldByKey }
}

function mapRowToRecord({ cells, keyByIndex, fieldByKey, columns, sheetRowNumber }) {
  const raw = {}
  for (const [index, key] of keyByIndex.entries()) {
    const column = columns.find((item) => item.key === key)
    raw[key] = normalizeSheetCellValue(cells[index], column)
  }

  const record = { _sheetRow: sheetRowNumber, _raw: raw }

  const substationRef =
    raw.substation_code_or_name ||
    raw.substation_code_or_name_or_global ||
    raw.substation_code ||
    ''
  if (substationRef) {
    if (normalizeText(substationRef) === 'global') {
      record.substationName = ''
      record.substationCode = ''
    } else {
      record.substationCode = raw.substation_code || substationRef
      record.substationName = substationRef
    }
  }

  if (raw.substation_name) {
    record.substationName = raw.substation_name
  }
  if (raw.substation_code) {
    record.substationCode = raw.substation_code
  }

  if (raw.feeder_code_or_name || raw.feeder_or_asset_name) {
    record.feederName = raw.feeder_code_or_name || raw.feeder_or_asset_name
  }
  if (raw.feeder_name) {
    record.feederName = raw.feeder_name
  }
  if (raw.feeder_code) {
    record.feederCode = raw.feeder_code
  }

  if (raw.log_date) {
    record.operationalDate = normalizeDateKey(raw.log_date)
    record.logDate = record.operationalDate
  }
  if (raw.interruption_date) {
    record.operationalDate = normalizeDateKey(raw.interruption_date)
    record.logDate = record.operationalDate
  }
  if (raw.maintenance_date) {
    record.entryDate = normalizeDateKey(raw.maintenance_date)
    record.operationalDate = record.entryDate
  }
  if (raw.fault_date) {
    record.faultDate = normalizeDateKey(raw.fault_date)
    record.operationalDate = record.faultDate
  }
  if (raw.entry_date || raw.handover_date) {
    record.entryDate = normalizeDateKey(raw.entry_date || raw.handover_date)
    record.operationalDate = record.entryDate
  }
  if (raw.notice_date) {
    record.noticeDate = normalizeDateKey(raw.notice_date)
  }

  if (raw.hour_slot) {
    record.hourSlot = normalizeTimeKey(raw.hour_slot)
  }
  if (raw.from_time) {
    record.fromTime = normalizeTimeKey(raw.from_time)
  }
  if (raw.to_time) {
    record.toTime = normalizeTimeKey(raw.to_time)
  }
  if (raw.fault_time) {
    record.faultTime = normalizeTimeKey(raw.fault_time)
  }
  if (raw.shift_time) {
    record.shift = normalizeTimeKey(raw.shift_time)
  }

  if (raw.reason_type) {
    record.eventType = raw.reason_type
  }
  if (raw.work_type) {
    record.workType = raw.work_type
  }
  if (raw.fault_type) {
    record.faultType = raw.fault_type
  }
  if (raw.event_type) {
    record.eventType = raw.event_type
  }
  if (raw.battery_set_section) {
    record.batterySet = raw.battery_set_section
  }
  if (raw.handed_by) {
    record.handoverBy = raw.handed_by
    record.person = raw.handed_by
  }
  if (raw.asset_name) {
    record.assetName = raw.asset_name
    record.assetKey = normalizeText(raw.asset_name)
  }
  if (raw.setting_group) {
    record.settingGroup = raw.setting_group
  }
  if (raw.setting_key) {
    record.settingKey = raw.setting_key
  }
  if (raw.setting_value !== undefined) {
    record.value = raw.setting_value
  }
  if (raw.title) {
    record.title = raw.title
    record.titleKey = normalizeText(raw.title)
  }
  if (raw.message) {
    record.message = raw.message
  }
  if (raw.record_id_optional) {
    record.id = raw.record_id_optional
  }

  if (raw.kwh_reading) {
    record.kwh = raw.kwh_reading
  }
  if (raw.voltage_level && !record.voltageLevel) {
    record.voltageLevel = raw.voltage_level
  }
  if (raw.feeder_type_category) {
    record.feederType = raw.feeder_type_category
  }
  if (raw.address_location) {
    record.address = raw.address_location
  }

  for (const [key, plannerField] of fieldByKey.entries()) {
    if (raw[key] !== undefined && raw[key] !== '' && record[plannerField] === undefined) {
      record[plannerField] = raw[key]
    }
  }

  return record
}

function findDataStartIndex(rows, columns) {
  const keySet = new Set(columns.map((column) => column.key))
  const systemLabel = EXCEL_SYSTEM_KEY_ROW_LABEL.toLowerCase()

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] || []
    const firstCell = toText(row[0]).toLowerCase()
    if (firstCell.includes(systemLabel) || firstCell.includes('system field row')) {
      return {
        keyRowIndex: index + 1,
        headerRowIndex: index + 2,
        dataStartIndex: index + 3,
      }
    }
  }

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] || []
    const matches = row.filter((cell) => keySet.has(normalizeText(cell).replace(/\s+/g, '_').replace(/[*]/g, '')))
    if (matches.length >= Math.min(3, columns.length)) {
      return {
        keyRowIndex: index,
        headerRowIndex: index + 1,
        dataStartIndex: index + 2,
      }
    }
  }

  return { keyRowIndex: 3, headerRowIndex: 4, dataStartIndex: 5 }
}

function parseWorksheet(sheet, definition) {
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true })
  const { keyRowIndex, headerRowIndex, dataStartIndex } = findDataStartIndex(rows, definition.columns)
  const keyRow = rows[keyRowIndex] || []
  const headerRow = rows[headerRowIndex] || []
  const { keyByIndex, fieldByKey } = buildHeaderMaps(definition.columns, keyRow, headerRow)

  const parsedRows = []
  const parseErrors = []

  for (let index = dataStartIndex; index < rows.length; index += 1) {
    const cells = rows[index] || []
    if (isRowEmpty(cells) || isExampleRow(cells)) {
      continue
    }

    const sheetRowNumber = index + 1
    const record = mapRowToRecord({
      cells,
      keyByIndex,
      fieldByKey,
      columns: definition.columns,
      sheetRowNumber,
    })

    if (definition.moduleId === 'substations' && !toText(record.substationName)) {
      parseErrors.push({
        sheet: definition.sheetName,
        row: sheetRowNumber,
        message: 'substation_name is required.',
      })
      continue
    }

    parsedRows.push(record)
  }

  return { rows: parsedRows, parseErrors }
}

/**
 * @param {ArrayBuffer|Uint8Array|import('xlsx').WorkBook} input
 */
export function parseExcelImportWorkbook(input) {
  const workbook =
    input && typeof input === 'object' && input.SheetNames
      ? input
      : XLSX.read(input, { type: 'array', cellDates: true })

  const definitions = getDataSheetDefinitions()
  const definitionBySheet = new Map(definitions.map((item) => [item.sheetName, item]))
  const modules = {}
  const warnings = []
  const parseErrors = []

  for (const sheetName of workbook.SheetNames) {
    if (IGNORED_SHEETS.has(sheetName)) {
      continue
    }

    const moduleId = EXCEL_SHEET_TO_MODULE_ID[sheetName]
    if (!moduleId) {
      warnings.push(`Unknown sheet "${sheetName}" ignored.`)
      continue
    }

    const definition = definitionBySheet.get(sheetName)
    if (!definition) {
      warnings.push(`Sheet "${sheetName}" has no column definition.`)
      continue
    }

    const sheet = workbook.Sheets[sheetName]
    if (!sheet) {
      continue
    }

    const parsed = parseWorksheet(sheet, definition)
    modules[moduleId] = [...(modules[moduleId] || []), ...parsed.rows]
    parseErrors.push(...parsed.parseErrors)
  }

  return {
    ok: parseErrors.length === 0,
    sourceType: 'excel',
    modules,
    warnings,
    parseErrors,
  }
}

export function parseExcelImportFile(arrayBuffer) {
  return parseExcelImportWorkbook(arrayBuffer)
}
