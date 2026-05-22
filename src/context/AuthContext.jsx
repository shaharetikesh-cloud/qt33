/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  clearLocalSession,
  localChangePassword,
  fetchLocalSession,
  localCreateUser,
  localDeleteUser,
  localListUsers,
  localRequestPasswordReset,
  localResendVerificationEmail,
  localResetUserPassword,
  localSignIn,
  localSignOut,
  localSignUp,
  localUpdateUser,
  localUpdatePassword,
} from '../lib/localApi'
import {
  canManageUsers as canManageUsersByRole,
  canPerformModuleAction,
  getRoleLabel,
  isGlobalAdminRole,
  isReadOnlyRole,
  isSubstationAdminRole,
} from '../lib/rbac'
import {
  backendLabel,
  isLocalSqlMode,
  isOfflineLocalSingleUserProfile,
} from '../lib/runtimeConfig'
import {
  getSupabaseAccessToken,
  setSupabaseAccessTokenProvider,
  supabase,
  supabaseConfigError,
} from '../lib/supabase'
import { firebaseAuth } from '../lib/firebase'
import { onAuthStateChanged, onIdTokenChanged } from 'firebase/auth'
import {
  bindSyncAuthContext,
  handleSyncAuthEvent,
  isProfileSyncReady,
  setSyncAuthProvider,
  stabilizeSyncForProfile,
  stopSyncEngine,
} from '../lib/syncEngine'
import {
  clearUserLocalData,
  deleteMyAccount as runDeleteMyAccount,
  isDeletedProfile,
  stashAccountDeletionSuccessMessage,
} from '../lib/accountDeletion'
import {
  LOGIN_MESSAGES,
  PROFILE_NOT_FOUND_LOGIN_MESSAGE,
  lookupLoginProfile,
  logLoginStabilizeV1,
} from '../lib/profileLookup'
import {
  logAuthBootstrap,
  validateProfileWithWorkspaceReferences,
} from '../lib/authBootstrap'
import { normalizeAccessRole, resolveProfileIds } from '../lib/substationAccess'

const AuthContext = createContext(null)
const OFFLINE_LOCAL_SINGLE_USER_SESSION = {
  token: 'offline-local-single-user-session',
  user: {
    id: 'offline-local-single-user',
    username: 'offline-admin',
    email: 'offline@local.user',
    role: 'super_admin',
  },
}
const OFFLINE_LOCAL_SINGLE_USER_PROFILE = {
  id: 'offline-local-single-user',
  auth_user_id: 'offline-local-single-user',
  username: 'offline-user',
  email: 'offline@local.user',
  full_name: 'Operator',
  role: 'super_admin',
  is_active: true,
  approval_status: 'approved',
  must_change_password: false,
}

function getRedirectUrl() {
  if (typeof window === 'undefined') {
    return undefined
  }

  return `${window.location.origin}${window.location.pathname}`
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [profileLoading, setProfileLoading] = useState(false)
  const [workspaceBootstrapLoading, setWorkspaceBootstrapLoading] = useState(false)
  const [workspaceReady, setWorkspaceReady] = useState(false)
  const [profileValidationReady, setProfileValidationReady] = useState(false)
  const [authBusy, setAuthBusy] = useState(false)
  const [profileError, setProfileError] = useState(
    isLocalSqlMode ? null : supabaseConfigError,
  )
  const [recoveryMode, setRecoveryMode] = useState(false)
  const profileRef = useRef(null)
  const profileValidationReadyRef = useRef(false)
  const bootstrapInFlightRef = useRef(null)
  const tokenRevalidationInFlightRef = useRef(null)

  useEffect(() => {
    profileRef.current = profile
  }, [profile])

  useEffect(() => {
    profileValidationReadyRef.current = profileValidationReady
  }, [profileValidationReady])

  const applyAuthPayload = useCallback((payload) => {
    setSession(payload?.session ?? null)
    setProfile(payload?.profile ?? null)

    if (payload?.profile) {
      bindSyncAuthContext({ profile: payload.profile })
    }

    if (isLocalSqlMode && !payload?.profile) {
      stopSyncEngine()
    }

    if (payload?.session && !payload?.profile) {
      setProfileError('Profile load zala nahi.')
      return
    }

    setProfileError(isLocalSqlMode ? null : supabaseConfigError)
  }, [])

  const resetBootstrapState = useCallback(() => {
    setProfileLoading(false)
    setWorkspaceBootstrapLoading(false)
    setWorkspaceReady(false)
    setProfileValidationReady(false)
  }, [])

  const finalizeValidatedProfile = useCallback((nextProfile, options = {}) => {
    setProfile(nextProfile)
    setProfileError(null)
    setWorkspaceReady(true)
    setProfileValidationReady(true)
    bindSyncAuthContext({ profile: nextProfile })
    if (nextProfile && isProfileSyncReady(nextProfile) && options.startSync !== false) {
      if (isLocalSqlMode) {
        void stabilizeSyncForProfile(nextProfile).catch(() => {})
      }
    }
    return nextProfile
  }, [])

  const resolveAuthenticatedProfile = useCallback(
    async (options = {}) => {
      if (bootstrapInFlightRef.current) {
        return bootstrapInFlightRef.current
      }

      const run = async () => {
        const authUser = firebaseAuth?.currentUser
        const userId = String(options.userId || authUser?.uid || '').trim()
        logAuthBootstrap('[auth:bootstrap:start]', {
          userId,
          mode: isLocalSqlMode ? 'local-sql' : 'supabase',
        })

        setProfileLoading(true)
        setWorkspaceBootstrapLoading(false)
        setWorkspaceReady(false)
        setProfileValidationReady(false)
        setProfileError(isLocalSqlMode ? null : supabaseConfigError)

        try {
          let nextProfile = null

          if (isLocalSqlMode) {
            const payload = await fetchLocalSession()
            if (payload?.session?.user && !payload.session.user.emailVerified) {
              await localSignOut()
              throw new Error('Email verify kelya nantarach dashboard access milel.')
            }
            nextProfile = payload?.profile || null
          } else if (supabase && userId) {
            const email = String(options.email || authUser?.email || '').trim().toLowerCase()
            const { profile: lookedUp, debug } = await lookupLoginProfile(supabase, {
              uid: userId,
              email,
              username: options.username || '',
              loginInput: options.username || options.email || email,
            })
            logLoginStabilizeV1({
              uid: userId,
              email,
              loginInput: options.username || options.email || email,
              foundBy: debug?.found_by,
              profile: lookedUp,
              queryError: debug?.errors?.[0] || null,
            })
            nextProfile = lookedUp
          }

          if (nextProfile && isDeletedProfile(nextProfile)) {
            throw new Error(LOGIN_MESSAGES.DELETED)
          }

          if (!nextProfile) {
            setProfile(null)
            setProfileError(PROFILE_NOT_FOUND_LOGIN_MESSAGE)
            setProfileValidationReady(true)
            throw new Error(PROFILE_NOT_FOUND_LOGIN_MESSAGE)
          }

          logAuthBootstrap('[auth:profile:loaded]', {
            userId: resolveProfileIds(nextProfile).profileId || userId,
            role: normalizeAccessRole(nextProfile?.role),
            substation_id: resolveProfileIds(nextProfile).substationId || null,
          })

          setWorkspaceBootstrapLoading(true)
          await validateProfileWithWorkspaceReferences(nextProfile, {
            runBootstrap: isLocalSqlMode,
            forceBootstrap: Boolean(options.forceBootstrap),
          })
          setWorkspaceBootstrapLoading(false)

          return finalizeValidatedProfile(nextProfile, { startSync: options.startSync })
        } catch (error) {
          setProfile(null)
          setProfileError(error?.message || LOGIN_MESSAGES.DISABLED)
          setProfileValidationReady(true)
          if (isLocalSqlMode) {
            try {
              await localSignOut()
            } catch {
              // ignore sign-out errors during failed bootstrap
            }
            stopSyncEngine()
          }
          throw error
        } finally {
          setProfileLoading(false)
          setWorkspaceBootstrapLoading(false)
        }
      }

      const promise = run().finally(() => {
        bootstrapInFlightRef.current = null
      })
      bootstrapInFlightRef.current = promise
      return promise
    },
    [finalizeValidatedProfile],
  )

  const syncSupabaseSessionState = useCallback(
    async (event, nextSession) => {
      setSession(nextSession ?? null)

      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true)
      }

      if (event === 'SIGNED_OUT' || !nextSession) {
        setRecoveryMode(false)
        setProfile(null)
        setProfileError(supabaseConfigError)
        resetBootstrapState()
        if (isLocalSqlMode) {
          stopSyncEngine()
        } else {
          handleSyncAuthEvent('SIGNED_OUT')
        }
        return
      }

      try {
        const loadedProfile = await resolveAuthenticatedProfile({
          userId: nextSession.user.id,
          email: nextSession.user.email || '',
          startSync: false,
        })
        if (loadedProfile && !isLocalSqlMode) {
          handleSyncAuthEvent(event || 'SIGNED_IN', { profile: loadedProfile })
        }
      } catch {
        // profileError already set; keep user on login when validation fails
      }
    },
    [resolveAuthenticatedProfile, resetBootstrapState],
  )

  const revalidateLocalSessionForTokenRefresh = useCallback(async () => {
    if (tokenRevalidationInFlightRef.current) {
      return tokenRevalidationInFlightRef.current
    }

    const run = async () => {
      const payload = await fetchLocalSession()
      if (!payload?.profile) {
        throw new Error(LOGIN_MESSAGES.SUBSTATION_REMOVED)
      }

      await validateProfileWithWorkspaceReferences(payload.profile, {
        runBootstrap: false,
      })
      setSession(payload?.session ?? null)
      return finalizeValidatedProfile(payload.profile, { startSync: false })
    }

    tokenRevalidationInFlightRef.current = run().finally(() => {
      tokenRevalidationInFlightRef.current = null
    })
    return tokenRevalidationInFlightRef.current
  }, [finalizeValidatedProfile])

  const bootstrapLocalSession = useCallback(async () => {
    const payload = await fetchLocalSession()
    if (!firebaseAuth?.currentUser) {
      applyAuthPayload({ session: null, profile: null })
      resetBootstrapState()
      return
    }

    setSession(payload?.session ?? null)
    setRecoveryMode(false)

    if (!payload?.session) {
      applyAuthPayload({ session: null, profile: null })
      resetBootstrapState()
      return
    }

    await resolveAuthenticatedProfile({ startSync: true })
  }, [applyAuthPayload, resolveAuthenticatedProfile, resetBootstrapState])

  useEffect(() => {
    setSupabaseAccessTokenProvider(async ({ forceRefresh = false } = {}) => {
      if (!firebaseAuth?.currentUser) {
        return null
      }
      const token = await firebaseAuth.currentUser.getIdToken(Boolean(forceRefresh))
      return String(token || '').trim() || null
    })
  }, [])

  useEffect(() => {
    setSyncAuthProvider({
      isAuthenticated: () => Boolean(firebaseAuth?.currentUser),
      getAuthUserId: () =>
        String(
          firebaseAuth?.currentUser?.uid ||
            profileRef.current?.auth_user_id ||
            profileRef.current?.firebase_uid ||
            '',
        ).trim(),
      getProfile: () => profileRef.current,
      getTokenExpiresAt: async ({ forceRefresh = false } = {}) => {
        const user = firebaseAuth?.currentUser
        if (!user) {
          return ''
        }
        try {
          const tokenResult = await user.getIdTokenResult(Boolean(forceRefresh))
          return tokenResult?.expirationTime || ''
        } catch {
          return ''
        }
      },
      getAccessToken: ({ forceRefresh = false } = {}) =>
        getSupabaseAccessToken({ forceRefresh }),
    })
    return () => setSyncAuthProvider(null)
  }, [])

  useEffect(() => {
    if (isOfflineLocalSingleUserProfile) {
      applyAuthPayload({
        session: OFFLINE_LOCAL_SINGLE_USER_SESSION,
        profile: OFFLINE_LOCAL_SINGLE_USER_PROFILE,
      })
      setRecoveryMode(false)
      setProfileError(null)
      setWorkspaceReady(true)
      setProfileValidationReady(true)
      setLoading(false)
      return () => {}
    }

    let alive = true

    if (isLocalSqlMode) {
      const runLocalBootstrap = async () => {
        try {
          if (!firebaseAuth?.currentUser) {
            stopSyncEngine()
            applyAuthPayload({ session: null, profile: null })
            return
          }
          await bootstrapLocalSession()
        } catch (error) {
          if (!alive) {
            return
          }
          stopSyncEngine()
          setSession(null)
          setProfile(null)
          setProfileError(error?.message || 'Session validate hou shakla nahi.')
        }
      }
      let initialAuthResolved = false
      const unsubscribeAuth = firebaseAuth
        ? onAuthStateChanged(firebaseAuth, (user) => {
            if (!alive) {
              return
            }
            if (!user) {
              stopSyncEngine()
              handleSyncAuthEvent('SIGNED_OUT')
            }
            void runLocalBootstrap().finally(() => {
              if (alive && !initialAuthResolved) {
                initialAuthResolved = true
                setLoading(false)
              }
            })
          })
        : () => {}
      const unsubscribeToken = firebaseAuth
        ? onIdTokenChanged(firebaseAuth, (user) => {
            if (!alive || !user) {
              return
            }
            const currentProfile = profileRef.current
            if (!currentProfile || !profileValidationReadyRef.current) {
              return
            }
            void revalidateLocalSessionForTokenRefresh()
              .then((validatedProfile) => {
                if (!alive || !validatedProfile) {
                  return
                }
                bindSyncAuthContext({ profile: validatedProfile })
                handleSyncAuthEvent('TOKEN_REFRESHED', {
                  profile: validatedProfile,
                })
              })
              .catch(async (accessError) => {
                if (!alive) {
                  return
                }
                try {
                  await localSignOut()
                } catch {
                  // Ignore sign-out errors while revoking a stale live session.
                }
                applyAuthPayload({ session: null, profile: null })
                resetBootstrapState()
                stopSyncEngine()
                handleSyncAuthEvent('SIGNED_OUT')
                setProfileError(accessError?.message || LOGIN_MESSAGES.DISABLED)
              })
          })
        : () => {}

      if (!firebaseAuth) {
        setLoading(false)
      }

      return () => {
        alive = false
        unsubscribeAuth()
        unsubscribeToken()
      }
    }

    if (!supabase) {
      setLoading(false)
      return () => {
        alive = false
      }
    }

    async function bootstrap() {
      const { data, error } = await supabase.auth.getSession()

      if (!alive) {
        return
      }

      if (error) {
        setProfileError(error.message)
        setLoading(false)
        return
      }

      await syncSupabaseSessionState('INITIAL_SESSION', data.session ?? null)

      if (alive) {
        setLoading(false)
      }
    }

    void bootstrap()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      void syncSupabaseSessionState(event, nextSession ?? null)

      if (alive) {
        setLoading(false)
      }
    })

    return () => {
      alive = false
      subscription.unsubscribe()
    }
  }, [
    applyAuthPayload,
    bootstrapLocalSession,
    revalidateLocalSessionForTokenRefresh,
    resetBootstrapState,
    syncSupabaseSessionState,
  ])

  useEffect(() => {
    if (!isOfflineLocalSingleUserProfile) {
      return () => {}
    }
    const forceReadyTimer = window.setTimeout(() => {
      setLoading(false)
      setProfileError(null)
      setWorkspaceReady(true)
      setProfileValidationReady(true)
      if (!session) {
        applyAuthPayload({
          session: OFFLINE_LOCAL_SINGLE_USER_SESSION,
          profile: OFFLINE_LOCAL_SINGLE_USER_PROFILE,
        })
      }
    }, 1800)
    return () => window.clearTimeout(forceReadyTimer)
  }, [applyAuthPayload, session])

  async function signIn({ identifier, username, email, password }) {
    if (isOfflineLocalSingleUserProfile) {
      return {
        session: OFFLINE_LOCAL_SINGLE_USER_SESSION,
        profile: OFFLINE_LOCAL_SINGLE_USER_PROFILE,
      }
    }

    setAuthBusy(true)

    try {
      if (isLocalSqlMode) {
        await localSignIn({
          identifier: identifier || username || email,
          password,
        })
        setRecoveryMode(false)
        const sessionPayload = await fetchLocalSession()
        setSession(sessionPayload?.session ?? null)
        const validatedProfile = await resolveAuthenticatedProfile({ startSync: true })
        return {
          session: sessionPayload?.session ?? null,
          profile: validatedProfile,
        }
      }

      if (!supabase) {
        throw new Error(supabaseConfigError)
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: identifier || username || email,
        password,
      })

      if (error) {
        throw error
      }

      return null
    } finally {
      setAuthBusy(false)
    }
  }

  async function signUp({ email, password, fullName, username, phone, requestedRole }) {
    if (isOfflineLocalSingleUserProfile) {
      throw new Error('Offline local single user profile madhye signup required nahi.')
    }

    setAuthBusy(true)

    try {
      if (isLocalSqlMode) {
        const payload = await localSignUp({
          email,
          password,
          fullName,
          username,
          phone,
          requestedRole,
        })
        return payload
      }

      if (!supabase) {
        throw new Error(supabaseConfigError)
      }

      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: getRedirectUrl(),
          data: {
            full_name: fullName,
            phone,
          },
        },
      })

      if (error) {
        throw error
      }

      if (data.user) {
        const { error: profileUpsertError } = await supabase
          .from('profiles')
          .upsert(
            {
              auth_user_id: data.user.id,
              email,
              username: String(username || '').trim().toLowerCase() || email.split('@')[0],
              full_name: fullName,
              mobile: phone,
              role: 'substation_user',
              is_active: false,
              approval_status: 'pending',
            },
            {
              onConflict: 'auth_user_id',
            },
          )

        if (profileUpsertError) {
          throw profileUpsertError
        }
      }

      return data
    } finally {
      setAuthBusy(false)
    }
  }

  async function requestPasswordReset(email) {
    if (isOfflineLocalSingleUserProfile) {
      throw new Error('Offline local single user profile madhye password reset required nahi.')
    }

    setAuthBusy(true)

    try {
      if (isLocalSqlMode) {
        const payload = await localRequestPasswordReset(email)
        setRecoveryMode(Boolean(payload?.recoveryToken))
        return payload
      }

      if (!supabase) {
        throw new Error(supabaseConfigError)
      }

      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: getRedirectUrl(),
      })

      if (error) {
        throw error
      }

      return null
    } finally {
      setAuthBusy(false)
    }
  }

  async function resendVerificationEmail(email) {
    if (isOfflineLocalSingleUserProfile) {
      throw new Error('Offline local single user profile madhye verification email flow नाही.')
    }

    setAuthBusy(true)
    try {
      if (isLocalSqlMode) {
        return localResendVerificationEmail(email)
      }
      throw new Error('Resend verification local mode sathi configured aahe.')
    } finally {
      setAuthBusy(false)
    }
  }

  async function updatePassword(newPassword) {
    if (isOfflineLocalSingleUserProfile) {
      throw new Error('Offline local single user profile madhye password update disabled aahe.')
    }

    setAuthBusy(true)

    try {
      if (isLocalSqlMode) {
        const payload = await localUpdatePassword(newPassword)
        setRecoveryMode(false)
        return payload
      }

      if (!supabase) {
        throw new Error(supabaseConfigError)
      }

      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      })

      if (error) {
        throw error
      }

      setRecoveryMode(false)
      return null
    } finally {
      setAuthBusy(false)
    }
  }

  async function refreshProfile() {
    if (isOfflineLocalSingleUserProfile) {
      applyAuthPayload({
        session: OFFLINE_LOCAL_SINGLE_USER_SESSION,
        profile: OFFLINE_LOCAL_SINGLE_USER_PROFILE,
      })
      return OFFLINE_LOCAL_SINGLE_USER_PROFILE
    }

    if (isLocalSqlMode) {
      const payload = await fetchLocalSession()
      setSession(payload?.session ?? null)
      return resolveAuthenticatedProfile({
        startSync: true,
        forceBootstrap: true,
      })
    }

    if (!session?.user?.id) {
      return null
    }

    return resolveAuthenticatedProfile({
      userId: session.user.id,
      email: session.user.email || '',
      startSync: true,
      forceBootstrap: true,
    })
  }

  async function signOut() {
    if (isOfflineLocalSingleUserProfile) {
      applyAuthPayload({
        session: OFFLINE_LOCAL_SINGLE_USER_SESSION,
        profile: OFFLINE_LOCAL_SINGLE_USER_PROFILE,
      })
      return
    }

    setAuthBusy(true)

    try {
      if (isLocalSqlMode) {
        await localSignOut()
        clearLocalSession()
        setRecoveryMode(false)
        setSession(null)
        setProfile(null)
        setProfileError(null)
        resetBootstrapState()
        stopSyncEngine()
        handleSyncAuthEvent('SIGNED_OUT')
        return
      }

      if (!supabase) {
        return
      }

      const { error } = await supabase.auth.signOut()

      if (error) {
        throw error
      }
    } finally {
      setAuthBusy(false)
    }
  }

  const listUsers = useCallback(async (filters = {}) => {
    if (isLocalSqlMode) {
      return localListUsers({
        ...filters,
        actor: profile,
      })
    }

    throw new Error('Supabase mode users UI ajun implement kelela nahi.')
  }, [profile])

  const createUserByAdmin = useCallback(async (data) => {
    if (isLocalSqlMode) {
      return localCreateUser(data, profile)
    }

    throw new Error('Supabase mode admin user create UI ajun implement kelela nahi.')
  }, [profile])

  const updateUserByAdmin = useCallback(async (userId, data) => {
    if (isLocalSqlMode) {
      return localUpdateUser(userId, data, profile)
    }

    throw new Error('Supabase mode admin user update UI ajun implement kelela nahi.')
  }, [profile])

  const resetUserPasswordByAdmin = useCallback(async (userId, temporaryPassword) => {
    if (isLocalSqlMode) {
      return localResetUserPassword(userId, temporaryPassword)
    }

    throw new Error('Supabase mode admin password reset UI ajun implement kelela nahi.')
  }, [])

  const deleteUserByAdmin = useCallback(async (userId) => {
    if (isLocalSqlMode) {
      return localDeleteUser(userId, profile)
    }

    throw new Error('Supabase mode admin user delete UI ajun implement kelela nahi.')
  }, [profile])

  const changePassword = useCallback(async (currentPassword, newPassword) => {
    if (isLocalSqlMode) {
      return localChangePassword(currentPassword, newPassword)
    }

    throw new Error('Supabase mode password change UI ajun implement kelela nahi.')
  }, [])

  const deleteMyAccount = useCallback(async () => {
    if (isOfflineLocalSingleUserProfile) {
      throw new Error('Offline local single user profile madhye account delete required nahi.')
    }

    if (!profile) {
      throw new Error('Profile load zala nahi.')
    }

    setAuthBusy(true)

    try {
      const payload = await runDeleteMyAccount(profile)
      await clearUserLocalData()
      stashAccountDeletionSuccessMessage()
      try {
        await localSignOut()
      } catch {
        // Firebase user may already be deleted by the edge function.
      }
      clearLocalSession()
      setRecoveryMode(false)
      setSession(null)
      setProfile(null)
      setProfileError(null)
      resetBootstrapState()
      return payload
    } finally {
      setAuthBusy(false)
    }
  }, [profile, resetBootstrapState])

  const role = profile?.role || ''
  const isMainAdmin = isOfflineLocalSingleUserProfile ? false : isGlobalAdminRole(role)
  const isSubstationAdmin = isSubstationAdminRole(role)
  const isAdmin = canManageUsersByRole(role)
  const canManageUsers = canManageUsersByRole(role)
  const roleLabel = isOfflineLocalSingleUserProfile ? 'User' : getRoleLabel(role)
  const isReadOnlyUser = isReadOnlyRole(role)

  const authLoading = loading
  const authBootstrapLoading =
    authLoading || profileLoading || workspaceBootstrapLoading || !profileValidationReady

  const value = {
    session,
    profile,
    loading: authBootstrapLoading,
    authLoading,
    profileLoading,
    workspaceBootstrapLoading,
    workspaceReady,
    profileValidationReady,
    authBusy,
    profileError,
    recoveryMode,
    backendLabel,
    backendMode: isLocalSqlMode ? 'local-sql' : 'supabase',
    roleLabel,
    isAdmin,
    isMainAdmin,
    isSuperAdmin: isMainAdmin,
    isSubstationAdmin,
    isApproved: true,
    isReadOnlyUser,
    canManageUsers,
    canViewModule: (moduleKey) => canPerformModuleAction(profile, moduleKey, 'view'),
    canCreateModule: (moduleKey) => canPerformModuleAction(profile, moduleKey, 'create'),
    canEditModule: (moduleKey) => canPerformModuleAction(profile, moduleKey, 'update'),
    canDeleteModule: (moduleKey) => canPerformModuleAction(profile, moduleKey, 'delete'),
    signIn,
    signUp,
    signOut,
    refreshProfile,
    requestPasswordReset,
    resendVerificationEmail,
    updatePassword,
    changePassword,
    listUsers,
    createUserByAdmin,
    updateUserByAdmin,
    resetUserPasswordByAdmin,
    deleteUserByAdmin,
    deleteMyAccount,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)

  if (!value) {
    throw new Error('useAuth must be used inside AuthProvider')
  }

  return value
}
