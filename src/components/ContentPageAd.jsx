import AdSenseUnit from './AdSenseUnit'
import { ADSENSE_SLOTS } from '../lib/adsenseConfig'
import { isOfflineLocalSingleUserProfile } from '../lib/runtimeConfig'

/**
 * Manual display ad on content-heavy pages (dashboard, reports, saved lists).
 * Skips offline profile; relies on Auto ads when slot env vars are unset.
 */
export default function ContentPageAd({ placement = 'dashboard', className = '' }) {
  if (isOfflineLocalSingleUserProfile) {
    return null
  }

  const adSlot = ADSENSE_SLOTS[placement]
  if (!adSlot) {
    return null
  }

  return <AdSenseUnit adSlot={adSlot} className={className} />
}
