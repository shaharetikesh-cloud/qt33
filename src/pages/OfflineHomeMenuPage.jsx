import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheck } from 'lucide-react'
import { isConnectedAppProfile } from '../lib/appProfile'
import { getHomeCardTone } from '../lib/homeCardTone'
import { useAuth } from '../context/AuthContext'
import { getVisibleNavigationGroups } from '../config/navigation'
import AppIcon from '../components/ui/AppIcon'
import MobileAdBanner from '../components/MobileAdBanner'
import { startRouteLoading } from '../lib/pageLoading'

const ATTENDANCE_ENABLED = import.meta.env.VITE_ENABLE_ATTENDANCE_MODULE === 'true'

const labelOverrides = {
  '/session': 'Settings',
  '/asset-history-account': 'Assets',
}

export default function OfflineHomeMenuPage() {
  const { canViewModule, canManageUsers, isMainAdmin } = useAuth()

  const flatItems = useMemo(() => {
    const groups = getVisibleNavigationGroups({
      canViewModule,
      canManageUsers,
      isMainAdmin,
    })
    const rows = []
    for (const group of groups) {
      for (const item of group.items) {
        if (item.to === '/app') {
          continue
        }
        rows.push({
          ...item,
          cardLabel: labelOverrides[item.to] || item.pageTitle || item.label,
          groupLabel: group.label,
        })
      }
    }
    return rows
  }, [canManageUsers, canViewModule, isMainAdmin])

  return (
    <div
      className={[
        'offline-home-page',
        'page-stack',
        isConnectedAppProfile ? 'offline-home-page--connected' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <nav className="offline-home-grid" aria-label="App modules">
        {flatItems.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={[
              'offline-home-card',
              isConnectedAppProfile
                ? `offline-home-card--tone-${getHomeCardTone(item.to)}`
                : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onClick={() => startRouteLoading()}
          >
            <span className="offline-home-card-icon" aria-hidden="true">
              <AppIcon name={item.icon} size={isConnectedAppProfile ? 28 : 36} />
            </span>
            <strong className="offline-home-card-title">{item.cardLabel}</strong>
            <span className="offline-home-card-meta">{item.groupLabel}</span>
          </Link>
        ))}
        {ATTENDANCE_ENABLED && (
          <Link
            to="/app/attendance"
            className={[
              'offline-home-card',
              isConnectedAppProfile ? 'offline-home-card--tone-emerald' : '',
            ].filter(Boolean).join(' ')}
            onClick={() => startRouteLoading()}
          >
            <span className="offline-home-card-icon" aria-hidden="true">
              <CalendarCheck size={isConnectedAppProfile ? 28 : 36} />
            </span>
            <strong className="offline-home-card-title">Attendance</strong>
            <span className="offline-home-card-meta">Modules</span>
          </Link>
        )}
      </nav>
      <MobileAdBanner placement="home-bottom" />
    </div>
  )
}
