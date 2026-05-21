import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { canShowMobileBannerOnRoute, isAdMobRuntimeEnabled } from '../lib/adMobConfig'
import { hideMobileLauncherBanner, showMobileLauncherBanner } from '../lib/mobileAds'

/**
 * Phase 7: low-distraction native banner on launcher home only.
 * Mount only on OfflineHomeMenuPage — not global AppShell.
 */
export default function MobileAdBanner({ placement = 'launcher-home' }) {
  const { pathname } = useLocation()
  const routeAllowed = canShowMobileBannerOnRoute(pathname)
  const enabled = isAdMobRuntimeEnabled() && routeAllowed && placement === 'launcher-home'

  useEffect(() => {
    if (!enabled) {
      return () => {}
    }

    let cancelled = false

    void (async () => {
      await showMobileLauncherBanner(pathname)
      if (cancelled) {
        await hideMobileLauncherBanner()
      }
    })()

    return () => {
      cancelled = true
      void hideMobileLauncherBanner()
    }
  }, [enabled, pathname])

  if (!enabled) {
    return null
  }

  return <div className="mobile-ad-banner-slot mobile-ad-banner-slot--active" aria-hidden="true" />
}
