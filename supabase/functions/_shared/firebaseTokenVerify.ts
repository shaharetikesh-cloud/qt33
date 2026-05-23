type FirebaseLookupResponse = {
  users?: Array<{
    localId: string
    email?: string
  }>
}

type FirebaseLookupError = {
  error?: {
    message?: string
    status?: string
  }
}

type FirebaseIdTokenClaims = {
  aud?: string
  iss?: string
  exp?: number
  sub?: string
  email?: string
}

export function normalizeFirebaseIdToken(raw: string) {
  let token = String(raw || '').trim()
  if (!token) {
    return ''
  }
  if (token.toLowerCase().startsWith('bearer ')) {
    token = token.slice(7).trim()
  }
  if (token.toLowerCase().startsWith('bearer ')) {
    token = token.slice(7).trim()
  }
  if (token.startsWith('sb_publishable_') || token.startsWith('sb_secret_')) {
    throw new Error('Invalid Firebase token: received Supabase key instead of Firebase ID token.')
  }
  const parts = token.split('.')
  if (parts.length !== 3) {
    throw new Error('Invalid Firebase token: expected JWT with 3 segments.')
  }
  return token
}

export function parseFirebaseIdTokenClaims(token: string): FirebaseIdTokenClaims | null {
  try {
    const payloadPart = token.split('.')[1]
    if (!payloadPart) {
      return null
    }
    const normalized = payloadPart.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    const json = atob(padded)
    return JSON.parse(json) as FirebaseIdTokenClaims
  } catch {
    return null
  }
}

export function resolveExpectedFirebaseProjectId() {
  const fromEnv = String(Deno.env.get('FIREBASE_PROJECT_ID') || '').trim()
  if (fromEnv) {
    return fromEnv
  }
  const raw = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON') || Deno.env.get('FIREBASE_SERVICE_ACCOUNT') || ''
  const trimmed = String(raw || '').trim()
  if (!trimmed) {
    return ''
  }
  try {
    const decoded = trimmed.startsWith('{') ? trimmed : atob(trimmed)
    const parsed = JSON.parse(decoded) as { project_id?: string }
    return String(parsed.project_id || '').trim()
  } catch {
    return ''
  }
}

function classifyLookupFailure(message: string, claims: FirebaseIdTokenClaims | null) {
  const normalized = message.toLowerCase()
  if (normalized.includes('expired') || normalized.includes('token expired')) {
    return 'expired token'
  }
  if (normalized.includes('audience') || normalized.includes('aud')) {
    return 'wrong audience'
  }
  if (normalized.includes('signature') || normalized.includes('invalid signature')) {
    return 'invalid signature'
  }
  if (normalized.includes('kid') || normalized.includes('key id')) {
    return 'missing kid'
  }
  if (normalized.includes('project') || normalized.includes('tenant')) {
    return 'project mismatch'
  }
  if (claims?.aud && claims?.iss) {
    const expectedProject = resolveExpectedFirebaseProjectId()
    if (expectedProject && claims.aud !== expectedProject) {
      return `project mismatch (token aud=${claims.aud}, expected ${expectedProject})`
    }
    const expectedIss = `https://securetoken.google.com/${claims.aud}`
    if (claims.iss !== expectedIss) {
      return `issuer mismatch (iss=${claims.iss})`
    }
  }
  if (normalized.includes('invalid') && normalized.includes('token')) {
    return 'invalid ID token'
  }
  return message || 'lookup failed'
}

function assertTokenClaimsMatchProject(claims: FirebaseIdTokenClaims | null) {
  if (!claims) {
    throw new Error('Invalid Firebase token: unable to decode JWT claims.')
  }

  const aud = String(claims.aud || '').trim()
  const iss = String(claims.iss || '').trim()
  if (!aud) {
    throw new Error('Invalid Firebase token: missing aud claim.')
  }

  const expectedIss = `https://securetoken.google.com/${aud}`
  if (iss && iss !== expectedIss) {
    throw new Error(`Invalid Firebase token: issuer mismatch (expected ${expectedIss}).`)
  }

  const expectedProject = resolveExpectedFirebaseProjectId()
  if (expectedProject && aud !== expectedProject) {
    throw new Error(
      `Invalid Firebase token: project mismatch (token aud=${aud}, expected ${expectedProject}).`,
    )
  }

  const exp = Number(claims.exp || 0)
  if (exp > 0 && exp * 1000 < Date.now() - 30_000) {
    throw new Error('Invalid Firebase token: expired token.')
  }
}

export async function verifyFirebaseIdToken(rawToken: string) {
  const token = normalizeFirebaseIdToken(rawToken)
  if (!token) {
    throw new Error('Missing Firebase token.')
  }

  const claims = parseFirebaseIdTokenClaims(token)
  assertTokenClaimsMatchProject(claims)

  const firebaseWebApiKey = Deno.env.get('FIREBASE_WEB_API_KEY') || ''
  if (!firebaseWebApiKey) {
    throw new Error('FIREBASE_WEB_API_KEY missing in edge function secrets.')
  }

  const verifyResponse = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseWebApiKey}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ idToken: token }),
    },
  )

  const payload = (await verifyResponse.json().catch(() => ({}))) as FirebaseLookupResponse &
    FirebaseLookupError

  if (!verifyResponse.ok) {
    const lookupMessage = String(payload?.error?.message || '').trim()
    const reason = classifyLookupFailure(lookupMessage, claims)
    const expectedProject = resolveExpectedFirebaseProjectId()
    const hint = expectedProject
      ? ` Check FIREBASE_WEB_API_KEY and FIREBASE_PROJECT_ID match Firebase project ${expectedProject} (securetoken.google.com/${expectedProject}).`
      : ' Check FIREBASE_WEB_API_KEY matches the Firebase project that issued the token.'
    throw new Error(`Invalid Firebase token: ${reason}.${hint}`)
  }

  const firebaseUser = payload.users?.[0]
  if (!firebaseUser?.localId) {
    throw new Error('Invalid Firebase token: user not found for token.')
  }

  return {
    uid: firebaseUser.localId,
    email: firebaseUser.email || claims?.email || '',
    projectId: String(claims?.aud || resolveExpectedFirebaseProjectId() || ''),
  }
}
