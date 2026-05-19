import {
  getAdminClient,
  jsonResponse,
  verifyFirebaseTokenFromRequest,
} from '../_shared/auth.ts'

type ProfileRow = Record<string, unknown>

function normalizeEmail(value = '') {
  return String(value || '').trim().toLowerCase()
}

function normalizeUsername(value = '') {
  return String(value || '').trim().toLowerCase()
}

async function lookupProfile(
  admin: ReturnType<typeof getAdminClient>,
  { uid = '', email = '', username = '' } = {},
) {
  const authUid = String(uid || '').trim()
  const normalizedEmail = normalizeEmail(email)
  const normalizedUsername = normalizeUsername(username)

  if (authUid) {
    const byAuth = await admin.from('profiles').select('*').eq('auth_user_id', authUid).maybeSingle()
    if (byAuth.error) {
      throw new Error(byAuth.error.message)
    }
    if (byAuth.data) {
      return { profile: byAuth.data as ProfileRow, foundBy: 'auth_user_id' }
    }

    const byFirebase = await admin.from('profiles').select('*').eq('firebase_uid', authUid).maybeSingle()
    if (byFirebase.error) {
      throw new Error(byFirebase.error.message)
    }
    if (byFirebase.data) {
      return { profile: byFirebase.data as ProfileRow, foundBy: 'firebase_uid' }
    }
  }

  if (normalizedEmail) {
    const byEmail = await admin
      .from('profiles')
      .select('*')
      .ilike('email', normalizedEmail)
      .maybeSingle()
    if (byEmail.error) {
      throw new Error(byEmail.error.message)
    }
    if (byEmail.data) {
      return { profile: byEmail.data as ProfileRow, foundBy: 'email' }
    }
  }

  if (normalizedUsername) {
    const byUsername = await admin
      .from('profiles')
      .select('*')
      .ilike('username', normalizedUsername)
      .maybeSingle()
    if (byUsername.error) {
      throw new Error(byUsername.error.message)
    }
    if (byUsername.data) {
      return { profile: byUsername.data as ProfileRow, foundBy: 'username' }
    }
  }

  return { profile: null, foundBy: null }
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const intent = String(body?.intent || '').trim().toLowerCase()
    const admin = getAdminClient()

    if (intent === 'email_for_username') {
      const username = normalizeUsername(body?.username)
      if (!username) {
        return jsonResponse(400, { error: 'Username required.' })
      }
      const row = await admin
        .from('profiles')
        .select('email')
        .ilike('username', username)
        .maybeSingle()
      if (row.error) {
        return jsonResponse(500, { error: row.error.message })
      }
      if (!row.data?.email) {
        return jsonResponse(404, { error: 'Username not registered.' })
      }
      return jsonResponse(200, { email: String(row.data.email).trim().toLowerCase() })
    }

    const actor = await verifyFirebaseTokenFromRequest(request)
    const username = normalizeUsername(body?.username)
    const result = await lookupProfile(admin, {
      uid: actor.uid,
      email: actor.email || body?.email,
      username,
    })

    if (!result.profile) {
      return jsonResponse(404, { error: 'Profile not found.', foundBy: null })
    }

    return jsonResponse(200, {
      profile: result.profile,
      foundBy: result.foundBy,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Profile lookup failed.'
    const status = message.includes('Missing bearer') || message.includes('Invalid Firebase')
      ? 401
      : 500
    return jsonResponse(status, { error: message })
  }
})
