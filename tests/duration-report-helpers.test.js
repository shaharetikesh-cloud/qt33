import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateDurationMinutes,
  formatMinutesToHHMM,
  isValidNumericEntry,
  sortInterruptionEntries,
} from '../src/lib/timeRange.js'

test('duration helpers format interruption minutes consistently', () => {
  assert.equal(calculateDurationMinutes('05:10', '06:00'), 50)
  assert.equal(formatMinutesToHHMM(50), '00:50')
  assert.equal(calculateDurationMinutes('00:00', '01:00'), 60)
  assert.equal(formatMinutesToHHMM(60), '01:00')
  assert.equal(calculateDurationMinutes('01:00', '01:30'), 30)
  assert.equal(formatMinutesToHHMM(30), '00:30')
  assert.equal(calculateDurationMinutes('22:30', '00:15', { allowMidnightCross: true }), 105)
  assert.equal(formatMinutesToHHMM(105), '01:45')
  assert.equal(formatMinutesToHHMM(83), '01:23')
})

test('isValidNumericEntry ignores blank values that would become zero', () => {
  assert.equal(isValidNumericEntry(''), false)
  assert.equal(isValidNumericEntry(null), false)
  assert.equal(isValidNumericEntry(undefined), false)
  assert.equal(isValidNumericEntry(0), true)
  assert.equal(isValidNumericEntry('12.5'), true)
})

test('sortInterruptionEntries orders by start time with stable tie-breakers', () => {
  const sorted = sortInterruptionEntries(
    [
      { id: 'b', from_time: '05:10', createdAt: '2026-05-18T10:00:00.000Z' },
      { id: 'a', from_time: '00:00', createdAt: '2026-05-18T11:00:00.000Z' },
      { id: 'c', from_time: '01:00', createdAt: '2026-05-18T09:00:00.000Z' },
    ],
    '2026-05-18',
  )

  assert.deepEqual(
    sorted.map((item) => item.id),
    ['a', 'c', 'b'],
  )
})
