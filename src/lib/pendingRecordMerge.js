function toRecordTime(value) {
  const timestamp = Date.parse(String(value || ''))
  return Number.isFinite(timestamp) ? timestamp : null
}

function getComparableClientTime(record) {
  if (!record) {
    return null
  }
  return (
    toRecordTime(record.client_updated_at) ??
    toRecordTime(record.updated_at) ??
    toRecordTime(record.server_received_at)
  )
}

export function shouldPreservePendingLocalRecord(existingRecord, incomingRecord) {
  const existingStatus = String(existingRecord?.sync_status || '').trim().toLowerCase()
  const incomingStatus = String(incomingRecord?.sync_status || '').trim().toLowerCase()

  if (existingStatus !== 'pending' || incomingStatus !== 'synced') {
    return false
  }

  const existingTime = getComparableClientTime(existingRecord)
  const incomingTime = getComparableClientTime(incomingRecord)

  if (existingTime === null) {
    return false
  }
  if (incomingTime === null) {
    return true
  }

  return existingTime > incomingTime
}
