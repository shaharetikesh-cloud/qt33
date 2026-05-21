import { Capacitor } from '@capacitor/core'
import {
  APP_PROFILE,
  isConnectedAppProfile,
  isOfflineAppProfile,
} from './appProfile'

/** Google sample IDs — safe for local testing when explicitly enabled. */
export const ADMOB_TEST_APP_ID = 'ca-app-pub-3940256099942544~3347511713'
export const ADMOB_TEST_BANNER_UNIT_ID = 'ca-app-pub-3940256099942544/6300978111'
export const ADMOB_TEST_INTERSTITIAL_UNIT_ID = 'ca-app-pub-3940256099942544/1033173712'

/** Show interstitial after this many preview/print actions (non-blocking). */
export const PRINT_INTERSTITIAL_FREQUENCY = 3

/**
 * Routes where banner/interstitial must stay off (data entry & forms).
 * Launcher home `/app` is intentionally excluded.
 */
export const DATA_ENTRY_ROUTE_PREFIXES = [
  '/app/daily-log',
  '/app/faults',
  '/app/maintenance',
  '/app/battery',
  '/app/charge-handover',
  '/app/history-register',
  '/app/masters',
  '/app/substations',
  '/app/users',
  '/app/session',
  '/app/sync-monitor',
  '/app/audit',
  '/app/feedback',
  '/app/notices',
]

function env(key) {
  return String(import.meta.env[key] || '').trim()
}

export function normalizeMobileRoute(pathname = '') {
  const path = String(pathname || '').trim()
  if (!path || path === '/') {
    return '/'
  }
  return path.endsWith('/') && path.length > 1 ? path.slice(0, -1) : path
}

export function isNativeMobileRuntime() {
  return Capacitor.isNativePlatform()
}

/** AdMob is mobile-only; web keeps AdSense only. */
export function isAdMobProfileAllowed() {
  return isConnectedAppProfile || isOfflineAppProfile
}

export function isAdMobExplicitlyDisabled() {
  return env('VITE_ADMOB_ENABLED') === 'false'
}

export function shouldUseAdMobTestUnits() {
  return env('VITE_ADMOB_USE_TEST_ADS') === 'true'
}

export function getAdMobAppIdForProfile() {
  if (isConnectedAppProfile) {
    return (
      env('VITE_ADMOB_APP_ID') ||
      env('VITE_ADMOB_APP_ID_CONNECTED') ||
      env('VITE_ADMOB_APP_ID')
    )
  }
  if (isOfflineAppProfile) {
    return (
      env('VITE_ADMOB_APP_ID_OFFLINE') ||
      env('VITE_ADMOB_ANDROID_APP_ID') ||
      env('VITE_ADMOB_APP_ID')
    )
  }
  return ''
}

export function getAdMobHomeBannerUnitIdForProfile() {
  if (isConnectedAppProfile) {
    return (
      env('VITE_ADMOB_BANNER_HOME_ID') ||
      env('VITE_ADMOB_BANNER_UNIT_CONNECTED') ||
      env('VITE_ADMOB_BANNER_UNIT_ID')
    )
  }
  if (isOfflineAppProfile) {
    return (
      env('VITE_ADMOB_BANNER_UNIT_OFFLINE') ||
      env('VITE_ADMOB_LAUNCHER_BANNER_ID') ||
      env('VITE_ADMOB_BANNER_UNIT_ID')
    )
  }
  return ''
}

/** @deprecated Use getAdMobHomeBannerUnitIdForProfile — kept for callers. */
export function getAdMobBannerUnitIdForProfile() {
  return getAdMobHomeBannerUnitIdForProfile()
}

export function getAdMobInterstitialPrintUnitIdForProfile() {
  if (!isConnectedAppProfile) {
    return ''
  }
  return env('VITE_ADMOB_INTERSTITIAL_PRINT_ID')
}

export function resolveAdMobAppId() {
  if (shouldUseAdMobTestUnits()) {
    return ADMOB_TEST_APP_ID
  }
  return getAdMobAppIdForProfile()
}

export function resolveAdMobBannerUnitId() {
  if (shouldUseAdMobTestUnits()) {
    return ADMOB_TEST_BANNER_UNIT_ID
  }
  return getAdMobHomeBannerUnitIdForProfile()
}

export function resolveAdMobInterstitialPrintUnitId() {
  if (shouldUseAdMobTestUnits()) {
    return ADMOB_TEST_INTERSTITIAL_UNIT_ID
  }
  return getAdMobInterstitialPrintUnitIdForProfile()
}

export function hasProductionAdMobIds() {
  return Boolean(getAdMobAppIdForProfile() && getAdMobHomeBannerUnitIdForProfile())
}

export function hasProductionPrintInterstitialId() {
  return Boolean(getAdMobInterstitialPrintUnitIdForProfile())
}

/**
 * Phase 7+: enable on native APK profiles when app + home banner IDs exist (or test mode).
 * Missing IDs default to disabled — no crash.
 */
export function isAdMobRuntimeEnabled() {
  if (!isNativeMobileRuntime() || !isAdMobProfileAllowed()) {
    return false
  }
  if (isAdMobExplicitlyDisabled()) {
    return false
  }
  if (shouldUseAdMobTestUnits()) {
    return true
  }
  return hasProductionAdMobIds()
}

export function isPrintInterstitialRuntimeEnabled() {
  if (!isAdMobRuntimeEnabled() || !isConnectedAppProfile) {
    return false
  }
  if (shouldUseAdMobTestUnits()) {
    return true
  }
  return hasProductionPrintInterstitialId()
}

/** Data-entry / form workflow routes — never show ads here. */
export function isDataEntryRoute(pathname = '') {
  const normalized = normalizeMobileRoute(pathname)
  if (normalized === '/app') {
    return false
  }
  return DATA_ENTRY_ROUTE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  )
}

/** Launcher home only (`/app`) — not dashboard sub-route or data entry. */
export function canShowMobileBannerOnRoute(pathname = '') {
  const normalized = normalizeMobileRoute(pathname)
  if (isDataEntryRoute(normalized)) {
    return false
  }
  return normalized === '/app'
}

export function describeAdMobConfigState() {
  return {
    profile: APP_PROFILE,
    native: isNativeMobileRuntime(),
    allowedProfile: isAdMobProfileAllowed(),
    enabled: isAdMobRuntimeEnabled(),
    printInterstitial: isPrintInterstitialRuntimeEnabled(),
    testUnits: shouldUseAdMobTestUnits(),
    productionIds: hasProductionAdMobIds(),
    appIdConfigured: Boolean(getAdMobAppIdForProfile()),
    bannerUnitConfigured: Boolean(getAdMobHomeBannerUnitIdForProfile()),
    interstitialUnitConfigured: Boolean(getAdMobInterstitialPrintUnitIdForProfile()),
  }
}
