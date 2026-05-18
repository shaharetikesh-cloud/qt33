export function getUserUsernameDisplay(user = {}) {
  return (
    String(user.username || '').trim() ||
    String(user.email || '').trim() ||
    String(user.firebase_uid || user.auth_user_id || '').trim() ||
    '-'
  )
}

export function getUserEmailDisplay(user = {}) {
  return String(user.email || '').trim() || '-'
}

export function getUserFullNameDisplay(user = {}) {
  return (
    String(user.full_name || user.display_name || '').trim() ||
    String(user.username || '').trim() ||
    '-'
  )
}

export function getUserMobileDisplay(user = {}) {
  return (
    String(user.mobile || user.phone || user.contact_no || '').trim() || '-'
  )
}
