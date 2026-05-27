/**
 * Attendance Data Provider — dual-backend abstraction layer.
 *
 * Two implementations:
 *   1. localAttendanceProvider  — reads/writes localStorage (qt33_attendance_*)
 *   2. supabaseAttendanceProvider — reads/writes Supabase attendance_* tables
 *
 * In local mode the provider operates on the monolithic state blob that
 * AttendanceApp.jsx uses (qt33_attendance_state / qt33_attendance_state_<subId>).
 * In Supabase mode it uses per-table CRUD with substation_id scoping.
 *
 * The active provider is chosen by VITE_ATTENDANCE_USE_SUPABASE at init time.
 */

import { supabase, USE_SUPABASE } from './supabase'

// ---------------------------------------------------------------------------
//  localStorage helpers — monolithic state blob
// ---------------------------------------------------------------------------

const LS_STATE_KEY = 'qt33_attendance_state'

function scopedKey(substationId) {
  if (!substationId) return `${LS_STATE_KEY}_unscoped`
  return `${LS_STATE_KEY}_${substationId}`
}

function readState(substationId) {
  try {
    const raw = localStorage.getItem(scopedKey(substationId))
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeState(substationId, state) {
  try {
    localStorage.setItem(scopedKey(substationId), JSON.stringify(state))
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
//  1) localAttendanceProvider — monolithic localStorage backend
// ---------------------------------------------------------------------------

export const localAttendanceProvider = {
  name: 'local',

  async getFullState(userCtx) {
    return readState(userCtx.substationId)
  },

  async saveFullState(userCtx, state) {
    return writeState(userCtx.substationId, state)
  },

  async getEmployees(userCtx) {
    const s = readState(userCtx.substationId)
    return s?.employees || []
  },

  async saveEmployees(userCtx, employees) {
    const s = readState(userCtx.substationId)
    if (!s) return false
    s.employees = employees
    return writeState(userCtx.substationId, s)
  },

  async getAttendanceMonths(userCtx) {
    const s = readState(userCtx.substationId)
    return s?.attendanceMonths || []
  },

  async saveAttendanceMonths(userCtx, months) {
    const s = readState(userCtx.substationId)
    if (!s) return false
    s.attendanceMonths = months
    return writeState(userCtx.substationId, s)
  },

  async getOvertimeStatements(userCtx) {
    const s = readState(userCtx.substationId)
    return s?.overtimeStatements || []
  },

  async saveOvertimeStatements(userCtx, statements) {
    const s = readState(userCtx.substationId)
    if (!s) return false
    s.overtimeStatements = statements
    return writeState(userCtx.substationId, s)
  },

  async getSettings(userCtx) {
    const s = readState(userCtx.substationId)
    return s?.settings || {}
  },

  async saveSettings(userCtx, settings) {
    const s = readState(userCtx.substationId)
    if (!s) return false
    s.settings = settings
    return writeState(userCtx.substationId, s)
  },
}

// ---------------------------------------------------------------------------
//  2) supabaseAttendanceProvider — per-table Supabase backend
// ---------------------------------------------------------------------------

function scopeQuery(query, userCtx) {
  if (userCtx.isMainAdmin) return query
  return query.eq('substation_id', userCtx.substationId)
}

function stampRow(row, userCtx) {
  return {
    ...row,
    substation_id: row.substation_id || userCtx.substationId,
    created_by: row.created_by || userCtx.userId,
  }
}

export const supabaseAttendanceProvider = {
  name: 'supabase',

  async getFullState() {
    return null
  },

  async saveFullState() {
    return false
  },

  async getEmployees(userCtx) {
    if (!supabase) return []
    let query = supabase.from('attendance_employees').select('*')
    query = scopeQuery(query, userCtx)
    const { data, error } = await query.order('name')
    if (error) { console.error('[Attendance/Supabase] getEmployees:', error); return [] }
    return data || []
  },

  async saveEmployees(userCtx, employees) {
    if (!supabase) return false
    const rows = (Array.isArray(employees) ? employees : [employees])
      .map((emp) => stampRow(emp, userCtx))
    const { error } = await supabase
      .from('attendance_employees')
      .upsert(rows, { onConflict: 'id' })
    if (error) { console.error('[Attendance/Supabase] saveEmployees:', error); return false }
    return true
  },

  async getAttendanceMonths(userCtx) {
    if (!supabase) return []
    let query = supabase.from('attendance_months').select('*')
    query = scopeQuery(query, userCtx)
    const { data, error } = await query.order('year', { ascending: false })
    if (error) { console.error('[Attendance/Supabase] getAttendanceMonths:', error); return [] }
    return data || []
  },

  async saveAttendanceMonths(userCtx, months) {
    if (!supabase) return false
    const rows = (Array.isArray(months) ? months : [months])
      .map((m) => stampRow(m, userCtx))
    const { error } = await supabase
      .from('attendance_months')
      .upsert(rows, { onConflict: 'id' })
    if (error) { console.error('[Attendance/Supabase] saveAttendanceMonths:', error); return false }
    return true
  },

  async getOvertimeStatements(userCtx) {
    if (!supabase) return []
    let query = supabase.from('attendance_overtime').select('*')
    query = scopeQuery(query, userCtx)
    const { data, error } = await query
    if (error) { console.error('[Attendance/Supabase] getOvertimeStatements:', error); return [] }
    return data || []
  },

  async saveOvertimeStatements(userCtx, statements) {
    if (!supabase) return false
    const rows = (Array.isArray(statements) ? statements : [statements])
      .map((r) => stampRow(r, userCtx))
    const { error } = await supabase
      .from('attendance_overtime')
      .upsert(rows, { onConflict: 'id' })
    if (error) { console.error('[Attendance/Supabase] saveOvertimeStatements:', error); return false }
    return true
  },

  async getSettings(userCtx) {
    if (!supabase) return {}
    let query = supabase.from('attendance_settings').select('*')
    query = scopeQuery(query, userCtx)
    const { data, error } = await query.maybeSingle()
    if (error) { console.error('[Attendance/Supabase] getSettings:', error); return {} }
    return data?.settings_json || {}
  },

  async saveSettings(userCtx, settings) {
    if (!supabase) return false
    const row = stampRow({ settings_json: settings }, userCtx)
    const { error } = await supabase
      .from('attendance_settings')
      .upsert(row, { onConflict: 'substation_id' })
    if (error) { console.error('[Attendance/Supabase] saveSettings:', error); return false }
    return true
  },
}

// ---------------------------------------------------------------------------
//  Active provider selection
// ---------------------------------------------------------------------------

export function getAttendanceProvider() {
  if (USE_SUPABASE) {
    return supabaseAttendanceProvider
  }
  return localAttendanceProvider
}

export const attendanceProvider = getAttendanceProvider()

// ---------------------------------------------------------------------------
//  Old data detection utility (used by usePersistentState for migration)
// ---------------------------------------------------------------------------

export function hasOldUnscopedData() {
  try {
    const raw = localStorage.getItem(LS_STATE_KEY)
    if (!raw) return false
    const parsed = JSON.parse(raw)
    return (
      (parsed.employees && parsed.employees.length > 0) ||
      (parsed.attendanceMonths && parsed.attendanceMonths.length > 0) ||
      (parsed.overtimeStatements && parsed.overtimeStatements.length > 0)
    )
  } catch {
    return false
  }
}
