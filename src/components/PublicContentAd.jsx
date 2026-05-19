import { useLocation } from 'react-router-dom'
import ContentPageAd from './ContentPageAd'
import { canRenderManualAd, normalizePublicPath } from '../lib/adsensePolicy'

/**
 * Manual ad slot at bottom of public guide pages only (when enabled + slot configured).
 */
export default function PublicContentAd({ placement = 'publicGuide', className = '' }) {
  const { pathname } = useLocation()
  const route = normalizePublicPath(pathname)

  if (!canRenderManualAd(route)) {
    return null
  }

  return <ContentPageAd placement={placement} className={className} />
}
