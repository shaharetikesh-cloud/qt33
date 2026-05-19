/** Premium tone tokens for connected/offline launcher home cards (CSS class suffix). */
const routeToneMap = {
  '/app/dashboard': 'blue',
  '/app/daily-log': 'cyan',
  '/app/battery': 'cyan',
  '/app/maintenance': 'cyan',
  '/app/charge-handover': 'cyan',
  '/app/history-register': 'cyan',
  '/app/feeder-history-account': 'cyan',
  '/app/asset-history-account': 'cyan',
  '/app/faults': 'amber',
  '/app/report-center': 'teal',
  '/app/month-end-pack': 'teal',
  '/app/notices': 'purple',
  '/app/feedback': 'purple',
  '/app/substations': 'indigo',
  '/app/employees': 'indigo',
  '/app/masters': 'indigo',
  '/app/users': 'indigo',
  '/app/audit': 'indigo',
  '/app/sync-monitor': 'green',
  '/app/session': 'slate',
  '/app/architecture': 'indigo',
}

export function getHomeCardTone(routePath) {
  return routeToneMap[routePath] || 'blue'
}
