import { useState } from 'react'
import { isConnectedAppProfile } from '../lib/appProfile'
import { repairAppAfterUpdate as repairConnectedAfterUpdate } from '../lib/connectedUpdateMigration'
import { repairAppAfterUpdate as repairOfflineAfterUpdate } from '../lib/appUpdateMigration'

export default function BootstrapFailureScreen({ message = 'Unexpected startup error detected.' }) {
  const [repairing, setRepairing] = useState(false)
  const [repairError, setRepairError] = useState('')
  const [repairDone, setRepairDone] = useState(false)

  async function handleRepairAfterUpdate() {
    setRepairing(true)
    setRepairError('')

    try {
      if (isConnectedAppProfile) {
        await repairConnectedAfterUpdate({ reason: 'bootstrap-failure' })
      } else {
        await repairOfflineAfterUpdate()
      }
      setRepairDone(true)
    } catch (error) {
      setRepairError(error?.message || 'Repair failed. Daily log data was not deleted.')
    } finally {
      setRepairing(false)
    }
  }

  function handleReload() {
    window.location.reload()
  }

  return (
    <div className="app-crash-screen">
      <div className="loading-card app-crash-card">
        <p className="eyebrow">Startup issue</p>
        <h1>App start hou shakla nahi</h1>
        <p>{message}</p>
        {repairError ? <p className="form-error">{repairError}</p> : null}
        {repairDone ? (
          <p>Repair complete. Reload the app to continue. Your daily logs were kept.</p>
        ) : (
          <p>
            Play Store update nantar jar app chalat nahi tar khali cache/session data saaf karun
            punha start karu shakta. DLR records delete hot nahi.
          </p>
        )}
        <div className="app-crash-actions">
          <button
            type="button"
            className="primary-button"
            onClick={handleRepairAfterUpdate}
            disabled={repairing}
          >
            {repairing ? 'Repairing…' : 'Repair app after update'}
          </button>
          <button type="button" className="ghost-light-button" onClick={handleReload}>
            Reload App
          </button>
        </div>
      </div>
    </div>
  )
}
