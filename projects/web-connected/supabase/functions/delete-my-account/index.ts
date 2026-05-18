import {
  getAdminClient,
  jsonResponse,
  loadActorProfile,
  verifyFirebaseTokenFromRequest,
} from '../_shared/auth.ts'

const ADMIN_ROLES = new Set(['super_admin', 'substation_admin', 'admin', 'main_admin', 'owner'])

function anonymizedLabel(profileId: string) {
  const suffix = profileId.replace(/-/g, '').slice(0, 8) || 'deleted'
  return `deleted-user-${suffix}`
}

async function deleteFirebaseAccount(idToken: string) {
  const firebaseWebApiKey = Deno.env.get('FIREBASE_WEB_API_KEY') || ''
  if (!firebaseWebApiKey) {
    throw new Error('FIREBASE_WEB_API_KEY missing.')
  }

  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${firebaseWebApiKey}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ idToken }),
    },
  )

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    throw new Error(
      payload?.error?.message || 'Firebase account delete failed. Try signing in again and retry.',
    )
  }
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' })
  }

  try {
    const authHeader = request.headers.get('Authorization') || ''
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''
    if (!idToken) {
      return jsonResponse(401, { error: 'Missing bearer token.' })
    }

    const actorToken = await verifyFirebaseTokenFromRequest(request)
    const actor = await loadActorProfile(actorToken.uid)
    const role = String(actor.role || '').trim().toLowerCase()

    if (ADMIN_ROLES.has(role)) {
      return jsonResponse(403, {
        error:
          'Admin accounts cannot be deleted from this screen. Contact support at shaharetikesh@gmail.com.',
      })
    }

    const admin = getAdminClient()
    const timestamp = new Date().toISOString()
    const anon = anonymizedLabel(actor.id)
    const ownerKeys = [actorToken.uid, actor.id].filter(Boolean)

    await admin
      .from('erp_records')
      .delete()
      .in('owner_user_id', ownerKeys)

    await admin
      .from('erp_records')
      .delete()
      .in('updated_by', ownerKeys)

    const { error: profileError } = await admin
      .from('profiles')
      .update({
        is_active: false,
        approval_status: 'deleted',
        deleted_at: timestamp,
        deleted_by: actor.id,
        email: `${anon}@deleted.qt33.local`,
        username: anon,
        full_name: 'Deleted User',
        mobile: null,
        must_change_password: false,
        email_verified: false,
        module_permissions: {},
        substation_id: null,
        updated_at: timestamp,
      })
      .eq('id', actor.id)

    if (profileError) {
      return jsonResponse(400, { error: profileError.message })
    }

    await admin.from('app_audit_events').insert({
      actor_id: actor.id,
      actor_email: actorToken.email || '',
      action: 'account_self_deleted',
      context_json: {
        profileId: actor.id,
        retentionNote: 'Backups may retain data up to 90 days.',
      },
    })

    await deleteFirebaseAccount(idToken)

    return jsonResponse(200, {
      ok: true,
      message: 'Your account deletion request has been completed.',
    })
  } catch (error) {
    return jsonResponse(401, {
      error: error instanceof Error ? error.message : 'Unauthorized request.',
    })
  }
})
