import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import {
  canLoadAdsense,
  loadAdSenseScript,
  unloadAdSenseScript,
} from '../lib/adsensePolicy'

/** Loads AdSense script only on approved public content routes. */
export default function AdSenseRouteLoader() {
  const { pathname } = useLocation()

  useEffect(() => {
    if (canLoadAdsense(pathname)) {
      loadAdSenseScript()
      return () => {}
    }
    unloadAdSenseScript()
    return () => {}
  }, [pathname])

  return null
}
