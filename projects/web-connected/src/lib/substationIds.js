import { ROLE_KEYS, isMainAdminRole } from './rbac'
import { supabase } from './supabase'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const INVALID_SUBSTATION_MAPPING_MESSAGE =
  'Invalid substation mapping. Please refresh substations or contact admin.'

export function isUuidLike(value) {
  return UUID_PATTERN.test(String(value || '').trim())
}

export function toBigintId(value, fieldName = 'substation_id') {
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

/** Final guard before profiles.substation_id insert/update (never sends UUID to Postgres). */
export function assertProfileSubstationIdForWrite(value, fieldName = 'profiles.substation_id') {
  if (value === null || value === undefined || value === '') {
    return null
  }
  return toBigintId(value, fieldName)
}

export function requiresProfileSubstation(role) {
  const normalized = String(role || '').trim().toLowerCase()
  return !isMainAdminRole(normalized) && normalized !== ROLE_KEYS.SUPER_ADMIN
}

export function normalizeSubstationRecordForProfile(substation = {}) {
  const recordId = String(substation.id || substation.recordId || '').trim()
  const candidates = [
    ['substation_id', substation.substation_id],
    ['substationId', substation.substationId],
    ['legacy_id', substation.legacy_id],
    ['legacyId', substation.legacyId],
  ]

  if (recordId && !isUuidLike(recordId)) {
    candidates.unshift(['id', recordId])
  }

  const code = String(substation.code || '').trim()
  if (/^\d+$/.test(code)) {
    candidates.push(['code', code])
  }

  for (const [fieldName, value] of candidates) {
    try {
      const profileSubstationId = toBigintId(value, fieldName)
      return {
        ...substation,
        recordId: recordId || String(profileSubstationId),
        profileSubstationId,
        id: String(profileSubstationId),
        name: substation.name || substation.code || `Substation ${profileSubstationId}`,
      }
    } catch {
      // Try the next candidate field.
    }
  }

  return {
    ...substation,
    recordId,
    profileSubstationId: null,
    id: recordId,
    name: substation.name || substation.code || recordId || 'Substation',
  }
}

export function resolveActorProfileSubstationId(profile, substations = []) {
  const raw = profile?.substation_id ?? profile?.substationId
  if (raw === null || raw === undefined || raw === '') {
    return null
  }

  try {
    return toBigintId(raw, 'substation_id')
  } catch {
    const normalized = String(raw).trim()
    const match = substations.find(
      (item) =>
        item.recordId === normalized ||
        String(item.id) === normalized ||
        String(item.profileSubstationId) === normalized,
    )

    if (match?.profileSubstationId != null) {
      return match.profileSubstationId
    }

    throw new Error('Please select a valid substation.')
  }
}

export function resolveProfileSubstationIdForSubmit({
  role,
  substationId,
  actorSubstationId,
  isMainAdmin,
}) {
  if (!requiresProfileSubstation(role)) {
    return null
  }

  const rawValue = isMainAdmin ? substationId : actorSubstationId
  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') {
    throw new Error('Please select a valid substation.')
  }

  return toBigintId(rawValue, 'substation_id')
}

export function formatUserManagementError(error) {
  const message = String(error?.message || error || '').trim()
  if (!message) {
    return 'User save failed. Please verify the form and try again.'
  }

  if (
    message === INVALID_SUBSTATION_MAPPING_MESSAGE ||
    message.includes('must be numeric bigint') ||
    message.toLowerCase().includes('invalid input syntax for type bigint') ||
    message.toLowerCase().includes('invalid input syntax for type integer')
  ) {
    return message === INVALID_SUBSTATION_MAPPING_MESSAGE
      ? message
      : 'Please select a valid substation.'
  }

  return message
}

export async function listSubstationsForProfileAssignment(localListSubstations) {
  if (supabase) {
    const { data, error } = await supabase
      .from('substations')
      .select('id, name, code, division, location')
      .order('name')

    if (!error && Array.isArray(data) && data.length) {
      const mapped = []
      for (const row of data) {
        try {
          const profileSubstationId = toBigintId(row.id, 'substation id')
          mapped.push({
            recordId: String(row.id),
            profileSubstationId,
            id: String(profileSubstationId),
            name: row.name || row.code || `Substation ${profileSubstationId}`,
            code: row.code || '',
            division: row.division || '',
            location: row.location || '',
          })
        } catch {
          // Skip rows that are not numeric-backed substations.
        }
      }

      if (mapped.length) {
        return mapped
      }
    }
  }

  const rows = await localListSubstations()
  return rows
    .map((row) => normalizeSubstationRecordForProfile(row))
    .filter((row) => row.profileSubstationId != null)
}
