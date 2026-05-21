import {
  canShowMobileBannerOnRoute,
  describeAdMobConfigState,
  isAdMobRuntimeEnabled,
  resolveAdMobBannerUnitId,
} from './adMobConfig'

let initPromise = null
let initComplete = false
let bannerSessionActive = false
let admobModulePromise = null

function logDisabled(reason) {
  if (typeof console === 'undefined') {
    return
  }
  console.info('[qt33-admob]', reason, describeAdMobConfigState())
}

async function loadAdMobModule() {
  if (!admobModulePromise) {
    admobModulePromise = import('@capacitor-community/admob')
  }
  return admobModulePromise
}

/**
 * Single lazy initialization — not repeated on route changes.
 */
export async function ensureMobileAdsInitialized() {
  if (!isAdMobRuntimeEnabled()) {
    logDisabled('disabled')
    return false
  }
  if (initComplete) {
    return true
  }
  if (!initPromise) {
    initPromise = (async () => {
      const { AdMob } = await loadAdMobModule()
      await AdMob.initialize()
      initComplete = true
      console.info('[qt33-admob] initialized')
      return true
    })().catch((error) => {
      initPromise = null
      console.warn('[qt33-admob] initialize failed', error)
      return false
    })
  }
  return initPromise
}

/**
 * Show bottom banner on allowed screens only. No background refresh loops.
 */
export async function showMobileLauncherBanner(pathname) {
  if (!canShowMobileBannerOnRoute(pathname)) {
    return false
  }
  if (!isAdMobRuntimeEnabled()) {
    logDisabled('show skipped')
    return false
  }
  if (bannerSessionActive) {
    return true
  }

  const ready = await ensureMobileAdsInitialized()
  if (!ready) {
    return false
  }

  const { AdMob, BannerAdSize, BannerAdPosition } = await loadAdMobModule()
  const adId = resolveAdMobBannerUnitId()
  if (!adId) {
    logDisabled('missing banner unit id')
    return false
  }

  try {
    await AdMob.showBanner({
      adId,
      adSize: BannerAdSize.ADAPTIVE_BANNER,
      position: BannerAdPosition.BOTTOM_CENTER,
      margin: 0,
    })
    bannerSessionActive = true
    return true
  } catch (error) {
    console.warn('[qt33-admob] showBanner failed', error)
    return false
  }
}

/** Destroy/hide when leaving allowed pages — no manual refresh. */
export async function hideMobileLauncherBanner() {
  if (!bannerSessionActive) {
    return
  }
  bannerSessionActive = false
  if (!isAdMobRuntimeEnabled()) {
    return
  }
  try {
    const { AdMob } = await loadAdMobModule()
    await AdMob.removeBanner()
  } catch (error) {
    console.warn('[qt33-admob] removeBanner failed', error)
  }
}
