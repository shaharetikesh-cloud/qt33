import {
  assertActorCanManageUsers,
  assertScopedAccess,
  getAdminClient,
  loadActorProfile,
  verifyFirebaseTokenFromRequest,
} from '../_shared/auth.ts'
import { insertDeletedUserTombstone } from '../_shared/deletedUsers.ts'
import { deleteFirebaseUserByUid } from '../_shared/firebaseAdminDelete.ts'
import { purgeUserRelatedData } from './purgeRelatedData.ts'

type DeleteUserBody = {
  userId?: string | number
  targetProfileId?: string | number
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const MAIN_ADMIN_ROLES = new Set(['super_admin', 'main_admin', 'owner', 'admin'])
const PROTECTED_TARGET_ROLES = new Set(['owner', 'super_admin', 'main_admin', 'admin'])

function corsJsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  })
}

function normalizeRole(role: string | null | undefined) {
  const normalized = String(role || '').trim().toLowerCase()
  if (normalized === 'admin') {
    return 'super_admin'
  }
  return normalized
}

function assertCanHardDeleteTarget(
  actor: { id: string | number; role?: string | null },
  target: { id: string | number; role?: string | null },
) {
  if (String(actor.id) === String(target.id)) {
    throw new Error('You cannot delete your own account from the Users page.')
  }

  const actorRole = normalizeRole(actor.role)
  const targetRole = normalizeRole(target.role)

  if (targetRole === 'owner' && actorRole !== 'owner') {
    throw new Error('Only an owner account can delete another owner.')
  }

  if (PROTECTED_TARGET_ROLES.has(targetRole) && !MAIN_ADMIN_ROLES.has(actorRole)) {
    throw new Error('Insufficient permission to delete this admin account.')
  }

  if (
    (targetRole === 'super_admin' || targetRole === 'main_admin') &&
    actorRole !== 'owner' &&
    actorRole !== 'super_admin' &&
    actorRole !== 'main_admin'
  ) {
    throw new Error('Insufficient permission to delete this admin account.')
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', {
      status: 200,
      headers: corsHeaders,
    })
  }

  if (request.method !== 'POST') {
    return corsJsonResponse(405, { error: 'Method not allowed' })
  }

  try {
    const actorToken = await verifyFirebaseTokenFromRequest(request)
    const actor = await loadActorProfile(actorToken.uid)
    assertActorCanManageUsers(actor)

    const body = (await request.json()) as DeleteUserBody
    const userId = String(body.targetProfileId ?? body.userId ?? '').trim()
    if (!userId) {
      return corsJsonResponse(400, { error: 'targetProfileId is required.' })
    }

    const admin = getAdminClient()
    const { data: targetUser, error: targetError } = await admin
      .from('profiles')
      .select(
        'id, role, substation_id, firebase_uid, auth_user_id, created_by_profile_id, parent_admin_id, deleted_by, email, username',
      )
      .eq('id', userId)
      .maybeSingle()

    if (targetError) {
      return corsJsonResponse(400, { error: targetError.message })
    }
    if (!targetUser) {
      return corsJsonResponse(404, { error: 'Target user not found.' })
    }

    assertScopedAccess(actor, targetUser.substation_id, targetUser.role)
    assertCanHardDeleteTarget(actor, targetUser)

    const { counts: relatedDeleted, warnings } = await purgeUserRelatedData(admin, targetUser)

    await insertDeletedUserTombstone(admin, {
      email: targetUser.email,
      username: targetUser.username,
      firebase_uid: targetUser.firebase_uid,
      auth_user_id: targetUser.auth_user_id,
      deleted_profile_id: targetUser.id,
      deleted_by_profile_id: actor.id,
      delete_reason: 'admin_hard_delete',
    })

    const { error: profileDeleteError } = await admin.from('profiles').delete().eq('id', targetUser.id)
    if (profileDeleteError) {
      return corsJsonResponse(400, { error: profileDeleteError.message })
    }

    const firebaseUid = String(targetUser.firebase_uid || targetUser.auth_user_id || '').trim()
    const firebaseResult = await deleteFirebaseUserByUid(firebaseUid)

    await admin.from('app_audit_events').insert({
      actor_id: actor.id,
      actor_email: actorToken.email || '',
      action: 'user_hard_deleted',
      context_json: {
        targetProfileId: targetUser.id,
        targetRole: targetUser.role,
        relatedDeleted,
        warnings,
        firebaseDeleted: firebaseResult.firebaseDeleted,
      },
    })

    return corsJsonResponse(200, {
      success: true,
      ok: true,
      profileDeleted: true,
      firebaseDeleted: firebaseResult.firebaseDeleted,
      firebaseWarning: firebaseResult.firebaseWarning || undefined,
      relatedDeleted,
      warnings: warnings.length ? warnings : undefined,
      message: 'User and related data permanently deleted.',
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unauthorized request.'
    if (message.includes('deleted_users table missing')) {
      return corsJsonResponse(400, { error: message })
    }
    const status =
      message.includes('cannot delete') ||
      message.includes('Insufficient permission') ||
      message.includes('Cannot manage') ||
      message.includes('Substation Admin')
        ? 403
        : 401
    return corsJsonResponse(status, { error: message })
  }
})
