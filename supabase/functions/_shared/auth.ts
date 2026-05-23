import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { verifyFirebaseIdToken } from './firebaseTokenVerify.ts'

export type ActorProfile = {
  id: string
  role: string
  substation_id: string | null
  firebase_uid: string | null
  auth_user_id: string | null
}

const MAIN_ADMIN_ROLES = new Set(['super_admin', 'main_admin', 'owner', 'admin'])

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-firebase-auth',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export function corsPreflightResponse() {
  return new Response(null, {
    status: 204,
    headers: corsHeaders,
  })
}

export function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  })
}

export function getAdminClient() {
  const url = Deno.env.get('SUPABASE_URL') || ''
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
  if (!url || !key) {
    throw new Error('Supabase service role env missing.')
  }
  return createClient(url, key)
}

export async function verifyFirebaseTokenFromRequest(request: Request) {
  let rawToken = String(request.headers.get('x-firebase-auth') || '').trim()
  if (!rawToken) {
    const authHeader = request.headers.get('Authorization') || ''
    rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim()
  }
  if (!rawToken) {
    throw new Error('Missing Firebase token (x-firebase-auth or Authorization).')
  }

  return verifyFirebaseIdToken(rawToken)
}

export async function loadActorProfile(uid: string) {
  const admin = getAdminClient()
  const byFirebase = await admin
    .from('profiles')
    .select('id, role, substation_id, firebase_uid, auth_user_id')
    .eq('firebase_uid', uid)
    .maybeSingle()

  if (byFirebase.error) {
    throw new Error(byFirebase.error.message)
  }

  if (byFirebase.data) {
    return byFirebase.data as ActorProfile
  }

  const byAuthUser = await admin
    .from('profiles')
    .select('id, role, substation_id, firebase_uid, auth_user_id')
    .eq('auth_user_id', uid)
    .maybeSingle()

  if (byAuthUser.error) {
    const message = String(byAuthUser.error.message || '')
    if (
      String(byAuthUser.error.code || '') === '22P02' &&
      message.toLowerCase().includes('invalid input syntax for type bigint')
    ) {
      // Legacy schema mismatch: auth_user_id is numeric in some environments.
      throw new Error('profiles.auth_user_id type mismatch. Run auth_user_id text migration.')
    }
    throw new Error(message)
  }

  if (!byAuthUser.data) {
    throw new Error('Actor profile missing.')
  }

  return byAuthUser.data as ActorProfile
}

export function assertActorCanManageUsers(actor: ActorProfile) {
  const role = String(actor.role || '').trim().toLowerCase()
  if (!MAIN_ADMIN_ROLES.has(role) && role !== 'substation_admin') {
    throw new Error('Only admins can manage users.')
  }
}

export function assertScopedAccess(
  actor: ActorProfile,
  targetSubstationId: string | null | undefined,
  targetRole: string,
) {
  const role = String(actor.role || '').trim().toLowerCase()
  if (MAIN_ADMIN_ROLES.has(role)) {
    return
  }

  if (role !== 'substation_admin') {
    throw new Error('Only admins can manage users.')
  }

  const normalizedTargetRole = String(targetRole || '').trim().toLowerCase()
  if (
    normalizedTargetRole === 'super_admin' ||
    normalizedTargetRole === 'substation_admin' ||
    normalizedTargetRole === 'main_admin' ||
    normalizedTargetRole === 'owner' ||
    normalizedTargetRole === 'admin'
  ) {
    throw new Error('Substation Admin cannot manage admin roles.')
  }

  const actorSubstation = String(actor.substation_id ?? '').trim()
  const targetSubstation = String(targetSubstationId ?? '').trim()
  if (!actorSubstation || actorSubstation !== targetSubstation) {
    throw new Error('Cannot manage user outside assigned substation.')
  }
}
