import {
  getAllowedSubstationIdsForUser,
  normalizeAccessRole,
  resolveProfileIds,
} from './substationAccess.js'

export const LOGIN_MESSAGES = {
  PENDING:
    'Admin approval pending. Your account request was submitted — contact Main Admin.',
  PENDING_VERIFICATION:
    'Email verification pending. Check inbox/spam or ask Main Admin to approve or resend verification.',
  DISABLED: 'Your account has been disabled by admin.',
  SUBSTATION_DISABLED: 'Your substation access is disabled. Contact admin.',
  NO_SUBSTATION_ASSIGNED: 'No substation assigned to your account. Contact admin.',
  SUBSTATION_NOT_FOUND: 'Substation not found. Contact admin.',
  SUBSTATION_REMOVED: 'Your substation access has been removed. Contact main admin.',
  DELETED: 'This account has been deleted.',
}

export const WORKSPACE_STATES = {
  READY: 'READY',
  SETUP_REQUIRED: 'SETUP_REQUIRED',
  SUBSTATION_SETUP_REQUIRED: 'SUBSTATION_SETUP_REQUIRED',
}

const GLOBAL_ADMIN_ROLES = new Set(['owner', 'main_admin', 'super_admin'])

function toId(value) {
  return String(value || '').trim()
}

export function isGlobalAdminProfile(profile) {
  return GLOBAL_ADMIN_ROLES.has(normalizeAccessRole(profile?.role))
}

function findSubstationRow(substations, substationId) {
  const targetId = toId(substationId)
  if (!targetId) {
    return null
  }
  return (substations || []).find((item) => toId(item?.id) === targetId) || null
}

function isSubstationRowDisabled(row) {
  if (!row) {
    return false
  }
  if (row.deleted === true) {
    return true
  }
  if (row.is_active === false) {
    return true
  }
  const payload = row.payload || row
  if (payload?.is_active === false || payload?.deleted === true) {
    return true
  }
  return false
}

export function resolveSubstationForLogin(profile, substations = []) {
  if (!profile || isGlobalAdminProfile(profile)) {
    return { ok: true, substationId: '' }
  }

  const assignedId = toId(profile?.substation_id || profile?.substationId)
  if (!assignedId) {
    return { ok: false, reason: 'missing_substation' }
  }

  const row = findSubstationRow(substations, assignedId)
  if (!row) {
    return { ok: false, reason: 'substation_not_found' }
  }

  if (isSubstationRowDisabled(row)) {
    return { ok: false, reason: 'substation_disabled' }
  }

  return { ok: true, substationId: assignedId }
}

export function isSubstationAdminSetupRequired(profile) {
  if (!profile) {
    return false
  }
  if (normalizeAccessRole(profile?.role) !== 'substation_admin') {
    return false
  }
  return !resolveProfileIds(profile).substationId
}

export function resolveWorkspaceStateForProfile(
  profile,
  { substations = [], mappings = [], referenceReady = true, offlineLocalSingleUser = false } = {},
) {
  if (!profile || offlineLocalSingleUser || !referenceReady) {
    return WORKSPACE_STATES.READY
  }

  if (isGlobalAdminProfile(profile)) {
    return WORKSPACE_STATES.READY
  }

  if (!isSubstationAdminSetupRequired(profile)) {
    return WORKSPACE_STATES.READY
  }

  const allowedIds = getAllowedSubstationIdsForUser({ profile, substations, mappings })
  if (Array.isArray(allowedIds) && allowedIds.length > 0) {
    const allowedRows = (substations || []).filter((item) => allowedIds.includes(toId(item?.id)))
    const hasActiveAllowed = allowedRows.some((row) => !isSubstationRowDisabled(row))
    if (hasActiveAllowed) {
      return WORKSPACE_STATES.READY
    }
  }

  return WORKSPACE_STATES.SUBSTATION_SETUP_REQUIRED
}

export function validateUserWorkspaceAccess(
  profile,
  {
    substations = [],
    mappings = [],
    referenceReady = true,
    offlineLocalSingleUser = false,
    onSubstationSetupRequired = null,
    onSubstationAccessRemoved = null,
  } = {},
) {
  if (!profile) {
    throw new Error('Profile load zala nahi.')
  }

  if (offlineLocalSingleUser) {
    return profile
  }

  if (!referenceReady) {
    return profile
  }

  if (profile.deleted_at) {
    throw new Error(LOGIN_MESSAGES.DELETED)
  }

  const approvalStatus = String(profile.approval_status || '').trim().toLowerCase()
  if (approvalStatus === 'deleted') {
    throw new Error(LOGIN_MESSAGES.DELETED)
  }

  if (approvalStatus === 'pending') {
    throw new Error(LOGIN_MESSAGES.PENDING)
  }

  if (approvalStatus === 'rejected') {
    throw new Error(LOGIN_MESSAGES.DISABLED)
  }

  if (profile.is_active === false || approvalStatus === 'inactive' || approvalStatus === 'disabled') {
    throw new Error(LOGIN_MESSAGES.DISABLED)
  }

  if (approvalStatus && approvalStatus !== 'approved') {
    throw new Error(LOGIN_MESSAGES.DISABLED)
  }

  if (isGlobalAdminProfile(profile)) {
    return profile
  }

  const workspaceState = resolveWorkspaceStateForProfile(profile, {
    substations,
    mappings,
    referenceReady,
    offlineLocalSingleUser,
  })
  if (workspaceState === WORKSPACE_STATES.SUBSTATION_SETUP_REQUIRED) {
    onSubstationSetupRequired?.(profile)
    return profile
  }

  const assignedSubstationId = resolveProfileIds(profile).substationId
  const substationCheck = resolveSubstationForLogin(profile, substations)
  if (substationCheck.ok) {
    return profile
  }

  const allowedIds = getAllowedSubstationIdsForUser({ profile, substations, mappings })
  if (Array.isArray(allowedIds) && allowedIds.length > 0) {
    const allowedRows = (substations || []).filter((item) => allowedIds.includes(toId(item?.id)))
    const hasActiveAllowed = allowedRows.some((row) => !isSubstationRowDisabled(row))
    if (hasActiveAllowed) {
      return profile
    }
    if (allowedRows.length > 0) {
      onSubstationAccessRemoved?.(profile, {
        substation_id: assignedSubstationId || null,
        reason: 'substation_disabled',
      })
      throw new Error(LOGIN_MESSAGES.SUBSTATION_DISABLED)
    }
  }

  if (substationCheck.reason === 'substation_disabled') {
    onSubstationAccessRemoved?.(profile, {
      substation_id: assignedSubstationId || null,
      reason: 'substation_disabled',
    })
    throw new Error(LOGIN_MESSAGES.SUBSTATION_DISABLED)
  }

  if (substationCheck.reason === 'missing_substation') {
    throw new Error(LOGIN_MESSAGES.NO_SUBSTATION_ASSIGNED)
  }

  if (assignedSubstationId) {
    onSubstationAccessRemoved?.(profile, {
      substation_id: assignedSubstationId,
      reason: substationCheck.reason || 'substation_not_found',
    })
    throw new Error(LOGIN_MESSAGES.SUBSTATION_REMOVED)
  }

  throw new Error(LOGIN_MESSAGES.SUBSTATION_NOT_FOUND)
}
