import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { canShowMobileBannerOnRoute, isAdMobRuntimeEnabled } from '../lib/adMobConfig'
import { hideMobileLauncherBanner, showMobileLauncherBanner } from '../lib/mobileAds'

const HOME_BANNER_PLACEMENTS = new Set(['launcher-home', 'home-bottom'])

/**
 * Native bottom banner on launcher home (`/app`) only — Connected + Offline.
 * Mount on OfflineHomeMenuPage; never on data-entry routes or AppShell global.
 */
export default function MobileAdBanner({ placement = 'launcher-home' }) {
  const { pathname } = useLocation()
  const routeAllowed = canShowMobileBannerOnRoute(pathname)
  const enabled =
    isAdMobRuntimeEnabled() && routeAllowed && HOME_BANNER_PLACEMENTS.has(placement)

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
