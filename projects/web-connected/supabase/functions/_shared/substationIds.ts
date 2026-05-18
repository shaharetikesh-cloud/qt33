export const INVALID_SUBSTATION_MAPPING_MESSAGE =
  'Invalid substation mapping. Please refresh substations or contact admin.'

export function isUuidLike(value: unknown) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || '').trim(),
  )
}

export function toBigintId(value: unknown, fieldName = 'substation_id') {
  if (value === null || value === undefined || value === '') {
    return null
  }

  const normalized = String(value).trim()
  if (isUuidLike(normalized)) {
    throw new Error(INVALID_SUBSTATION_MAPPING_MESSAGE)
  }

  const numeric = Number(normalized)
  if (!Number.isSafeInteger(numeric) || numeric <= 0) {
    throw new Error(`${fieldName} must be numeric bigint. Received ${value}`)
  }

  return numeric
}

export function assertProfileSubstationIdForWrite(
  value: unknown,
  fieldName = 'profiles.substation_id',
) {
  if (value === null || value === undefined || value === '') {
    return null
  }
  return toBigintId(value, fieldName)
}

export function requiresProfileSubstation(role: string | undefined) {
  const normalized = String(role || '').trim().toLowerCase()
  return normalized !== 'super_admin' && normalized !== 'admin' && normalized !== 'owner' && normalized !== 'main_admin'
}
