/**
 * Build-time app profile (inlined by Vite per `build:offline` / `build:connected`).
 * Do not compute profile from runtime variables here — that keeps all markers in every bundle.
 */
const buildProfileHint = String(import.meta.env.VITE_APP_BUILD_PROFILE || '')
  .trim()
  .toLowerCase()
const runtimeProfileEnv = String(import.meta.env.VITE_RUNTIME_PROFILE || 'standard')
  .trim()
  .toLowerCase()

/** @type {'offline' | 'connected' | 'web'} */
export const APP_PROFILE =
  buildProfileHint === 'offline' || runtimeProfileEnv === 'offline-local-single-user'
    ? 'offline'
    : buildProfileHint === 'connected' || runtimeProfileEnv === 'connected-live-multi-user'
      ? 'connected'
      : 'web'

export const isOfflineAppProfile = APP_PROFILE === 'offline'
export const isConnectedAppProfile = APP_PROFILE === 'connected'
export const isWebAppProfile = APP_PROFILE === 'web'

/** Native APK/AAB: icon-grid home at /app; dashboard only via Dashboard icon. */
export const useLauncherHomeLayout = isOfflineAppProfile || isConnectedAppProfile

export const BUILD_MARKER_ID = isOfflineAppProfile
  ? 'offline-no-login-icon-home'
  : isConnectedAppProfile
    ? 'connected-login-sync-icon-home'
    : 'web-standard-dashboard'

export const runtimeProfile = runtimeProfileEnv

export function logAppProfileMarker() {
  if (typeof console === 'undefined') {
    return
  }
  console.info('[qt33-profile]', {
    APP_PROFILE,
    runtimeProfile: runtimeProfileEnv,
    buildMarker: BUILD_MARKER_ID,
    viteMode: import.meta.env.MODE,
    buildHint: buildProfileHint || '(none)',
    launcherHome: useLauncherHomeLayout,
    loginEnabled: isConnectedAppProfile || isWebAppProfile,
  })
}
