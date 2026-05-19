import { isOfflineLocalSingleUserProfile } from '../lib/runtimeConfig'

const offlineAllowedRoutes = new Set([
  '/app',
  '/app/dashboard',
  '/app/substations',
  '/app/daily-log',
  '/app/maintenance',
  '/app/history-register',
  '/app/feeder-history-account',
  '/app/asset-history-account',
  '/app/battery',
  '/app/faults',
  '/app/charge-handover',
  '/app/employees',
  '/app/report-center',
  '/app/month-end-pack',
  '/app/masters',
  '/app/session',
])

export function canAccessNavigationItem(item, access) {
  if (item.moduleKey && !access.canViewModule(item.moduleKey)) {
    return false
  }

  if (!item.access) {
    return true
  }

  if (item.access === 'main_admin') {
    return access.isMainAdmin
  }

  if (item.access === 'user_manager') {
    return access.canManageUsers
  }

  return true
}

export function getVisibleNavigationGroups(access) {
  return navigationGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (isOfflineLocalSingleUserProfile && !offlineAllowedRoutes.has(item.to)) {
          return false
        }
        return canAccessNavigationItem(item, access)
      }),
    }))
    .filter((group) => group.items.length)
}

export const navigationGroups = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    items: [
      {
        to: '/app/dashboard',
        label: 'Dashboard',
        icon: 'overview',
        section: 'Dashboard',
        pageTitle: 'Dashboard',
        breadcrumbs: ['Dashboard'],
        keywords: ['overview', 'dashboard', 'home'],
      },
    ],
  },
  {
    key: 'operations',
    label: 'Operations',
    items: [
      {
        to: '/app/daily-log',
        label: 'Daily Log',
        icon: 'dailyLog',
        section: 'Operations',
        pageTitle: 'Daily Log',
        breadcrumbs: ['Operations', 'Daily Log', 'Entry'],
        focusMode: true,
        moduleKey: 'daily_log',
        keywords: ['daily log', 'dlr', 'entry', 'hourly'],
      },
      {
        to: '/app/battery',
        label: 'Battery',
        icon: 'battery',
        section: 'Operations',
        pageTitle: 'Battery Maintenance',
        breadcrumbs: ['Operations', 'Battery', 'Entry'],
        focusMode: true,
        moduleKey: 'battery',
        keywords: ['battery', 'maintenance', 'cells'],
      },
      {
        to: '/app/faults',
        label: 'Faults',
        icon: 'faults',
        section: 'Operations',
        pageTitle: 'Fault Register',
        breadcrumbs: ['Operations', 'Faults', 'Entry'],
        focusMode: true,
        moduleKey: 'faults',
        keywords: ['fault', 'faults', 'register', 'trip'],
      },
      {
        to: '/app/maintenance',
        label: 'Maintenance',
        icon: 'maintenance',
        section: 'Operations',
        pageTitle: 'Maintenance Register',
        breadcrumbs: ['Operations', 'Maintenance'],
        focusMode: true,
        moduleKey: 'maintenance',
        keywords: ['maintenance', 'work log'],
      },
      {
        to: '/app/charge-handover',
        label: 'Charge Handover',
        icon: 'handover',
        section: 'Operations',
        pageTitle: 'Charge Handover',
        breadcrumbs: ['Operations', 'Charge Handover'],
        focusMode: true,
        moduleKey: 'charge_handover',
        keywords: ['charge handover', 'handover'],
      },
      {
        to: '/app/history-register',
        label: 'History Register',
        icon: 'history',
        section: 'Operations',
        pageTitle: 'History Register',
        breadcrumbs: ['Operations', 'History Register'],
        moduleKey: 'history_register',
        keywords: ['history', 'register', 'timeline'],
      },
      {
        to: '/app/feeder-history-account',
        label: 'Feeder Account',
        icon: 'history',
        section: 'Operations',
        pageTitle: 'Feeder History Account',
        breadcrumbs: ['Operations', 'Feeder History Account'],
        moduleKey: 'history_register',
        keywords: ['feeder account', 'maintenance history', 'feeder maintenance'],
      },
      {
        to: '/app/asset-history-account',
        label: 'Asset Account',
        icon: 'history',
        section: 'Operations',
        pageTitle: 'Asset History Account',
        breadcrumbs: ['Operations', 'Asset History Account'],
        moduleKey: 'history_register',
        keywords: ['asset account', 'asset maintenance', 'maintenance history'],
      },
    ],
  },
  {
    key: 'reports',
    label: 'Reports',
    items: [
      {
        to: '/app/report-center',
        label: 'Report Center',
        icon: 'reports',
        section: 'Reports',
        pageTitle: 'Report Center',
        breadcrumbs: ['Reports', 'Report Center'],
        moduleKey: 'reports',
        keywords: ['report center', 'monthly report', 'preview'],
      },
      {
        to: '/app/month-end-pack',
        label: 'Month-End Pack',
        icon: 'pack',
        section: 'Reports',
        pageTitle: 'Month-End Pack',
        breadcrumbs: ['Reports', 'Month-End Pack'],
        moduleKey: 'reports',
        keywords: ['month end pack', 'pack', 'export'],
      },
    ],
  },
  {
    key: 'communication',
    label: 'Communication',
    items: [
      {
        to: '/app/notices',
        label: 'Notice Board',
        icon: 'notice',
        section: 'Communication',
        pageTitle: 'Notice Board',
        breadcrumbs: ['Communication', 'Notice Board'],
        moduleKey: 'notices',
        keywords: ['notice', 'board', 'announcements'],
      },
      {
        to: '/app/feedback',
        label: 'Feedback',
        icon: 'feedback',
        section: 'Communication',
        pageTitle: 'Feedback',
        breadcrumbs: ['Communication', 'Feedback'],
        moduleKey: 'feedback',
        keywords: ['feedback', 'suggestion', 'issue'],
      },
    ],
  },
  {
    key: 'administration',
    label: 'Administration',
    items: [
      {
        to: '/app/substations',
        label: 'Substations',
        icon: 'substation',
        section: 'Administration',
        pageTitle: 'Substations',
        breadcrumbs: ['Administration', 'Substations'],
        keywords: ['substations', 'stations'],
      },
      {
        to: '/app/employees',
        label: 'Employees',
        icon: 'employees',
        section: 'Administration',
        pageTitle: 'Employees',
        breadcrumbs: ['Administration', 'Employees'],
        moduleKey: 'employees',
        keywords: ['employees', 'staff'],
      },
      {
        to: '/app/masters',
        label: 'Masters',
        icon: 'masters',
        section: 'Administration',
        pageTitle: 'Masters',
        breadcrumbs: ['Administration', 'Masters'],
        access: 'user_manager',
        keywords: ['masters', 'settings', 'feeders'],
      },
      {
        to: '/app/users',
        label: 'Users',
        icon: 'users',
        section: 'Administration',
        pageTitle: 'Users',
        breadcrumbs: ['Administration', 'Users'],
        access: 'user_manager',
        keywords: ['users', 'accounts'],
      },
      {
        to: '/app/audit',
        label: 'Audit Trail',
        icon: 'audit',
        section: 'Administration',
        pageTitle: 'Audit Trail',
        breadcrumbs: ['Administration', 'Audit Trail'],
        access: 'main_admin',
        keywords: ['audit', 'trail', 'logs'],
      },
      {
        to: '/app/sync-monitor',
        label: 'Sync Monitor',
        icon: 'audit',
        section: 'Administration',
        pageTitle: 'Sync Monitor',
        breadcrumbs: ['Administration', 'Sync Monitor'],
        access: 'main_admin',
        keywords: ['sync monitor', 'pending sync', 'failed sync', 'realtime'],
      },
      {
        to: '/app/session',
        label: 'Session',
        icon: 'session',
        section: 'Administration',
        pageTitle: 'Session',
        breadcrumbs: ['Administration', 'Session'],
        keywords: ['session', 'profile', 'account'],
      },
    ],
  },
]

export const hiddenRouteItems = [
  {
    to: '/app/architecture',
    label: 'Architecture',
    icon: 'architecture',
    section: 'Administration',
    pageTitle: 'Architecture',
    breadcrumbs: ['Administration', 'Architecture'],
    access: 'main_admin',
    keywords: ['architecture', 'system'],
  },
]

export const allNavigationItems = [
  ...navigationGroups.flatMap((group) =>
    group.items.map((item) => ({
      ...item,
      groupKey: group.key,
      groupLabel: group.label,
    })),
  ),
  ...hiddenRouteItems.map((item) => ({
    ...item,
    groupKey: 'hidden',
    groupLabel: item.section,
  })),
]

export function findNavigationItem(pathname, options = {}) {
  const { offlineRootHomeMenu = false } = options
  const normalized = pathname === '' ? '/' : pathname

  if (offlineRootHomeMenu && (normalized === '/app' || normalized === '/')) {
    return {
      to: '/app',
      label: 'Home',
      icon: 'overview',
      section: 'Home',
      pageTitle: 'QT DLR Offline',
      breadcrumbs: ['Home'],
      groupLabel: 'Home',
      groupKey: 'home',
    }
  }

  const exact = allNavigationItems.find((item) => item.to === normalized)
  if (exact) {
    return exact
  }

  const prefix = allNavigationItems.find((item) => normalized.startsWith(`${item.to}/`))
  if (prefix) {
    return prefix
  }

  if (normalized === '/app/dashboard') {
    const dashboardHome = allNavigationItems.find((item) => item.to === '/app/dashboard')
    return dashboardHome || allNavigationItems[0]
  }

  return allNavigationItems[0]
}
