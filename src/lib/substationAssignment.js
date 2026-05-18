import { idbListRecords } from './indexedDb'
import { firebaseAuth } from './firebase'
import { supabase } from './supabase'
import { normalizeAccessRole } from './substationAccess'
import {
  assertProfileSubstationIdForWrite,
  isUuidLike,
  validUuidOrNull,
} from './substationIds'

export const SUBSTATION_NOT_LINKED_MESSAGE =
  'Your substation is not linked yet. Please create or link your substation first.'

export const NO_SUBSTATION_FOR_ADMIN_MESSAGE =
  'No substation is linked to your account. Please create your substation first.'

function extractActorIds(actor = {}) {
  const profileId = String(actor?.id || actor?.profile_id || '').trim()
  const authUserId = String(
    actor?.auth_user_id ||
      actor?.authUserId ||
      actor?.firebase_uid ||
      firebaseAuth?.currentUser?.uid ||
      '',
  ).trim()
  const email = String(actor?.email || '').trim().toLowerCase()
  return { profileId, authUserId, email }
}

function normalizePayload(row = {}) {
  return row?.payload && typeof row.payload === 'object' ? { ...row.payload, id: row.id || row.payload.id } : row
}

export function isSubstationOwnedByActor(substation = {}, actor = {}) {
  const { profileId, authUserId, email } = extractActorIds(actor)
  const actorProfileUuid = validUuidOrNull(profileId)
  const row = normalizePayload(substation)
  const ownerProfileId = validUuidOrNull(
    String(row.owner_profile_id || row.ownerProfileId || ''),
  )
  const createdByProfileId = validUuidOrNull(
    String(row.created_by_profile_id || row.createdByProfileId || ''),
  )
  const createdByAuthUserId = String(
    row.created_by_auth_user_id ||
      row.createdByAuthUserId ||
      row.created_by ||
      row.createdBy ||
      '',
  ).trim()
  const createdByEmail = String(row.created_by_email || row.createdByEmail || '').trim().toLowerCase()
  const parentAdminId = validUuidOrNull(
    String(row.parent_admin_id || row.parentAdminId || ''),
  )

  return Boolean(
    (actorProfileUuid &&
      (ownerProfileId === actorProfileUuid ||
        createdByProfileId === actorProfileUuid ||
        parentAdminId === actorProfileUuid)) ||
      (authUserId && createdByAuthUserId === authUserId) ||
      (email && createdByEmail && createdByEmail === email),
  )
}

function mapPublicSubstationRow(row) {
  return {
    id: String(row.id),
    recordId: String(row.id),
    profileSubstationId: String(row.id),
    name: row.name || row.code || 'Substation',
    code: row.code || '',
    division: row.division || '',
    location: row.location || '',
    source: 'public',
  }
}

export async function listOwnedSubstationsFromPublic(actor) {
  if (!supabase) {
    return []
  }

  const { profileId, authUserId } = extractActorIds(actor)
  const profileUuid = validUuidOrNull(profileId)
  if (!profileUuid && !authUserId) {
    return []
  }

  const filters = []
  if (profileUuid) {
    filters.push(`owner_profile_id.eq.${profileUuid}`)
    filters.push(`created_by_profile_id.eq.${profileUuid}`)
    filters.push(`parent_admin_id.eq.${profileUuid}`)
  }
  if (authUserId) {
    filters.push(`created_by_auth_user_id.eq.${authUserId}`)
  }

  const { data, error } = await supabase
    .from('substations')
    .select('id, name, code, division, location, owner_profile_id, created_by_profile_id, created_by_auth_user_id, parent_admin_id')
    .or(filters.join(','))
    .order('name')

  if (error) {
    console.warn('[substation:owned:public]', error.message)
    return []
  }

  return (data || [])
    .filter((row) => isSubstationOwnedByActor(row, actor))
    .map(mapPublicSubstationRow)
}

export async function listOwnedSubstationsFromLocal(actor) {
  const rows = await idbListRecords('substations')
  const owned = rows
    .map((row) => normalizePayload(row))
    .filter((row) => isSubstationOwnedByActor(row, actor))
    .map((row) => ({
      id: String(row.id),
      recordId: String(row.id),
      profileSubstationId: isUuidLike(row.id) ? String(row.id) : null,
      name: row.name || row.code || 'Substation',
      code: row.code || '',
      source: 'local',
      raw: row,
    }))
    .filter((row) => row.profileSubstationId)

  return owned
}

function dedupeSubstations(rows = []) {
  const byId = new Map()
  for (const row of rows) {
    const id = String(row.profileSubstationId || row.id || '').trim()
    if (!id || byId.has(id)) {
      continue
    }
    byId.set(id, row)
  }
  return [...byId.values()]
}

export async function listOwnedSubstationsForActor(actor) {
  const [publicRows, localRows] = await Promise.all([
    listOwnedSubstationsFromPublic(actor),
    listOwnedSubstationsFromLocal(actor),
  ])
  return dedupeSubstations([...publicRows, ...localRows])
}

export function buildPublicSubstationInsertRow(localRecord = {}, actor = {}) {
  const row = normalizePayload(localRecord)
  const { profileId, authUserId } = extractActorIds(actor)
  const substationId = String(row.id || '').trim()
  if (!isUuidLike(substationId)) {
    throw new Error('Substation id must be a UUID before cloud profile assignment.')
  }

  const ownerProfileUuid = validUuidOrNull(
    String(row.owner_profile_id || row.ownerProfileId || ''),
  )
  const createdByProfileUuid = validUuidOrNull(
    String(row.created_by_profile_id || row.createdByProfileId || ''),
  )
  const parentAdminUuid = validUuidOrNull(
    String(row.parent_admin_id || row.parentAdminId || ''),
  )

  const insertRow = {
    id: substationId,
    name: String(row.name || row.code || 'Substation').trim() || 'Substation',
    code: String(row.code || '').trim() || null,
    division: String(row.subDivisionName || row.division || '').trim() || null,
    location: String(row.district || row.location || '').trim() || null,
    district: String(row.district || '').trim() || null,
    circle: String(row.circle || '').trim() || null,
    is_active: row.is_active !== false,
    created_by_auth_user_id: authUserId || null,
    metadata: {
      omName: row.omName || '',
      subDivisionName: row.subDivisionName || '',
      legacy_profile_id: profileId || '',
    },
  }

  if (ownerProfileUuid) {
    insertRow.owner_profile_id = ownerProfileUuid
  }
  if (createdByProfileUuid) {
    insertRow.created_by_profile_id = createdByProfileUuid
  }
  if (parentAdminUuid) {
    insertRow.parent_admin_id = parentAdminUuid
  }

  return insertRow
}

export async function mirrorSubstationToPublic(localRecord = {}, actor = null) {
  if (!supabase) {
    return null
  }

  const insertRow = buildPublicSubstationInsertRow(localRecord, actor)
  const extended = await supabase.from('substations').upsert(insertRow, { onConflict: 'id' }).select('*').single()
  if (!extended.error) {
    return extended.data
  }

  const minimal = {
    id: insertRow.id,
    name: insertRow.name,
    code: insertRow.code,
    division: insertRow.division,
    location: insertRow.location,
  }
  const fallback = await supabase.from('substations').upsert(minimal, { onConflict: 'id' }).select('*').single()
  if (fallback.error) {
    throw fallback.error
  }
  return fallback.data
}

export async function assignProfileSubstation(profile, substationUuid, options = {}) {
  if (!supabase || !profile?.id) {
    throw new Error('Profile update unavailable.')
  }

  const nextId = assertProfileSubstationIdForWrite(substationUuid, 'profiles.substation_id')
  const currentId = String(profile?.substation_id || profile?.substationId || '').trim()

  if (
    currentId &&
    isUuidLike(currentId) &&
    currentId !== String(nextId) &&
    !options.force
  ) {
    throw new Error('Profile already linked to a different substation.')
  }

  const { data, error } = await supabase
    .from('profiles')
    .update({ substation_id: nextId })
    .eq('id', profile.id)
    .select('*')
    .single()

  if (error) {
    throw error
  }

  return data
}

export async function repairSubstationAdminProfile(actor, options = {}) {
  const role = normalizeAccessRole(actor?.role)
  if (role !== 'substation_admin') {
    return { status: 'skipped', profile: actor }
  }

  const currentId = String(actor?.substation_id || actor?.substationId || '').trim()
  if (currentId && isUuidLike(currentId) && !options.force) {
    return { status: 'ok', profile: actor }
  }

  let owned = await listOwnedSubstationsForActor(actor)

  if (!owned.length) {
    return {
      status: 'none',
      profile: actor,
      message: NO_SUBSTATION_FOR_ADMIN_MESSAGE,
    }
  }

  if (owned.length > 1 && !options.selectedSubstationId) {
    return {
      status: 'multiple',
      profile: actor,
      ownedSubstations: owned,
      message: 'Multiple substations found. Please select your substation once.',
    }
  }

  const selectedId = String(
    options.selectedSubstationId || owned[0]?.profileSubstationId || owned[0]?.id || '',
  ).trim()

  const selected = owned.find((item) => String(item.profileSubstationId || item.id) === selectedId)
  if (!selected) {
    return {
      status: 'error',
      profile: actor,
      message: 'Selected substation is not owned by this account.',
    }
  }

  let publicId = selected.profileSubstationId
  if (selected.source === 'local' && selected.raw) {
    const publicRow = await mirrorSubstationToPublic(selected.raw, actor)
    publicId = String(publicRow?.id || publicId)
  }

  const updatedProfile = await assignProfileSubstation(actor, publicId, {
    force: options.force || !currentId,
  })

  return {
    status: 'repaired',
    profile: updatedProfile,
    substationId: publicId,
    ownedSubstations: owned,
  }
}

export async function ensureSubstationAdminReadyForUserCreate(actor) {
  const role = normalizeAccessRole(actor?.role)
  if (role !== 'substation_admin') {
    return { ok: true, profile: actor, substationId: null }
  }

  const repair = await repairSubstationAdminProfile(actor)
  if (repair.status === 'multiple') {
    return {
      ok: false,
      profile: repair.profile,
      status: 'multiple',
      ownedSubstations: repair.ownedSubstations,
      message: repair.message,
    }
  }

  if (repair.status === 'none' || repair.status === 'error') {
    return {
      ok: false,
      profile: repair.profile,
      status: repair.status,
      message: repair.message || NO_SUBSTATION_FOR_ADMIN_MESSAGE,
    }
  }

  const profile = repair.profile || actor
  const substationId = String(profile?.substation_id || '').trim()
  if (!isUuidLike(substationId)) {
    return {
      ok: false,
      profile,
      status: 'none',
      message: SUBSTATION_NOT_LINKED_MESSAGE,
    }
  }

  return { ok: true, profile, substationId }
}

export async function repairAllSubstationAdminProfiles(actor) {
  const role = normalizeAccessRole(actor?.role)
  if (role !== 'super_admin') {
    throw new Error('Only Main Admin can run substation link repair.')
  }

  if (!supabase) {
    throw new Error('Supabase not configured.')
  }

  const { data: admins, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('role', 'substation_admin')
    .is('substation_id', null)

  if (error) {
    throw error
  }

  const results = []
  for (const adminProfile of admins || []) {
    try {
      const repair = await repairSubstationAdminProfile(adminProfile, { force: false })
      results.push({
        profileId: adminProfile.id,
        email: adminProfile.email,
        status: repair.status,
        substationId: repair.substationId || null,
      })
    } catch (repairError) {
      results.push({
        profileId: adminProfile.id,
        email: adminProfile.email,
        status: 'error',
        message: repairError?.message || 'Repair failed',
      })
    }
  }

  return results
}
