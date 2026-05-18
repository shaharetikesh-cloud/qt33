import { deleteUser } from 'firebase/auth'
import { Preferences } from '@capacitor/preferences'
import { authHeader } from './authHeaders'
import { firebaseAuth } from './firebase'
import { supabase } from './supabase'
import { isAdminRole } from './rbac'
import { idbClearOfflineStore } from './indexedDb'

export const ACCOUNT_DELETION_MESSAGE_KEY = 'qt33.accountDeletionComplete'
const DELETE_ACCOUNT_FUNCTION_NAME = 'delete-my-account'

function getSupabaseProjectUrl() {
  return String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '')
}

export function getDeleteAccountFunctionUrl() {
  const projectUrl = getSupabaseProjectUrl()
  if (!projectUrl) {
    return ''
  }
  return `${projectUrl}/functions/v1/${DELETE_ACCOUNT_FUNCTION_NAME}`
}

function getSupabaseAnonKey() {
  return String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()
}

function extractEdgeFunctionErrorMessage(error, data) {
  if (typeof data?.error === 'string' && data.error) {
    return data.error
  }

  if (error?.context?.error) {
    return String(error.context.error)
  }

  if (error?.message) {
    return String(error.message)
  }

  return ''
}

function shouldUseClientFallback(error) {
  const message = String(error?.message || '').toLowerCase()
  return (
    message.includes('function not found') ||
    message.includes('failed to send a request to the edge function') ||
    message.includes('load failed')
  )
}

async function invokeDeleteMyAccountEdgeFunction(firebaseIdToken) {
  const functionUrl = getDeleteAccountFunctionUrl()
  const anonKey = getSupabaseAnonKey()

  if (!functionUrl) {
    throw new Error('VITE_SUPABASE_URL missing. Cannot call delete-my-account edge function.')
  }

  if (!anonKey) {
    throw new Error('VITE_SUPABASE_ANON_KEY missing. Cannot call delete-my-account edge function.')
  }

  const response = await fetch(functionUrl, {
    method: 'POST',
    headers: {
      ...authHeader(firebaseIdToken),
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  })

  let payload = {}
  try {
    payload = await response.json()
  } catch {
    payload = {}
  }

  if (!response.ok) {
    throw new Error(
      payload?.error ||
        `Account delete failed (${response.status}). Check delete-my-account edge function deploy.`,
    )
  }

  if (!payload?.ok) {
    throw new Error(payload?.error || 'Account delete failed.')
  }

  return payload
}

const PREFERENCE_KEYS = [
  'unified.workspace.sidebarCollapsed',
  'unified.workspace.navGroups',
  'unified.workspace.preferredSubstationId',
  'unified.workspace.expanded',
  'unified.workspace.reportPreviewLayout',
  'unified.dailyLog.kpiVisible',
  'unified.workspace.uiTheme',
  'qt33-visitor-key',
  'umsw.deviceId',
]

function anonymizedLabel(profileId) {
  const suffix = String(profileId || 'deleted')
    .replace(/-/g, '')
    .slice(0, 8)
  return `deleted-user-${suffix || 'deleted'}`
}

function assertSelfDeleteAllowed(profile) {
  if (isAdminRole(profile?.role)) {
    throw new Error(
      'Admin accounts cannot be deleted from this screen. Contact support at shaharetikesh@gmail.com.',
    )
  }
}

async function purgeOwnedErpRecords(ownerKeys) {
  if (!supabase || !ownerKeys.length) {
    return
  }

  await supabase.from('erp_records').delete().in('owner_user_id', ownerKeys)
  await supabase.from('erp_records').delete().in('updated_by', ownerKeys)
}

async function softDeleteProfile(profile, firebaseUid) {
  if (!supabase || !profile?.id) {
    throw new Error('Profile unavailable for account deletion.')
  }

  const timestamp = new Date().toISOString()
  const anon = anonymizedLabel(profile.id)

  const { error } = await supabase
    .from('profiles')
    .update({
      is_active: false,
      approval_status: 'deleted',
      deleted_at: timestamp,
      deleted_by: profile.id,
      email: `${anon}@deleted.qt33.local`,
      username: anon,
      full_name: 'Deleted User',
      mobile: null,
      must_change_password: false,
      email_verified: false,
      module_permissions: {},
      substation_id: null,
      updated_at: timestamp,
    })
    .eq('id', profile.id)

  if (error) {
    throw error
  }

  const ownerKeys = [firebaseUid, profile.id].filter(Boolean)
  await purgeOwnedErpRecords(ownerKeys)

  await supabase.from('app_audit_events').insert({
    actor_id: profile.id,
    actor_email: profile.email || '',
    action: 'account_self_deleted',
    context_json: {
      profileId: profile.id,
      source: 'client-fallback',
    },
  })
}

async function deleteFirebaseUserAccount() {
  const user = firebaseAuth?.currentUser
  if (!user) {
    return
  }

  try {
    await deleteUser(user)
  } catch (error) {
    if (error?.code === 'auth/requires-recent-login') {
      throw new Error(
        'Security sathi punha login karun account delete kara. Session juna asla tar logout/login kara.',
      )
    }
    throw error
  }
}

export async function clearUserLocalData() {
  if (typeof window !== 'undefined') {
    for (const key of PREFERENCE_KEYS) {
      try {
        window.localStorage.removeItem(key)
      } catch {
        // Ignore storage failures.
      }
    }

    try {
      window.sessionStorage.clear()
    } catch {
      // Ignore storage failures.
    }
  }

  try {
    await Preferences.clear()
  } catch {
    // Ignore when Capacitor preferences are unavailable.
  }

  await idbClearOfflineStore()
}

export function stashAccountDeletionSuccessMessage() {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(
      ACCOUNT_DELETION_MESSAGE_KEY,
      'Your account deletion request has been completed.',
    )
  } catch {
    // Ignore storage failures.
  }
}

export function consumeAccountDeletionSuccessMessage() {
  if (typeof window === 'undefined') {
    return ''
  }

  try {
    const message = window.localStorage.getItem(ACCOUNT_DELETION_MESSAGE_KEY) || ''
    window.localStorage.removeItem(ACCOUNT_DELETION_MESSAGE_KEY)
    return message
  } catch {
    return ''
  }
}

export async function deleteMyAccount(profile) {
  const user = firebaseAuth?.currentUser
  if (!user) {
    throw new Error('Login required aahe.')
  }

  assertSelfDeleteAllowed(profile)

  const token = String((await user.getIdToken(true)) || '').trim()
  if (!token) {
    throw new Error('Login session not ready. Please try again.')
  }

  try {
    return await invokeDeleteMyAccountEdgeFunction(token)
  } catch (edgeError) {
    if (!shouldUseClientFallback(edgeError)) {
      throw edgeError
    }
  }

  if (supabase) {
    try {
      const invokeHeaders = authHeader(token)
      const { data, error } = await supabase.functions.invoke(DELETE_ACCOUNT_FUNCTION_NAME, {
        body: {},
        headers: Object.keys(invokeHeaders).length ? invokeHeaders : undefined,
      })

      if (!error && data?.ok) {
        return data
      }

      const edgeMessage = extractEdgeFunctionErrorMessage(error, data)
      if (edgeMessage && !shouldUseClientFallback(error)) {
        throw new Error(edgeMessage)
      }
    } catch (invokeError) {
      if (!shouldUseClientFallback(invokeError)) {
        throw invokeError
      }
    }
  }

  await softDeleteProfile(profile, user.uid)
  await deleteFirebaseUserAccount()

  return {
    ok: true,
    message: 'Your account deletion request has been completed.',
  }
}

export function isDeletedProfile(profile) {
  if (!profile) {
    return false
  }

  if (profile.deleted_at) {
    return true
  }

  return String(profile.approval_status || '').trim().toLowerCase() === 'deleted'
}

export function canSelfDeleteAccount(role) {
  return !isAdminRole(role)
}
