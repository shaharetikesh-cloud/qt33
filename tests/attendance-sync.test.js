import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildAttendanceRecordId,
  resolveEmployeeAttendanceKey,
} from '../src/modules/attendance/lib/attendanceRecordId.js'
import { ATTENDANCE_SYNC_STATUS } from '../src/modules/attendance/lib/attendanceConfig.js'
import { persistAttendanceCellChangeCore } from '../src/modules/attendance/lib/attendancePersistCore.js'
import {
  buildAttendanceSupabaseUpsertRow,
  isAttendanceAuthUuid,
  normalizeCloudAttendanceRow,
} from '../src/modules/attendance/lib/attendanceSupabaseRow.js'
import { applyAttendanceLocalRecordsToState } from '../src/modules/attendance/lib/attendanceStateHydration.js'

const userCtx = {
  ready: true,
  userId: 'user-1',
  substationId: 'sub-abc',
  isOfflineMode: false,
}

const sampleEmployee = {
  id: 'emp-1',
  name: 'Ramesh Patil',
  cpf: 'CPF12345',
}

function createMemoryDeps(overrides = {}) {
  const records = new Map()
  const outbox = []
  const base = {
    records,
    outbox,
    deviceId: 'test-device',
    cloudAllowed: false,
    saveAttendanceLocalRecord: async (record, options = {}) => {
      const row = {
        id: record.id,
        payload: { ...record },
        sync_status: options.sync_status || ATTENDANCE_SYNC_STATUS.PENDING,
        updated_at: new Date().toISOString(),
      }
      records.set(record.id, row)
      outbox.push({ id: record.id, sync_status: row.sync_status })
      return row
    },
    patchAttendanceLocalSyncStatus: async (id, patch = {}) => {
      const existing = records.get(id)
      if (!existing) return null
      existing.sync_status = patch.sync_status || existing.sync_status
      records.set(id, existing)
      return existing
    },
    flushAttendanceSyncQueue: async () => ({ processed: 0 }),
  }
  return { ...base, ...overrides }
}

test('buildAttendanceRecordId is stable for same inputs', () => {
  const id = buildAttendanceRecordId({
    date: '2026-05-18',
    substationId: 'sub-abc',
    shift: 'cells',
    cpfOrEmployeeName: resolveEmployeeAttendanceKey(sampleEmployee),
  })
  assert.equal(id, 'attendance-2026-05-18-sub-abc-cells-cpf12345')
})

test('local save without internet keeps pending and skips cloud upsert', async () => {
  const deps = createMemoryDeps({ cloudAllowed: false })
  let upsertCalled = false

  const result = await persistAttendanceCellChangeCore(
    {
      substationId: 'sub-abc',
      year: 2026,
      month: 4,
      day: 18,
      value: 'P',
      channel: 'cells',
      employee: sampleEmployee,
      monthRecordId: 'att-month-1',
    },
    userCtx,
    {
      ...deps,
      upsertAttendanceToSupabase: async () => {
        upsertCalled = true
        return { synced: true }
      },
    },
  )

  assert.ok(result.id)
  assert.equal(deps.records.size, 1)
  assert.equal(deps.records.get(result.id)?.sync_status, ATTENDANCE_SYNC_STATUS.PENDING)
  assert.equal(upsertCalled, false)
})

test('persist enqueues pending sync status on local save', async () => {
  const deps = createMemoryDeps({ cloudAllowed: false })
  await persistAttendanceCellChangeCore(
    {
      substationId: 'sub-abc',
      year: 2026,
      month: 4,
      day: 10,
      value: 'A',
      channel: 'cells',
      employee: sampleEmployee,
    },
    userCtx,
    deps,
  )
  assert.equal(deps.outbox.length, 1)
  assert.equal(deps.outbox[0].sync_status, ATTENDANCE_SYNC_STATUS.PENDING)
})

test('Supabase upsert success marks record synced', async () => {
  const deps = createMemoryDeps({
    cloudAllowed: true,
    upsertAttendanceToSupabase: async () => ({ synced: true }),
  })

  const result = await persistAttendanceCellChangeCore(
    {
      substationId: 'sub-abc',
      year: 2026,
      month: 4,
      day: 18,
      value: 'P',
      channel: 'cells',
      employee: sampleEmployee,
    },
    userCtx,
    deps,
  )

  assert.equal(result.cloudResult.synced, true)
  assert.equal(
    deps.records.get(result.id)?.sync_status,
    ATTENDANCE_SYNC_STATUS.SYNCED,
  )
})

test('Supabase failure keeps local data safe with failed status', async () => {
  const deps = createMemoryDeps({
    cloudAllowed: true,
    upsertAttendanceToSupabase: async () => {
      throw new Error('network error')
    },
  })

  const result = await persistAttendanceCellChangeCore(
    {
      substationId: 'sub-abc',
      year: 2026,
      month: 4,
      day: 12,
      value: 'CL',
      channel: 'cells',
      employee: sampleEmployee,
    },
    userCtx,
    deps,
  )

  assert.equal(deps.records.size, 1)
  assert.equal(deps.records.get(result.id)?.sync_status, ATTENDANCE_SYNC_STATUS.FAILED)
  assert.equal(deps.records.get(result.id)?.payload.value, 'CL')
})

test('duplicate stable id updates existing record', async () => {
  const deps = createMemoryDeps({ cloudAllowed: false })
  const input = {
    substationId: 'sub-abc',
    year: 2026,
    month: 4,
    day: 18,
    value: 'P',
    channel: 'cells',
    employee: sampleEmployee,
  }

  const first = await persistAttendanceCellChangeCore(input, userCtx, deps)
  const second = await persistAttendanceCellChangeCore(
    { ...input, value: 'A' },
    userCtx,
    deps,
  )

  assert.equal(first.id, second.id)
  assert.equal(deps.records.size, 1)
  assert.equal(deps.records.get(first.id).payload.value, 'A')
})

test('app-shaped upsert row does not require legacy date column', () => {
  const row = buildAttendanceSupabaseUpsertRow({
    id: 'attendance-2026-05-18-sub-abc-cells-cpf12345',
    substation_id: 'sub-abc',
    record_date: '2026-05-18',
    shift: 'cells',
    employee_key: 'cpf12345',
    value: 'P',
  })
  assert.equal(row.record_date, '2026-05-18')
  assert.equal(Object.hasOwn(row, 'date'), false)
})

test('app-shaped upsert row does not require employee_name column', () => {
  const row = buildAttendanceSupabaseUpsertRow({
    id: 'attendance-2026-05-18-sub-abc-cells-cpf12345',
    substation_id: 'sub-abc',
    record_date: '2026-05-18',
    shift: 'cells',
    employee_key: 'cpf12345',
    payload: { value: 'P', employee_id: 'emp-1' },
  })
  assert.equal(Object.hasOwn(row, 'employee_name'), false)
  assert.equal(row.payload.value, 'P')
})

test('shift=cells is valid in upsert row', () => {
  const row = buildAttendanceSupabaseUpsertRow({
    id: 'attendance-2026-05-18-sub-abc-cells-cpf12345',
    substation_id: 'sub-abc',
    record_date: '2026-05-18',
    shift: 'cells',
    employee_key: 'cpf12345',
  })
  assert.equal(row.shift, 'cells')
})

test('shift=shiftchart is valid in upsert row', () => {
  const row = buildAttendanceSupabaseUpsertRow({
    id: 'attendance-2026-05-18-sub-abc-shiftchart-cpf12345',
    substation_id: 'sub-abc',
    record_date: '2026-05-18',
    shift: 'shiftchart',
    channel: 'shiftchart',
    employee_key: 'cpf12345',
  })
  assert.equal(row.shift, 'shiftchart')
})

test('created_by/updated_by omitted for non-UUID auth ids', () => {
  const row = buildAttendanceSupabaseUpsertRow(
    {
      id: 'attendance-2026-05-18-sub-abc-cells-cpf12345',
      substation_id: 'sub-abc',
      record_date: '2026-05-18',
      shift: 'cells',
      employee_key: 'cpf12345',
    },
    { authUserId: 'firebase-uid-not-a-uuid', ownerUserId: 'firebase-uid-not-a-uuid' },
  )
  assert.equal(Object.hasOwn(row, 'created_by'), false)
  assert.equal(Object.hasOwn(row, 'updated_by'), false)
  assert.equal(row.owner_user_id, 'firebase-uid-not-a-uuid')
})

test('created_by/updated_by included only for valid UUID', () => {
  const uuid = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'
  assert.equal(isAttendanceAuthUuid(uuid), true)
  const row = buildAttendanceSupabaseUpsertRow(
    {
      id: 'attendance-2026-05-18-sub-abc-cells-cpf12345',
      substation_id: 'sub-abc',
      record_date: '2026-05-18',
      shift: 'cells',
      employee_key: 'cpf12345',
    },
    { authUserId: uuid },
  )
  assert.equal(row.created_by, uuid)
  assert.equal(row.updated_by, uuid)
})

test('normalizeCloudAttendanceRow prefers record_date over legacy date', () => {
  const normalized = normalizeCloudAttendanceRow({
    id: 'legacy-1',
    substation_id: 'sub-abc',
    date: '2026-05-01',
    record_date: '2026-05-18',
    shift: 'A',
    employee_key: 'cpf1',
    payload: { value: 'P' },
    updated_at: '2026-05-18T10:00:00.000Z',
  })
  assert.equal(normalized.payload.record_date, '2026-05-18')
})

test('normalizeCloudAttendanceRow falls back to legacy date when record_date missing', () => {
  const normalized = normalizeCloudAttendanceRow({
    id: 'legacy-2',
    substation_id: 'sub-abc',
    date: '2026-05-10',
    shift: 'G',
    employee_key: 'cpf2',
    payload: {},
  })
  assert.equal(normalized.payload.record_date, '2026-05-10')
})

test('hydration applies pulled cloud cell records to visible attendance month', () => {
  const state = {
    employees: [sampleEmployee],
    attendanceMonths: [
      {
        id: 'att-local',
        substationId: 'sub-abc',
        year: 2026,
        month: 4,
        rows: [{ employeeId: sampleEmployee.id, cells: { 18: 'P' } }],
        shiftChart: {},
        manualShiftEdits: {},
      },
    ],
  }

  const { state: hydrated, applied } = applyAttendanceLocalRecordsToState(
    state,
    [
      {
        payload: {
          substation_id: 'sub-abc',
          record_date: '2026-05-18',
          shift: 'cells',
          employee_key: 'cpf12345',
          value: 'CL',
        },
      },
    ],
    { substationId: 'sub-abc' },
  )

  assert.equal(applied, 1)
  assert.equal(hydrated.attendanceMonths[0].rows[0].cells[18], 'CL')
  assert.equal(state.attendanceMonths[0].rows[0].cells[18], 'P')
})

test('hydration applies selected connected substation rows even when local seed id differs', () => {
  const selectedSubstationId = '2d8b9f03-1d8e-4afd-a27f-940d8cd83a56'
  const state = {
    employees: [sampleEmployee],
    attendanceMonths: [
      {
        id: 'att-local',
        substationId: 'substation-1',
        year: 2026,
        month: 4,
        rows: [{ employeeId: sampleEmployee.id, cells: { 18: 'P' } }],
        shiftChart: { [sampleEmployee.id]: { 18: 'II' } },
        manualShiftEdits: {},
      },
    ],
  }

  const { state: hydrated, applied } = applyAttendanceLocalRecordsToState(
    state,
    [
      {
        payload: {
          substation_id: selectedSubstationId,
          record_date: '2026-05-18',
          shift: 'shiftchart',
          employee_key: 'cpf12345',
          value: 'III',
        },
      },
    ],
    { substationId: selectedSubstationId },
  )

  assert.equal(applied, 1)
  assert.equal(hydrated.attendanceMonths[0].shiftChart[sampleEmployee.id][18], 'III')
  assert.equal(hydrated.attendanceMonths[0].manualShiftEdits[`${sampleEmployee.id}-18`], true)
})

test('hydration ignores cloud records from other selected substations', () => {
  const state = {
    employees: [sampleEmployee],
    attendanceMonths: [
      {
        id: 'att-local',
        substationId: 'substation-1',
        year: 2026,
        month: 4,
        rows: [{ employeeId: sampleEmployee.id, cells: { 18: 'P' } }],
        shiftChart: {},
        manualShiftEdits: {},
      },
    ],
  }

  const result = applyAttendanceLocalRecordsToState(
    state,
    [
      {
        payload: {
          substation_id: 'different-substation',
          record_date: '2026-05-18',
          shift: 'cells',
          employee_key: 'cpf12345',
          value: 'A',
        },
      },
    ],
    { substationId: 'sub-abc' },
  )

  assert.equal(result.applied, 0)
  assert.equal(result.state, state)
})
