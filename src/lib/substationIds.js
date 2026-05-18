import { ROLE_KEYS, isMainAdminRole } from './rbac'
import { supabase } from './supabase'
import {
  NO_SUBSTATION_FOR_ADMIN_MESSAGE,
  SUBSTATION_NOT_LINKED_MESSAGE,
  listOwnedSubstationsForActor,
} from './substationAssignment'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const INVALID_SUBSTATION_MAPPING_MESSAGE =
  'Invalid substation mapping. Please refresh substations or contact admin.'

export function isUuidLike(value) {
  return UUID_PATTERN.test(String(value || '').trim())
}

export function toSubstationUuid(value, fieldName = 'substation_id') {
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

/** Final guard before profiles.substation_id insert/update. */
export function assertProfileSubstationIdForWrite(value, fieldName = 'profiles.substation_id') {
  if (value === null || value === undefined || value === '') {
    return null
  }
  return toSubstationUuid(value, fieldName)
}

export function requiresProfileSubstation(role) {
  const normalized = String(role || '').trim().toLowerCase()
  return !isMainAdminRole(normalized) && normalized !== ROLE_KEYS.SUPER_ADMIN
}

export function normalizeSubstationRecordForProfile(substation = {}) {
  const recordId = String(substation.id || substation.recordId || '').trim()
  const candidates = [
    ['id', substation.id],
    ['recordId', substation.recordId],
    ['substation_id', substation.substation_id],
    ['substationId', substation.substationId],
    ['profileSubstationId', substation.profileSubstationId],
  ]

  for (const [, value] of candidates) {
    try {
      const profileSubstationId = toSubstationUuid(value, 'substation id')
      return {
        ...substation,
        recordId: recordId || profileSubstationId,
        profileSubstationId,
        id: profileSubstationId,
        name: substation.name || substation.code || 'Substation',
      }
    } catch {
      // Try next candidate.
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

export async function resolveActorProfileSubstationId(profile, substations = []) {
  const raw = profile?.substation_id ?? profile?.substationId
  if (raw === null || raw === undefined || raw === '') {
    return null
  }

  try {
    return toSubstationUuid(raw, 'substation_id')
  } catch {
    const normalized = String(raw).trim()
    const match = substations.find(
      (item) =>
        item.recordId === normalized ||
        String(item.id) === normalized ||
        String(item.profileSubstationId) === normalized,
    )

    if (match?.profileSubstationId) {
      return match.profileSubstationId
    }

    const owned = await listOwnedSubstationsForActor(profile)
    if (owned.length === 1) {
      return owned[0].profileSubstationId
    }

    return null
  }
}

export function resolveProfileSubstationIdForSubmit({
  role,
  substationId,
  actorSubstationId,
  isMainAdmin,
  isSubstationAdmin,
}) {
  if (!requiresProfileSubstation(role)) {
    return null
  }

  if (isSubstationAdmin) {
    const actorId = toSubstationUuid(actorSubstationId, 'substation_id')
    if (!actorId) {
      throw new Error(SUBSTATION_NOT_LINKED_MESSAGE)
    }
    return actorId
  }

  const rawValue = isMainAdmin ? substationId : actorSubstationId
  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') {
    throw new Error('Please select a valid substation.')
  }

  return toSubstationUuid(rawValue, 'substation_id')
}

export function formatUserManagementError(error) {
  const message = String(error?.message || error || '').trim()
  if (!message) {
    return 'User save failed. Please verify the form and try again.'
  }

  if (
    message === INVALID_SUBSTATION_MAPPING_MESSAGE ||
    message === SUBSTATION_NOT_LINKED_MESSAGE ||
    message === NO_SUBSTATION_FOR_ADMIN_MESSAGE ||
    message.includes('must be a substation UUID') ||
    message.includes('must be numeric bigint') ||
    message.toLowerCase().includes('invalid input syntax for type uuid') ||
    message.toLowerCase().includes('invalid input syntax for type bigint')
  ) {
    if (
      message === SUBSTATION_NOT_LINKED_MESSAGE ||
      message === NO_SUBSTATION_FOR_ADMIN_MESSAGE ||
      message === INVALID_SUBSTATION_MAPPING_MESSAGE
    ) {
      return message
    }
    return 'Please select a valid substation.'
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
          const profileSubstationId = toSubstationUuid(row.id, 'substation id')
          mapped.push({
            recordId: String(row.id),
            profileSubstationId,
            id: profileSubstationId,
            name: row.name || row.code || 'Substation',
            code: row.code || '',
            division: row.division || '',
            location: row.location || '',
          })
        } catch {
          // Skip invalid rows.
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
