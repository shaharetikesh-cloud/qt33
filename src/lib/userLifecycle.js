/**
 * User lifecycle helpers — maps profiles + Firebase auth to recoverable states.
 * Reuses `approval_status`, `is_active`, and `email_verified` (no new schema).
 */

export const USER_LIFECYCLE_STATUS = {
  PENDING_VERIFICATION: 'pending_verification',
  PENDING_ADMIN_APPROVAL: 'pending_admin_approval',
  ACTIVE: 'active',
  DISABLED: 'disabled',
  REJECTED: 'rejected',
}

export const AUTH_MESSAGES = {
  PENDING_VERIFICATION:
    'Email verification pending. Check inbox/spam or ask Main Admin to approve or resend verification.',
  PENDING_ADMIN_APPROVAL:
    'Admin approval pending. Your account request was submitted — contact Main Admin.',
  PENDING_VERIFICATION_AND_APPROVAL:
    'Email verification or admin approval is pending. Contact Main Admin if you need access.',
  ACCOUNT_DISABLED: 'Your account has been disabled. Contact Main Admin.',
  ACCOUNT_REJECTED: 'Your account request was rejected. Contact Main Admin.',
  ACCOUNT_DELETED: 'This account has been deleted.',
  PROFILE_NOT_FOUND:
    'Account profile not found. Contact Main Admin to repair or approve your account.',
  SUBSTATION_NOT_ASSIGNED: 'No substation assigned to your account. Contact Main Admin.',
  PASSWORD_RESET_REQUIRED:
    'Password reset required. Use Forgot Password or ask Main Admin to reset your password.',
}

export const SIGNUP_MESSAGES = {
  SUCCESS:
    'Account request submitted. If verification email is not received, contact Main Admin.',
  SUCCESS_WITH_VERIFY_HINT:
    'Account request submitted. Verification email pathavla aahe (spam folder check kara). Email na milalyas Main Admin la contact kara.',
  ACCOUNT_REQUEST_EXISTS:
    'Account request already exists. Please ask Main Admin to approve or resend verification.',
  EMAIL_EXISTS_ACTIVE:
    'Ha email already register aahe. Krupaya Login kara kiwa Forgot Password vapra.',
  EMAIL_EXISTS_ORPHAN_AUTH:
    'Ha email already register aahe pan profile incomplete aahe. Main Admin la contact kara — te account repair karu shakatat.',
  USERNAME_TAKEN: 'Ha username already register aahe. Krupaya dusra username vapra.',
}

function normalizeEmail(value = '') {
  return String(value || '').trim().toLowerCase()
}

function normalizeApproval(value = '') {
  return String(value || '').trim().toLowerCase()
}

export function isProfileDeleted(profile = {}) {
  if (profile?.deleted_at) {
    return true
  }
  return normalizeApproval(profile?.approval_status) === 'deleted'
}

export function isAdminApproved(profile = {}) {
  const approval = normalizeApproval(profile?.approval_status)
  if (approval === 'rejected' || approval === 'deleted' || approval === 'disabled') {
    return false
  }
  if (approval === 'pending') {
    return false
  }
  if (approval && approval !== 'approved') {
    return false
  }
  return profile?.is_active !== false
}

export function isEmailVerifiedForProfile(profile = {}, { emailVerified = null } = {}) {
  if (emailVerified === true) {
    return true
  }
  if (profile?.email_verified === true) {
    return true
  }
  return false
}

/**
 * Admin-approved users may log in even if Firebase email is not verified yet.
 */
export function shouldAllowLoginWithoutEmailVerification(
  profile = {},
  { emailVerified = null } = {},
) {
  if (!profile || isProfileDeleted(profile)) {
    return false
  }
  if (isEmailVerifiedForProfile(profile, { emailVerified })) {
    return true
  }
  return isAdminApproved(profile)
}

export function deriveUserLifecycleStatus(profile = {}, { emailVerified = null } = {}) {
  if (!profile || isProfileDeleted(profile)) {
    return USER_LIFECYCLE_STATUS.DISABLED
  }

  const approval = normalizeApproval(profile?.approval_status)
  if (approval === 'rejected') {
    return USER_LIFECYCLE_STATUS.REJECTED
  }
  if (approval === 'pending') {
    return USER_LIFECYCLE_STATUS.PENDING_ADMIN_APPROVAL
  }
  if (!isAdminApproved(profile)) {
    if (profile?.is_active === false && !approval) {
      return USER_LIFECYCLE_STATUS.PENDING_ADMIN_APPROVAL
    }
    if (approval && approval !== 'approved') {
      return USER_LIFECYCLE_STATUS.PENDING_ADMIN_APPROVAL
    }
  }
  if (profile?.is_active === false || approval === 'disabled' || approval === 'inactive') {
    return USER_LIFECYCLE_STATUS.DISABLED
  }
  if (!isEmailVerifiedForProfile(profile, { emailVerified })) {
    return USER_LIFECYCLE_STATUS.PENDING_VERIFICATION
  }
  return USER_LIFECYCLE_STATUS.ACTIVE
}

/** Admin Users table — not used for login gates. */
export const ADMIN_LIFECYCLE_DISPLAY = {
  APPROVED_EMAIL_UNVERIFIED: 'Approved — email not verified (login allowed)',
}

/**
 * Friendly lifecycle label for Main Admin user list.
 * Approved + active + unverified is not shown as blocking "Pending verification".
 */
export function getAdminUserLifecycleDisplayLabel(profile = {}) {
  if (isAdminApproved(profile) && !isEmailVerifiedForProfile(profile)) {
    return ADMIN_LIFECYCLE_DISPLAY.APPROVED_EMAIL_UNVERIFIED
  }

  const status = deriveUserLifecycleStatus(profile)
  if (
    status === USER_LIFECYCLE_STATUS.PENDING_VERIFICATION &&
    shouldAllowLoginWithoutEmailVerification(profile)
  ) {
    return ADMIN_LIFECYCLE_DISPLAY.APPROVED_EMAIL_UNVERIFIED
  }

  return getLifecycleStatusLabel(status)
}

export function getLifecycleStatusLabel(status) {
  switch (status) {
    case USER_LIFECYCLE_STATUS.PENDING_VERIFICATION:
      return 'Pending verification'
    case USER_LIFECYCLE_STATUS.PENDING_ADMIN_APPROVAL:
      return 'Pending admin approval'
    case USER_LIFECYCLE_STATUS.ACTIVE:
      return 'Active'
    case USER_LIFECYCLE_STATUS.REJECTED:
      return 'Rejected'
    case USER_LIFECYCLE_STATUS.DISABLED:
      return 'Disabled'
    default:
      return status || '-'
  }
}

export function resolveLoginBlockMessage(profile, { emailVerified = null } = {}) {
  if (!profile) {
    return AUTH_MESSAGES.PROFILE_NOT_FOUND
  }
  if (isProfileDeleted(profile)) {
    return AUTH_MESSAGES.ACCOUNT_DELETED
  }

  const lifecycle = deriveUserLifecycleStatus(profile, { emailVerified })
  switch (lifecycle) {
    case USER_LIFECYCLE_STATUS.REJECTED:
      return AUTH_MESSAGES.ACCOUNT_REJECTED
    case USER_LIFECYCLE_STATUS.DISABLED:
      return AUTH_MESSAGES.ACCOUNT_DISABLED
    case USER_LIFECYCLE_STATUS.PENDING_ADMIN_APPROVAL:
      return AUTH_MESSAGES.PENDING_ADMIN_APPROVAL
    case USER_LIFECYCLE_STATUS.PENDING_VERIFICATION:
      if (shouldAllowLoginWithoutEmailVerification(profile, { emailVerified })) {
        return ''
      }
      return AUTH_MESSAGES.PENDING_VERIFICATION
    default:
      return ''
  }
}

export function assertLoginAllowedForProfile(profile, { emailVerified = null } = {}) {
  const blockMessage = resolveLoginBlockMessage(profile, { emailVerified })
  if (blockMessage) {
    throw new Error(blockMessage)
  }
  if (!shouldAllowLoginWithoutEmailVerification(profile, { emailVerified })) {
    throw new Error(AUTH_MESSAGES.PENDING_VERIFICATION)
  }
}

export function buildPublicSignupProfileRow({
  email,
  username,
  fullName,
  phone,
  firebaseUid,
  requestedRole = 'substation_admin',
}) {
  const createdAtIso = new Date().toISOString()
  return {
    email: normalizeEmail(email),
    username: String(username || '').trim().toLowerCase(),
    full_name: String(fullName || '').trim(),
    mobile: String(phone || '').trim(),
    role: requestedRole === 'substation_admin' ? 'substation_admin' : 'substation_admin',
    is_active: false,
    approval_status: 'pending',
    email_verified: false,
    firebase_uid: firebaseUid,
    auth_user_id: firebaseUid,
    updated_at: createdAtIso,
    created_at: createdAtIso,
  }
}

export function resolveExistingEmailSignupMessage(profile = null) {
  if (!profile) {
    return SIGNUP_MESSAGES.EMAIL_EXISTS_ORPHAN_AUTH
  }
  const approval = normalizeApproval(profile?.approval_status)
  if (approval === 'pending') {
    return SIGNUP_MESSAGES.ACCOUNT_REQUEST_EXISTS
  }
  const lifecycle = deriveUserLifecycleStatus(profile)
  if (
    lifecycle === USER_LIFECYCLE_STATUS.PENDING_ADMIN_APPROVAL ||
    lifecycle === USER_LIFECYCLE_STATUS.PENDING_VERIFICATION
  ) {
    return SIGNUP_MESSAGES.ACCOUNT_REQUEST_EXISTS
  }
  if (lifecycle === USER_LIFECYCLE_STATUS.ACTIVE) {
    return SIGNUP_MESSAGES.EMAIL_EXISTS_ACTIVE
  }
  return AUTH_MESSAGES.ACCOUNT_DISABLED
}

export function formatAuthError(error, context = 'login') {
  const code = String(error?.code || '').trim()
  const message = String(error?.message || error || '').trim()
  const lower = message.toLowerCase()

  if (code === 'auth/email-already-in-use' || lower.includes('already registered')) {
    return SIGNUP_MESSAGES.ACCOUNT_REQUEST_EXISTS
  }
  if (code === 'auth/user-not-found' || lower.includes('invalid login')) {
    return 'Email/username kiwa password chukicha aahe.'
  }
  if (code === 'auth/wrong-password' || lower.includes('wrong password')) {
    return 'Email/username kiwa password chukicha aahe.'
  }
  if (code === 'auth/too-many-requests') {
    return 'Khup prayatna zale. Thoda vel thamba ani punha try kara.'
  }
  if (lower.includes('email verify') || lower.includes('verification')) {
    return AUTH_MESSAGES.PENDING_VERIFICATION
  }
  if (lower.includes('pending approval') || lower.includes('pending admin')) {
    return AUTH_MESSAGES.PENDING_ADMIN_APPROVAL
  }
  if (lower.includes('disabled')) {
    return AUTH_MESSAGES.ACCOUNT_DISABLED
  }
  if (context === 'signup' && message) {
    return message
  }
  return message || 'Login/signup failed. Krupaya punha try kara.'
}

export function normalizeProfileEmail(profile = {}) {
  return {
    ...profile,
    email: normalizeEmail(profile.email),
  }
}
