import { supabase } from './supabase'

function isAdminFunctionsEnabled() {
  return String(import.meta.env.VITE_SUPABASE_ADMIN_FUNCTIONS || '').toLowerCase() === 'true'
}

async function invokeAdminDeleteUser(userId) {
  if (!supabase) {
    throw new Error('Supabase not configured.')
  }
  const { data, error } = await supabase.functions.invoke('admin-delete-user', {
    body: { userId },
  })
  if (error) {
    throw error
  }
  if (data?.error) {
    throw new Error(String(data.error))
  }
  return data || {}
}

/**
 * Hard-delete a user profile, related DB rows, and Firebase Auth when configured.
 * Requires VITE_SUPABASE_ADMIN_FUNCTIONS=true and deployed admin-delete-user function.
 */
export async function adminHardDeleteUser(userId, actor = null) {
  if (!userId) {
    throw new Error('User id required for delete.')
  }
  if (actor && String(actor.id) === String(userId)) {
    throw new Error('You cannot delete your own account from the Users page.')
  }
  if (!isAdminFunctionsEnabled()) {
    throw new Error(
      'Set VITE_SUPABASE_ADMIN_FUNCTIONS=true and deploy admin-delete-user edge function.',
    )
  }
  return invokeAdminDeleteUser(userId)
}
