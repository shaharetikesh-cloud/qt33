export const INVALID_SUBSTATION_MAPPING_MESSAGE =
  'Invalid substation mapping. Please refresh substations or contact admin.'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isUuidLike(value: unknown) {
  return UUID_PATTERN.test(String(value || '').trim())
}

export function toSubstationUuid(value: unknown, fieldName = 'substation_id') {
  if (value === null || value === undefined || value === '') {
    return null
  }

  const normalized = String(value).trim()
  const lowered = normalized.toLowerCase()
  if (lowered === 'all' || lowered === 'none') {
    throw new Error(INVALID_SUBSTATION_MAPPING_MESSAGE)
  }

  if (!isUuidLike(normalized)) {
    throw new Error(`${fieldName} must be a substation UUID. Received ${value}`)
  }

  return normalized
}

export function assertProfileSubstationIdForWrite(
  value: unknown,
  fieldName = 'profiles.substation_id',
) {
  if (value === null || value === undefined || value === '') {
    return null
  }
  return toSubstationUuid(value, fieldName)
}

export function requiresProfileSubstation(role: string | undefined) {
  const normalized = String(role || '').trim().toLowerCase()
  return normalized !== 'super_admin' && normalized !== 'admin' && normalized !== 'owner' && normalized !== 'main_admin'
}
