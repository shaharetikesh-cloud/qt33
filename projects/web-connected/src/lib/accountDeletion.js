import { deleteUser } from 'firebase/auth'
import { Preferences } from '@capacitor/preferences'
import { firebaseAuth } from './firebase'
import { supabase } from './supabase'
import { isMainAdminRole, isSubstationAdminRole } from './rbac'
import { idbClearOfflineStore } from './indexedDb'

export const ACCOUNT_DELETION_MESSAGE_KEY = 'qt33.accountDeletionComplete'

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
  const role = String(profile?.role || '').trim().toLowerCase()
  if (isMainAdminRole(role) || isSubstationAdminRole(role)) {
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
    window.sessionStorage.setItem(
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
    const message = window.sessionStorage.getItem(ACCOUNT_DELETION_MESSAGE_KEY) || ''
    window.sessionStorage.removeItem(ACCOUNT_DELETION_MESSAGE_KEY)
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

  const token = await user.getIdToken()

  if (supabase) {
    const { data, error } = await supabase.functions.invoke('delete-my-account', {
      body: {},
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })

    if (!error && data?.ok) {
      return data
    }

    if (error && !String(error.message || '').includes('Function not found')) {
      const edgeMessage =
        error?.context?.error ||
        error?.message ||
        (typeof data?.error === 'string' ? data.error : '')
      if (edgeMessage) {
        throw new Error(edgeMessage)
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
