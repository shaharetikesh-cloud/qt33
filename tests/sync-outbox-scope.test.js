import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getOutboxOperationScope,
  isErpOutboxOperation,
} from '../src/lib/syncOutboxScope.js'

test('ERP sync engine skips attendance-owned outbox operations', () => {
  assert.equal(
    isErpOutboxOperation({ entity_type: 'attendance_records' }),
    false,
  )
})

test('ERP sync engine still owns regular ERP outbox scopes', () => {
  assert.equal(isErpOutboxOperation({ entity_type: 'dlr-records' }), true)
  assert.equal(isErpOutboxOperation({ scope: 'workspace-masters' }), true)
})

test('outbox scope prefers entity_type over legacy scope', () => {
  assert.equal(
    getOutboxOperationScope({
      entity_type: 'attendance_records',
      scope: 'dlr-records',
    }),
    'attendance_records',
  )
})
