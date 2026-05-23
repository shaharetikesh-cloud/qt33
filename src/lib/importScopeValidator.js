import { isOfflineLocalSingleUserProfile } from './runtimeConfig'
import {
  canAccessSubstationForUser,
  getAllowedSubstationIdsForUser,
  normalizeAccessRole,
  resolveProfileIds,
} from './substationAccess'
import { normalizeText } from './importStableKeys'
import { isGlobalAdminProfile } from './workspaceLifecycle'

export const UNKNOWN_SUBSTATION_ACTIONS = {
  CREATE: 'create',
  MAP: 'map_to_existing',
  REJECT: 'reject',
}

/**
 * @typedef {object} ImportAccessContext
 * @property {object|null} profile
 * @property {string} role
 * @property {boolean} isOffline
 * @property {boolean} isGlobalAdmin
 * @property {string[]|null} allowedSubstationIds - null means all substations
 * @property {Map<string, string>} substationKeyToId
 * @property {Map<string, string>} substationIdToKey
 */

export function buildImportAccessContext(profile, workspace = {}, options = {}) {
  const substations = workspace.substations || []
  const mappings = workspace.userSubstationMappings || []
  const role = normalizeAccessRole(profile?.role)
  const isOffline =
    Boolean(options.offlineLocalSingleUser) || isOfflineLocalSingleUserProfile
  const isGlobalAdmin = isOffline || isGlobalAdminProfile(profile)
  const allowedSubstationIds = isOffline
    ? null
    : getAllowedSubstationIdsForUser({ profile, substations, mappings })

  const substationKeyToId = new Map()
  const substationIdToKey = new Map()

  for (const substation of substations) {
    const id = String(substation?.id || '').trim()
    if (!id) {
      continue
    }
    substationIdToKey.set(id, id)
    substationKeyToId.set(`id:${id}`, id)
    const code = normalizeText(substation?.code)
    const name = normalizeText(substation?.name)
    if (code) {
      substationKeyToId.set(`code:${code}`, id)
    }
    if (name) {
      substationKeyToId.set(`name:${name}`, id)
    }
  }

  return {
    profile,
    profileIds: resolveProfileIds(profile),
    role,
    isOffline,
    isGlobalAdmin,
    isSubstationAdmin: role === 'substation_admin',
    isNormalUser: role === 'substation_user',
    allowedSubstationIds,
    substations,
    mappings,
    substationKeyToId,
    substationIdToKey,
  }
}

export function canCreateUnknownSubstation(context) {
  if (!context) {
    return false
  }
  if (context.isOffline) {
    return true
  }
  return context.isGlobalAdmin || context.isSubstationAdmin
}

export function canRecreateDeletedMaster(context, { entityType = 'substation', substationId = '' } = {}) {
  if (!context) {
    return false
  }
  if (context.isOffline) {
    return true
  }
  if (context.isNormalUser) {
    return false
  }
  if (context.isGlobalAdmin) {
    return true
  }
  if (context.isSubstationAdmin) {
    if (entityType === 'substation') {
      return false
    }
    const targetId = String(substationId || '').trim()
    if (!targetId) {
      return false
    }
    if (context.allowedSubstationIds === null) {
      return true
    }
    return context.allowedSubstationIds.includes(targetId)
  }
  return false
}

export function resolveUnknownSubstationAction(context, { substationKey = '', substationId = '' } = {}) {
  const resolvedId = String(substationId || '').trim()
  if (resolvedId && context?.substationIdToKey?.has(resolvedId)) {
    return { action: UNKNOWN_SUBSTATION_ACTIONS.MAP, eligible: true, resolvedSubstationId: resolvedId }
  }

  const key = String(substationKey || '').trim()
  const mappedId = key ? context?.substationKeyToId?.get(key) : ''
  if (mappedId) {
    return { action: UNKNOWN_SUBSTATION_ACTIONS.MAP, eligible: true, resolvedSubstationId: mappedId }
  }

  if (context?.isOffline) {
    return { action: UNKNOWN_SUBSTATION_ACTIONS.CREATE, eligible: true, resolvedSubstationId: '' }
  }

  if (context?.isGlobalAdmin) {
    return {
      action: UNKNOWN_SUBSTATION_ACTIONS.CREATE,
      eligible: true,
      needsCreateConfirmation: true,
      resolvedSubstationId: '',
    }
  }

  if (context?.isSubstationAdmin && canCreateUnknownSubstation(context)) {
    return {
      action: UNKNOWN_SUBSTATION_ACTIONS.CREATE,
      eligible: true,
      needsCreateConfirmation: true,
      resolvedSubstationId: '',
    }
  }

  return { action: UNKNOWN_SUBSTATION_ACTIONS.REJECT, eligible: false, resolvedSubstationId: '' }
}

export function validateImportScope(context, {
  substationId = '',
  substationKey = '',
  moduleId = '',
  allowUnknownSubstation = false,
} = {}) {
  const issues = []
  const targetId = String(substationId || '').trim()
  const unknown = resolveUnknownSubstationAction(context, { substationKey, substationId: targetId })

  if (!targetId && !substationKey && moduleId !== 'settings_mappings' && moduleId !== 'notices') {
    issues.push({ code: 'missing_substation_ref', message: 'Substation reference missing.', severity: 'error' })
    return { ok: false, issues, unknown }
  }

  if (!targetId && substationKey && !unknown.resolvedSubstationId) {
    if (!allowUnknownSubstation && unknown.action === UNKNOWN_SUBSTATION_ACTIONS.REJECT) {
      issues.push({
        code: 'unknown_substation_blocked',
        message: 'Unknown substation is not allowed for this role.',
        severity: 'error',
        substationKey,
      })
      return { ok: false, issues, unknown }
    }
    if (unknown.needsCreateConfirmation) {
      issues.push({
        code: 'unknown_substation_needs_confirmation',
        message: 'Unknown substation requires create confirmation before apply.',
        severity: 'warning',
        substationKey,
      })
    }
    return { ok: issues.every((item) => item.severity !== 'error'), issues, unknown }
  }

  const effectiveId = unknown.resolvedSubstationId || targetId
  if (!effectiveId) {
    return { ok: issues.length === 0, issues, unknown }
  }

  if (context?.isOffline) {
    return { ok: true, issues, unknown: { ...unknown, resolvedSubstationId: effectiveId } }
  }

  if (context?.allowedSubstationIds === null) {
    return { ok: true, issues, unknown: { ...unknown, resolvedSubstationId: effectiveId } }
  }

  const allowed = canAccessSubstationForUser({
    profile: context.profile,
    substationId: effectiveId,
    substations: context.substations,
    mappings: context.mappings,
  })

  if (!allowed) {
    issues.push({
      code: 'substation_scope_denied',
      message: 'Record targets a substation outside allowed scope.',
      severity: 'error',
      substationId: effectiveId,
      moduleId,
    })
    return { ok: false, issues, unknown }
  }

  return { ok: true, issues, unknown: { ...unknown, resolvedSubstationId: effectiveId } }
}
