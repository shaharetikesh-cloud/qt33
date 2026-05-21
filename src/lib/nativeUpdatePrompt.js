import { Capacitor, registerPlugin } from '@capacitor/core'
import { isOfflineAppProfile } from './appProfile'

const PlayInAppUpdate = registerPlugin('PlayInAppUpdate')

export const OFFLINE_UPDATE_PROMPT_MARATHI =
  'नवीन अपडेट उपलब्ध आहे. कृपया app update करा.'

function envFlag(key) {
  return String(import.meta.env[key] || '').trim().toLowerCase()
}

/** Future: set VITE_OFFLINE_APP_UPDATE_MODE=immediate for blocking updates. */
export function resolveOfflineUpdateMode() {
  const mode = envFlag('VITE_OFFLINE_APP_UPDATE_MODE')
  return mode === 'immediate' ? 'immediate' : 'flexible'
}

export function shouldCheckNativeAppUpdate() {
  if (!isOfflineAppProfile) {
    return false
  }
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return false
  }
  if (!import.meta.env.PROD) {
    return false
  }
  if (envFlag('VITE_OFFLINE_APP_UPDATE_DISABLED') === 'true') {
    return false
  }
  return true
}

export async function checkNativeAppUpdateAvailability(options = {}) {
  if (!shouldCheckNativeAppUpdate()) {
    return { available: false, skipped: true }
  }

  const mode = options.mode || resolveOfflineUpdateMode()

  try {
    const result = await PlayInAppUpdate.checkForUpdate({ mode })
    return {
      available: Boolean(result?.available),
      updateType: result?.updateType || mode,
      reason: result?.reason || '',
    }
  } catch (error) {
    console.warn('[qt33-update] check failed', error)
    return { available: false, error: String(error?.message || error) }
  }
}

export async function startNativeAppUpdate(options = {}) {
  if (!shouldCheckNativeAppUpdate()) {
    return { started: false, skipped: true }
  }

  const mode = options.mode || resolveOfflineUpdateMode()

  try {
    const result = await PlayInAppUpdate.startUpdate({ mode })
    return {
      started: Boolean(result?.started),
      reason: result?.reason || '',
    }
  } catch (error) {
    console.warn('[qt33-update] start failed', error)
    return { started: false, error: String(error?.message || error) }
  }
}
