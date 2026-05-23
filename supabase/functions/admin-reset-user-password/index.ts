import {
  assertActorCanManageUsers,
  assertScopedAccess,
  corsPreflightResponse,
  getAdminClient,
  jsonResponse,
  loadActorProfile,
  verifyFirebaseTokenFromRequest,
} from '../_shared/auth.ts'
import {
  firebasePasswordMatchesEmail,
  updateFirebaseUserPassword,
} from '../_shared/firebaseAdminAuth.ts'
import { validatePasswordStrength } from '../_shared/passwordValidation.ts'

type ResetPasswordBody = {
  userId?: string
  temporaryPassword?: string
}

const SUCCESS_MESSAGE =
  'Temporary password set in Firebase. User must change password on next login.'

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

    const body = (await request.json()) as ResetPasswordBody
    const userId = String(body.userId || '').trim()
    const temporaryPassword = String(body.temporaryPassword || '')
    if (!userId) {
      return jsonResponse(400, { error: 'userId is required.' })
    }

    try {
      validatePasswordStrength(temporaryPassword)
    } catch (validationError) {
      return jsonResponse(400, {
        error: validationError instanceof Error ? validationError.message : 'Invalid password.',
      })
    }

    const admin = getAdminClient()
    const { data: targetUser, error: targetError } = await admin
      .from('profiles')
      .select('id, role, substation_id, email, firebase_uid, auth_user_id')
      .eq('id', userId)
      .maybeSingle()

    if (targetError) {
      return jsonResponse(400, { error: targetError.message })
    }
    if (!targetUser) {
      return jsonResponse(404, { error: 'Target user not found.' })
    }

    assertScopedAccess(actor, targetUser.substation_id, targetUser.role)

    const firebaseWebApiKey = Deno.env.get('FIREBASE_WEB_API_KEY') || ''
    if (!firebaseWebApiKey) {
      throw new Error('FIREBASE_WEB_API_KEY missing.')
    }
    if (!targetUser.email) {
      return jsonResponse(400, {
        error: 'Target user email missing in profile.',
      })
    }

    const targetFirebaseUid = resolveTargetFirebaseUid(targetUser)
    if (!targetFirebaseUid) {
      return jsonResponse(400, {
        error: 'Target Firebase UID missing in profile.',
      })
    }

    // Idempotent: if the temp password already works, skip accounts:update but still
    // set must_change_password so the user is forced through /app/session.
    const passwordAlreadyMatches = await firebasePasswordMatchesEmail(
      targetUser.email,
      temporaryPassword,
      firebaseWebApiKey,
    )

    if (!passwordAlreadyMatches) {
      await updateFirebaseUserPassword(targetFirebaseUid, temporaryPassword)
    }

    const updatedAt = new Date().toISOString()
    const { error: profileUpdateError } = await admin
      .from('profiles')
      .update({
        must_change_password: true,
        updated_at: updatedAt,
      })
      .eq('id', userId)

    if (profileUpdateError) {
      return jsonResponse(500, {
        error: `Firebase password updated but profile flag failed: ${profileUpdateError.message}`,
      })
    }

    return jsonResponse(200, {
      ok: true,
      mustChangePassword: true,
      message: SUCCESS_MESSAGE,
      idempotent: passwordAlreadyMatches,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unauthorized request.'
    const status = message.includes('Cannot manage user') ||
        message.includes('cannot manage') ||
        message.includes('outside assigned substation')
      ? 403
      : 401
    return jsonResponse(status, { error: message })
  }
})
