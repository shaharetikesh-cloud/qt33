import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  findNavigationItem,
  getVisibleNavigationGroups,
  navigationGroups,
} from '../config/navigation'
import { useAuth } from '../context/AuthContext'
import { loadReferenceData, refreshFromCloudForProfile } from '../lib/unifiedDataService'
import {
  getNavigationGroupState,
  getPreferredSubstationId,
  getSidebarCollapsed,
  getUiTheme,
  getWorkspaceExpanded,
  hasStoredSidebarPreference,
  setNavigationGroupState,
  setPreferredSubstationId,
  setSidebarCollapsed,
  setUiTheme,
  setWorkspaceExpanded,
} from '../lib/uiPreferences'
import AppIcon from './ui/AppIcon'
import Qt33OffsiteBrand from './ui/Qt33OffsiteBrand'
import { startRouteLoading } from '../lib/pageLoading'
import {
  isConnectedAppProfile,
  useLauncherHomeLayout,
} from '../lib/appProfile'
import { canSelfDeleteAccount } from '../lib/accountDeletion'
import { isOfflineLocalSingleUserProfile } from '../lib/runtimeConfig'
import { isGlobalAdminRole } from '../lib/rbac'
import {
  configureRealtimeSync,
  isProfileSyncReady,
  isSyncEnginePaused,
  repairImportOwnershipAndRetrySync,
  runForceSyncNow,
  runManualSyncNow,
  subscribeSyncState,
} from '../lib/syncEngine'
import {
  registerLauncherDrawerClose,
} from '../lib/launcherDrawerBridge'

const defaultGroupState = Object.fromEntries(
  navigationGroups.map((group) => [group.key, true]),
)

function getWorkspaceRouteKey(pathname, offlineLauncherHome) {
  const raw = pathname || '/'
  if (raw === '/app' || raw === '/app/' || raw === '/' || raw === '') {
    return offlineLauncherHome ? 'home-menu' : 'dashboard'
  }
  const first = raw.replace(/^\/+/, '').split('/')[0] || 'workspace'
  return first.replace(/[^a-z0-9-]/gi, '') || 'workspace'
}

function resolveDisplayUsername(profile, sessionUser) {
  const direct = String(profile?.username || sessionUser?.username || '').trim()
  if (direct) return direct

  const email = String(profile?.email || sessionUser?.email || '').trim().toLowerCase()
  if (email.includes('@')) {
    return email.split('@')[0]
  }

  return String(profile?.full_name || '').trim() || 'Not set'
}

export default function AppShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const {
    profile,
    session,
    canViewModule,
    canManageUsers,
    isMainAdmin,
    signOut,
    authBusy,
    profileError,
    roleLabel,
  } = useAuth()

  const headerRef = useRef(null)
  const dropdownRef = useRef(null)
  const sidebarBeforeWorkspaceExpandRef = useRef(null)
  const hasCommittedRouteRef = useRef(false)
  const activeItem = findNavigationItem(location.pathname, {
    offlineRootHomeMenu: useLauncherHomeLayout,
  })
  const visibleGroups = useMemo(
    () =>
      getVisibleNavigationGroups({
        canViewModule,
        canManageUsers,
        isMainAdmin,
      }),
    [canManageUsers, canViewModule, isMainAdmin],
  )

  const [sidebarCollapsed, setSidebarCollapsedState] = useState(() =>
    getSidebarCollapsed(Boolean(activeItem?.focusMode) || window.innerWidth < 1180),
  )
  const [expandedGroups, setExpandedGroups] = useState(() => ({
    ...defaultGroupState,
    ...getNavigationGroupState(defaultGroupState),
  }))
  const [workspaceExpanded, setWorkspaceExpandedState] = useState(() =>
    getWorkspaceExpanded(false),
  )
  const [substations, setSubstations] = useState([])
  const [preferredSubstationId, setPreferredSubstationIdState] = useState(() =>
    getPreferredSubstationId(),
  )
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [launcherDrawerOpen, setLauncherDrawerOpen] = useState(false)
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1366,
  )
  const [referenceError, setReferenceError] = useState('')
  const [uiTheme, setUiThemeState] = useState(() => getUiTheme())
  const [syncState, setSyncState] = useState({
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    pending: 0,
    failed: 0,
    authErrors: 0,
    syncing: false,
    conflicts: 0,
    runTotal: 0,
    runProcessed: 0,
    runPulled: 0,
    runPushed: 0,
    health: 'healthy',
    realtimeConnected: false,
    pauseMessage: '',
    pauseReason: '',
    lastAuthStatusCode: 0,
    realtimePauseReason: '',
  })
  const [manualSyncBusy, setManualSyncBusy] = useState(false)
  const [manualSyncNote, setManualSyncNote] = useState('')
  const [forceSyncBusy, setForceSyncBusy] = useState(false)
  const [repairSyncBusy, setRepairSyncBusy] = useState(false)
  const [cloudRefreshBusy, setCloudRefreshBusy] = useState(false)
  const showRepairImportSync =
    syncState.pauseReason === 'RLS_403' || syncState.pauseReason === 'AUTH_403'

  const isCompactViewport = viewportWidth <= 1080
  const isPhoneViewport = viewportWidth <= 760
  const isWorkspaceExpanded = Boolean(workspaceExpanded)
  const showMobileSidebar = isCompactViewport && !sidebarCollapsed && !isWorkspaceExpanded
  const currentBreadcrumbs = activeItem?.breadcrumbs || ['Dashboard', 'Overview']
  const currentPageTitle = activeItem?.pageTitle || 'Workspace'
  const currentUserName =
    profile?.full_name || profile?.username || session?.user?.username || 'Guest'
  const currentUserLabel =
    isPhoneViewport && currentUserName.includes(' ')
      ? currentUserName.split(' ')[0]
      : currentUserName
  const approvalLabel = 'Active'
  const brandTitle = isPhoneViewport ? 'QT ERP' : 'QT - Unified Substation ERP'
  const brandSubtitle = 'Substation DLR & Reports'
  const syncHealthLabel =
    syncState.health === 'auth_error'
      ? syncState.lastAuthStatusCode === 403 ||
          syncState.pauseReason === 'RLS_403' ||
          syncState.pauseReason === 'AUTH_403'
        ? `Health: RLS ${syncState.lastAuthStatusCode || 403}`
        : syncState.lastAuthStatusCode === 401 || syncState.pauseReason === 'AUTH_401'
          ? `Health: Auth ${syncState.lastAuthStatusCode || 401}`
          : syncState.pauseReason
            ? `Health: ${syncState.pauseReason}`
            : 'Health: Auth Error'
      : syncState.health === 'degraded'
      ? 'Health: Degraded'
      : syncState.health === 'pending'
        ? syncState.syncing
          ? 'Health: Syncing'
          : 'Health: Pending'
        : 'Health: OK'
  const hasGlobalAdminAccess = useMemo(
    () => isGlobalAdminRole(profile?.role),
    [profile?.role],
  )
  const rtStatusLabel = hasGlobalAdminAccess
    ? syncState.realtimeConnected
      ? 'RT On'
      : syncState.realtimePauseReason
        ? `RT Off (${syncState.realtimePauseReason})`
        : 'RT Off'
    : syncState.realtimeConnected
      ? 'RT On'
      : syncState.realtimePauseReason
        ? `RT Off (${syncState.realtimePauseReason})`
        : 'RT Off'

  const workspaceRouteKey = useMemo(
    () => getWorkspaceRouteKey(location.pathname, useLauncherHomeLayout),
    [location.pathname, useLauncherHomeLayout],
  )

  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-theme', uiTheme === 'dark' ? 'dark' : 'light')
  }, [uiTheme])

  function handleToggleUiTheme() {
    setUiThemeState((current) => {
      const next = current === 'dark' ? 'light' : 'dark'
      setUiTheme(next)
      return next
    })
  }

  useEffect(() => {
    let active = true

    async function bootstrap() {
      try {
        const bundle = await loadReferenceData(profile)

        if (!active) {
          return
        }

        setSubstations(bundle.substations || [])
        setReferenceError('')

        const availableIds = (bundle.substations || []).map((item) => item.id)
        const fallbackSubstationId =
          preferredSubstationId && availableIds.includes(preferredSubstationId)
            ? preferredSubstationId
            : bundle.substations?.[0]?.id || ''

        if (fallbackSubstationId && fallbackSubstationId !== preferredSubstationId) {
          setPreferredSubstationIdState(fallbackSubstationId)
          setPreferredSubstationId(fallbackSubstationId)
        }
      } catch (error) {
        if (!active) {
          return
        }

        setReferenceError(error?.message || 'Reference data load hou shakla nahi.')
      }
    }

    void bootstrap()

    function handleCloudBootstrapComplete() {
      if (!active) {
        return
      }
      void bootstrap()
    }

    window.addEventListener('qt33-cloud-bootstrap-complete', handleCloudBootstrapComplete)

    return () => {
      active = false
      window.removeEventListener('qt33-cloud-bootstrap-complete', handleCloudBootstrapComplete)
    }
  }, [preferredSubstationId, profile])

  async function handleRefreshFromCloud() {
    if (cloudRefreshBusy || !profile) {
      return
    }
    setCloudRefreshBusy(true)
    setReferenceError('')
    try {
      const bundle = await refreshFromCloudForProfile(profile)
      setSubstations(bundle.substations || [])
      if (!bundle.substations?.length && profile?.substation_id) {
        setReferenceError(
          'Cloud refresh finished but substation is still empty. Check profile substation mapping.',
        )
      } else {
        setReferenceError('')
      }
      setManualSyncNote(
        bundle.substations?.length
          ? `Refreshed from cloud (${bundle.substations.length} substation(s)).`
          : 'Cloud refresh completed.',
      )
    } catch (error) {
      setReferenceError(error?.message || 'Refresh from cloud failed.')
    } finally {
      setCloudRefreshBusy(false)
    }
  }

  useEffect(() => {
    if (!isOfflineLocalSingleUserProfile) {
      return
    }
    setSidebarCollapsedState(true)
    setSidebarCollapsed(true)
  }, [])

  useEffect(() => {
    if (isOfflineLocalSingleUserProfile) {
      return () => {}
    }
    return subscribeSyncState((state) => {
      setSyncState({
        online: state.online,
        pending: state.pending,
        failed: state.failed,
        authErrors: state.authErrors || 0,
        syncing: state.syncing,
        conflicts: state.conflicts,
        runTotal: state.runTotal || 0,
        runProcessed: state.runProcessed || 0,
        runPulled: state.runPulled || 0,
        runPushed: state.runPushed || 0,
        health: state.health || 'healthy',
        realtimeConnected: Boolean(state.realtimeConnected),
        pauseMessage: state.pauseMessage || '',
        pauseReason: state.pauseReason || '',
        lastAuthStatusCode: state.lastAuthStatusCode || 0,
        realtimePauseReason: state.realtimePauseReason || '',
      })
      if (state.pauseMessage) {
        setManualSyncNote(state.pauseMessage)
      }
    })
  }, [])

  useEffect(() => {
    if (isOfflineLocalSingleUserProfile) {
      return () => {}
    }
    if (!isProfileSyncReady(profile) || authBusy || !session) {
      configureRealtimeSync({ profile: null, allowedSubstationIds: [], isMainAdmin: false })
      return () => {}
    }
    const allowedSubstationIds = (substations || []).map((item) => item.id).filter(Boolean)
    configureRealtimeSync({
      profile,
      allowedSubstationIds,
      isMainAdmin: hasGlobalAdminAccess,
    })
  }, [authBusy, hasGlobalAdminAccess, profile, session, substations])

  useEffect(() => {
    if (isOfflineLocalSingleUserProfile) {
      return () => {}
    }
    let syncDebounceTimer = null
    let periodicSyncTimer = null

    function scheduleForegroundSync() {
      if (isSyncEnginePaused()) {
        return
      }
      if (syncDebounceTimer) {
        window.clearTimeout(syncDebounceTimer)
      }
      syncDebounceTimer = window.setTimeout(() => {
        if (!isProfileSyncReady(profile) || isSyncEnginePaused()) {
          return
        }
        void runManualSyncNow().catch(() => {})
      }, 250)
    }

    function handleWindowFocus() {
      scheduleForegroundSync()
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        scheduleForegroundSync()
      }
    }

    window.addEventListener('focus', handleWindowFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    periodicSyncTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        scheduleForegroundSync()
      }
    }, 5000)

    return () => {
      window.removeEventListener('focus', handleWindowFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      if (periodicSyncTimer) {
        window.clearInterval(periodicSyncTimer)
      }
      if (syncDebounceTimer) {
        window.clearTimeout(syncDebounceTimer)
      }
    }
  }, [profile])

  async function handleManualSync() {
    if (manualSyncBusy || syncState.syncing) {
      return
    }
    setManualSyncBusy(true)
    if (!isConnectedAppProfile) {
      setManualSyncNote('')
    }
    try {
      await runManualSyncNow()
    } catch (error) {
      if (isConnectedAppProfile) {
        setManualSyncNote(error?.message || 'Sync failed.')
      } else {
        setManualSyncNote(error?.message || 'Manual sync failed.')
      }
    } finally {
      setManualSyncBusy(false)
    }
  }

  async function handleRepairImportSync() {
    if (repairSyncBusy || syncState.syncing) {
      return
    }
    setRepairSyncBusy(true)
    setManualSyncNote('')
    try {
      const result = await repairImportOwnershipAndRetrySync()
      setManualSyncNote(
        result.ok
          ? `Repaired ${result.repaired || 0} local record(s) and resumed sync.`
          : 'Repair could not run. Check login and profile.',
      )
    } catch (error) {
      setManualSyncNote(error?.message || 'Repair and retry failed.')
    } finally {
      setRepairSyncBusy(false)
    }
  }

  async function handleForceSync() {
    if (forceSyncBusy) {
      return
    }
    setForceSyncBusy(true)
    setManualSyncNote('')
    try {
      const summary = await runForceSyncNow()
      setManualSyncNote(
        `Force sync done: ${summary.runProcessed || 0}/${summary.runTotal || 0}, pulled ${summary.runPulled || 0}.`,
      )
    } catch (error) {
      setManualSyncNote(error?.message || 'Force sync failed.')
    } finally {
      setForceSyncBusy(false)
    }
  }

  useEffect(() => {
    function handleWindowClick(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setProfileMenuOpen(false)
      }
    }

    window.addEventListener('pointerdown', handleWindowClick)
    return () => window.removeEventListener('pointerdown', handleWindowClick)
  }, [])

  useEffect(() => {
    function handleResize() {
      const nextWidth = window.innerWidth
      setViewportWidth(nextWidth)

      if (nextWidth <= 1080) {
        const restore = sidebarBeforeWorkspaceExpandRef.current
        sidebarBeforeWorkspaceExpandRef.current = null
        setWorkspaceExpandedState(false)
        setWorkspaceExpanded(false)
        const nextCollapsed = restore === null ? true : restore
        setSidebarCollapsedState(nextCollapsed)
        setSidebarCollapsed(nextCollapsed)
      }
    }

    handleResize()
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    const headerElement = headerRef.current

    if (!root || !headerElement) {
      return undefined
    }

    function updateHeaderOffset() {
      const nextHeight = headerElement.offsetHeight

      if (nextHeight > 0) {
        root.style.setProperty('--workspace-header-height', `${nextHeight}px`)
        root.style.setProperty('--app-header-offset', `${nextHeight}px`)
      }
    }

    updateHeaderOffset()

    let resizeObserver = null

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        updateHeaderOffset()
      })
      resizeObserver.observe(headerElement)
    }

    window.addEventListener('resize', updateHeaderOffset)

    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener('resize', updateHeaderOffset)
      root.style.removeProperty('--workspace-header-height')
      root.style.removeProperty('--app-header-offset')
    }
  }, [location.pathname, viewportWidth, workspaceExpanded, preferredSubstationId, profileMenuOpen])

  useEffect(() => {
    document.body.classList.toggle('workspace-expanded', workspaceExpanded)
    return () => document.body.classList.remove('workspace-expanded')
  }, [workspaceExpanded])

  useEffect(() => {
    document.body.classList.toggle('workspace-mobile-nav-open', showMobileSidebar)
    return () => document.body.classList.remove('workspace-mobile-nav-open')
  }, [showMobileSidebar])

  const closeLauncherDrawer = useCallback(() => {
    setLauncherDrawerOpen(false)
  }, [])

  function toggleLauncherDrawer() {
    setLauncherDrawerOpen((current) => !current)
  }

  function handleBrandRefresh() {
    navigate(0)
  }

  useEffect(() => {
    setLauncherDrawerOpen(false)
  }, [location.pathname])

  useEffect(() => {
    return registerLauncherDrawerClose(closeLauncherDrawer)
  }, [closeLauncherDrawer])

  useEffect(() => {
    document.body.classList.toggle('launcher-drawer-open', launcherDrawerOpen)
    return () => document.body.classList.remove('launcher-drawer-open')
  }, [launcherDrawerOpen])

  useEffect(() => {
    if (!launcherDrawerOpen) {
      return undefined
    }
    function handleEscape(event) {
      if (event.key === 'Escape') {
        closeLauncherDrawer()
      }
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [launcherDrawerOpen])

  useEffect(() => {
    if (!isCompactViewport) {
      return
    }
    if (!hasCommittedRouteRef.current) {
      hasCommittedRouteRef.current = true
      return
    }
    const timeoutId = window.setTimeout(() => {
      setSidebarCollapsedState(true)
      setSidebarCollapsed(true)
      setProfileMenuOpen(false)
    }, 0)
    return () => window.clearTimeout(timeoutId)
  }, [location.pathname, isCompactViewport])

  function exitWorkspaceExpanded() {
    const restore = sidebarBeforeWorkspaceExpandRef.current
    sidebarBeforeWorkspaceExpandRef.current = null
    setWorkspaceExpandedState(false)
    setWorkspaceExpanded(false)
    const nextCollapsed = restore === null ? false : restore
    setSidebarCollapsedState(nextCollapsed)
    setSidebarCollapsed(nextCollapsed)
  }

  function handleToggleSidebar() {
    if (isWorkspaceExpanded) {
      exitWorkspaceExpanded()
      return
    }

    setSidebarCollapsedState((current) => {
      const nextValue = !current
      setSidebarCollapsed(nextValue)
      return nextValue
    })
  }

  function handleToggleWorkspaceExpanded() {
    setWorkspaceExpandedState((current) => {
      const nextValue = !current
      setWorkspaceExpanded(nextValue)

      if (nextValue) {
        setSidebarCollapsedState((wasCollapsed) => {
          sidebarBeforeWorkspaceExpandRef.current = wasCollapsed
          return true
        })
        setSidebarCollapsed(true)
      } else {
        const restore = sidebarBeforeWorkspaceExpandRef.current
        sidebarBeforeWorkspaceExpandRef.current = null
        const nextCollapsed = restore === null ? false : restore
        setSidebarCollapsedState(nextCollapsed)
        setSidebarCollapsed(nextCollapsed)
      }

      return nextValue
    })
  }

  function handleGroupToggle(groupKey) {
    setExpandedGroups((current) => {
      const nextValue = {
        ...current,
        [groupKey]: !current[groupKey],
      }
      setNavigationGroupState(nextValue)
      return nextValue
    })
  }

  return (
    <div
      className={[
        'app-shell',
        sidebarCollapsed ? 'app-shell-sidebar-collapsed' : '',
        activeItem?.focusMode ? 'app-shell-focus' : '',
        isWorkspaceExpanded ? 'app-shell-workspace-expanded' : '',
        useLauncherHomeLayout ? 'app-shell-launcher-home' : '',
        useLauncherHomeLayout && isConnectedAppProfile ? 'app-shell-connected-mobile' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-workspace-route={workspaceRouteKey}
    >
      <header
        ref={headerRef}
        className={[
          'workspace-header',
          useLauncherHomeLayout ? 'workspace-header-launcher' : '',
          isCompactViewport ? 'workspace-header-compact' : '',
          isPhoneViewport ? 'workspace-header-phone' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {!useLauncherHomeLayout ? (
          <div className="gov-tricolor-strip">
            <span className="gov-strip-saffron" />
            <span className="gov-strip-white" />
            <span className="gov-strip-green" />
          </div>
        ) : null}

        {!isCompactViewport && !useLauncherHomeLayout ? (
          <div className="workspace-header-floating-controls">
            <button
              type="button"
              className={[
                'workspace-expand-button',
                'workspace-expand-button--floating',
                isWorkspaceExpanded ? 'workspace-expand-button-active' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={handleToggleWorkspaceExpanded}
            >
              <AppIcon name={isWorkspaceExpanded ? 'compress' : 'expand'} size={16} />
              <span>{isWorkspaceExpanded ? 'Exit Workspace' : 'Expand Workspace'}</span>
            </button>
            <div className="workspace-sync-floating-panel">
              <span className={syncState.online ? '' : 'text-danger'}>
                {syncState.online
                  ? `${syncState.syncing ? 'Syncing' : 'Sync'} ${syncState.pending}${syncState.failed ? ` / F${syncState.failed}` : ''}${syncState.authErrors ? ` / A${syncState.authErrors}` : ''}${syncState.conflicts ? ` / C${syncState.conflicts}` : ''}`
                  : 'Offline'}
              </span>
              <span>{`${syncHealthLabel} | ${rtStatusLabel}`}</span>
              {syncState.syncing || syncState.runTotal ? (
                <span>{`Run ${syncState.runProcessed || 0}/${syncState.runTotal || 0} | Pull ${syncState.runPulled || 0}`}</span>
              ) : null}
              {manualSyncNote ? <span>{manualSyncNote}</span> : null}
              <button
                type="button"
                className="ghost-light-button small-button"
                onClick={() => void handleManualSync()}
                disabled={!syncState.online || manualSyncBusy || syncState.syncing}
                title="Manual sync now"
              >
                {manualSyncBusy || syncState.syncing ? 'Syncing...' : 'Sync now'}
              </button>
              <button
                type="button"
                className="ghost-light-button small-button"
                onClick={() => void handleRefreshFromCloud()}
                disabled={!syncState.online || cloudRefreshBusy || !profile}
                title="Pull substation and records from cloud into local cache"
              >
                {cloudRefreshBusy ? 'Refreshing...' : 'Refresh From Cloud'}
              </button>
              {showRepairImportSync ? (
                <button
                  type="button"
                  className="ghost-light-button small-button"
                  onClick={() => void handleRepairImportSync()}
                  disabled={!syncState.online || repairSyncBusy || syncState.syncing}
                  title="Repair imported record ownership and retry sync"
                >
                  {repairSyncBusy || syncState.syncing
                    ? 'Repairing...'
                    : 'Repair Imported Records & Retry Sync'}
                </button>
              ) : null}
              {isMainAdmin ? (
                <button
                  type="button"
                  className="ghost-light-button small-button"
                  onClick={() => void handleForceSync()}
                  disabled={!syncState.online || forceSyncBusy || syncState.syncing}
                  title="Force sync failed/conflict queue"
                >
                  {forceSyncBusy || syncState.syncing ? 'Running...' : 'Force sync'}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="workspace-header-inner">
          <div className="workspace-header-left">
            {useLauncherHomeLayout ? (
              <button
                type="button"
                className="header-icon-button"
                onClick={toggleLauncherDrawer}
                aria-label={launcherDrawerOpen ? 'Close menu' : 'Open account menu'}
                aria-expanded={launcherDrawerOpen}
              >
                <AppIcon name="menu" />
              </button>
            ) : (
              <button
                type="button"
                className="header-icon-button"
                onClick={handleToggleSidebar}
                aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
              >
                <AppIcon name="menu" />
              </button>
            )}

            {!useLauncherHomeLayout ? (
              <button
                type="button"
                className="header-icon-button workspace-theme-toggle"
                onClick={handleToggleUiTheme}
                aria-label={uiTheme === 'dark' ? 'Light mode' : 'Dark mode'}
                title={uiTheme === 'dark' ? 'Light mode' : 'Dark mode'}
              >
                <AppIcon name={uiTheme === 'dark' ? 'sun' : 'moon'} />
              </button>
            ) : null}

            <div className="workspace-brand workspace-brand-qt33">
              <Qt33OffsiteBrand variant="header" onRefresh={handleBrandRefresh} />
              <div className="workspace-brand-copy">
                <strong className="workspace-brand-title">{brandTitle}</strong>
                <span className="workspace-brand-sub">{brandSubtitle}</span>
              </div>
            </div>
          </div>

          <div className="workspace-header-center">
            {!useLauncherHomeLayout ? (
              <>
                <p className="workspace-breadcrumbs">
                  {currentBreadcrumbs.map((item, index) => (
                    <span key={`${item}-${index}`}>
                      {index ? <span className="workspace-breadcrumb-separator">&gt;</span> : null}
                      {item}
                    </span>
                  ))}
                </p>
                <h1>{currentPageTitle}</h1>
              </>
            ) : null}
          </div>

          <div className="workspace-header-right">
            {useLauncherHomeLayout && isConnectedAppProfile ? (
              <>
                <button
                  type="button"
                  className={[
                    'header-icon-button',
                    'workspace-sync-icon-button',
                    syncState.failed > 0 || syncState.authErrors > 0
                      ? 'workspace-sync-icon-button--error'
                      : '',
                    !syncState.online ? 'workspace-sync-icon-button--offline' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => navigate('/app/sync-monitor')}
                  title={
                    !syncState.online
                      ? 'Offline — open Sync Monitor'
                      : manualSyncBusy || syncState.syncing
                        ? 'Syncing…'
                        : syncState.failed > 0 || syncState.authErrors > 0
                          ? 'Sync issue — open Sync Monitor'
                          : syncState.pending > 0
                            ? `${syncState.pending} pending — Sync Monitor`
                            : 'Sync Monitor'
                  }
                  aria-label="Sync Monitor"
                >
                  <span className="workspace-sync-icon-inner" aria-hidden="true">
                    {manualSyncBusy || syncState.syncing ? (
                      <span className="workspace-sync-icon-spinner" />
                    ) : (
                      <AppIcon name="sync" size={18} />
                    )}
                  </span>
                  {syncState.pending > 0 && !syncState.syncing && !manualSyncBusy ? (
                    <span className="workspace-sync-badge workspace-sync-badge--pending" />
                  ) : null}
                  {syncState.failed > 0 || syncState.authErrors > 0 ? (
                    <span className="workspace-sync-badge workspace-sync-badge--error" />
                  ) : null}
                </button>
                <button
                  type="button"
                  className="header-icon-button"
                  onClick={toggleLauncherDrawer}
                  aria-label="Account menu"
                  aria-expanded={launcherDrawerOpen}
                >
                  <AppIcon name="profile" size={18} />
                </button>
              </>
            ) : null}

            {!useLauncherHomeLayout ? (
              <div ref={dropdownRef} className="workspace-profile-shell">
              <button
                type="button"
                className="workspace-profile-button"
                onClick={() => setProfileMenuOpen((current) => !current)}
              >
                <div className="workspace-profile-avatar">
                  {currentUserName.slice(0, 1).toUpperCase()}
                </div>
                <div className="workspace-profile-copy">
                  <strong>{currentUserLabel}</strong>
                  <span>{roleLabel || 'Pending profile'}</span>
                </div>
                <AppIcon name={profileMenuOpen ? 'chevronDown' : 'chevronRight'} size={16} />
              </button>

              {profileMenuOpen ? (
                <div className="workspace-profile-menu">
                  <div className="workspace-profile-menu-header">
                    <strong>{currentUserName}</strong>
                    <span>{resolveDisplayUsername(profile, session?.user)}</span>
                  </div>
                  <div className="workspace-profile-meta">
                    <div>
                      <span>Role</span>
                      <strong>{roleLabel || 'Pending'}</strong>
                    </div>
                    <div>
                      <span>Status</span>
                      <strong>{approvalLabel}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="workspace-profile-action"
                    onClick={() => navigate('/app/session')}
                  >
                    <AppIcon name="session" size={16} />
                    <span>Session</span>
                  </button>
                  <button
                    type="button"
                    className="workspace-profile-action workspace-profile-action-danger"
                    onClick={() => void signOut()}
                    disabled={!session || authBusy}
                  >
                    <AppIcon name="signOut" size={16} />
                    <span>{authBusy ? 'Working...' : 'Sign Out'}</span>
                  </button>
                </div>
              ) : null}
              </div>
            ) : null}

            {!useLauncherHomeLayout ? (
              <label className="header-substation-picker" htmlFor="workspace-substation">
              <span>Substation</span>
              {isCompactViewport ? (
                <span className={syncState.online ? '' : 'text-danger'}>
                  {syncState.online
                    ? `${syncState.syncing ? 'Syncing' : 'Sync'} ${syncState.pending}${syncState.failed ? ` / F${syncState.failed}` : ''}${syncState.authErrors ? ` / A${syncState.authErrors}` : ''}${syncState.conflicts ? ` / C${syncState.conflicts}` : ''}`
                    : 'Offline'}
                </span>
              ) : null}
              {isCompactViewport && (syncState.syncing || syncState.runTotal) ? (
                <span>{`Run ${syncState.runProcessed || 0}/${syncState.runTotal || 0} | Pull ${syncState.runPulled || 0}`}</span>
              ) : null}
              {isCompactViewport && manualSyncNote ? <span>{manualSyncNote}</span> : null}
              {isCompactViewport ? (
                <span>{`${syncHealthLabel} | ${rtStatusLabel}`}</span>
              ) : null}
              {isCompactViewport ? (
                <button
                  type="button"
                  className="ghost-light-button small-button"
                  onClick={() => void handleManualSync()}
                  disabled={!syncState.online || manualSyncBusy || syncState.syncing}
                  title="Manual sync now"
                >
                  {manualSyncBusy || syncState.syncing ? 'Syncing...' : 'Sync now'}
                </button>
              ) : null}
              {isCompactViewport && isMainAdmin ? (
                <button
                  type="button"
                  className="ghost-light-button small-button"
                  onClick={() => void handleForceSync()}
                  disabled={!syncState.online || forceSyncBusy || syncState.syncing}
                  title="Force sync failed/conflict queue"
                >
                  {forceSyncBusy || syncState.syncing ? 'Running...' : 'Force sync'}
                </button>
              ) : null}
              <select
                id="workspace-substation"
                value={preferredSubstationId}
                onChange={(event) => {
                  const nextValue = event.target.value
                  setPreferredSubstationIdState(nextValue)
                  setPreferredSubstationId(nextValue)
                }}
              >
                {isMainAdmin ? <option value="">All</option> : null}
                {substations.map((substation) => (
                  <option key={substation.id} value={substation.id}>
                    {substation.name}
                  </option>
                ))}
              </select>
              </label>
            ) : null}
          </div>
        </div>
      </header>

      {!useLauncherHomeLayout ? (
        <button
          type="button"
          className={[
            'workspace-sidebar-backdrop',
            showMobileSidebar ? 'workspace-sidebar-backdrop-visible' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          aria-label="Close navigation"
          aria-hidden={!showMobileSidebar}
          tabIndex={showMobileSidebar ? 0 : -1}
          onClick={() => {
            setSidebarCollapsedState(true)
            setSidebarCollapsed(true)
          }}
        />
      ) : null}

      {useLauncherHomeLayout ? (
        <>
          <button
            type="button"
            className={[
              'workspace-sidebar-backdrop',
              launcherDrawerOpen ? 'workspace-sidebar-backdrop-visible' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-label="Close account menu"
            aria-hidden={!launcherDrawerOpen}
            tabIndex={launcherDrawerOpen ? 0 : -1}
            onClick={closeLauncherDrawer}
          />
          <aside
            className={[
              'launcher-account-drawer',
              launcherDrawerOpen ? 'launcher-account-drawer-open' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-label="Account menu"
            aria-hidden={!launcherDrawerOpen}
          >
            <div className="launcher-account-drawer-brand">
              <Qt33OffsiteBrand variant="header" onRefresh={handleBrandRefresh} />
              <strong className="launcher-drawer-email">
                {profile?.email || session?.user?.email || '—'}
              </strong>
              <span className="muted-copy">{resolveDisplayUsername(profile, session?.user)}</span>
              <span className="muted-copy">{roleLabel || 'User'}</span>
              {isConnectedAppProfile ? (
                <span
                  className={[
                    'launcher-drawer-sync-pill',
                    syncState.syncing || manualSyncBusy ? 'is-syncing' : '',
                    !syncState.online ? 'is-offline' : '',
                    syncState.failed > 0 || syncState.authErrors > 0 ? 'has-error' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {!syncState.online
                    ? 'Offline'
                    : syncState.syncing || manualSyncBusy
                      ? 'Syncing…'
                      : syncState.failed > 0 || syncState.authErrors > 0
                        ? 'Sync needs attention'
                        : syncState.pending > 0
                          ? `${syncState.pending} pending`
                          : 'Synced'}
                </span>
              ) : null}
              {isConnectedAppProfile && manualSyncNote ? (
                <span className="launcher-drawer-sync-error">{manualSyncNote}</span>
              ) : null}
            </div>
            <button
              type="button"
              className="workspace-profile-action"
              onClick={() => {
                closeLauncherDrawer()
                navigate('/app/session')
              }}
            >
              <AppIcon name="session" size={16} />
              <span>Session / Settings</span>
            </button>
            {isConnectedAppProfile && canSelfDeleteAccount(profile?.role) ? (
              <button
                type="button"
                className="workspace-profile-action"
                onClick={() => {
                  closeLauncherDrawer()
                  navigate('/app/session')
                }}
              >
                <AppIcon name="profile" size={16} />
                <span>Delete account</span>
              </button>
            ) : null}
            {isConnectedAppProfile ? (
              <button
                type="button"
                className="workspace-profile-action workspace-profile-action-danger"
                onClick={() => {
                  closeLauncherDrawer()
                  void signOut()
                }}
                disabled={!session || authBusy}
              >
                <AppIcon name="signOut" size={16} />
                <span>{authBusy ? 'Working…' : 'Sign out'}</span>
              </button>
            ) : null}
          </aside>
        </>
      ) : null}

      <div className="workspace-body">
        {!useLauncherHomeLayout ? (
        <aside className="sidebar workspace-sidebar" aria-label="Primary navigation">
          <nav className="workspace-nav">
            {visibleGroups.map((group) => (
              <section
                key={group.key}
                className={[
                  'workspace-nav-group',
                  expandedGroups[group.key] ? 'workspace-nav-group-open' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <button
                  type="button"
                  className="workspace-nav-group-toggle"
                  onClick={() => handleGroupToggle(group.key)}
                  title={sidebarCollapsed ? group.label : undefined}
                >
                  {!sidebarCollapsed ? (
                    <span>{group.label}</span>
                  ) : (
                    <span className="workspace-nav-group-dot" />
                  )}
                  <AppIcon
                    name={expandedGroups[group.key] ? 'chevronDown' : 'chevronRight'}
                    size={14}
                  />
                </button>
                <div className="workspace-nav-group-body">
                  {group.items.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      title={sidebarCollapsed ? item.label : undefined}
                      onClick={() => {
                        startRouteLoading()
                        if (isCompactViewport) {
                          setSidebarCollapsedState(true)
                          setSidebarCollapsed(true)
                        } else if (!hasStoredSidebarPreference()) {
                          setSidebarCollapsedState(Boolean(item.focusMode))
                        }

                        if (!item.focusMode && workspaceExpanded) {
                          exitWorkspaceExpanded()
                        }
                      }}
                      className={({ isActive }) =>
                        [
                          'nav-link workspace-nav-link',
                          isActive
                            ? 'nav-link-active workspace-nav-link-active'
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' ')
                      }
                      end={item.to === '/app/dashboard'}
                    >
                      <span className="workspace-nav-link-icon">
                        <AppIcon name={item.icon} size={18} />
                      </span>
                      {!sidebarCollapsed ? (
                        <span className="workspace-nav-link-copy">
                          <strong>{item.label}</strong>
                          <small>{item.groupLabel || item.section}</small>
                        </span>
                      ) : null}
                    </NavLink>
                  ))}
                </div>
              </section>
            ))}
          </nav>
        </aside>
        ) : null}

        <main className="content-shell workspace-content-shell">
          {profile?.must_change_password ? (
            <section className="callout warning-callout workspace-inline-note">
              <p>
                Temporary password active aahe. Secure password set karanyasathi Session
                page open kara.
              </p>
            </section>
          ) : null}

          {profileError ? (
            <section className="callout info-callout workspace-inline-note">
              <p>{profileError}</p>
            </section>
          ) : null}

          {referenceError ? (
            <section className="callout warning-callout workspace-inline-note">
              <p>{referenceError}</p>
            </section>
          ) : null}

          <Suspense
            fallback={
              <div className="loading-screen loading-screen-spinner-only" role="status" aria-live="polite">
                <div className="global-loading-spinner" aria-hidden="true" />
              </div>
            }
          >
            <Outlet />
          </Suspense>
          <section className="content-card workspace-footer-card" style={{ marginTop: '1rem' }}>
            <p className="muted-copy">
              <Link to="/privacy-policy">Privacy Policy</Link>
              {' · '}
              Contact: qt33dlrerp@gmail.com |{' '}
              <a
                href="https://youtube.com/@qt-unifiedsubstationerp?si=AMl-m0btmMKwHAjh"
                target="_blank"
                rel="noreferrer"
                aria-label="Open YouTube channel"
                title="YouTube"
              >
                <AppIcon name="youtube" size={14} />
              </a>
            </p>
          </section>
        </main>
      </div>
    </div>
  )
}
