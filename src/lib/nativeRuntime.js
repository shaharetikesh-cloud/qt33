import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Network } from '@capacitor/network'
import { emitSyncStateSnapshot, scheduleSync, setOnlineState } from './syncEngine'

function isNative() {
  return Capacitor.isNativePlatform()
}

export async function initializeNativeRuntime() {
  if (!isNative()) {
    return () => {}
  }

  const networkStatus = await Network.getStatus()
  setOnlineState(Boolean(networkStatus.connected))
  emitSyncStateSnapshot()

  const handles = []

  handles.push(
    await Network.addListener('networkStatusChange', (status) => {
      const connected = Boolean(status.connected)
      setOnlineState(connected)
      emitSyncStateSnapshot()
      if (connected) {
        scheduleSync(60)
      }
    }),
  )

  handles.push(
    await App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        return
      }
      // Trigger quick catch-up sync after the app resumes.
      scheduleSync(60)
    }),
  )

  return () => {
    for (const handle of handles) {
      handle.remove()
    }
  }
}
