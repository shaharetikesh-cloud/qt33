import { waitForSupabaseAccessToken } from './authSession'
import { firebaseAuth } from './firebase'
import { idbPutRecord, idbSetMeta } from './indexedDb'
import { isLocalSqlMode } from './runtimeConfig'
import { supabase } from './supabase'
import { normalizeAccessRole, resolveProfileIds } from './substationAccess'
import { isUuidLike } from './substationIds'
import { toErpIdbRecord } from './dlrRecordNormalize'
import {
  querySubstationMaybeSingleWithIsActiveFallback,
  querySubstationsWithIsActiveFallback,
} from './substationSchemaFallback'
import { getNowIso } from './storageAdapter'

const BOOTSTRAP_CURSOR_FALLBACK = '1970-01-01T00:00:00.000Z'
const BOOTSTRAP_PAGE_SIZE = 300

function mapPublicSubstationRow(row, profile = null) {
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
    is_active: row.is_active !== false,
    substation_id: row.id,
    substationId: row.id,
    created_by_profile_id: row.created_by_profile_id || profileId,
    createdByProfileId: row.created_by_profile_id || profileId,
    created_by_auth_user_id: row.created_by_auth_user_id || authUserId,
    createdByAuthUserId: row.created_by_auth_user_id || authUserId,
    updated_at: row.updated_at || getNowIso(),
    updatedAt: row.updated_at || getNowIso(),
  }
}

async function ensureAuthToken() {
  const token = await waitForSupabaseAccessToken({ forceRefresh: false })
  return Boolean(token && firebaseAuth?.currentUser)
}

async function writeErpRowToIdb(row) {
  const idbRecord = toErpIdbRecord(row)
  if (!idbRecord) {
    return false
  }
  await idbPutRecord(String(row.scope || '').trim(), idbRecord)
  return true
}

export async function fetchSubstationByProfile(profile) {
  const substationId = String(profile?.substation_id || profile?.substationId || '').trim()
  if (!substationId || !supabase || !isUuidLike(substationId)) {
    return { substationId: '', record: null, source: 'none' }
  }

  const { data, error } = await querySubstationMaybeSingleWithIsActiveFallback(
    supabase,
    substationId,
    'id, name, code, division, location, updated_at, is_active',
    'id, name, code, division, location, updated_at',
    { context: 'bootstrap:substation-by-profile' },
  )

  if (error) {
    console.warn('[bootstrap:substation] public.substations lookup failed', {
      substationId,
      message: error.message,
    })
  }

  if (data?.id) {
    if (data.is_active === false) {
      return { substationId, record: { ...mapPublicSubstationRow(data, profile), is_active: false }, source: 'public.substations' }
    }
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

export async function fetchAllSubstationsFromCloud(profile) {
  if (!supabase) {
    return { substationsFetched: 0, errors: ['supabase-unavailable'] }
  }

  const errors = []
  let substationsFetched = 0

  const { data, error } = await querySubstationsWithIsActiveFallback(
    (includeIsActive) => {
      const columns = includeIsActive
        ? 'id, name, code, division, location, updated_at, is_active'
        : 'id, name, code, division, location, updated_at'
      return supabase.from('substations').select(columns).order('name')
    },
    { context: 'bootstrap:fetch-all-substations' },
  )

  if (error) {
    errors.push(error.message || 'substations-select-failed')
    return { substationsFetched, errors }
  }

  for (const row of data || []) {
    if (row.is_active === false) {
      continue
    }
    const payload = mapPublicSubstationRow(row, profile)
    if (!payload) {
      continue
    }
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
    substationsFetched += 1
  }

  return { substationsFetched, errors }
}

export async function pullErpRecordsBySubstationId(substationId, { reset = false } = {}) {
  if (!supabase || !substationId) {
    return { erpRecordsFetched: 0, idbRecordsWritten: 0, byScope: {}, errors: [] }
  }

  const byScope = {}
  const errors = []
  let erpRecordsFetched = 0
  let idbRecordsWritten = 0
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
      errors.push(error.message || 'substation-erp-pull-failed')
      break
    }

    if (!data?.length) {
      break
    }

    for (const row of data) {
      erpRecordsFetched += 1
      if (await writeErpRowToIdb(row)) {
        idbRecordsWritten += 1
        byScope[row.scope] = (byScope[row.scope] || 0) + 1
      }
    }

    cursor = data[data.length - 1].updated_at
    keepFetching = data.length === BOOTSTRAP_PAGE_SIZE
  }

  await idbSetMeta(`bootstrap_cursor:substation:${substationId}`, cursor)
  return { erpRecordsFetched, idbRecordsWritten, byScope, errors }
}

async function pullAllErpRecordsFromCloud() {
  const byScope = {}
  const errors = []
  let erpRecordsFetched = 0
  let idbRecordsWritten = 0
  let cursor = BOOTSTRAP_CURSOR_FALLBACK
  let keepFetching = true

  while (keepFetching) {
    const { data, error } = await supabase
      .from('erp_records')
      .select(
        'id, scope, payload, substation_id, deleted, updated_at, client_updated_at, updated_by, device_id, version',
      )
      .gt('updated_at', cursor)
      .order('updated_at', { ascending: true })
      .limit(BOOTSTRAP_PAGE_SIZE)

    if (error) {
      errors.push(error.message || 'all-erp-pull-failed')
      break
    }

    if (!data?.length) {
      break
    }

    for (const row of data) {
      erpRecordsFetched += 1
      if (await writeErpRowToIdb(row)) {
        idbRecordsWritten += 1
        byScope[row.scope] = (byScope[row.scope] || 0) + 1
      }
    }

    cursor = data[data.length - 1].updated_at
    keepFetching = data.length === BOOTSTRAP_PAGE_SIZE
  }

  await idbSetMeta('bootstrap_cursor:super_admin_all', cursor)
  return { erpRecordsFetched, idbRecordsWritten, byScope, errors }
}

async function pullSuperAdminWorkspace(profile) {
  const substationResult = await fetchAllSubstationsFromCloud(profile)
  const erpResult = await pullAllErpRecordsFromCloud()

  return {
    mode: 'super_admin_all_substations',
    substationsFetched: substationResult.substationsFetched,
    erpRecordsFetched: erpResult.erpRecordsFetched,
    idbRecordsWritten: erpResult.idbRecordsWritten,
    byScope: erpResult.byScope,
    errors: [...(substationResult.errors || []), ...(erpResult.errors || [])],
  }
}

export async function bootstrapCloudWorkspaceForProfile(profile, options = {}) {
  const force = options.force === true
  const ids = resolveProfileIds(profile)
  const role = normalizeAccessRole(profile?.role)
  const substationId = ids.substationId
  const isSuperAdmin = role === 'super_admin'

  console.info('[bootstrap:profile]', {
    profileId: ids.profileId,
    authUserId: ids.authUserId,
    role,
    substationId: substationId || null,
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

  let pullSummary = {
    mode: 'none',
    substationsFetched: 0,
    erpRecordsFetched: 0,
    idbRecordsWritten: 0,
    byScope: {},
    errors: [],
  }

  if (isSuperAdmin) {
    pullSummary = await pullSuperAdminWorkspace(profile)
    console.info('[bootstrap:substation]', {
      role: 'super_admin',
      substationsFetched: pullSummary.substationsFetched,
      note: 'all public.substations',
    })
  } else if (substationId) {
    const substationBootstrap = await fetchSubstationByProfile(profile)
    console.info('[bootstrap:substation]', {
      substationId: substationBootstrap.substationId,
      source: substationBootstrap.source,
      name: substationBootstrap.record?.name || '',
      found: Boolean(substationBootstrap.record),
    })

    const substationPull = await pullErpRecordsBySubstationId(substationId, { reset: force })
    pullSummary = {
      mode: 'substation_admin_filter',
      substationsFetched: substationBootstrap.record ? 1 : 0,
      erpRecordsFetched: substationPull.erpRecordsFetched,
      idbRecordsWritten: substationPull.idbRecordsWritten,
      byScope: substationPull.byScope,
      errors: substationPull.errors,
    }
  } else {
    pullSummary.errors.push('missing-substation-id-for-non-super-admin')
  }

  console.info('[bootstrap:cloud-pull]', {
    mode: pullSummary.mode,
    substationsFetched: pullSummary.substationsFetched,
    erpRecordsFetched: pullSummary.erpRecordsFetched,
    idbRecordsWritten: pullSummary.idbRecordsWritten,
    scopeCount: Object.keys(pullSummary.byScope || {}).length,
    errors: pullSummary.errors,
    byScope: pullSummary.byScope,
  })

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('qt33-cloud-bootstrap-complete', {
        detail: {
          profileId: ids.profileId,
          substationId: substationId || null,
          total: pullSummary.erpRecordsFetched,
          substationsFetched: pullSummary.substationsFetched,
        },
      }),
    )
  }

  return {
    ok: true,
    pull: pullSummary,
  }
}

export async function refreshFromCloudForProfile(profile) {
  return bootstrapCloudWorkspaceForProfile(profile, { force: true })
}
