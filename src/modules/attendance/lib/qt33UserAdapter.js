/**
 * QT33 User Adapter — read-only bridge from QT33 auth context to Attendance module.
 *
 * Reads the logged-in user profile from QT33's AuthContext (useAuth) without
 * modifying any QT33 auth code. Falls back to a safe "no access" state when
 * data is unavailable.
 */

import { isGlobalAdminRole, isSubstationAdminRole, normalizeUserRole } from '../../../lib/rbac'
import { resolveProfileIds } from '../../../lib/substationAccess'

const EMPTY_CONTEXT = Object.freeze({
  ready: false,
  error: 'No QT33 session found',
  userId: '',
  email: '',
  role: '',
  isMainAdmin: false,
  isSubstationAdmin: false,
  substationId: '',
  substationName: '',
  createdBy: '',
  assignments: [],
})

/**
 * Builds a normalised Attendance user context from a QT33 AuthContext value.
 *
 * @param {object} authCtx - value returned by useAuth() in QT33 AuthContext
 * @returns {object}       - normalised context safe for the Attendance module
 */
export function buildAttendanceUserContext(authCtx) {
  if (!authCtx) {
    return { ...EMPTY_CONTEXT }
  }

  if (authCtx.loading || authCtx.authLoading || authCtx.profileLoading) {
    return { ...EMPTY_CONTEXT, error: '', loading: true }
  }

  const profile = authCtx.profile
  if (!profile) {
    return { ...EMPTY_CONTEXT }
  }

  const ids = resolveProfileIds(profile)
  const role = normalizeUserRole(profile.role)

  const substationId = ids.substationId || ''
  const substationName =
    profile.substation_name ||
    profile.substationName ||
    ''

  const mainAdmin = isGlobalAdminRole(profile.role)
  const substationAdmin = isSubstationAdminRole(profile.role)

  if (!mainAdmin && !substationId) {
    return {
      ready: true,
      error: 'No substation access assigned for Attendance.',
      userId: ids.authUserId || ids.profileId,
      email: ids.email,
      role,
      isMainAdmin: false,
      isSubstationAdmin: substationAdmin,
      substationId: '',
      substationName: '',
      createdBy: String(profile.created_by || profile.created_by_profile_id || ''),
      assignments: [],
    }
  }

  return {
    ready: true,
    error: '',
    loading: false,
    userId: ids.authUserId || ids.profileId,
    email: ids.email,
    role,
    isMainAdmin: mainAdmin,
    isSubstationAdmin: substationAdmin,
    substationId,
    substationName,
    createdBy: String(profile.created_by || profile.created_by_profile_id || ''),
    assignments: buildAssignments(profile),
  }
}

function buildAssignments(profile) {
  const substationId = String(profile.substation_id || profile.substationId || '').trim()
  if (!substationId) return []
  return [{ substationId }]
}

/**
 * React hook-compatible helper.
 * Accepts the full useAuth() return value and produces a stable context object.
 */
export function getAttendanceUser(authCtx) {
  return buildAttendanceUserContext(authCtx)
}
