import { lazy, Suspense, useEffect, useMemo, useState } from 'react'

import {
  BrowserRouter,
  HashRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'

import { App as CapacitorApp } from '@capacitor/app'

import { Capacitor } from '@capacitor/core'

import AdSenseRouteLoader from './components/AdSenseRouteLoader'
import NativeUpdatePrompt from './components/NativeUpdatePrompt'

import AppShell from './components/AppShell'

import { AuthProvider, useAuth } from './context/AuthContext'

import { isConnectedAppProfile, useLauncherHomeLayout } from './lib/appProfile'
import {
  isLauncherDrawerOpen,
  requestLauncherDrawerClose,
} from './lib/launcherDrawerBridge'

import { startRouteLoading, stopRouteLoading, subscribePageLoading } from './lib/pageLoading'

import { isOfflineLocalSingleUserProfile } from './lib/runtimeConfig'
import { WORKSPACE_STATES } from './lib/workspaceLifecycle'

const AppRouter = Capacitor.isNativePlatform() ? HashRouter : BrowserRouter

function AdminOnlyPage({ children }) {

  const { isMainAdmin } = useAuth()



  if (!isMainAdmin) {

    return <Navigate to="/app" replace />

  }



  return children

}



function UserManagerPage({ children }) {

  const { canManageUsers, authBootstrapLoading, workspaceReady, profileValidationReady } = useAuth()



  if (authBootstrapLoading || !workspaceReady || !profileValidationReady) {

    return <LoadingScreen />

  }



  if (!canManageUsers) {

    return <Navigate to="/app" replace />

  }



  return children

}



function ModulePage({ moduleKey, children }) {

  const { canViewModule } = useAuth()



  if (!canViewModule(moduleKey)) {

    return <Navigate to="/app" replace />

  }



  return children

}



const ArchitecturePage = lazy(() => import('./pages/ArchitecturePage'))

const AssetHistoryAccountPage = lazy(() => import('./pages/AssetHistoryAccountPage'))

const AuditPage = lazy(() => import('./pages/AuditPage'))

const BatteryPage = lazy(() => import('./pages/BatteryPage'))

const ChargeHandoverPage = lazy(() => import('./pages/ChargeHandoverPage'))

const DailyLogPage = lazy(() => import('./pages/DailyLogPage'))

const FeedbackPage = lazy(() => import('./pages/FeedbackPage'))

const FaultsPage = lazy(() => import('./pages/FaultsPage'))

const FeederHistoryAccountPage = lazy(() => import('./pages/FeederHistoryAccountPage'))

const HistoryRegisterPage = lazy(() => import('./pages/HistoryRegisterPage'))

const HomePage = lazy(() => import('./pages/HomePage'))

const OfflineHomeMenuPage = lazy(() => import('./pages/OfflineHomeMenuPage'))

const LoginPage = lazy(() => import('./pages/LoginPage'))

const MaintenancePage = lazy(() => import('./pages/MaintenancePage'))

const MastersPage = lazy(() => import('./pages/MastersPage'))

const MonthEndPackPage = lazy(() => import('./pages/MonthEndPackPage'))

const NoticeBoardPage = lazy(() => import('./pages/NoticeBoardPage'))

const ReportCenterPage = lazy(() => import('./pages/ReportCenterPage'))

const SessionPage = lazy(() => import('./pages/SessionPage'))

const DeleteAccountInfoPage = lazy(() => import('./pages/DeleteAccountInfoPage'))

const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicyPage'))

const SubstationsPage = lazy(() => import('./pages/SubstationsPage'))

const SyncMonitorPage = lazy(() => import('./pages/SyncMonitorPage'))

const UsersPage = lazy(() => import('./pages/UsersPage'))

const AttendanceModule = import.meta.env.VITE_ENABLE_ATTENDANCE_MODULE === 'true'
  ? lazy(() => import('./modules/attendance/index.jsx'))
  : null



const LandingPage = lazy(() => import('./pages/public/LandingPage'))

const AboutPage = lazy(() => import('./pages/public/AboutPage'))

const FeaturesPage = lazy(() => import('./pages/public/FeaturesPage'))

const HowItWorksPage = lazy(() => import('./pages/public/HowItWorksPage'))

const OperatorGuidePage = lazy(() => import('./pages/public/OperatorGuidePage'))

const ReportsGuidePage = lazy(() => import('./pages/public/ReportsGuidePage'))

const DlrGuidePage = lazy(() => import('./pages/public/DlrGuidePage'))

const FaqPage = lazy(() => import('./pages/public/FaqPage'))

const ContactPage = lazy(() => import('./pages/public/ContactPage'))

const TermsPage = lazy(() => import('./pages/public/TermsPage'))



const LEGACY_APP_PATHS = [

  'dashboard',

  'masters',

  'substations',

  'employees',

  'daily-log',

  'battery',

  'faults',

  'maintenance',

  'charge-handover',

  'history-register',

  'feeder-history-account',

  'asset-history-account',

  'report-center',

  'month-end-pack',

  'notices',

  'feedback',

  'audit',

  'session',

  'sync-monitor',

  'architecture',

  'users',

]



function LoadingScreen() {

  return (

    <div className="loading-screen loading-screen-spinner-only" role="status" aria-live="polite">
      <div className="global-loading-spinner" aria-hidden="true" />
    </div>

  )

}



function WorkspaceBootstrapErrorPanel({ message, onRetry, onSignOut, busy }) {

  return (

    <div className="loading-screen" role="alert">

      <div className="loading-card app-crash-card">

        <p className="eyebrow">Workspace setup</p>

        <h1>Dashboard load hou shakla nahi</h1>

        <p>{message || 'Network error ke mule workspace ready nahi. Punha try kara.'}</p>

        <div className="form-actions" style={{ marginTop: '1rem' }}>

          <button type="button" className="primary-button" disabled={busy} onClick={onRetry}>

            Retry

          </button>

          <button type="button" className="ghost-button" disabled={busy} onClick={onSignOut}>

            Sign out

          </button>

        </div>

      </div>

    </div>

  )

}



function NativeBackButtonHandler() {

  const location = useLocation()



  useEffect(() => {

    if (!useLauncherHomeLayout || !Capacitor.isNativePlatform()) {
      return () => {}
    }

    let backBusy = false
    let lastHomeBackPress = 0

    const listenerPromise = CapacitorApp.addListener('backButton', async ({ canGoBack }) => {
      if (backBusy) {
        return
      }
      backBusy = true
      try {
        if (isLauncherDrawerOpen()) {
          requestLauncherDrawerClose()
          return
        }

        const atHome =
          location.pathname === '/app' || location.pathname === '/app/'

        if (!atHome && canGoBack) {
          window.history.back()
          return
        }

        const now = Date.now()
        if (now - lastHomeBackPress < 2000) {
          const shouldExit = window.confirm('Exit application?')
          if (shouldExit) {
            await CapacitorApp.exitApp()
          }
          lastHomeBackPress = 0
          return
        }

        lastHomeBackPress = now
      } finally {
        window.setTimeout(() => {
          backBusy = false
        }, 150)
      }
    })



    return () => {

      void listenerPromise.then((handle) => handle.remove())

    }

  }, [location.pathname])

  return null
}

function PublicRoute() {

  const { session, authLoading, recoveryMode } = useAuth()



  if (authLoading) {

    return <LoadingScreen />

  }



  if (session && !recoveryMode) {

    return <Navigate to="/app" replace />

  }



  return (

    <Suspense fallback={<LoadingScreen />}>

      <LoginPage />

    </Suspense>

  )

}



const SUBSTATION_SETUP_ALLOWED_PATHS = new Set([
  '/app/substations',
  '/app/session',
])

function SubstationSetupRouteGuard({ children }) {
  const { isSubstationSetupRequired, workspaceState } = useAuth()
  const location = useLocation()

  const setupRequired =
    isSubstationSetupRequired ||
    workspaceState === WORKSPACE_STATES.SUBSTATION_SETUP_REQUIRED ||
    workspaceState === WORKSPACE_STATES.SETUP_REQUIRED

  if (!setupRequired) {
    return children
  }

  const path = location.pathname.replace(/\/+$/, '') || '/app'
  if (SUBSTATION_SETUP_ALLOWED_PATHS.has(path)) {
    return children
  }

  return <Navigate to="/app/substations" replace state={{ workspaceSetup: true }} />
}

function ProtectedRoute() {

  const {
    session,
    authLoading,
    authBootstrapLoading,
    authBusy,
    recoveryMode,
    profile,
    profileValidationReady,
    profileError,
    refreshProfile,
    signOut,
  } = useAuth()

  const location = useLocation()

  const [bootstrapTimedOut, setBootstrapTimedOut] = useState(false)



  useEffect(() => {

    if (!authBootstrapLoading) {

      return undefined

    }



    const timer = window.setTimeout(() => {

      setBootstrapTimedOut(true)

    }, 9000)



    return () => {

      window.clearTimeout(timer)

      setBootstrapTimedOut(false)

    }

  }, [authBootstrapLoading])



  if (authLoading) {

    return <LoadingScreen />

  }



  if (!session || recoveryMode) {

    return <Navigate to="/login" replace />

  }



  if (authBootstrapLoading && !bootstrapTimedOut) {

    return <LoadingScreen />

  }



  if (bootstrapTimedOut && authBootstrapLoading) {

    return (

      <WorkspaceBootstrapErrorPanel

        message={profileError}

        busy={authBusy}

        onRetry={() => {

          setBootstrapTimedOut(false)

          void refreshProfile().catch(() => {})

        }}

        onSignOut={() => {

          void signOut().catch(() => {})

        }}

      />

    )

  }



  if (profileValidationReady && !profile) {

    return <Navigate to="/login" replace state={{ authError: profileError || '' }} />

  }



  if (!profile) {

    return <LoadingScreen />

  }



  if (profile?.must_change_password && location.pathname !== '/app/session') {

    return <Navigate to="/app/session" replace />

  }



  return (

    <Suspense fallback={<LoadingScreen />}>

      <SubstationSetupRouteGuard>

        <AppShell />

      </SubstationSetupRouteGuard>

    </Suspense>

  )

}



function WorkspaceIndexPage() {
  if (useLauncherHomeLayout) {
    return <OfflineHomeMenuPage />
  }

  return <HomePage />
}



function RootPage() {

  if (isOfflineLocalSingleUserProfile) {

    return <Navigate to="/app" replace />

  }



  return (

    <Suspense fallback={<LoadingScreen />}>

      <LandingPage />

    </Suspense>

  )

}



function PublicPage({ children }) {

  return <Suspense fallback={<LoadingScreen />}>{children}</Suspense>

}



function GlobalLoadingLayer() {
  const skipGlobalLoading = isOfflineLocalSingleUserProfile || isConnectedAppProfile
  const location = useLocation()

  const routeKey = useMemo(

    () => `${location.pathname}|${location.search}|${location.hash}`,

    [location.hash, location.pathname, location.search],

  )

  const [loadingState, setLoadingState] = useState({

    isActive: false,

    navPendingCount: 0,

    requestPendingCount: 0,

    activeSinceMs: 0,

    token: 0,

  })



  useEffect(() => {
    if (skipGlobalLoading) {
      return undefined
    }

    return subscribePageLoading((state) => setLoadingState(state))
  }, [skipGlobalLoading])



  useEffect(() => {
    if (skipGlobalLoading) {
      return undefined
    }

    startRouteLoading()

    const stopTimer = window.setTimeout(() => {

      stopRouteLoading()

    }, 1200)

    return () => {

      window.clearTimeout(stopTimer)

    }

  }, [routeKey, skipGlobalLoading])



  const onLauncherHome =
    useLauncherHomeLayout &&
    (location.pathname === '/app' || location.pathname === '/app/')

  if (skipGlobalLoading || !loadingState.isActive || onLauncherHome) {
    return null
  }

  return (
    <div className="global-loading-simple global-loading-simple--route" role="status" aria-live="polite">
      <div className="global-loading-spinner" aria-hidden="true" />
    </div>
  )
}



export default function App() {

  return (

    <AuthProvider>

      <AppRouter>

        <NativeBackButtonHandler />

        <AdSenseRouteLoader />

        <NativeUpdatePrompt />

        <GlobalLoadingLayer />

        <Routes>

          <Route path="/" element={<RootPage />} />

          <Route

            path="/about"

            element={

              <PublicPage>

                <AboutPage />

              </PublicPage>

            }

          />

          <Route

            path="/features"

            element={

              <PublicPage>

                <FeaturesPage />

              </PublicPage>

            }

          />

          <Route

            path="/how-it-works"

            element={

              <PublicPage>

                <HowItWorksPage />

              </PublicPage>

            }

          />

          <Route

            path="/operator-guide"

            element={

              <PublicPage>

                <OperatorGuidePage />

              </PublicPage>

            }

          />

          <Route

            path="/reports-guide"

            element={

              <PublicPage>

                <ReportsGuidePage />

              </PublicPage>

            }

          />

          <Route

            path="/dlr-guide"

            element={

              <PublicPage>

                <DlrGuidePage />

              </PublicPage>

            }

          />

          <Route

            path="/faq"

            element={

              <PublicPage>

                <FaqPage />

              </PublicPage>

            }

          />

          <Route

            path="/contact"

            element={

              <PublicPage>

                <ContactPage />

              </PublicPage>

            }

          />

          <Route

            path="/terms"

            element={

              <PublicPage>

                <TermsPage />

              </PublicPage>

            }

          />

          <Route path="/login" element={<PublicRoute />} />

          <Route

            path="/delete-account"

            element={

              <PublicPage>

                <DeleteAccountInfoPage />

              </PublicPage>

            }

          />

          <Route

            path="/privacy-policy"

            element={

              <PublicPage>

                <PrivacyPolicyPage />

              </PublicPage>

            }

          />

          <Route

            path="/privacy"

            element={

              <PublicPage>

                <PrivacyPolicyPage />

              </PublicPage>

            }

          />

          <Route path="/app" element={<ProtectedRoute />}>

            <Route index element={<WorkspaceIndexPage />} />

            <Route path="dashboard" element={<HomePage />} />

            <Route

              path="masters"

              element={

                isOfflineLocalSingleUserProfile

                  ? <MastersPage />

                  : (

                    <UserManagerPage>

                      <MastersPage />

                    </UserManagerPage>

                    )

              }

            />

            <Route

              path="substations"

              element={

                isOfflineLocalSingleUserProfile ? (

                  <SubstationsPage />

                ) : (

                  <UserManagerPage>

                    <SubstationsPage />

                  </UserManagerPage>

                )

              }

            />

            <Route path="employees" element={<Navigate to="/app" replace />} />

            <Route

              path="daily-log"

              element={

                <ModulePage moduleKey="daily_log">

                  <DailyLogPage />

                </ModulePage>

              }

            />

            <Route

              path="battery"

              element={

                <ModulePage moduleKey="battery">

                  <BatteryPage />

                </ModulePage>

              }

            />

            <Route

              path="faults"

              element={

                <ModulePage moduleKey="faults">

                  <FaultsPage />

                </ModulePage>

              }

            />

            <Route

              path="maintenance"

              element={

                <ModulePage moduleKey="maintenance">

                  <MaintenancePage />

                </ModulePage>

              }

            />

            <Route

              path="charge-handover"

              element={

                <ModulePage moduleKey="charge_handover">

                  <ChargeHandoverPage />

                </ModulePage>

              }

            />

            <Route

              path="history-register"

              element={

                <ModulePage moduleKey="history_register">

                  <HistoryRegisterPage />

                </ModulePage>

              }

            />

            <Route

              path="feeder-history-account"

              element={

                <ModulePage moduleKey="history_register">

                  <FeederHistoryAccountPage />

                </ModulePage>

              }

            />

            <Route

              path="asset-history-account"

              element={

                <ModulePage moduleKey="history_register">

                  <AssetHistoryAccountPage />

                </ModulePage>

              }

            />

            <Route

              path="report-center"

              element={

                <ModulePage moduleKey="reports">

                  <ReportCenterPage />

                </ModulePage>

              }

            />

            <Route

              path="month-end-pack"

              element={

                <ModulePage moduleKey="reports">

                  <MonthEndPackPage />

                </ModulePage>

              }

            />

            <Route

              path="notices"

              element={

                <ModulePage moduleKey="notices">

                  <NoticeBoardPage />

                </ModulePage>

              }

            />

            <Route

              path="feedback"

              element={

                <ModulePage moduleKey="feedback">

                  <FeedbackPage />

                </ModulePage>

              }

            />

            {!isOfflineLocalSingleUserProfile ? (

              <Route

                path="audit"

                element={

                  <AdminOnlyPage>

                    <AuditPage />

                  </AdminOnlyPage>

                }

              />

            ) : null}

            <Route path="session" element={<SessionPage />} />

            {AttendanceModule ? (
              <Route path="attendance" element={
                <Suspense fallback={<LoadingScreen />}>
                  <AttendanceModule />
                </Suspense>
              } />
            ) : null}

            {!isOfflineLocalSingleUserProfile ? (

              <Route

                path="sync-monitor"

                element={

                  <AdminOnlyPage>

                    <SyncMonitorPage />

                  </AdminOnlyPage>

                }

              />

            ) : null}

            {!isOfflineLocalSingleUserProfile ? (

              <Route

                path="architecture"

                element={

                  <AdminOnlyPage>

                    <ArchitecturePage />

                  </AdminOnlyPage>

                }

              />

            ) : null}

            {!isOfflineLocalSingleUserProfile ? (

              <Route

                path="users"

                element={

                  <UserManagerPage>

                    <UsersPage />

                  </UserManagerPage>

                }

              />

            ) : null}

          </Route>

          {LEGACY_APP_PATHS.map((segment) => (

            <Route

              key={segment}

              path={`/${segment}`}

              element={

                <Navigate to={segment === 'dashboard' ? '/app' : `/app/${segment}`} replace />

              }

            />

          ))}

          <Route path="*" element={<Navigate to="/" replace />} />

        </Routes>

      </AppRouter>

    </AuthProvider>

  )

}

