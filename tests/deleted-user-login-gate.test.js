import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  ADMIN_DELETED_LOGIN_MESSAGE,
  ADMIN_DELETED_SIGNUP_MESSAGE,
  PROFILE_MISSING_LOGIN_MESSAGE,
  enforceLoginDeletedUserGate,
  enforceSignupDeletedUserGate,
  inspectDeletedUserGate,
} from '../src/lib/deletedUsers.js'

function read(file) {
  return fs.readFileSync(path.resolve(file), 'utf-8')
}

function mockSupabase(responses) {
  let callIndex = 0
  return {
    from() {
      return {
        select() {
          return this
        },
        ilike() {
          return this
        },
        eq() {
          return this
        },
        limit() {
          return this
        },
        maybeSingle: async () => {
          const next = responses[callIndex] || { data: null, error: null }
          callIndex += 1
          return next
        },
      }
    },
  }
}

test('login gate blocks when deleted_users tombstone matches', async () => {
  const supabase = mockSupabase([{ data: { id: 'tombstone-1' }, error: null }])
  await assert.rejects(
    () =>
      enforceLoginDeletedUserGate(supabase, {
        email: 'sawangimha@gmail.com',
        firebaseUid: 'ZxgkSN2EnOYbFt3jHGoZkRMWuDg1',
      }),
    new RegExp(ADMIN_DELETED_LOGIN_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  )
})

test('login gate blocks when deleted_users query errors', async () => {
  const permissionError = {
    data: null,
    error: { message: 'permission denied for table deleted_users', code: '42501' },
  }
  const supabase = mockSupabase([permissionError, permissionError, permissionError, permissionError])
  await assert.rejects(
    () =>
      enforceLoginDeletedUserGate(supabase, {
        email: 'sawangimha@gmail.com',
        firebaseUid: 'ZxgkSN2EnOYbFt3jHGoZkRMWuDg1',
      }),
    new RegExp(ADMIN_DELETED_LOGIN_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  )
})

test('inspectDeletedUserGate unavailable when deleted_users table missing', async () => {
  const missingTable = {
    data: null,
    error: { message: 'relation "deleted_users" does not exist', code: '42P01' },
  }
  const supabase = mockSupabase([missingTable, missingTable, missingTable, missingTable])
  const gate = await inspectDeletedUserGate(supabase, {
    email: 'user@example.com',
    firebaseUid: 'uid-1',
    authUserId: 'uid-1',
  })
  assert.equal(gate.status, 'unavailable')
})

test('login and signup gates block when deleted_users table is unavailable', async () => {
  const missingTable = {
    data: null,
    error: { message: 'relation "deleted_users" does not exist', code: '42P01' },
  }
  await assert.rejects(
    () => enforceLoginDeletedUserGate(mockSupabase([missingTable]), { email: 'user@example.com' }),
    new RegExp(ADMIN_DELETED_LOGIN_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  )
  await assert.rejects(
    () => enforceSignupDeletedUserGate(mockSupabase([missingTable]), { email: 'user@example.com' }),
    new RegExp(ADMIN_DELETED_SIGNUP_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  )
})

test('signup gate blocks on tombstone or failed tombstone query', async () => {
  const blocked = mockSupabase([{ data: { id: 'tombstone-1' }, error: null }])
  await assert.rejects(
    () => enforceSignupDeletedUserGate(blocked, { email: 'sawangimha@gmail.com' }),
    new RegExp(ADMIN_DELETED_SIGNUP_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  )

  const failed = mockSupabase([
    { data: null, error: { message: 'deleted_users table missing in schema cache' } },
  ])
  await assert.rejects(
    () => enforceSignupDeletedUserGate(failed, { email: 'sawangimha@gmail.com' }),
    new RegExp(ADMIN_DELETED_SIGNUP_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  )
})

test('inspectDeletedUserGate clear when queries succeed with no match', async () => {
  const supabase = mockSupabase([
    { data: null, error: null },
    { data: null, error: null },
  ])
  const gate = await inspectDeletedUserGate(supabase, {
    email: 'new-user@example.com',
    firebaseUid: 'firebase-uid-1',
    authUserId: 'firebase-uid-1',
  })
  assert.equal(gate.status, 'clear')
})

test('localApi login resolve must not auto-insert profiles', () => {
  const localApi = read('src/lib/localApi.js')
  assert.equal(/ensureProfileForFirebaseUser/.test(localApi), false)
  assert.match(localApi, /async function resolveProfileForFirebaseLogin/)
  assert.match(localApi, /assertLoginProfile/)

  const resolveBlock = localApi.slice(
    localApi.indexOf('async function resolveProfileForFirebaseLogin'),
    localApi.indexOf('async function applySubstationAdminSessionRepair'),
  )
  assert.equal(/\.insert\(/.test(resolveBlock), false)
  assert.equal(/\.upsert\(/.test(resolveBlock), false)
  assert.equal(/normal_user/.test(resolveBlock), false)
})
