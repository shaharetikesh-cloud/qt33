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

function substationMatchesProfile(substation = {}, user = {}) {
  const profileId = normalizeText(user?.id)
  const authUserId = normalizeText(user?.firebase_uid || user?.auth_user_id)
  const email = normalizeEmail(user?.email)

  const candidates = [
    normalizeText(substation?.created_by_profile_id),
    normalizeText(substation?.created_by),
    normalizeText(substation?.admin_profile_id),
    normalizeText(substation?.owner_profile_id),
    normalizeText(substation?.created_by_user_id),
    normalizeText(substation?.created_by_uid),
    normalizeText(substation?.created_by_auth_user_id),
    metadataLegacyProfileId(substation),
  ].filter(Boolean)

  if (profileId && candidates.includes(profileId)) {
    return true
  }

  if (authUserId) {
    const authCandidates = [
      normalizeText(substation?.created_by_user_id),
      normalizeText(substation?.created_by_uid),
      normalizeText(substation?.created_by_auth_user_id),
    ].filter(Boolean)
    if (authCandidates.includes(authUserId)) {
      return true
    }
  }

  const creatorEmail = normalizeEmail(substation?.created_by_email)
  return Boolean(email && creatorEmail && creatorEmail === email)
}

export function getSubstationCreatedStatus(user, substations = [], { hasCreatorTracking } = {}) {
  const trackingAvailable =
    typeof hasCreatorTracking === 'boolean'
      ? hasCreatorTracking
      : substationsHaveCreatorTracking(substations)

  if (!trackingAvailable) {
    return 'Unknown'
  }

  const created = substations.some((substation) => substationMatchesProfile(substation, user))
  return created ? 'Yes' : 'No'
}

export async function fetchSubstationsForCreatorLookup() {
  if (!supabase) {
    return []
  }

  const { data, error } = await supabase
    .from('substations')
    .select(
      'id, created_by_profile_id, created_by, admin_profile_id, owner_profile_id, created_by_user_id, created_by_uid, created_by_auth_user_id, created_by_email, metadata',
    )

  if (error) {
    console.warn('[users:substation-created-lookup]', error.message)
    return []
  }

  return data ?? []
}
