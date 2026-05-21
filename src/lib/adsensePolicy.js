import { Capacitor } from '@capacitor/core'
import { ADSENSE_CLIENT } from './adsenseConfig'
import { isOfflineLocalSingleUserProfile } from './runtimeConfig'

/** Routes that may load the AdSense script and manual units (publisher content pages only). */
export const ADSENSE_ALLOWED_ROUTES = new Set([
  '/about',
  '/features',
  '/how-it-works',
  '/operator-guide',
  '/reports-guide',
  '/dlr-guide',
  '/faq',
])

export const ADSENSE_SCRIPT_ID = 'qt33-adsense-script'

/** Manual display ads stay off until explicitly enabled after AdSense approval. */
export const ADSENSE_MANUAL_ADS_ENABLED =
  import.meta.env.VITE_ADSENSE_MANUAL_ADS_ENABLED === 'true'

export function normalizePublicPath(pathname = '') {
  const path = String(pathname || '').trim()
  if (!path || path === '/') {
    return '/'
  }
  return path.endsWith('/') && path.length > 1 ? path.slice(0, -1) : path
}

export function isAdsenseRouteAllowed(pathname) {
  return ADSENSE_ALLOWED_ROUTES.has(normalizePublicPath(pathname))
}

export function canLoadAdsense(pathname) {
  return (
    import.meta.env.PROD &&
    !Capacitor.isNativePlatform() &&
    !isOfflineLocalSingleUserProfile &&
    isAdsenseRouteAllowed(pathname)
  )
}

export function canRenderManualAd(pathname) {
  return ADSENSE_MANUAL_ADS_ENABLED && canLoadAdsense(pathname)
}

export function loadAdSenseScript() {
  if (typeof document === 'undefined') {
    return
  }
  if (document.getElementById(ADSENSE_SCRIPT_ID)) {
    return
  }
  const script = document.createElement('script')
  script.id = ADSENSE_SCRIPT_ID
  script.async = true
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`
  script.crossOrigin = 'anonymous'
  document.head.appendChild(script)
}

export function unloadAdSenseScript() {
  if (typeof document === 'undefined') {
    return
  }
  document.getElementById(ADSENSE_SCRIPT_ID)?.remove()
}
