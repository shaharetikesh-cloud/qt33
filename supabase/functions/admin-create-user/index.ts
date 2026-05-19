import { assertNotDeletedForCreate } from '../_shared/deletedUsers.ts'
import {
  assertActorCanManageUsers,
  assertScopedAccess,
  getAdminClient,
  jsonResponse,
  loadActorProfile,
  verifyFirebaseTokenFromRequest,
} from './auth.ts'
import {
  INVALID_SUBSTATION_MAPPING_MESSAGE,
  assertProfileSubstationIdForWrite,
  requiresProfileSubstation,
} from './substationIds.ts'

type CreateUserBody = {
  email?: string
  password?: string
  username?: string
  fullName?: string
  mobile?: string
  role?: string
  isActive?: boolean
  substationId?: string | null
  allowDelete?: boolean
}

type EmailVerificationResult = {
  sent: boolean
  method: 'VERIFY_EMAIL'
  message: string
}

function normalizeRole(role: string | undefined) {
  const normalized = String(role || 'normal_user').trim().toLowerCase()
  if (normalized === 'admin') return 'super_admin'
  if (normalized === 'user') return 'normal_user'
  if (normalized === 'substation_user') return 'normal_user'
  return normalized
}

async function sendFirebaseVerificationEmail(
  firebaseWebApiKey: string,
  idToken: string,
): Promise<EmailVerificationResult> {
  const sendResponse = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${firebaseWebApiKey}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requestType: 'VERIFY_EMAIL',
        idToken,
      }),
    },
  )

  const sendPayload = await sendResponse.json()
  if (sendResponse.ok) {
    return {
      sent: true,
      method: 'VERIFY_EMAIL',
      message: 'Verification email sent.',
    }
  }

  return {
    sent: false,
    method: 'VERIFY_EMAIL',
    message:
      sendPayload?.error?.message ||
      'User created. Send password setup or verification link manually from Firebase Console.',
  }
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' })
  }

  try {
    const actorToken = await verifyFirebaseTokenFromRequest(request)
    const actor = await loadActorProfile(actorToken.uid)
    assertActorCanManageUsers(actor)

    const body = (await request.json()) as CreateUserBody
    const role = normalizeRole(body.role)
    let substationId: string | null = null

    if (requiresProfileSubstation(role)) {
      try {
        substationId = assertProfileSubstationIdForWrite(
          body.substationId,
          'profiles.substation_id',
        )
      } catch (error) {
        const message =
          error instanceof Error && error.message === INVALID_SUBSTATION_MAPPING_MESSAGE
            ? error.message
            : 'Please select a valid substation.'
        return jsonResponse(400, { error: message })
      }
    }

    assertScopedAccess(actor, substationId === null ? null : String(substationId), role)

    const email = String(body.email || '').trim().toLowerCase()
    const password = String(body.password || '')
    if (!email || password.length < 8) {
      return jsonResponse(400, { error: 'Valid email and password(min 8) required.' })
    }

    if (email.endsWith('@qt33.local')) {
      return jsonResponse(400, {
        error: 'Connected user create requires a real email address, not @qt33.local.',
      })
    }

    const admin = getAdminClient()
    await assertNotDeletedForCreate(admin, {
      email,
      username: body.username,
    })

    const firebaseWebApiKey = Deno.env.get('FIREBASE_WEB_API_KEY') || ''
    if (!firebaseWebApiKey) {
      throw new Error('FIREBASE_WEB_API_KEY missing.')
    }

    const createFirebaseResponse = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${firebaseWebApiKey}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          password,
          returnSecureToken: true,
        }),
      },
    )

    const createFirebasePayload = await createFirebaseResponse.json()
    if (!createFirebaseResponse.ok || !createFirebasePayload?.localId) {
      return jsonResponse(400, {
        error: createFirebasePayload?.error?.message || 'Firebase create user failed.',
      })
    }

    let emailVerification: EmailVerificationResult = {
      sent: false,
      method: 'VERIFY_EMAIL',
      message: 'User created. Send verification link manually from Firebase Console.',
    }

    const idToken = String(createFirebasePayload.idToken || '')
    if (idToken) {
      emailVerification = await sendFirebaseVerificationEmail(firebaseWebApiKey, idToken)
    }

    const profileRow = {
      firebase_uid: createFirebasePayload.localId,
      auth_user_id: createFirebasePayload.localId,
      email,
      username: body.username || email,
      full_name: body.fullName || '',
      mobile: body.mobile || '',
      role,
      is_active: body.isActive !== false,
      substation_id: substationId,
      module_permissions: {
        modules: {
          employees: {
            delete: Boolean(body.allowDelete),
          },
        },
      },
    }

    const { data: user, error } = await admin
      .from('profiles')
      .insert(profileRow)
      .select('*')
      .single()

    if (error) {
      const message = String(error.message || '')
      if (message.toLowerCase().includes('bigint')) {
        return jsonResponse(400, { error: 'Please select a valid substation.' })
      }
      return jsonResponse(400, { error: message })
    }

    const successMessage = emailVerification.sent
      ? 'User created successfully. Verification email sent.'
      : `User created successfully. ${emailVerification.message}`

    return jsonResponse(200, {
      user,
      message: successMessage,
      emailVerification,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unauthorized request.'
    const status = message.includes('deleted by admin') ? 400 : 401
    return jsonResponse(status, { error: message })
  }
})
