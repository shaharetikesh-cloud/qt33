import {
  assertActorCanManageUsers,
  assertScopedAccess,
  corsPreflightResponse,
  getAdminClient,
  jsonResponse,
  loadActorProfile,
  verifyFirebaseTokenFromRequest,
} from '../_shared/auth.ts'
import { sendFirebaseEmailVerificationOob } from '../_shared/firebaseAdminAuth.ts'

type ResendVerificationBody = {
  userId?: string
  email?: string
}

function resolveTargetFirebaseUid(targetUser: {
  firebase_uid?: string | null
  auth_user_id?: string | null
}) {
  const firebaseUid = String(targetUser.firebase_uid || '').trim()
  if (firebaseUid) {
    return firebaseUid
  }
  return String(targetUser.auth_user_id || '').trim()
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return corsPreflightResponse()
  }

  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' })
  }

  try {
    const actorToken = await verifyFirebaseTokenFromRequest(request)
    const actor = await loadActorProfile(actorToken.uid)
    assertActorCanManageUsers(actor)

    const body = (await request.json()) as ResendVerificationBody
    const userId = String(body.userId || '').trim()
    const email = String(body.email || '').trim().toLowerCase()

    const admin = getAdminClient()
    let targetUser = null

    if (userId) {
      const { data, error } = await admin
        .from('profiles')
        .select('id, role, substation_id, email, firebase_uid, auth_user_id')
        .eq('id', userId)
        .maybeSingle()
      if (error) {
        return jsonResponse(400, { error: error.message })
      }
      targetUser = data
    } else if (email) {
      const { data, error } = await admin
        .from('profiles')
        .select('id, role, substation_id, email, firebase_uid, auth_user_id')
        .ilike('email', email)
        .maybeSingle()
      if (error) {
        return jsonResponse(400, { error: error.message })
      }
      targetUser = data
    } else {
      return jsonResponse(400, { error: 'userId or email is required.' })
    }

    if (!targetUser) {
      return jsonResponse(404, { error: 'Target user not found.' })
    }

    assertScopedAccess(actor, targetUser.substation_id, targetUser.role)

    const targetFirebaseUid = resolveTargetFirebaseUid(targetUser)
    if (!targetFirebaseUid) {
      return jsonResponse(400, {
        error: 'Target Firebase UID missing. Repair profile linkage first.',
      })
    }

    await sendFirebaseEmailVerificationOob(targetFirebaseUid)

    return jsonResponse(200, {
      ok: true,
      message: 'Verification email sent.',
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unauthorized request.'
    const status =
      message.includes('Cannot manage user') ||
      message.includes('cannot manage') ||
      message.includes('outside assigned substation')
        ? 403
        : 401
    return jsonResponse(status, { error: message })
  }
})
