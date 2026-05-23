type ServiceAccount = {
  project_id?: string
  client_email?: string
  private_key?: string
}

function parseServiceAccountJson(raw: string): ServiceAccount | null {
  const trimmed = String(raw || '').trim()
  if (!trimmed) {
    return null
  }
  try {
    const decoded = trimmed.startsWith('{') ? trimmed : atob(trimmed)
    return JSON.parse(decoded) as ServiceAccount
  } catch {
    return null
  }
}

function pemToArrayBuffer(pem: string) {
  const normalized = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '')
  const binary = atob(normalized)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes.buffer
}

async function signJwt(serviceAccount: ServiceAccount) {
  const email = String(serviceAccount.client_email || '').trim()
  const privateKey = String(serviceAccount.private_key || '').trim()
  if (!email || !privateKey) {
    throw new Error('Firebase service account email/private_key missing.')
  }

  const header = { alg: 'RS256', typ: 'JWT' }
  const now = Math.floor(Date.now() / 1000)
  const payload = {
    iss: email,
    sub: email,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
    scope: 'https://www.googleapis.com/auth/identitytoolkit',
  }

  const encoder = new TextEncoder()
  const encodedHeader = btoa(JSON.stringify(header)).replace(/=+$/g, '').replace(/\+/g, '-').replace(/\//g, '_')
  const encodedPayload = btoa(JSON.stringify(payload)).replace(/=+$/g, '').replace(/\+/g, '-').replace(/\//g, '_')
  const unsigned = `${encodedHeader}.${encodedPayload}`

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    encoder.encode(unsigned),
  )
  const signatureBytes = new Uint8Array(signature)
  let signatureBinary = ''
  for (let index = 0; index < signatureBytes.length; index += 1) {
    signatureBinary += String.fromCharCode(signatureBytes[index])
  }
  const encodedSignature = btoa(signatureBinary)
    .replace(/=+$/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')

  return `${unsigned}.${encodedSignature}`
}

export async function getFirebaseAdminAccessToken() {
  const serviceAccount = parseServiceAccountJson(
    Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON') || Deno.env.get('FIREBASE_SERVICE_ACCOUNT') || '',
  )
  const projectId =
    String(serviceAccount?.project_id || Deno.env.get('FIREBASE_PROJECT_ID') || '').trim()

  if (!serviceAccount || !projectId) {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_JSON and FIREBASE_PROJECT_ID are required for Firebase Admin operations.',
    )
  }

  const assertion = await signJwt(serviceAccount)
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })
  const payload = await response.json()
  if (!response.ok || !payload?.access_token) {
    throw new Error(payload?.error_description || payload?.error || 'Google OAuth token failed.')
  }

  return {
    accessToken: String(payload.access_token),
    projectId,
  }
}

export async function firebasePasswordMatchesEmail(
  email: string,
  password: string,
  firebaseWebApiKey: string,
) {
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseWebApiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: String(email || '').trim().toLowerCase(),
        password,
        returnSecureToken: false,
      }),
    },
  )
  return response.ok
}

export async function updateFirebaseUserPassword(localId: string, password: string) {
  const uid = String(localId || '').trim()
  if (!uid) {
    throw new Error('Target Firebase UID missing.')
  }

  const { accessToken, projectId } = await getFirebaseAdminAccessToken()
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        localId: uid,
        password,
      }),
    },
  )

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    const message = payload?.error?.message || `Firebase password update failed (${response.status}).`
    throw new Error(message)
  }
}

export async function sendFirebaseEmailVerificationOob(localId: string) {
  const uid = String(localId || '').trim()
  if (!uid) {
    throw new Error('Target Firebase UID missing.')
  }

  const { accessToken, projectId } = await getFirebaseAdminAccessToken()
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:sendOobCode`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        localId: uid,
        requestType: 'VERIFY_EMAIL',
      }),
    },
  )

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    const message =
      payload?.error?.message || `Firebase verification email failed (${response.status}).`
    throw new Error(message)
  }
}

export async function deleteFirebaseUserByUid(localId: string) {
  const uid = String(localId || '').trim()
  if (!uid) {
    return {
      firebaseDeleted: false,
      firebaseWarning: 'Target Firebase UID missing; skipped Auth delete.',
    }
  }

  try {
    const { accessToken, projectId } = await getFirebaseAdminAccessToken()
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:delete`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ localId: uid }),
      },
    )

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}))
      const message = payload?.error?.message || `Firebase delete failed (${response.status}).`
      return {
        firebaseDeleted: false,
        firebaseWarning: `${message} Delete UID ${uid} manually if needed.`,
      }
    }

    return { firebaseDeleted: true, firebaseWarning: '' }
  } catch (error) {
    return {
      firebaseDeleted: false,
      firebaseWarning:
        error instanceof Error
          ? `${error.message} Delete UID ${uid} manually if needed.`
          : `Firebase delete failed. Delete UID ${uid} manually if needed.`,
    }
  }
}
