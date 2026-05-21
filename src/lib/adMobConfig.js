import { Capacitor } from '@capacitor/core'
import {
  APP_PROFILE,
  isConnectedAppProfile,
  isOfflineAppProfile,
} from './appProfile'

/** Google sample IDs — safe for local testing when explicitly enabled. */
export const ADMOB_TEST_APP_ID = 'ca-app-pub-3940256099942544~3347511713'
export const ADMOB_TEST_BANNER_UNIT_ID = 'ca-app-pub-3940256099942544/6300978111'

function env(key) {
  return String(import.meta.env[key] || '').trim()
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
    return env('VITE_ADMOB_APP_ID_CONNECTED') || env('VITE_ADMOB_APP_ID')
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

export function getAdMobBannerUnitIdForProfile() {
  if (isConnectedAppProfile) {
    return (
      env('VITE_ADMOB_BANNER_UNIT_CONNECTED') || env('VITE_ADMOB_BANNER_UNIT_ID')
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
  return getAdMobBannerUnitIdForProfile()
}

export function hasProductionAdMobIds() {
  return Boolean(getAdMobAppIdForProfile() && getAdMobBannerUnitIdForProfile())
}

/**
 * Phase 7: enable only on native APK profiles when configured (or test mode).
 * Missing IDs in dev default to disabled — no crash, console.info only.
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

/** Launcher home only in this phase — no ads on critical workflow routes. */
export function canShowMobileBannerOnRoute(pathname = '') {
  const path = String(pathname || '').trim()
  const normalized =
    !path || path === '/'
      ? '/'
      : path.endsWith('/') && path.length > 1
        ? path.slice(0, -1)
        : path
  return normalized === '/app'
}

export function describeAdMobConfigState() {
  return {
    profile: APP_PROFILE,
    native: isNativeMobileRuntime(),
    allowedProfile: isAdMobProfileAllowed(),
    enabled: isAdMobRuntimeEnabled(),
    testUnits: shouldUseAdMobTestUnits(),
    productionIds: hasProductionAdMobIds(),
    appIdConfigured: Boolean(getAdMobAppIdForProfile()),
    bannerUnitConfigured: Boolean(getAdMobBannerUnitIdForProfile()),
  }
}
