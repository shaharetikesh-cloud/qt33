import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LOGIN_MESSAGES,
  WORKSPACE_STATES,
  isSubstationAdminSetupRequired,
  resolveWorkspaceStateForProfile,
  validateUserWorkspaceAccess,
} from '../src/lib/workspaceAccessGate.js'

const approvedSubstationAdminNoSubstation = {
  id: '42',
  role: 'substation_admin',
  is_active: true,
  approval_status: 'approved',
  substation_id: null,
  deleted_at: null,
}

const approvedSubstationAdminWithSubstation = {
  ...approvedSubstationAdminNoSubstation,
  substation_id: '11111111-1111-4111-8111-111111111111',
}

const activeSubstation = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Test SS',
  code: 'T1',
  is_active: true,
}

test('approved substation_admin with null substation_id passes validation (setup required)', () => {
  assert.equal(isSubstationAdminSetupRequired(approvedSubstationAdminNoSubstation), true)
  const profile = validateUserWorkspaceAccess(approvedSubstationAdminNoSubstation, {
    substations: [],
    mappings: [],
    referenceReady: true,
    offlineLocalSingleUser: false,
  })
  assert.equal(profile.id, '42')
  assert.equal(
    resolveWorkspaceStateForProfile(profile, {
      substations: [],
      mappings: [],
      referenceReady: true,
      offlineLocalSingleUser: false,
    }),
    WORKSPACE_STATES.SUBSTATION_SETUP_REQUIRED,
  )
})

test('super_admin does not require substation_id', () => {
  const profile = {
    id: '1',
    role: 'super_admin',
    is_active: true,
    approval_status: 'approved',
    substation_id: null,
  }
  assert.equal(isSubstationAdminSetupRequired(profile), false)
  validateUserWorkspaceAccess(profile, {
    substations: [],
    mappings: [],
    referenceReady: true,
    offlineLocalSingleUser: false,
  })
  assert.equal(
    resolveWorkspaceStateForProfile(profile, {
      substations: [],
      mappings: [],
      referenceReady: true,
      offlineLocalSingleUser: false,
    }),
    WORKSPACE_STATES.READY,
  )
})

test('substation_admin with missing linked substation throws access removed', () => {
  assert.throws(
    () =>
      validateUserWorkspaceAccess(approvedSubstationAdminWithSubstation, {
        substations: [],
        mappings: [],
        referenceReady: true,
        offlineLocalSingleUser: false,
      }),
    (error) => error.message === LOGIN_MESSAGES.SUBSTATION_REMOVED,
  )
})

test('substation_admin with active linked substation is ready', () => {
  const profile = validateUserWorkspaceAccess(approvedSubstationAdminWithSubstation, {
    substations: [activeSubstation],
    mappings: [],
    referenceReady: true,
    offlineLocalSingleUser: false,
  })
  assert.equal(profile.substation_id, approvedSubstationAdminWithSubstation.substation_id)
  assert.equal(
    resolveWorkspaceStateForProfile(profile, {
      substations: [activeSubstation],
      mappings: [],
      referenceReady: true,
      offlineLocalSingleUser: false,
    }),
    WORKSPACE_STATES.READY,
  )
})

test('inactive substation_admin is rejected before setup routing', () => {
  assert.throws(
    () =>
      validateUserWorkspaceAccess(
        { ...approvedSubstationAdminNoSubstation, is_active: false },
        {
          substations: [],
          mappings: [],
          referenceReady: true,
          offlineLocalSingleUser: false,
        },
      ),
    (error) => error.message === LOGIN_MESSAGES.DISABLED,
  )
})
