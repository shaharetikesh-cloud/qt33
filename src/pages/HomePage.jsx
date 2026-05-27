import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CalendarCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { localGetDashboardSummary, localTrackVisitor } from '../lib/localApi'
import AppIcon from '../components/ui/AppIcon'
import { refreshFromCloudForProfile } from '../lib/unifiedDataService'
import { isLocalSqlMode, isOfflineLocalSingleUserProfile } from '../lib/runtimeConfig'
import {
  listDlrRecords,
  loadDlrRecords,
} from '../lib/unifiedDataService'

const summaryCards = [
  { key: 'substations', label: 'Substations', icon: 'substation' },
  { key: 'dailyLogs', label: 'Daily Logs', icon: 'dailyLog' },
  { key: 'faultRows', label: 'Fault Rows', icon: 'faults' },
  { key: 'operators', label: 'Operators', icon: 'users' },
  { key: 'activeSessions', label: 'Active Sessions', icon: 'session' },
  { key: 'activeNotices', label: 'Active Notices', icon: 'notice' },
  { key: 'openFeedback', label: 'Open Feedback', icon: 'feedback' },
  { key: 'recentLogins24h', label: 'Recent Logins 24h', icon: 'history' },
]

const quickActions = [
  { to: '/app/daily-log', label: 'Open Daily Log', description: 'Hourly chart entry and feeder analytics.', moduleKey: 'daily_log' },
  { to: '/app/faults', label: 'Open Fault Register', description: 'Daily fault entry and fault sheet.', moduleKey: 'faults' },
  { to: '/app/report-center', label: 'Open Reports', description: 'Monthly reports and print previews.', moduleKey: 'reports' },
  { to: '/app/notices', label: 'Open Notice Board', description: 'Office notices and live instructions.', moduleKey: 'notices' },
  { to: '/app/feedback', label: 'Open Feedback', description: 'Suggestions, issues, and improvement requests.', moduleKey: 'feedback' },
]

function getActivityRows(profile) {
  const dailyLogs = listDlrRecords({ moduleName: 'daily_log', profile })
    .slice(0, 3)
    .map((record) => ({
      id: `daily-log-${record.id}`,
      label: 'Daily Log',
      detail: record.substationSnapshot?.name || record.substationId,
      date: record.operationalDate,
    }))
  const faults = listDlrRecords({ moduleName: 'fault', profile })
    .slice(0, 2)
    .map((record) => ({
      id: `fault-${record.id}`,
      label: 'Fault Entry',
      detail: record.substationSnapshot?.name || record.substationId,
      date: record.operationalDate,
    }))

  return [...dailyLogs, ...faults]
    .sort((left, right) => String(right.date).localeCompare(String(left.date)))
    .slice(0, 6)
}

export default function HomePage() {
  const navigate = useNavigate()
  const {
    profile,
    roleLabel,
    isMainAdmin,
    isSubstationAdmin,
    canManageUsers,
    canViewModule,
  } = useAuth()
  const [recentActivity, setRecentActivity] = useState([])
  const [summary, setSummary] = useState({
    substations: 0,
    employees: 0,
    operators: 0,
    activeEmployees: 0,
    dailyLogs: 0,
    faultRows: 0,
    activeSessions: 0,
    activeNotices: 0,
    openFeedback: 0,
    recentLogins24h: 0,
  })
  const [visitorStats, setVisitorStats] = useState({ totalVisitors: 0, todayVisitors: 0 })
  const [cloudRefreshBusy, setCloudRefreshBusy] = useState(false)

  const isCloudDataEmpty =
    !isOfflineLocalSingleUserProfile &&
    summary.substations === 0 &&
    summary.employees === 0 &&
    summary.dailyLogs === 0 &&
    summary.faultRows === 0 &&
    summary.operators === 0

  const dashboardTitle = isMainAdmin
    ? 'Main Admin dashboard for all substations and users.'
    : isSubstationAdmin
      ? 'Substation Admin dashboard for your assigned substation.'
      : 'Operational dashboard for your assigned substation.'
  const dashboardSubtitle = isMainAdmin
    ? 'User management, audit, and cross-substation visibility are active in this workspace.'
    : 'Operational records are automatically filtered to your assigned substation at backend level.'
  const offlineTitle = 'Dashboard'
  const offlineSubtitle = 'All records are saved on this device.'
  const canViewDailyLog = canViewModule('daily_log')
  const canViewFaults = canViewModule('faults')
  const canViewReports = canViewModule('reports')
  const canViewNotices = canViewModule('notices')
  const canViewFeedback = canViewModule('feedback')
  const visibleQuickActions = canManageUsers
    ? [
        ...quickActions.filter((item) => {
          if (!item.moduleKey) return true
          if (item.moduleKey === 'daily_log') return canViewDailyLog
          if (item.moduleKey === 'faults') return canViewFaults
          if (item.moduleKey === 'reports') return canViewReports
          if (item.moduleKey === 'notices') return canViewNotices
          if (item.moduleKey === 'feedback') return canViewFeedback
          return false
        }),
        {
          to: '/app/users',
          label: 'Open User Management',
          description: 'Create, edit, disable, and reset local users.',
        },
      ]
    : quickActions.filter((item) => {
        if (!item.moduleKey) return true
        if (item.moduleKey === 'daily_log') return canViewDailyLog
        if (item.moduleKey === 'faults') return canViewFaults
        if (item.moduleKey === 'reports') return canViewReports
        if (item.moduleKey === 'notices') return canViewNotices
        if (item.moduleKey === 'feedback') return canViewFeedback
        return false
      })

  useEffect(() => {
    let active = true

    async function loadSummary() {
      try {
        const visitors = await localTrackVisitor()
        if (active) {
          setVisitorStats(visitors)
        }
      } catch {
        // ignore visitor metric failures to keep dashboard resilient
      }
      const [dailyLogs, faultRows] = await Promise.all([
        canViewDailyLog ? loadDlrRecords({ moduleName: 'daily_log', profile }) : Promise.resolve([]),
        canViewFaults ? loadDlrRecords({ moduleName: 'fault', profile }) : Promise.resolve([]),
      ])

      if (active) {
        setRecentActivity(
          getActivityRows(profile).filter((item) => {
            if (item.id.startsWith('daily-log-')) {
              return canViewDailyLog
            }
            if (item.id.startsWith('fault-')) {
              return canViewFaults
            }
            return true
          }),
        )
      }

      if (!isLocalSqlMode) {
        if (active) {
          setSummary((current) => ({
            ...current,
            dailyLogs: dailyLogs.length,
            faultRows: faultRows.length,
          }))
        }
        return
      }

      try {
        const data = await localGetDashboardSummary(profile)

        if (active) {
          setSummary((current) => ({
            ...current,
            ...data,
            dailyLogs: dailyLogs.length,
            faultRows: faultRows.length,
          }))
        }
      } catch {
        if (active) {
          setSummary({
            substations: 0,
            employees: 0,
            operators: 0,
            activeEmployees: 0,
            dailyLogs: dailyLogs.length,
            faultRows: faultRows.length,
          })
        }
      }
    }

    void loadSummary()

    return () => {
      active = false
    }
  }, [canViewDailyLog, canViewFaults, profile])

  async function handleRefreshCloud() {
    if (!profile || cloudRefreshBusy) {
      return
    }
    setCloudRefreshBusy(true)
    try {
      await refreshFromCloudForProfile(profile)
      window.dispatchEvent(new CustomEvent('qt33-cloud-bootstrap-complete'))
    } catch (error) {
      console.warn('[dashboard] cloud refresh failed', error)
    } finally {
      setCloudRefreshBusy(false)
    }
  }

  return (
    <div className="page-stack page-stack-dashboard">
      <section className="dashboard-banner">
        <div>
          <p className="eyebrow">Workspace Overview</p>
          <h2>{isOfflineLocalSingleUserProfile ? offlineTitle : dashboardTitle}</h2>
          <p className="muted-copy">
            {isOfflineLocalSingleUserProfile ? offlineSubtitle : dashboardSubtitle}
          </p>
        </div>
        <div className="dashboard-banner-meta">
          <div>
            <span>Visible user</span>
            <strong>{profile?.full_name || profile?.username || 'Local user'}</strong>
          </div>
          <div>
            <span>Access role</span>
            <strong>{isOfflineLocalSingleUserProfile ? 'User' : roleLabel}</strong>
          </div>
          <div>
            <span>Operators</span>
            <strong>{summary.operators}</strong>
          </div>
        </div>
      </section>

      {isCloudDataEmpty ? (
        <section className="dashboard-empty-state content-card">
          <div className="dashboard-empty-state-icon" aria-hidden="true">
            <AppIcon name="workspace" size={28} />
          </div>
          <h2>No cloud data found</h2>
          <p className="muted-copy dashboard-empty-state-copy">
            Create a substation or import from backup/Excel template to start working in this
            workspace.
          </p>
          <div className="dashboard-empty-state-actions">
            {isMainAdmin ? (
              <button
                type="button"
                className="primary-button"
                onClick={() => navigate('/app/substations')}
              >
                Create Substation
              </button>
            ) : null}
            <button
              type="button"
              className="ghost-button"
              onClick={() => navigate('/app/masters')}
            >
              Import Data
            </button>
            <button
              type="button"
              className="ghost-button"
              onClick={() => void handleRefreshCloud()}
              disabled={cloudRefreshBusy}
            >
              {cloudRefreshBusy ? 'Refreshing…' : 'Refresh Cloud'}
            </button>
          </div>
        </section>
      ) : null}

      <section className="dashboard-summary-grid">
        {summaryCards.map((card) => (
          <article key={card.key} className="dashboard-stat-card dashboard-stat-card-premium">
            <div className="dashboard-stat-card-head">
              <span className="dashboard-stat-card-icon" aria-hidden="true">
                <AppIcon name={card.icon} size={18} />
              </span>
              <span>{card.label}</span>
            </div>
            <strong>{summary[card.key]}</strong>
          </article>
        ))}
      </section>

      <section className="dashboard-grid">
        <article className="content-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Quick actions</p>
              <h2>Jump back into work</h2>
            </div>
          </div>
          <div className="dashboard-action-grid">
            {visibleQuickActions.map((action) => (
              <Link key={action.to} to={action.to} className="dashboard-action-card">
                <strong>{action.label}</strong>
                <span>{action.description}</span>
              </Link>
            ))}
            {import.meta.env.VITE_ENABLE_ATTENDANCE_MODULE === 'true' && (
              <Link to="/app/attendance" className="dashboard-action-card">
                <strong><CalendarCheck size={16} style={{ display: 'inline', marginRight: 6, verticalAlign: 'text-bottom' }} />Attendance</strong>
                <span>Staff attendance, shift chart, and overtime management.</span>
              </Link>
            )}
          </div>
        </article>

        <article className="content-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Recent activity</p>
              <h2>Latest operational work</h2>
            </div>
          </div>
          <div className="dashboard-activity-list">
            {recentActivity.length ? (
              recentActivity.map((item) => (
                <div key={item.id} className="dashboard-activity-item">
                  <div>
                    <strong>{item.label}</strong>
                    <span>{item.detail}</span>
                  </div>
                  <small>{item.date}</small>
                </div>
              ))
            ) : (
              <p className="muted-copy">No recent activity yet.</p>
            )}
          </div>
        </article>
      </section>

      <section className="content-card">
        <p className="muted-copy">
          Contact: qt33dlrerp@gmail.com | Visitors: {visitorStats.totalVisitors} total /{' '}
          {visitorStats.todayVisitors} today |{' '}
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
        <p className="muted-copy">Copyright 2026 QT33 Unified MSEDCL Workspace.</p>
      </section>
    </div>
  )
}
