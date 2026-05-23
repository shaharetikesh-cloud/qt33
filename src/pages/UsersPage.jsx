import { startTransition, useEffect, useMemo, useRef, useState } from 'react'
import AdminDeleteUserModal from '../components/AdminDeleteUserModal'
import { useAuth } from '../context/AuthContext'
import { adminHardDeleteUser } from '../lib/adminDeleteUser'
import { alertDetailSaved } from '../lib/detailSavedAlert'
import {
  ensureSubstationAdminReadyForUserCreate,
  linkSubstationAdminToSubstation,
  localListSubstationsForProfiles,
  repairAllSubstationAdminProfiles,
} from '../lib/localApi'
import {
  ROLE_KEYS,
  getAssignableRolesForActor,
  getDefaultUserFormState,
  getRoleLabel,
  isSubstationAdminRole,
} from '../lib/rbac'
import {
  formatUserManagementError,
  isValidUuid,
  requiresProfileSubstation,
  resolveActorProfileSubstationId,
  resolveProfileSubstationIdForSubmit,
} from '../lib/substationIds'
import { isValidRealEmail } from '../lib/userEmail'
import { isOfflineLocalSingleUserProfile } from '../lib/runtimeConfig'
import {
  buildSubstationNameMap,
  getSubstationDisplayName,
  getSubstationLabel,
} from '../lib/substationDisplay'
import {
  buildCreatedSubstationMap,
  fetchSubstationsForCreatorLookup,
  getUserSubstationStatus,
} from '../lib/profileSubstationCreated'
import {
  getUserEmailDisplay,
  getUserFullNameDisplay,
  getUserMobileDisplay,
  getUserUsernameDisplay,
} from '../lib/userDisplay'
import {
  deriveUserLifecycleStatus,
  getAdminUserLifecycleDisplayLabel,
  USER_LIFECYCLE_STATUS,
} from '../lib/userLifecycle'

const RESEND_VERIFY_TOOLTIP =
  'Sends email verification link. Approved users can still login if admin-bypass is enabled.'
const REPAIR_PROFILE_TOOLTIP =
  'Repairs email normalization and Firebase/Auth profile link.'

const defaultFilters = {
  search: '',
  role: '',
  status: '',
  substationId: '',
  page: 1,
  pageSize: 20,
}

function formatCreateUserStatus(createdUser) {
  const verification = createdUser?._emailVerification
  if (verification?.sent) {
    return 'User created. Verification email sent.'
  }
  if (verification?.message) {
    return `User created. ${verification.message}`
  }
  return 'User create zala.'
}

function stripCreateUserMeta(user) {
  if (!user || typeof user !== 'object') {
    return user
  }
  const { _emailVerification, ...profile } = user
  return profile
}

function buildFormState(user, fallbackSubstationId) {
  return {
    ...getDefaultUserFormState(),
    fullName: user?.full_name || '',
    mobile: user?.mobile || user?.phone || '',
    email: user?.email || '',
    username: user?.username || '',
    role: user?.role || ROLE_KEYS.NORMAL_USER,
    isActive: Boolean(user?.is_active),
    substationId: user?.substation_id || fallbackSubstationId || '',
    allowDelete: Boolean(user?.module_permissions?.modules?.employees?.delete),
  }
}

export default function UsersPage() {
  const {
    profile,
    authBusy,
    backendLabel,
    canManageUsers,
    isMainAdmin,
    roleLabel,
    listUsers,
    createUserByAdmin,
    updateUserByAdmin,
    resetUserPasswordByAdmin,
    approveUserByAdmin,
    rejectUserByAdmin,
    repairUserProfileByAdmin,
    resendVerificationByAdmin,
    refreshProfile,
    loading: authBootstrapLoading,
    workspaceReady,
    profileValidationReady,
  } = useAuth()
  const actorRole = profile?.role || ''
  const isSubstationAdmin = isSubstationAdminRole(actorRole)
  const availableRoleOptions = useMemo(
    () => getAssignableRolesForActor(actorRole),
    [actorRole],
  )
  const [users, setUsers] = useState([])
  const [substations, setSubstations] = useState([])
  const [filters, setFilters] = useState(defaultFilters)
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 0,
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [editingUser, setEditingUser] = useState(null)
  const [deleteTargetUser, setDeleteTargetUser] = useState(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [form, setForm] = useState(() => buildFormState(null, ''))
  const [actorProfileSubstationId, setActorProfileSubstationId] = useState('')
  const [substationLinkNotice, setSubstationLinkNotice] = useState('')
  const [ownedSubstationsChoice, setOwnedSubstationsChoice] = useState([])
  const [pendingLinkSubstationId, setPendingLinkSubstationId] = useState('')
  const [repairingLinks, setRepairingLinks] = useState(false)
  const [creatorSubstations, setCreatorSubstations] = useState([])
  const [substationsLookupFailed, setSubstationsLookupFailed] = useState(false)
  const loadRequestIdRef = useRef(0)
  const hasLoadedUsersOnceRef = useRef(false)

  const usersListFilterKey = useMemo(
    () =>
      JSON.stringify({
        search: filters.search,
        role: filters.role,
        status: filters.status,
        substationId: isMainAdmin ? filters.substationId : actorProfileSubstationId,
        page: filters.page,
        pageSize: filters.pageSize,
      }),
    [
      actorProfileSubstationId,
      filters.page,
      filters.pageSize,
      filters.role,
      filters.search,
      filters.status,
      filters.substationId,
      isMainAdmin,
    ],
  )

  const actorSubstationReady =
    isMainAdmin || Boolean(actorProfileSubstationId) || Boolean(substationLinkNotice)

  useEffect(() => {
    let active = true

    async function syncActorSubstation() {
      if (!profile) {
        if (active) {
          setActorProfileSubstationId('')
        }
        return
      }

      if (isSubstationAdmin) {
        const ready = await ensureSubstationAdminReadyForUserCreate(profile)
        if (!active) {
          return
        }
        if (ready.ok) {
          setActorProfileSubstationId(String(ready.substationId || ''))
          setSubstationLinkNotice('')
          setOwnedSubstationsChoice([])
          return
        }
        setActorProfileSubstationId('')
        setSubstationLinkNotice(ready.message || '')
        setOwnedSubstationsChoice(
          ready.status === 'multiple' ? ready.ownedSubstations || [] : [],
        )
        return
      }

      try {
        const resolved = await resolveActorProfileSubstationId(profile, substations)
        if (active) {
          setActorProfileSubstationId(String(resolved || ''))
          setSubstationLinkNotice('')
        }
      } catch {
        if (active) {
          setActorProfileSubstationId('')
        }
      }
    }

    void syncActorSubstation()

    return () => {
      active = false
    }
  }, [profile, isSubstationAdmin, substations])

  const assignableSubstations = useMemo(
    () => substations.filter((item) => isValidUuid(String(item.id || ''))),
    [substations],
  )
  const substationNameById = useMemo(() => {
    const map = buildSubstationNameMap(substations)
    for (const row of creatorSubstations) {
      const id = String(row?.id || '').trim()
      const label = getSubstationLabel(row)
      if (id && label) {
        map[id] = label
      }
    }
    return map
  }, [substations, creatorSubstations])

  const createdSubstationMap = useMemo(
    () => buildCreatedSubstationMap(creatorSubstations),
    [creatorSubstations],
  )

  useEffect(() => {
    setForm((current) => ({
      ...current,
      substationId: isMainAdmin ? current.substationId : actorProfileSubstationId,
    }))
  }, [actorProfileSubstationId, isMainAdmin])

  useEffect(() => {
    if (!canManageUsers) {
      setLoading(false)
      return
    }

    if (authBootstrapLoading || !workspaceReady || !profileValidationReady) {
      return
    }

    if (isSubstationAdmin && !actorSubstationReady) {
      return
    }

    let active = true
    const requestId = loadRequestIdRef.current + 1
    loadRequestIdRef.current = requestId
    const showTableLoading = !hasLoadedUsersOnceRef.current

    async function loadPage() {
      if (showTableLoading) {
        setLoading(true)
      }
      setError('')

      try {
        const parsedFilters = JSON.parse(usersListFilterKey)
        const [userPayload, substationRows, creatorLookup] = await Promise.all([
          listUsers(parsedFilters),
          localListSubstationsForProfiles(),
          fetchSubstationsForCreatorLookup(),
        ])
        const substationCreatorRows = creatorLookup?.rows || []

        if (!active || requestId !== loadRequestIdRef.current) {
          return
        }

        startTransition(() => {
          setUsers(userPayload.users || [])
          setPagination(
            userPayload.pagination || {
              page: 1,
              pageSize: 20,
              total: 0,
              totalPages: 0,
            },
          )
          setSubstations(substationRows || [])
          setCreatorSubstations(substationCreatorRows)
          setSubstationsLookupFailed(Boolean(creatorLookup?.failed))
        })
        hasLoadedUsersOnceRef.current = true
      } catch (loadError) {
        if (active && requestId === loadRequestIdRef.current) {
          setError(loadError.message)
        }
      } finally {
        if (active && requestId === loadRequestIdRef.current) {
          setLoading(false)
        }
      }
    }

    void loadPage()

    return () => {
      active = false
    }
  }, [
    actorSubstationReady,
    authBootstrapLoading,
    canManageUsers,
    isSubstationAdmin,
    listUsers,
    profileValidationReady,
    usersListFilterKey,
    workspaceReady,
  ])

  function resetForm() {
    setEditingUser(null)
    setForm(buildFormState(null, actorProfileSubstationId))
  }

  function handleEdit(user) {
    setEditingUser(user)
    setForm(buildFormState(user, actorProfileSubstationId))
    setStatus('')
    setError('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setStatus('')

    if (!editingUser && form.password !== form.confirmPassword) {
      setSaving(false)
      setError('Password ani confirm password same hava.')
      return
    }

    if (!form.fullName.trim()) {
      setSaving(false)
      setError('Full name required aahe.')
      return
    }

    if (!form.username.trim()) {
      setSaving(false)
      setError('Username required aahe.')
      return
    }

    if (!editingUser && !isOfflineLocalSingleUserProfile && !isValidRealEmail(form.email)) {
      setSaving(false)
      setError('Valid email required for connected user create.')
      return
    }

    if (!form.role) {
      setSaving(false)
      setError('Role required aahe.')
      return
    }

    let profileSubstationId = null
    try {
      if (isSubstationAdmin) {
        const ready = await ensureSubstationAdminReadyForUserCreate(profile)
        if (!ready.ok) {
          setSaving(false)
          setError(formatUserManagementError(new Error(ready.message)))
          if (ready.status === 'multiple') {
            setOwnedSubstationsChoice(ready.ownedSubstations || [])
          }
          return
        }
        setActorProfileSubstationId(String(ready.substationId || ''))
      }

      profileSubstationId = resolveProfileSubstationIdForSubmit({
        role: form.role,
        substationId: form.substationId,
        actorSubstationId: actorProfileSubstationId,
        isMainAdmin,
        isSubstationAdmin,
      })
    } catch (validationError) {
      setSaving(false)
      setError(formatUserManagementError(validationError))
      return
    }

    const substationIdForApi =
      profileSubstationId === null ? null : String(profileSubstationId)

    const selectedSubstation = assignableSubstations.find(
      (item) => String(item.id) === String(form.substationId),
    )

    if (import.meta.env.DEV) {
      console.debug('[create-user:substation]', {
        selectedSubstationId: form.substationId,
        selectedSubstation,
        isValidUuid: isValidUuid(String(form.substationId || '')),
        profileSubstationId,
        isMainAdmin,
        isSubstationAdmin,
      })
    }

    try {
      if (editingUser) {
        const updatedUser = await updateUserByAdmin(editingUser.id, {
          fullName: form.fullName,
          mobile: form.mobile,
          username: form.username,
          role: form.role,
          isActive: form.isActive,
          substationId: substationIdForApi,
          allowDelete: form.allowDelete,
        })

        startTransition(() => {
          setUsers((current) =>
            current.map((item) => (item.id === updatedUser.id ? updatedUser : item)),
          )
        })
        setStatus('User update zala.')
        alertDetailSaved()
      } else {
        const createdUser = await createUserByAdmin({
          fullName: form.fullName,
          mobile: form.mobile,
          email: form.email,
          username: form.username,
          password: form.password,
          role: form.role,
          isActive: form.isActive,
          substationId: substationIdForApi,
          allowDelete: form.allowDelete,
          mustChangePassword: true,
        })

        startTransition(() => {
          setUsers((current) => [stripCreateUserMeta(createdUser), ...current])
        })
        setStatus(formatCreateUserStatus(createdUser))
        alertDetailSaved()
      }

      resetForm()
      setFilters((current) => ({
        ...current,
        page: 1,
      }))
    } catch (submitError) {
      setError(formatUserManagementError(submitError))
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleStatus(user) {
    setError('')
    setStatus('')

    try {
      const updatedUser = await updateUserByAdmin(user.id, {
        fullName: user.full_name,
        mobile: user.mobile || user.phone || '',
        username: user.username,
        role: user.role,
        isActive: !user.is_active,
        substationId: user.substation_id,
        allowDelete: Boolean(user?.module_permissions?.modules?.employees?.delete),
      })

      startTransition(() => {
        setUsers((current) =>
          current.map((item) => (item.id === updatedUser.id ? updatedUser : item)),
        )
      })
      setStatus(updatedUser.is_active ? 'User enable zala.' : 'User disable zala.')
    } catch (updateError) {
      setError(updateError.message)
    }
  }

  async function handleApproveUser(user) {
    setError('')
    setStatus('')
    try {
      const updatedUser = await approveUserByAdmin(user.id)
      startTransition(() => {
        setUsers((current) =>
          current.map((item) => (item.id === updatedUser.id ? updatedUser : item)),
        )
      })
      setStatus('User approved. Login access enabled (email verify optional after approval).')
    } catch (approveError) {
      setError(formatUserManagementError(approveError))
    }
  }

  async function handleRejectUser(user) {
    if (!window.confirm(`Reject pending account for ${user.email || user.username}?`)) {
      return
    }
    setError('')
    setStatus('')
    try {
      const updatedUser = await rejectUserByAdmin(user.id)
      startTransition(() => {
        setUsers((current) =>
          current.map((item) => (item.id === updatedUser.id ? updatedUser : item)),
        )
      })
      setStatus('User request rejected.')
    } catch (rejectError) {
      setError(formatUserManagementError(rejectError))
    }
  }

  async function handleResendVerification(user) {
    setError('')
    setStatus('')
    try {
      const payload = await resendVerificationByAdmin(user.id)
      setStatus(payload?.message || 'Verification email sent.')
    } catch (resendError) {
      setError(formatUserManagementError(resendError))
    }
  }

  async function handleRepairProfile(user) {
    setError('')
    setStatus('')
    try {
      const payload = await repairUserProfileByAdmin(user.id)
      if (payload?.profile) {
        startTransition(() => {
          setUsers((current) =>
            current.map((item) => (item.id === payload.profile.id ? payload.profile : item)),
          )
        })
      }
      setStatus(payload?.message || 'Profile repaired.')
    } catch (repairError) {
      setError(formatUserManagementError(repairError))
    }
  }

  async function handleResetPassword(user) {
    const temporaryPassword = window.prompt(
      `Temporary password set kara for ${user.username}`,
      'Temp@12345',
    )

    if (!temporaryPassword) {
      return
    }

    try {
      const payload = await resetUserPasswordByAdmin(user.id, temporaryPassword)
      if (payload?.ok !== true) {
        throw new Error(
          payload?.error ||
            payload?.message ||
            'Admin password reset incomplete. Deploy admin-reset-user-password and retry.',
        )
      }
      setStatus(
        payload.message ||
          'Temporary password set in Firebase. User must change password on next login.',
      )
    } catch (resetError) {
      setError(resetError.message)
    }
  }

  async function handleLinkOwnedSubstation() {
    if (!pendingLinkSubstationId) {
      setError('Please select your substation to link.')
      return
    }

    setSaving(true)
    setError('')
    try {
      const repair = await linkSubstationAdminToSubstation(profile, pendingLinkSubstationId)
      await refreshProfile()
      setActorProfileSubstationId(String(repair.substationId || pendingLinkSubstationId))
      setOwnedSubstationsChoice([])
      setSubstationLinkNotice('')
      setStatus('Your substation is now linked to this account.')
    } catch (linkError) {
      setError(formatUserManagementError(linkError))
    } finally {
      setSaving(false)
    }
  }

  async function handleRepairAllSubstationAdmins() {
    setRepairingLinks(true)
    setError('')
    try {
      const results = await repairAllSubstationAdminProfiles(profile)
      const repairedCount = results.filter((item) => item.status === 'repaired').length
      setStatus(`Substation link repair complete. ${repairedCount} admin profile(s) updated.`)
    } catch (repairError) {
      setError(repairError.message)
    } finally {
      setRepairingLinks(false)
    }
  }

  function handleDeleteUser(user) {
    if (String(profile?.id) === String(user.id)) {
      setError('Swatacha account Users page varun delete karu shakat nahi.')
      return
    }
    setDeleteTargetUser(user)
  }

  async function reloadUsersList() {
    const requestId = loadRequestIdRef.current + 1
    loadRequestIdRef.current = requestId
    const parsedFilters = JSON.parse(usersListFilterKey)
    const userPayload = await listUsers(parsedFilters)
    if (requestId !== loadRequestIdRef.current) {
      return
    }
    startTransition(() => {
      setUsers(userPayload.users || [])
      setPagination(
        userPayload.pagination || {
          page: 1,
          pageSize: 20,
          total: 0,
          totalPages: 0,
        },
      )
    })
  }

  async function handleConfirmDeleteUser(user) {
    setDeleteBusy(true)
    setError('')
    setStatus('')
    try {
      const result = await adminHardDeleteUser(user.id, profile)
      if (!result?.ok && !result?.profileDeleted) {
        throw new Error(result?.error || 'User delete failed.')
      }
      const warning = result?.firebaseWarning ? ` ${result.firebaseWarning}` : ''
      setStatus((result?.message || 'User आणि related data कायमचे delete zale.') + warning)
      startTransition(() => {
        setUsers((current) => current.filter((item) => String(item.id) !== String(user.id)))
      })
      setDeleteTargetUser(null)
      await reloadUsersList()
    } catch (deleteError) {
      setError(deleteError.message || 'User delete failed.')
      setStatus('')
    } finally {
      setDeleteBusy(false)
    }
  }

  if (!canManageUsers) {
    return (
      <section className="content-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Restricted</p>
            <h2>User management fakta Main Admin kiwa Substation Admin sathi aahe.</h2>
          </div>
        </div>
        <p className="muted-copy">
          Current role: {roleLabel}. Operational pages available rahatil, pan users create/edit
          करण्यासाठी admin role required aahe.
        </p>
      </section>
    )
  }

  if (authBootstrapLoading || !workspaceReady || !profileValidationReady) {
    return (
      <section className="content-card">
        <div className="loading-screen loading-screen-spinner-only" role="status" aria-live="polite">
          <div className="global-loading-spinner" aria-hidden="true" />
          <p className="muted-copy" style={{ marginTop: '0.75rem' }}>
            Loading user management workspace...
          </p>
        </div>
      </section>
    )
  }

  return (
    <div className="page-stack">
      <section className="content-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{backendLabel}</p>
            <h2>Role Based User Management</h2>
          </div>
        </div>
        <p className="muted-copy">
          Username/password based local access active aahe. Main Admin la full access aahe,
          tar Substation Admin la fakta assigned substation users manage karta yetat.
        </p>
      </section>

      {status ? (
        <section className="callout success-callout">
          <p>{status}</p>
        </section>
      ) : null}

      {error ? (
        <section className="callout danger-callout">
          <p>{error}</p>
        </section>
      ) : null}

      {substationLinkNotice ? (
        <section className="callout">
          <p>{substationLinkNotice}</p>
          {ownedSubstationsChoice.length ? (
            <div className="inline-actions" style={{ marginTop: '0.75rem' }}>
              <select
                value={pendingLinkSubstationId}
                onChange={(event) => setPendingLinkSubstationId(event.target.value)}
              >
                <option value="">Select your substation</option>
                {ownedSubstationsChoice.map((substation) => (
                  <option
                    key={substation.id}
                    value={String(substation.id)}
                  >
                    {substation.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="primary-button"
                disabled={saving}
                onClick={() => void handleLinkOwnedSubstation()}
              >
                Link substation
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {isMainAdmin ? (
        <section className="content-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Repair</p>
              <h2>Substation admin link backfill</h2>
            </div>
          </div>
          <p className="muted-copy">
            One-time repair: link substation_admin profiles to their owned substation when exactly one match exists.
          </p>
          <button
            type="button"
            className="ghost-light-button"
            disabled={repairingLinks}
            onClick={() => void handleRepairAllSubstationAdmins()}
          >
            {repairingLinks ? 'Repairing...' : 'Run substation link repair'}
          </button>
        </section>
      ) : null}

      <section className="content-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{editingUser ? 'Edit user' : 'Create user'}</p>
            <h2>{editingUser ? `Update ${editingUser.username}` : 'New local user'}</h2>
          </div>
          {editingUser ? (
            <button type="button" className="ghost-light-button" onClick={resetForm}>
              Cancel edit
            </button>
          ) : null}
        </div>

        <form className="form-stack" onSubmit={handleSubmit}>
          <div className="details-grid">
            <div>
              <label htmlFor="user-full-name">Full Name</label>
              <input
                id="user-full-name"
                type="text"
                value={form.fullName}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    fullName: event.target.value,
                  }))
                }
                required
              />
            </div>
            <div>
              <label htmlFor="user-mobile">Mobile Number</label>
              <input
                id="user-mobile"
                type="tel"
                value={form.mobile}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    mobile: event.target.value,
                  }))
                }
              />
            </div>
            {!isOfflineLocalSingleUserProfile && !editingUser ? (
              <div>
                <label htmlFor="user-email">Email (login)</label>
                <input
                  id="user-email"
                  type="email"
                  value={form.email}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      email: event.target.value,
                    }))
                  }
                  autoComplete="off"
                  required
                />
              </div>
            ) : null}
            <div>
              <label htmlFor="user-username">Username</label>
              <input
                id="user-username"
                type="text"
                value={form.username}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    username: event.target.value,
                  }))
                }
                required
              />
            </div>
            {!editingUser ? (
              <>
                <div>
                  <label htmlFor="user-password">Temporary Password</label>
                  <input
                    id="user-password"
                    type="password"
                    value={form.password}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        password: event.target.value,
                      }))
                    }
                    minLength={8}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="user-confirm-password">Confirm Temporary Password</label>
                  <input
                    id="user-confirm-password"
                    type="password"
                    value={form.confirmPassword}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        confirmPassword: event.target.value,
                      }))
                    }
                    minLength={8}
                    required
                  />
                </div>
              </>
            ) : null}
            <div>
              <label htmlFor="user-role">Role</label>
              <select
                id="user-role"
                value={form.role}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    role: event.target.value,
                    allowDelete:
                      event.target.value === ROLE_KEYS.SUBSTATION_ADMIN ||
                      event.target.value === ROLE_KEYS.SUPER_ADMIN
                        ? true
                        : current.allowDelete,
                  }))
                }
              >
                {availableRoleOptions.map((roleOption) => (
                  <option key={roleOption.value} value={roleOption.value}>
                    {roleOption.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="user-status">Status</label>
              <select
                id="user-status"
                value={form.isActive ? 'active' : 'inactive'}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    isActive: event.target.value === 'active',
                  }))
                }
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div>
              <label htmlFor="user-substation">Assigned Substation</label>
              <select
                id="user-substation"
                value={isSubstationAdmin ? actorProfileSubstationId : form.substationId}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    substationId: event.target.value,
                  }))
                }
                disabled={!isMainAdmin || isSubstationAdmin}
                required={isMainAdmin && requiresProfileSubstation(form.role)}
              >
                <option value="">Select substation</option>
                {assignableSubstations.map((substation) => (
                  <option key={substation.id} value={substation.id}>
                    {substation.name}
                  </option>
                ))}
              </select>
              {!assignableSubstations.length ? (
                <p className="muted-copy">No substations available in public.substations.</p>
              ) : null}
            </div>
          </div>

          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={form.allowDelete}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  allowDelete: event.target.checked,
                }))
              }
              disabled={
                form.role === ROLE_KEYS.SUPER_ADMIN ||
                form.role === ROLE_KEYS.SUBSTATION_ADMIN ||
                form.role === ROLE_KEYS.VIEWER
              }
            />
            <span>Allow operational delete actions later</span>
          </label>

          <div className="inline-actions">
            <button type="submit" className="primary-button" disabled={saving || authBusy}>
              {saving || authBusy
                ? 'Saving...'
                : editingUser
                  ? 'Update user'
                  : 'Create user'}
            </button>
            <button type="button" className="ghost-light-button" onClick={resetForm}>
              Reset form
            </button>
          </div>
        </form>
      </section>

      <section className="content-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Search and Filters</p>
            <h2>User list controls</h2>
          </div>
        </div>

        <div className="details-grid">
          <div>
            <label htmlFor="filter-search">Search</label>
            <input
              id="filter-search"
              type="text"
              value={filters.search}
              placeholder="Username / full name / mobile / substation"
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  search: event.target.value,
                  page: 1,
                }))
              }
            />
          </div>
          <div>
            <label htmlFor="filter-role">Role</label>
            <select
              id="filter-role"
              value={filters.role}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  role: event.target.value,
                  page: 1,
                }))
              }
            >
              <option value="">All roles</option>
              {availableRoleOptions.map((roleOption) => (
                <option key={roleOption.value} value={roleOption.value}>
                  {roleOption.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="filter-status">Status</label>
            <select
              id="filter-status"
              value={filters.status}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  status: event.target.value,
                  page: 1,
                }))
              }
            >
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          <div>
            <label htmlFor="filter-substation">Substation</label>
            <select
              id="filter-substation"
              value={isMainAdmin ? filters.substationId : actorProfileSubstationId}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  substationId: event.target.value,
                  page: 1,
                }))
              }
              disabled={!isMainAdmin}
            >
              <option value="">All visible substations</option>
              {assignableSubstations.map((substation) => (
                <option
                  key={substation.id}
                  value={String(substation.id)}
                >
                  {substation.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="content-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Current users</p>
            <h2>Scoped user list</h2>
          </div>
          <p className="muted-copy">
            Total {pagination.total} users
          </p>
        </div>
        <p className="muted-copy" style={{ marginTop: '0.5rem' }}>
          {RESEND_VERIFY_TOOLTIP} Repair: {REPAIR_PROFILE_TOOLTIP}
        </p>

        {loading ? <p className="muted-copy">Users load hot aahet...</p> : null}

        {!loading ? (
          <>
            <div className="table-shell">
              <table className="simple-table">
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>Email</th>
                    <th>Full Name</th>
                    <th>Mobile</th>
                    <th>Role</th>
                    <th>Substation</th>
                    <th>Email verified</th>
                    <th>Admin approval</th>
                    <th>Lifecycle</th>
                    <th>Active</th>
                    <th>Created By</th>
                    <th>Created Date</th>
                    <th>RT Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.id}>
                      <td>{getUserUsernameDisplay(user)}</td>
                      <td>{getUserEmailDisplay(user)}</td>
                      <td>{getUserFullNameDisplay(user)}</td>
                      <td>{getUserMobileDisplay(user)}</td>
                      <td>{getRoleLabel(user.role)}</td>
                      <td>{getSubstationDisplayName(user, substationNameById)}</td>
                      <td>{user.email_verified ? 'Yes' : 'No'}</td>
                      <td>{user.approval_status || '-'}</td>
                      <td title={getAdminUserLifecycleDisplayLabel(user)}>
                        {getAdminUserLifecycleDisplayLabel(user)}
                      </td>
                      <td>{user.is_active ? 'Yes' : 'No'}</td>
                      <td>{user.created_by_name || user.created_by || '-'}</td>
                      <td>{user.created_at || '-'}</td>
                      <td>
                        {getUserSubstationStatus(
                          user,
                          substationNameById,
                          createdSubstationMap,
                          { substationsLoadFailed: substationsLookupFailed },
                        )}
                      </td>
                      <td>
                        <div className="table-actions">
                          {deriveUserLifecycleStatus(user) ===
                          USER_LIFECYCLE_STATUS.PENDING_ADMIN_APPROVAL ? (
                            <button
                              type="button"
                              className="ghost-light-button small-button"
                              onClick={() => void handleApproveUser(user)}
                            >
                              Approve
                            </button>
                          ) : null}
                          {deriveUserLifecycleStatus(user) ===
                          USER_LIFECYCLE_STATUS.PENDING_ADMIN_APPROVAL ? (
                            <button
                              type="button"
                              className="ghost-light-button small-button"
                              onClick={() => void handleRejectUser(user)}
                            >
                              Reject
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="ghost-light-button small-button"
                            title={RESEND_VERIFY_TOOLTIP}
                            aria-label={`Resend verification. ${RESEND_VERIFY_TOOLTIP}`}
                            onClick={() => void handleResendVerification(user)}
                          >
                            Resend verify
                          </button>
                          <button
                            type="button"
                            className="ghost-light-button small-button"
                            title={REPAIR_PROFILE_TOOLTIP}
                            aria-label={`Repair profile. ${REPAIR_PROFILE_TOOLTIP}`}
                            onClick={() => void handleRepairProfile(user)}
                          >
                            Repair
                          </button>
                          <button
                            type="button"
                            className="ghost-light-button small-button"
                            onClick={() => handleEdit(user)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="ghost-light-button small-button"
                            onClick={() => void handleResetPassword(user)}
                          >
                            Reset Password
                          </button>
                          <button
                            type="button"
                            className="ghost-light-button small-button"
                            onClick={() => void handleToggleStatus(user)}
                          >
                            {user.is_active ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            className="danger-button small-button"
                            onClick={() => void handleDeleteUser(user)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!users.length ? (
                    <tr>
                      <td colSpan={14}>No users found for current filters.</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            <div className="inline-actions">
              <button
                type="button"
                className="ghost-light-button"
                disabled={pagination.page <= 1}
                onClick={() =>
                  setFilters((current) => ({
                    ...current,
                    page: Math.max(1, current.page - 1),
                  }))
                }
              >
                Previous
              </button>
              <button type="button" className="ghost-light-button" disabled>
                Page {pagination.page} / {pagination.totalPages || 1}
              </button>
              <button
                type="button"
                className="ghost-light-button"
                disabled={
                  !pagination.totalPages || pagination.page >= pagination.totalPages
                }
                onClick={() =>
                  setFilters((current) => ({
                    ...current,
                    page: current.page + 1,
                  }))
                }
              >
                Next
              </button>
            </div>
          </>
        ) : null}
      </section>

      <AdminDeleteUserModal
        open={Boolean(deleteTargetUser)}
        user={deleteTargetUser}
        busy={deleteBusy || authBusy}
        onClose={() => {
          if (!deleteBusy) {
            setDeleteTargetUser(null)
          }
        }}
        onConfirm={handleConfirmDeleteUser}
      />
    </div>
  )
}
