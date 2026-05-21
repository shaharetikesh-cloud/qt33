import { useCallback, useEffect, useState } from 'react'
import {
  checkNativeAppUpdateAvailability,
  OFFLINE_UPDATE_PROMPT_MARATHI,
  shouldCheckNativeAppUpdate,
  startNativeAppUpdate,
} from '../lib/nativeUpdatePrompt'

/**
 * Offline Android Play in-app update prompt (flexible by default).
 * Fails safely on sideload, debug, web, and when Play check is unavailable.
 */
export default function NativeUpdatePrompt() {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!shouldCheckNativeAppUpdate()) {
      return undefined
    }

    let cancelled = false

    void (async () => {
      const result = await checkNativeAppUpdateAvailability()
      if (!cancelled && result?.available) {
        setVisible(true)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [])

  const handleUpdate = useCallback(async () => {
    setBusy(true)
    try {
      await startNativeAppUpdate()
    } finally {
      setBusy(false)
      setVisible(false)
    }
  }, [])

  if (!shouldCheckNativeAppUpdate() || !visible) {
    return null
  }

  return (
    <div className="native-update-prompt" role="status" aria-live="polite">
      <p className="native-update-prompt-text">{OFFLINE_UPDATE_PROMPT_MARATHI}</p>
      <div className="native-update-prompt-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={busy}
          onClick={() => void handleUpdate()}
        >
          अपडेट करा
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={() => setVisible(false)}
        >
          नंतर
        </button>
      </div>
    </div>
  )
}
