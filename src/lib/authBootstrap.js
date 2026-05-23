import { bootstrapCloudWorkspaceForProfile, fetchSubstationByProfile } from './cloudBootstrap'
import { isLocalSqlMode } from './runtimeConfig'
import {
  isGlobalAdminProfile,
  loadSubstationsForAccessCheck,
  resolveWorkspaceStateForProfile,
  validateUserWorkspaceAccess,
  WORKSPACE_STATES,
} from './workspaceLifecycle'
import { isProfileSyncReady } from './syncEngine'
import { normalizeAccessRole, resolveProfileIds } from './substationAccess'
import { isUuidLike } from './substationIds'

function toId(value) {
  return String(value || '').trim()
}

function isDev() {
  return Boolean(import.meta.env?.DEV)
}

export function logAuthBootstrap(event, detail = {}) {
  if (!isDev()) {
    return
  }
  console.info(event, detail)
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
  if (payload?.is_active === false) {
    return true
  }
  if (payload?.deleted === true) {
    return true
  }
  return false
}

function findLocalSubstation(substations, substationId) {
  const targetId = toId(substationId)
  if (!targetId) {
    return null
  }
  return (substations || []).find((item) => toId(item?.id) === targetId) || null
}

export async function ensureSubstationReferenceForValidation(profile, accessContext = {}) {
  const substations = [...(accessContext.substations || [])]
  const mappings = accessContext.mappings || []

  if (!profile || isGlobalAdminProfile(profile)) {
    return { substations, mappings, foundCloudSubstation: null }
  }

  const substationId = toId(profile?.substation_id || profile?.substationId)
  if (!substationId) {
    return { substations, mappings, foundCloudSubstation: null }
  }

  const foundLocal = findLocalSubstation(substations, substationId)
  if (foundLocal) {
    return { substations, mappings, foundCloudSubstation: null, foundLocalSubstation: foundLocal }
  }

  if (!isLocalSqlMode || !isUuidLike(substationId)) {
    return { substations, mappings, foundCloudSubstation: null, foundLocalSubstation: null }
  }

  const cloudResult = await fetchSubstationByProfile(profile)
  if (cloudResult?.record?.id) {
    const nextSubstations = [...substations]
    const exists = nextSubstations.some((item) => toId(item?.id) === toId(cloudResult.record.id))
    if (!exists) {
      nextSubstations.push(cloudResult.record)
    }
    return {
      substations: nextSubstations,
      mappings,
      foundCloudSubstation: cloudResult.record,
      foundLocalSubstation: null,
      cloudSource: cloudResult.source,
    }
  }

  return { substations, mappings, foundCloudSubstation: null, foundLocalSubstation: null }
}

export function logSubstationValidation(profile, context = {}) {
  const ids = resolveProfileIds(profile)
  const role = normalizeAccessRole(profile?.role)
  const substationId = ids.substationId
  const foundLocal = findLocalSubstation(context.substations, substationId)
  const foundCloud = context.foundCloudSubstation || null
  const activeRow = foundLocal || foundCloud

  logAuthBootstrap('[auth:substation-validation]', {
    userId: ids.profileId || ids.authUserId,
    role,
    substation_id: substationId || null,
    foundLocalSubstation: Boolean(foundLocal),
    foundCloudSubstation: Boolean(foundCloud),
    isDisabled: isSubstationRowDisabled(activeRow),
    cloudSource: context.cloudSource || null,
  })
}

export async function runWorkspaceBootstrapForProfile(profile, options = {}) {
  if (!profile || !isLocalSqlMode) {
    return { ok: true, skipped: true }
  }

  logAuthBootstrap('[auth:workspace-bootstrap:start]', {
    userId: resolveProfileIds(profile).profileId,
    role: normalizeAccessRole(profile?.role),
    force: Boolean(options.force),
  })

  if (!isProfileSyncReady(profile)) {
    logAuthBootstrap('[auth:workspace-bootstrap:done]', { skipped: 'profile-not-sync-ready' })
    return { ok: true, skipped: true }
  }

  try {
    const result = await bootstrapCloudWorkspaceForProfile(profile, {
      force: Boolean(options.force),
    })
    logAuthBootstrap('[auth:workspace-bootstrap:done]', {
      ok: Boolean(result?.ok),
      reason: result?.reason || '',
      mode: result?.pull?.mode || '',
    })
    return result
  } catch (error) {
    logAuthBootstrap('[auth:workspace-bootstrap:done]', {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    })
    return { ok: false, error }
  }
}

export async function validateProfileWithWorkspaceReferences(profile, options = {}) {
  if (!profile) {
    throw new Error('Profile load zala nahi.')
  }

  let accessContext = await loadSubstationsForAccessCheck()
  if (options.runBootstrap !== false && isLocalSqlMode) {
    await runWorkspaceBootstrapForProfile(profile, { force: Boolean(options.forceBootstrap) })
    accessContext = await loadSubstationsForAccessCheck()
  }

  const enriched = await ensureSubstationReferenceForValidation(profile, accessContext)
  logSubstationValidation(profile, enriched)
  const validatedProfile = validateUserWorkspaceAccess(profile, {
    substations: enriched.substations,
    mappings: enriched.mappings,
    referenceReady: true,
  })
  const workspaceState = resolveWorkspaceStateForProfile(validatedProfile, {
    substations: enriched.substations,
    mappings: enriched.mappings,
    referenceReady: true,
  })
  if (workspaceState === WORKSPACE_STATES.SUBSTATION_SETUP_REQUIRED) {
    logAuthBootstrap('[auth:substation-setup-required]', {
      userId: resolveProfileIds(validatedProfile).profileId,
      role: normalizeAccessRole(validatedProfile?.role),
      workspaceState,
    })
  }
  return {
    profile: validatedProfile,
    workspaceState,
  }
}
