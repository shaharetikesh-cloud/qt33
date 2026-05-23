import { parseTimeToMinutes } from './interruptionSlots.js'

function padTimePart(value) {
  return String(value).padStart(2, '0')
}

export { parseTimeToMinutes }

export function normalizeTimeValue(rawValue, { allowTwentyFour = false } = {}) {
  const value = String(rawValue || '').trim()

  if (!value) {
    return ''
  }

  const match = value.match(/^(\d{1,2}):(\d{2})$/)

  if (!match) {
    return ''
  }

  const hours = Number(match[1])
  const minutes = Number(match[2])

  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || minutes < 0 || minutes > 59) {
    return ''
  }

  if (hours === 24) {
    return allowTwentyFour && minutes === 0 ? '24:00' : ''
  }

  if (hours < 0 || hours > 23) {
    return ''
  }

  return `${padTimePart(hours)}:${padTimePart(minutes)}`
}

export function parseTwentyFourHourTime(rawValue, { allowTwentyFour = false } = {}) {
  const normalized = normalizeTimeValue(rawValue, { allowTwentyFour })

  if (!normalized) {
    return null
  }

  const [hoursPart, minutesPart] = normalized.split(':')
  return Number(hoursPart) * 60 + Number(minutesPart)
}

export function formatDurationClock(totalMinutes) {
  return formatMinutesToHHMM(totalMinutes, { emptyValue: '' })
}

export function formatMinutesToHHMM(totalMinutes, { emptyValue = '-' } = {}) {
  const numericValue = Number(totalMinutes)

  if (!Number.isFinite(numericValue) || numericValue < 0) {
    return emptyValue
  }

  const normalizedMinutes = Math.round(numericValue)
  const hours = Math.floor(normalizedMinutes / 60)
  const minutes = normalizedMinutes % 60
  return `${padTimePart(hours)}:${padTimePart(minutes)}`
}

export function calculateDurationMinutes(
  startTime,
  endTime,
  { allowTwentyFourEnd = true, allowMidnightCross = false } = {},
) {
  const fromMinutes = parseTwentyFourHourTime(startTime)
  const toMinutes = parseTwentyFourHourTime(endTime, {
    allowTwentyFour: allowTwentyFourEnd,
  })

  if (fromMinutes === null || toMinutes === null) {
    return null
  }

  if (toMinutes >= fromMinutes) {
    return toMinutes - fromMinutes
  }

  if (allowMidnightCross) {
    return 24 * 60 - fromMinutes + toMinutes
  }

  return null
}

export function isValidNumericEntry(value) {
  if (value === '' || value === null || value === undefined) {
    return false
  }

  const numericValue = Number(value)
  return Number.isFinite(numericValue)
}

export function sortInterruptionEntries(entries = [], operationalDate = '') {
  return [...entries].sort((left, right) => {
    const leftDate = String(left?.operationalDate || operationalDate || '')
    const rightDate = String(right?.operationalDate || operationalDate || '')
    const dateCompare = leftDate.localeCompare(rightDate)

    if (dateCompare !== 0) {
      return dateCompare
    }

    const leftStart = parseTimeToMinutes(left?.from_time || left?.fromTime) ?? -1
    const rightStart = parseTimeToMinutes(right?.from_time || right?.fromTime) ?? -1

    if (leftStart !== rightStart) {
      return leftStart - rightStart
    }

    const leftCreatedAt = Date.parse(left?.createdAt || left?.created_at || '')
    const rightCreatedAt = Date.parse(right?.createdAt || right?.created_at || '')
    const leftCreated = Number.isFinite(leftCreatedAt) ? leftCreatedAt : 0
    const rightCreated = Number.isFinite(rightCreatedAt) ? rightCreatedAt : 0

    if (leftCreated !== rightCreated) {
      return leftCreated - rightCreated
    }

    return String(left?.id || '').localeCompare(String(right?.id || ''))
  })
}

export function getDurationBetweenTimes(
  fromTime,
  toTime,
  { allowTwentyFourEnd = false, allowMidnightCross = false } = {},
) {
  if (allowMidnightCross) {
    return calculateDurationMinutes(fromTime, toTime, {
      allowTwentyFourEnd: allowTwentyFourEnd || true,
      allowMidnightCross: true,
    })
  }

  const fromMinutes = parseTwentyFourHourTime(fromTime)
  const toMinutes = parseTwentyFourHourTime(toTime, {
    allowTwentyFour: allowTwentyFourEnd,
  })

  if (fromMinutes === null || toMinutes === null || toMinutes < fromMinutes) {
    return null
  }

  return toMinutes - fromMinutes
}

export function addMinutesToTime(rawValue, totalMinutes) {
  const baseMinutes = parseTwentyFourHourTime(rawValue)
  const numericDuration = Number(totalMinutes)

  if (baseMinutes === null || !Number.isFinite(numericDuration) || numericDuration < 0) {
    return ''
  }

  const nextMinutes = baseMinutes + numericDuration

  if (nextMinutes > 24 * 60) {
    return ''
  }

  if (nextMinutes === 24 * 60) {
    return '24:00'
  }

  const hours = Math.floor(nextMinutes / 60)
  const minutes = nextMinutes % 60
  return `${padTimePart(hours)}:${padTimePart(minutes)}`
}

export function resolveTimeRange(payload = {}) {
  const fromTime = normalizeTimeValue(
    payload.fromTime || payload.from_time || payload.time || '',
  )
  const durationValue = Number(payload.durationMinutes ?? payload.duration_minutes)
  const savedDurationMinutes =
    Number.isFinite(durationValue) && durationValue >= 0 ? durationValue : null

  let toTime = normalizeTimeValue(payload.toTime || payload.to_time || '', {
    allowTwentyFour: true,
  })

  if (!toTime && fromTime && savedDurationMinutes !== null) {
    toTime = addMinutesToTime(fromTime, savedDurationMinutes)
  }

  const computedDurationMinutes =
    fromTime && toTime
      ? getDurationBetweenTimes(fromTime, toTime, {
          allowTwentyFourEnd: true,
          allowMidnightCross: true,
        })
      : null
  const durationMinutes = savedDurationMinutes ?? computedDurationMinutes

  return {
    fromTime,
    toTime,
    durationMinutes,
    durationLabel:
      durationMinutes === null ? '-' : formatDurationClock(durationMinutes) || '-',
  }
}
