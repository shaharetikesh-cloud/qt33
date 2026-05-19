import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { ADSENSE_CLIENT } from '../lib/adsenseConfig'
import { canRenderManualAd, normalizePublicPath } from '../lib/adsensePolicy'
import { isOfflineLocalSingleUserProfile } from '../lib/runtimeConfig'

const pushedElements = new WeakSet()

export default function AdSenseUnit({
  adSlot,
  adFormat = 'auto',
  fullWidthResponsive = true,
  className = '',
}) {
  const insRef = useRef(null)
  const { pathname } = useLocation()
  const slot = String(adSlot || '').trim()
  const route = normalizePublicPath(pathname)
  const enabled = Boolean(slot) && canRenderManualAd(route) && !isOfflineLocalSingleUserProfile

  useEffect(() => {
    if (!enabled || !insRef.current || pushedElements.has(insRef.current)) {
      return
    }

    try {
      const queue = window.adsbygoogle || []
      queue.push({})
      pushedElements.add(insRef.current)
    } catch {
      // Ad blockers or slow script load — do not break the page.
    }
  }, [enabled, slot])

  if (!enabled) {
    return null
  }

  const containerClass = ['ad-container', className].filter(Boolean).join(' ')

  return (
    <div className={containerClass}>
      <ins
        ref={insRef}
        className="adsbygoogle"
        style={{ display: 'block' }}
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={slot}
        data-ad-format={adFormat}
        data-full-width-responsive={fullWidthResponsive ? 'true' : 'false'}
      />
    </div>
  )
}
