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

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim())
}

/** profiles.id is bigint — only pass true UUID strings into uuid columns. */
export function validUuidOrNull(value) {
  if (typeof value !== 'string') {
    return null
  }
  const normalized = value.trim()
  return UUID_PATTERN.test(normalized) ? normalized : null
}

export function isUuidLike(value) {
  return isValidUuid(String(value || '').trim())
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

  if (!isValidUuid(normalized)) {
    throw new Error('Please select a valid substation.')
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

export function mapPublicSubstationRow(row) {
  const id = String(row?.id || '').trim()
  if (!isValidUuid(id)) {
    return null
  }
  return {
    id,
    name: row.name || row.code || 'Substation',
    code: row.code || '',
    division: row.division || '',
    location: row.location || '',
  }
}

export function normalizeSubstationRecordForProfile(substation = {}) {
  const id = String(substation.id || substation.recordId || '').trim()
  if (isValidUuid(id)) {
    return {
      ...substation,
      id,
      name: substation.name || substation.code || 'Substation',
    }
  }

  return {
    ...substation,
    id: '',
    name: substation.name || substation.code || 'Substation',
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
    const match = substations.find((item) => String(item.id) === normalized)
    if (match?.id && isValidUuid(match.id)) {
      return match.id
    }

    const owned = await listOwnedSubstationsForActor(profile)
    if (owned.length === 1 && isValidUuid(owned[0].id)) {
      return owned[0].id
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

  if (isMainAdmin) {
    const selected = toSubstationUuid(substationId, 'substation_id')
    if (!selected) {
      throw new Error('Please select a valid substation.')
    }
    return selected
  }

  const rawValue = substationId || actorSubstationId
  if (!rawValue || !String(rawValue).trim()) {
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
    message === 'Please select a valid substation.' ||
    message.includes('must be numeric bigint')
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
      const mapped = data
        .map((row) => mapPublicSubstationRow(row))
        .filter(Boolean)

      if (mapped.length) {
        return mapped
      }
    }
  }

  const rows = await localListSubstations()
  return rows
    .map((row) => normalizeSubstationRecordForProfile(row))
    .filter((row) => isValidUuid(row.id))
}
