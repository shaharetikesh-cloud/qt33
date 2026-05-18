import { supabase } from './supabase'

const CREATOR_FIELD_KEYS = [
  'created_by_profile_id',
  'created_by',
  'admin_profile_id',
  'owner_profile_id',
  'created_by_user_id',
  'created_by_uid',
  'created_by_auth_user_id',
  'created_by_email',
]

function normalizeText(value) {
  return String(value || '').trim()
}

function normalizeEmail(value) {
  return normalizeText(value).toLowerCase()
}

export function substationsHaveCreatorTracking(substations = []) {
  if (!Array.isArray(substations) || !substations.length) {
    return false
  }

  return substations.some((row) =>
    CREATOR_FIELD_KEYS.some((key) => row?.[key] !== undefined && row?.[key] !== null),
  )
}

function metadataLegacyProfileId(substation = {}) {
  const metadata = substation?.metadata
  if (!metadata || typeof metadata !== 'object') {
    return ''
  }
  return normalizeText(metadata.legacy_profile_id)
}

export function buildCreatedSubstationMap(substations = []) {
  const map = {}
  if (!substationsHaveCreatorTracking(substations)) {
    return map
  }

  for (const substation of substations) {
    const keys = [
      normalizeText(substation?.created_by_profile_id),
      normalizeText(substation?.created_by),
      normalizeText(substation?.admin_profile_id),
      normalizeText(substation?.owner_profile_id),
      normalizeText(substation?.created_by_user_id),
      normalizeText(substation?.created_by_uid),
      normalizeText(substation?.created_by_auth_user_id),
      normalizeEmail(substation?.created_by_email),
      metadataLegacyProfileId(substation),
    ].filter(Boolean)

    for (const key of keys) {
      map[key] = true
    }
  }

  return map
}

function userHasCreatedSubstation(user, createdSubstationMap = {}) {
  const profileId = String(user?.id ?? '').trim()
  const authUserId = String(user?.firebase_uid || user?.auth_user_id || '').trim()
  const email = normalizeEmail(user?.email)

  return Boolean(
    (profileId && createdSubstationMap[profileId]) ||
      (authUserId && createdSubstationMap[authUserId]) ||
      (email && createdSubstationMap[email]),
  )
}

export function getUserSubstationStatus(
  user,
  substationNameMap = {},
  createdSubstationMap = {},
  options = {},
) {
  const { substationsLoadFailed = false } = options
  const substationId = String(user?.substation_id || '').trim()
  const assignedName = substationId ? substationNameMap[substationId] : ''
  const hasCreated = userHasCreatedSubstation(user, createdSubstationMap)

  if (substationsLoadFailed && !Object.keys(substationNameMap).length) {
    if (substationId) {
      return assignedName ? `Assigned: ${assignedName}` : 'Assigned: Unknown substation'
    }
    return hasCreated ? 'Created: Yes / Not assigned' : 'Not assigned'
  }

  if (substationId && assignedName && hasCreated) {
    return `Assigned: ${assignedName} / Created: Yes`
  }

  if (substationId && assignedName) {
    return `Assigned: ${assignedName}`
  }

  if (substationId && !assignedName) {
    return 'Assigned: Unknown substation'
  }

  if (hasCreated) {
    return 'Created: Yes / Not assigned'
  }

  return 'Not assigned'
}

export async function fetchSubstationsForCreatorLookup() {
  if (!supabase) {
    return { rows: [], failed: true }
  }

  const { data, error } = await supabase
    .from('substations')
    .select(
      'id, name, code, created_by_profile_id, created_by, admin_profile_id, owner_profile_id, created_by_user_id, created_by_uid, created_by_auth_user_id, created_by_email, metadata',
    )

  if (error) {
    console.warn('[users:substation-created-lookup]', error.message)
    return { rows: [], failed: true }
  }

  return { rows: data ?? [], failed: false }
}
