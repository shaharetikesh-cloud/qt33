import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AUTH_MESSAGES,
  SIGNUP_MESSAGES,
  USER_LIFECYCLE_STATUS,
  assertLoginAllowedForProfile,
  buildPublicSignupProfileRow,
  deriveUserLifecycleStatus,
  getAdminUserLifecycleDisplayLabel,
  isAdminApproved,
  resolveExistingEmailSignupMessage,
  resolveLoginBlockMessage,
  shouldAllowLoginWithoutEmailVerification,
} from '../src/lib/userLifecycle.js'
import { validateUserWorkspaceAccess } from '../src/lib/workspaceAccessGate.js'

test('public signup profile row is pending and inactive', () => {
  const row = buildPublicSignupProfileRow({
    email: 'Admin@Example.COM',
    username: 'SubAdmin1',
    fullName: 'Test Admin',
    phone: '9999999999',
    firebaseUid: 'firebase-uid-1',
  })
  assert.equal(row.email, 'admin@example.com')
  assert.equal(row.approval_status, 'pending')
  assert.equal(row.is_active, false)
  assert.equal(row.email_verified, false)
  assert.equal(deriveUserLifecycleStatus(row), USER_LIFECYCLE_STATUS.PENDING_ADMIN_APPROVAL)
})

test('same email signup message for pending profile', () => {
  const message = resolveExistingEmailSignupMessage({
    approval_status: 'pending',
    is_active: false,
    email_verified: false,
  })
  assert.equal(message, SIGNUP_MESSAGES.ACCOUNT_REQUEST_EXISTS)
})

test('unverified unapproved user cannot pass login gate', () => {
  const profile = {
    approval_status: 'pending',
    is_active: false,
    email_verified: false,
  }
  assert.equal(resolveLoginBlockMessage(profile), AUTH_MESSAGES.PENDING_ADMIN_APPROVAL)
  assert.throws(() => assertLoginAllowedForProfile(profile, { emailVerified: false }))
})

test('admin display label for approved unverified user is not blocking pending verification', () => {
  const profile = {
    approval_status: 'approved',
    is_active: true,
    email_verified: false,
  }
  const label = getAdminUserLifecycleDisplayLabel(profile)
  assert.match(label, /Approved.*email not verified/i)
  assert.doesNotMatch(label, /Pending verification/i)
})

test('admin-approved user may login without email verification', () => {
  const profile = {
    approval_status: 'approved',
    is_active: true,
    email_verified: false,
    role: 'substation_admin',
    substation_id: null,
    deleted_at: null,
  }
  assert.equal(isAdminApproved(profile), true)
  assert.equal(shouldAllowLoginWithoutEmailVerification(profile, { emailVerified: false }), true)
  assert.doesNotThrow(() => assertLoginAllowedForProfile(profile, { emailVerified: false }))
  assert.equal(
    deriveUserLifecycleStatus(profile, { emailVerified: false }),
    USER_LIFECYCLE_STATUS.PENDING_VERIFICATION,
  )
})

test('disabled user blocked at workspace validation', () => {
  const profile = {
    role: 'substation_admin',
    is_active: false,
    approval_status: 'approved',
    substation_id: '11111111-1111-4111-8111-111111111111',
  }
  assert.throws(
    () =>
      validateUserWorkspaceAccess(profile, {
        substations: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            name: 'SS',
            is_active: true,
          },
        ],
        referenceReady: true,
        offlineLocalSingleUser: false,
      }),
    /disabled/i,
  )
})

test('approved substation user with substation passes workspace gate', () => {
  const profile = {
    role: 'normal_user',
    is_active: true,
    approval_status: 'approved',
    substation_id: '11111111-1111-4111-8111-111111111111',
    email_verified: true,
  }
  const validated = validateUserWorkspaceAccess(profile, {
    substations: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'SS',
        is_active: true,
      },
    ],
    referenceReady: true,
    offlineLocalSingleUser: false,
  })
  assert.equal(validated.substation_id, profile.substation_id)
})

test('substation user without substation assignment is blocked', () => {
  assert.throws(
    () =>
      validateUserWorkspaceAccess(
        {
          role: 'normal_user',
          is_active: true,
          approval_status: 'approved',
          substation_id: null,
        },
        {
          substations: [],
          referenceReady: true,
          offlineLocalSingleUser: false,
        },
      ),
    /substation assigned/i,
  )
})

test('repair lifecycle recognizes pending admin after auth exists', () => {
  const profile = {
    approval_status: 'pending',
    is_active: false,
    email_verified: false,
    email: 'stuck@example.com',
  }
  assert.equal(deriveUserLifecycleStatus(profile), USER_LIFECYCLE_STATUS.PENDING_ADMIN_APPROVAL)
})
