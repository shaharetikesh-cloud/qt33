import {
  canShowMobileBannerOnRoute,
  describeAdMobConfigState,
  isAdMobRuntimeEnabled,
  isPrintInterstitialRuntimeEnabled,
  PRINT_INTERSTITIAL_FREQUENCY,
  resolveAdMobBannerUnitId,
  resolveAdMobInterstitialPrintUnitId,
} from './adMobConfig'

let initPromise = null
let initComplete = false
let bannerSessionActive = false
let admobModulePromise = null
let printPreviewActionCount = 0
let interstitialPreparePromise = null

const BANNER_ACTIVE_ATTR = 'data-mobile-ad-banner'

function logDisabled(reason) {
  if (typeof console === 'undefined') {
    return
  }
  console.info('[qt33-admob]', reason, describeAdMobConfigState())
}

function readSafeAreaBottomPx() {
  if (typeof document === 'undefined') {
    return 0
  }
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--safe-area-bottom')
    .trim()
  const parsed = Number.parseFloat(raw)
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0
}

function resolveBannerBottomMarginPx() {
  const safeBottom = readSafeAreaBottomPx()
  return Math.ceil(safeBottom + 8)
}

function setBannerContentInset(active) {
  if (typeof document === 'undefined') {
    return
  }
  if (active) {
    document.documentElement.setAttribute(BANNER_ACTIVE_ATTR, 'active')
    return
  }
  document.documentElement.removeAttribute(BANNER_ACTIVE_ATTR)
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
 * Show bottom banner on launcher home only. No background refresh loops.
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
      margin: resolveBannerBottomMarginPx(),
    })
    bannerSessionActive = true
    setBannerContentInset(true)
    return true
  } catch (error) {
    console.warn('[qt33-admob] showBanner failed', error)
    return false
  }
}

/** Destroy/hide when leaving launcher home — no manual refresh. */
export async function hideMobileLauncherBanner() {
  if (!bannerSessionActive) {
    setBannerContentInset(false)
    return
  }
  bannerSessionActive = false
  setBannerContentInset(false)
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

function shouldShowPrintInterstitialThisAction() {
  if (!isPrintInterstitialRuntimeEnabled()) {
    return false
  }
  if (PRINT_INTERSTITIAL_FREQUENCY < 1) {
    return false
  }
  return printPreviewActionCount % PRINT_INTERSTITIAL_FREQUENCY === 0
}

async function preparePrintInterstitial(adId) {
  if (!interstitialPreparePromise) {
    interstitialPreparePromise = (async () => {
      const ready = await ensureMobileAdsInitialized()
      if (!ready) {
        return false
      }
      const { AdMob } = await loadAdMobModule()
      await AdMob.prepareInterstitial({ adId })
      return true
    })().catch((error) => {
      console.warn('[qt33-admob] prepareInterstitial failed', error)
      return false
    }).finally(() => {
      interstitialPreparePromise = null
    })
  }
  return interstitialPreparePromise
}

async function showPreparedPrintInterstitial() {
  try {
    const { AdMob } = await loadAdMobModule()
    await AdMob.showInterstitial()
    return true
  } catch (error) {
    console.warn('[qt33-admob] showInterstitial failed', error)
    return false
  }
}

/**
 * Fire-and-forget interstitial for print/preview — never blocks the caller.
 */
function runPrintInterstitialInBackground() {
  const adId = resolveAdMobInterstitialPrintUnitId()
  if (!adId) {
    return
  }

  void (async () => {
    const prepared = await preparePrintInterstitial(adId)
    if (!prepared) {
      return
    }
    await showPreparedPrintInterstitial()
  })()
}

/**
 * Call before preview/print/share PDF actions on native Connected.
 * Increments counter; shows interstitial every N actions without awaiting.
 */
export function notifyPrintPreviewAdAction() {
  if (!isPrintInterstitialRuntimeEnabled()) {
    return
  }

  printPreviewActionCount += 1
  if (!shouldShowPrintInterstitialThisAction()) {
    return
  }

  runPrintInterstitialInBackground()
}
