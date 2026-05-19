import { useEffect, useRef } from 'react'
import { ADSENSE_CLIENT } from '../lib/adsenseConfig'
import { isOfflineLocalSingleUserProfile } from '../lib/runtimeConfig'

const pushedElements = new WeakSet()

export default function AdSenseUnit({
  adSlot,
  adFormat = 'auto',
  fullWidthResponsive = true,
  className = '',
}) {
  const insRef = useRef(null)
  const slot = String(adSlot || '').trim()
  const enabled =
    import.meta.env.PROD && slot && !isOfflineLocalSingleUserProfile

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
