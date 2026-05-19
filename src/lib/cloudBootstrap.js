import { waitForSupabaseAccessToken } from './authSession'
import { firebaseAuth } from './firebase'
import { idbPutRecord, idbSetMeta } from './indexedDb'
import { isLocalSqlMode } from './runtimeConfig'
import { supabase } from './supabase'
import { normalizeAccessRole, resolveProfileIds } from './substationAccess'
import { isUuidLike } from './substationIds'
import { getNowIso } from './storageAdapter'

const BOOTSTRAP_CURSOR_FALLBACK = '1970-01-01T00:00:00.000Z'
const BOOTSTRAP_PAGE_SIZE = 300

const GLOBAL_PULL_SCOPES = [
  'attendance-sheets',
  'dlr-records',
  'feedback',
  'notices',
  'report-snapshots',
  'employees',
  'user-substation-mappings',
  'workspace-masters',
  'workspace-settings',
  'masters:motion',
  'masters:motion',
  'masters:motion',
  'masters:motion',
  'masters:motion',
  'masters:motion',
  'masters:divisions',
  'masters:feeders',
  'masters:batterySets',
  'masters:transformers',
  'substations',
  'audit-events',
  'asset-master',
  'asset-history',
]

function uniqueScopes() {
  return [
    'attendance-sheets',
    'dlr-records',
    'feedback',
    'notices',
    'report-snapshots',
    'employees',
    'user-substation-mappings',
    'workspace-masters',
    'workspace-settings',
    'masters:motion',
    'masters:motion',
    'masters:motion',
    'masters:motion',
    'masters:motion',
    'masters:divisions',
    'masters:feeders',
    'masters:batterySets',
    'masters:transformers',
    'substations',
    'audit-events',
    'asset-master',
    'asset-history',
  ]
}

function mapPublicSubstationRow(row, profile) {
  if (!row?.id) {
    return null
  }
  const authUserId = String(firebaseAuth?.currentUser?.uid || profile?.auth_user_id || '').trim()
  const profileId = String(profile?.id || '').trim()
  return {
    id: row.id,
    name: row.name || row.substation_name || '',
    code: row.code || '',
    division: row.division || '',
    location: row.location || '',
    substation_id: row.id,
    substationId: row.id,
    created_by_profile_id: profileId,
    createdByProfileId: profileId,
    created_by_auth_user_id: authUserId,
    createdByAuthUserId: authUserId,
    owner_profile_id: profileId,
    ownerProfileId: profileId,
    updated_at: row.updated_at || getNowIso(),
    updatedAt: row.updated_at || getNowIso(),
  }
}

async function ensureAuthToken() {
  const token = await waitForSupabaseAccessToken({ forceRefresh: false })
  return Boolean(token && firebaseAuth?.currentUser)
}

export async function fetchSubstationByProfile(profile) {
  const substationId = String(profile?.substation_id || profile?.substationId || '').trim()
  if (!substationId || !supabase || !isUuidLike(substationId)) {
    return { substationId: '', record: null, source: 'none' }
  }

  const { data, error } = await supabase
    .from('substations')
    .select('id, name, code, division, location, updated_at')
    .eq('id', substationId)
    .maybeSingle()

  if (error) {
    console.warn('[bootstrap:substation] public.substations lookup failed', {
      substationId,
      message: error.message,
    })
  }

  if (data?.id) {
    const payload = mapPublicSubstationRow(data, profile)
    await idbPutRecord('substations', {
      id: payload.id,
      payload,
      sync_status: 'synced',
      updated_at: payload.updated_at,
      client_updated_at: payload.updated_at,
      server_received_at: payload.updated_at,
      updated_by: payload.created_by_auth_user_id || '',
      version: 1,
      deleted: false,
    })
    return { substationId, record: payload, source: 'public.substations' }
  }

  const { data: erpRow, error: erpError } = await supabase
    .from('erp_records')
    .select('id, scope, payload, updated_at, client_updated_at, updated_by, version, deleted')
    .eq('scope', 'substations')
    .eq('id', substationId)
    .maybeSingle()

  if (erpError) {
    console.warn('[bootstrap:substation] erp_records substation lookup failed', {
      substationId,
      message: erpError.message,
    })
    return { substationId, record: null, source: 'missing' }
  }

  if (erpRow?.id && !erpRow.deleted) {
    const payload = {
      ...(erpRow.payload || {}),
      id: erpRow.id,
      substation_id: erpRow.id,
      substationId: erpRow.id,
    }
    await idbPutRecord('substations', {
      id: erpRow.id,
      payload,
      sync_status: 'synced',
      updated_at: erpRow.updated_at,
      client_updated_at: erpRow.client_updated_at || erpRow.updated_at,
      server_received_at: erpRow.updated_at,
      updated_by: erpRow.updated_by || '',
      version: Number(erpRow.version || 1),
      deleted: false,
    })
    return { substationId, record: payload, source: 'erp_records' }
  }

  return { substationId, record: null, source: 'missing' }
}

async function writeErpRowToIdb(row) {
  const scope = String(row.scope || '').trim()
  if (!scope) {
    return false
  }
  await idbPutRecord(scope, {
    id: row.id,
    payload: row.payload || {},
    sync_status: 'synced',
    updated_at: row.updated_at,
    client_updated_at: row.client_updated_at || row.updated_at,
    server_received_at: row.updated_at,
    updated_by: row.updated_by || '',
    device_id: row.device_id || '',
    version: Number(row.version || 1),
    deleted: Boolean(row.deleted),
  })
  return true
}

export async function pullErpRecordsBySubstationId(substationId, { reset = false } = {}) {
  if (!supabase || !substationId) {
    return { total: 0, byScope: {} }
  }

  const byScope = {}
  let total = 0
  let cursor = BOOTSTRAP_CURSOR_FALLBACK
  let keepFetching = true

  if (reset) {
    await idbSetMeta(`bootstrap_cursor:substation:${substationId}`, BOOTSTRAP_CURSOR_FALLBACK)
  }

  while (keepFetching) {
    const { data, error } = await supabase
      .from('erp_records')
      .select(
        'id, scope, payload, substation_id, deleted, updated_at, client_updated_at, updated_by, device_id, version',
      )
      .eq('substation_id', substationId)
      .gt('updated_at', cursor)
      .order('updated_at', { ascending: true })
      .limit(BOOTSTRAP_PAGE_SIZE)

    if (error) {
      console.warn('[bootstrap:cloud-pull] substation pull error', {
        substationId,
        message: error.message,
        status: error.status || error.code,
      })
      break
    }

    if (!data?.length) {
      break
    }

    for (const row of data) {
      if (await writeErpRowToIdb(row)) {
        byScope[row.scope] = (byScope[row.scope] || 0) + 1
        total += 1
      }
    }

    cursor = data[data.length - 1].updated_at
    keepFetching = data.length === BOOTSTRAP_PAGE_SIZE
  }

  await idbSetMeta(`bootstrap_cursor:substation:${substationId}`, cursor)
  return { total, byScope }
}

async function pullScopeFromCloud(scope, { reset = false } = {}) {
  let cursor = reset ? BOOTSTRAP_CURSOR_FALLBACK : BOOTSTRAP_CURSOR_FALLBACK
  let pulled = 0
  let keepFetching = true

  while (keepFetching) {
    const { data, error } = await supabase
      .from('erp_records')
      .select('id, scope, payload, deleted, updated_at, client_updated_at, updated_by, device_id, version')
      .eq('scope', scope)
      .gt('updated_at', cursor)
      .order('updated_at', { ascending: true })
      .limit(BOOTSTRAP_PAGE_SIZE)

    if (error) {
      console.warn('[bootstrap:cloud-pull] scope pull error', { scope, message: error.message })
      break
    }
    if (!data?.length) {
      break
    }
    for (const row of data) {
      if (await writeErpRowToIdb(row)) {
        pulled += 1
      }
    }
    cursor = data[data.length - 1].updated_at
    keepFetching = data.length === BOOTSTRAP_PAGE_SIZE
  }

  await idbSetMeta(`sync_cursor:${scope}`, cursor)
  return pulled
}

export async function bootstrapCloudWorkspaceForProfile(profile, options = {}) {
  const force = options.force === true
  const ids = resolveProfileIds(profile)
  const role = normalizeAccessRole(profile?.role)
  const substationId = ids.substationId

  console.info('[bootstrap:profile]', {
    profileId: ids.profileId,
    authUserId: ids.authUserId,
    role,
    substationId,
    force,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  })

  if (!profile || !isLocalSqlMode || !supabase) {
    return { ok: false, reason: 'unsupported' }
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, reason: 'offline' }
  }

  const hasToken = await ensureAuthToken()
  if (!hasToken) {
    return { ok: false, reason: 'no-auth-token' }
  }

  let substationBootstrap = { substationId, record: null, source: 'skipped' }
  if (substationId) {
    substationBootstrap = await fetchSubstationByProfile(profile)
    console.info('[bootstrap:substation]', {
      substationId: substationBootstrap.substationId,
      source: substationBootstrap.source,
      name: substationBootstrap.record?.name || '',
      found: Boolean(substationBootstrap.record),
    })
  }

  let pullSummary = { total: 0, byScope: {} }
  if (role === 'super_admin' && !substationId && force) {
    const byScope = {}
    let total = 0
    for (const scope of GLOBAL_PULL_SCOPES.filter((scope) => scope !== 'masters:motion')) {
      const count = await pullScopeFromCloud(scope, { reset: force })
      if (count > 0) {
        byScope[scope] = count
        total += count
      }
    }
    pullSummary = { total, byScope, mode: 'global-scopes' }
  } else if (substationId) {
    pullSummary = {
      ...(await pullErpRecordsBySubstationId(substationId, { reset: force })),
      mode: 'substation-filter',
    }
  }

  console.info('[bootstrap:cloud-pull]', {
    substationId,
    mode: pullSummary.mode || 'none',
    total: pullSummary.total,
    scopes: Object.keys(pullSummary.byScope || {}).length,
    byScope: pullSummary.byScope,
  })

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('qt33-cloud-bootstrap-complete', {
        detail: {
          profileId: ids.profileId,
          substationId,
          total: pullSummary.total,
        },
      }),
    )
  }

  return {
    ok: true,
    substation: substationBootstrap,
    pull: pullSummary,
  }
}

export async function refreshFromCloudForProfile(profile) {
  return bootstrapCloudWorkspaceForProfile(profile, { force: true })
}
