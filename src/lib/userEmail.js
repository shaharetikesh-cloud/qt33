const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isValidRealEmail(value) {
  const email = String(value || '').trim().toLowerCase()
  return EMAIL_PATTERN.test(email)
}

/** Offline/local-only placeholder when no real email is supplied. */
export function buildPlaceholderEmail(username) {
  const normalized = String(username || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
  const safe = normalized || `user-${Date.now()}`
  return `${safe}@qt33.local`
}

/**
 * Resolve email for admin user create.
 * Connected mode requires a real email; @qt33.local only when allowPlaceholder is true.
 */
export function resolveCreateUserEmail(
  { email, username },
  { allowPlaceholder = false } = {},
) {
  const explicitEmail = String(email || '').trim().toLowerCase()
  if (isValidRealEmail(explicitEmail)) {
    return explicitEmail
  }

  const usernameValue = String(username || '').trim().toLowerCase()
  if (isValidRealEmail(usernameValue)) {
    return usernameValue
  }

  if (allowPlaceholder) {
    return buildPlaceholderEmail(usernameValue || explicitEmail)
  }

  throw new Error('Valid email required for connected user create.')
}
