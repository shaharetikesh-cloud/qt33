import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDlrLogicalRecordKey,
  findDlrRecordByLogicalKey,
  resolveDlrRecordForDuplicateSafeSave,
} from '../src/lib/dlrRecordNormalize.js'

const existingRecords = [
  {
    id: 'dlr-existing-1',
    moduleName: 'daily_log',
    substationId: 'ss-1',
    operationalDate: '2026-05-18',
    updatedAt: '2026-05-18T12:00:00.000Z',
  },
  {
    id: 'fault-1',
    moduleName: 'fault',
    substationId: 'ss-1',
    operationalDate: '2026-05-18',
    updatedAt: '2026-05-18T13:00:00.000Z',
  },
]

test('buildDlrLogicalRecordKey uses substation, module, and date', () => {
  assert.equal(
    buildDlrLogicalRecordKey({
      moduleName: 'daily_log',
      substationId: 'ss-1',
      operationalDate: '2026-05-18',
    }),
    'ss-1|daily_log|2026-05-18',
  )
})

test('findDlrRecordByLogicalKey returns latest daily_log for same day', () => {
  const match = findDlrRecordByLogicalKey(existingRecords, {
    moduleName: 'daily_log',
    substationId: 'ss-1',
    operationalDate: '2026-05-18',
  })
  assert.equal(match?.id, 'dlr-existing-1')
})

test('findDlrRecordByLogicalKey ignores non-guarded modules', () => {
  const match = findDlrRecordByLogicalKey(existingRecords, {
    moduleName: 'fault',
    substationId: 'ss-1',
    operationalDate: '2026-05-18',
  })
  assert.equal(match, null)
})

test('resolveDlrRecordForDuplicateSafeSave reuses existing daily_log id', () => {
  const { record, existing } = resolveDlrRecordForDuplicateSafeSave(
    {
      moduleName: 'daily_log',
      substationId: 'ss-1',
      operationalDate: '2026-05-18',
      payload: { shift: 'A' },
    },
    existingRecords,
  )

  assert.equal(existing?.id, 'dlr-existing-1')
  assert.equal(record.id, 'dlr-existing-1')
  assert.equal(record.recordKey, 'ss-1|daily_log|2026-05-18')
})

test('resolveDlrRecordForDuplicateSafeSave does not block multiple faults per day', () => {
  const { record, existing } = resolveDlrRecordForDuplicateSafeSave(
    {
      moduleName: 'fault',
      substationId: 'ss-1',
      operationalDate: '2026-05-18',
      payload: { faultType: 'Trip' },
    },
    existingRecords,
  )

  assert.equal(existing, null)
  assert.equal(record.id, undefined)
})
