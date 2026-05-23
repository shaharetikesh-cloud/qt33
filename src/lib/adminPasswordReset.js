export const ADMIN_RESET_SUCCESS_MESSAGE =
  'Temporary password set in Firebase. User must change password on next login.'

const STUB_RESPONSE_MARKERS = [
  'Password reset request accepted',
  'Complete actual reset using secure backend admin API',
]

export function parseAdminResetPasswordResponse(data) {
  const payload = data && typeof data === 'object' ? data : {}

  if (payload.ok === true && payload.mustChangePassword === true) {
    return {
      ok: true,
      mustChangePassword: true,
      message: String(payload.message || ADMIN_RESET_SUCCESS_MESSAGE),
      idempotent: Boolean(payload.idempotent),
    }
  }

  const message = String(payload.message || payload.error || '').trim()
  if (STUB_RESPONSE_MARKERS.some((marker) => message.includes(marker))) {
    throw new Error(
      'Admin password reset is not fully deployed. Redeploy admin-reset-user-password edge function and retry.',
    )
  }

  throw new Error(message || 'Admin password reset failed.')
}
