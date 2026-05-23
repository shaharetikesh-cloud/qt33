import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveDlrManualRows } from '../src/lib/dlrRecordNormalize.js'

test('resolveDlrManualRows uses populated legacy rows when manualRows is empty', () => {
  const legacyRows = [{ hour: '00:00', feederReadings: { feeder1: { kwh: '10' } } }]

  assert.equal(
    resolveDlrManualRows({
      payload: {
        manualRows: [],
        rows: legacyRows,
      },
    }),
    legacyRows,
  )
})

test('resolveDlrManualRows preserves populated top-level manualRows priority', () => {
  const manualRows = [{ hour: '00:00', feederReadings: { feeder1: { kwh: '11' } } }]
  const derivedRows = [{ hour: '00:00', feederReadings: { feeder1: { kwh: '99' } } }]

  assert.equal(
    resolveDlrManualRows({
      manualRows,
      rows: derivedRows,
      payload: {
        manualRows: derivedRows,
        rows: derivedRows,
      },
    }),
    manualRows,
  )
})

test('resolveDlrManualRows returns an empty candidate when no rows are populated', () => {
  const emptyManualRows = []

  assert.equal(
    resolveDlrManualRows({
      manualRows: emptyManualRows,
      payload: {
        rows: [],
      },
    }),
    emptyManualRows,
  )
})
