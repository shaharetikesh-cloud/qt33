import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import AppShell from './components/AppShell'
import { AuthProvider, useAuth } from './context/AuthContext'
import { startRouteLoading, stopRouteLoading, subscribePageLoading } from './lib/pageLoading'
import { isOfflineLocalSingleUserProfile } from './lib/runtimeConfig'

function AdminOnlyPage({ children }) {
  const { isMainAdmin } = useAuth()

  if (!isMainAdmin) {
    return <Navigate to="/" replace />
  }

  return children
}

function UserManagerPage({ children }) {
  const { canManageUsers } = useAuth()

  if (!canManageUsers) {
    return <Navigate to="/" replace />
  }

  return children
}

function ModulePage({ moduleKey, children }) {
  const { canViewModule } = useAuth()

  if (!canViewModule(moduleKey)) {
    return <Navigate to="/" replace />
  }

  return children
}

const ArchitecturePage = lazy(() => import('./pages/ArchitecturePage'))
const AssetHistoryAccountPage = lazy(() => import('./pages/AssetHistoryAccountPage'))
const AuditPage = lazy(() => import('./pages/AuditPage'))
const BatteryPage = lazy(() => import('./pages/BatteryPage'))
const ChargeHandoverPage = lazy(() => import('./pages/ChargeHandoverPage'))
const DailyLogPage = lazy(() => import('./pages/DailyLogPage'))
const EmployeesPage = lazy(() => import('./pages/EmployeesPage'))
const FeedbackPage = lazy(() => import('./pages/FeedbackPage'))
const FaultsPage = lazy(() => import('./pages/FaultsPage'))
const FeederHistoryAccountPage = lazy(() => import('./pages/FeederHistoryAccountPage'))
const HistoryRegisterPage = lazy(() => import('./pages/HistoryRegisterPage'))
const HomePage = lazy(() => import('./pages/HomePage'))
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

function LoadingScreen() {
  return (
    <div className="loading-screen">
      <div className="loading-card">
        <p className="eyebrow">QT33</p>
        <h1>Preparing local workspace...</h1>
        <p>Device storage init hot aahe. Krupaya thoda wait kara.</p>
      </div>
    </div>
  )
}

function NativeBackButtonHandler() {
  const location = useLocation()

  useEffect(() => {
    if (!isOfflineLocalSingleUserProfile || !Capacitor.isNativePlatform()) {
      return () => {}
    }

    let backBusy = false
    const listenerPromise = CapacitorApp.addListener('backButton', async ({ canGoBack }) => {
      if (backBusy) {
        return
      }
      backBusy = true
      try {
        const atDashboard = location.pathname === '/' || location.pathname === ''
        if (atDashboard || !canGoBack) {
          const shouldExit = window.confirm('Exit application?')
          if (shouldExit) {
            await CapacitorApp.exitApp()
          }
          return
        }
        window.history.back()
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
  const { session, loading, recoveryMode } = useAuth()

  if (loading) {
    return <LoadingScreen />
  }

  if (session && !recoveryMode) {
    return <Navigate to="/" replace />
  }

  return (
    <Suspense fallback={<LoadingScreen />}>
      <LoginPage />
    </Suspense>
  )
}

function ProtectedRoute() {
  const { session, loading, recoveryMode, profile } = useAuth()
  const location = useLocation()

  if (loading) {
    return <LoadingScreen />
  }

  if (!session || recoveryMode) {
    return <Navigate to="/login" replace />
  }

  if (profile?.must_change_password && location.pathname !== '/session') {
    return <Navigate to="/session" replace />
  }

  return (
    <Suspense fallback={<LoadingScreen />}>
      <AppShell />
    </Suspense>
  )
}

function WorkspaceIndexPage() {
  return <HomePage />
}

function GlobalLoadingLayer() {
  if (isOfflineLocalSingleUserProfile) {
    return null
  }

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
    return subscribePageLoading((state) => setLoadingState(state))
  }, [])

  useEffect(() => {
    startRouteLoading()
    const stopTimer = window.setTimeout(() => {
      stopRouteLoading()
    }, 1200)
    return () => {
      window.clearTimeout(stopTimer)
    }
  }, [routeKey])

  if (!loadingState.isActive) {
    return null
  }

  return (
    <div className="global-loading-simple" role="status" aria-live="polite">
      <div className="global-loading-spinner" aria-hidden="true" />
      <span>Loading page, please wait...</span>
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <NativeBackButtonHandler />
        <GlobalLoadingLayer />
        <Routes>
          <Route path="/login" element={<PublicRoute />} />
          <Route
            path="/delete-account"
            element={
              <Suspense fallback={<LoadingScreen />}>
                <DeleteAccountInfoPage />
              </Suspense>
            }
          />
          <Route
            path="/privacy-policy"
            element={
              <Suspense fallback={<LoadingScreen />}>
                <PrivacyPolicyPage />
              </Suspense>
            }
          />
          <Route
            path="/privacy"
            element={
              <Suspense fallback={<LoadingScreen />}>
                <PrivacyPolicyPage />
              </Suspense>
            }
          />
          <Route path="/" element={<ProtectedRoute />}>
            <Route index element={<WorkspaceIndexPage />} />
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
            <Route
              path="employees"
              element={
                <ModulePage moduleKey="employees">
                  <EmployeesPage />
                </ModulePage>
              }
            />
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
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HashRouter>
    </AuthProvider>
  )
}
