import { useLocation } from 'react-router-dom'
import AdSenseUnit from './AdSenseUnit'
import { ADSENSE_SLOTS } from '../lib/adsenseConfig'
import { canRenderManualAd, normalizePublicPath } from '../lib/adsensePolicy'
import { isOfflineLocalSingleUserProfile } from '../lib/runtimeConfig'

/**
 * Manual display ad — only on approved public guide routes when explicitly enabled.
 */
export default function ContentPageAd({ placement = 'publicGuide', className = '' }) {
  const { pathname } = useLocation()
  const route = normalizePublicPath(pathname)

  if (isOfflineLocalSingleUserProfile || !canRenderManualAd(route)) {
    return null
  }

  const adSlot = ADSENSE_SLOTS[placement] || ADSENSE_SLOTS.publicGuide
  if (!adSlot) {
    return null
  }

  return <AdSenseUnit adSlot={adSlot} className={className} />
}
