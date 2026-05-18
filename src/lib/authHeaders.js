export function authHeader(token) {
  const value = String(token || '').trim()
  return value ? { Authorization: `Bearer ${value}` } : {}
}

export function normalizeAuthToken(token) {
  const value = String(token || '').trim()
  return value || null
}
