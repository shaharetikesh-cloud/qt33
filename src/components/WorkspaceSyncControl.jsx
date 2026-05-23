import { useEffect, useRef, useState } from 'react'
import AppIcon from './ui/AppIcon'
import { getSyncUiPresentation, SYNC_PAUSE_REASONS } from '../lib/syncEngine'

function formatLastSync(value) {
  if (!value) {
    return 'Never'
  }
  const parsed = Date.parse(String(value))
  if (Number.isNaN(parsed)) {
    return 'Unknown'
  }
  return new Date(parsed).toLocaleString()
}

export default function WorkspaceSyncControl({
  syncState,
  session,
  profile,
  authBusy,
  manualSyncBusy,
  cloudRefreshBusy,
  forceSyncBusy,
  repairSyncBusy,
  showRepairImportSync,
  isMainAdmin,
  onManualSync,
  onRefreshFromCloud,
  onForceSync,
  onRepairImportSync,
}) {
  const shellRef = useRef(null)
  const [open, setOpen] = useState(false)
  const presentation = getSyncUiPresentation(syncState, { session, profile, authBusy })
  const busy = manualSyncBusy || syncState.syncing || cloudRefreshBusy || forceSyncBusy || repairSyncBusy

  useEffect(() => {
    if (!open) {
      return undefined
    }
    function handlePointerDown(event) {
      if (shellRef.current && !shellRef.current.contains(event.target)) {
        setOpen(false)
      }
    }
    function handleEscape(event) {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleEscape)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [open])

  const toneClass =
    presentation.tone === 'success'
      ? 'workspace-sync-control--success'
      : presentation.tone === 'warning'
        ? 'workspace-sync-control--warning'
        : presentation.tone === 'error'
          ? 'workspace-sync-control--error'
          : 'workspace-sync-control--neutral'

  const pauseReason = String(syncState.pauseReason || '').trim()
  const setupHint =
    presentation.showSetupHint && syncState.pauseMessage
      ? syncState.pauseMessage
      : pauseReason === SYNC_PAUSE_REASONS.PROFILE_SETUP_REQUIRED
        ? 'Assign or create a substation to enable cloud sync.'
        : ''
  const loginHint =
    presentation.showLoginHint && syncState.pauseMessage ? syncState.pauseMessage : ''

  return (
    <div ref={shellRef} className={['workspace-sync-control', toneClass].join(' ')}>
      <button
        type="button"
        className={[
          'header-icon-button',
          'workspace-sync-icon-button',
          toneClass,
          !syncState.online ? 'workspace-sync-icon-button--offline' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={presentation.syncStatusLabel}
        aria-label={`Cloud sync: ${presentation.syncStatusLabel}`}
      >
        <span className="workspace-sync-icon-inner" aria-hidden="true">
          {busy ? <span className="workspace-sync-icon-spinner" /> : <AppIcon name="sync" size={18} />}
        </span>
        <span
          className={[
            'workspace-sync-status-dot',
            `workspace-sync-status-dot--${presentation.tone}`,
          ].join(' ')}
          aria-hidden="true"
        />
        {syncState.pending > 0 && !busy ? (
          <span className="workspace-sync-badge workspace-sync-badge--pending" />
        ) : null}
      </button>

      {open ? (
        <div className="workspace-sync-popover" role="dialog" aria-label="Cloud sync status">
          <div className="workspace-sync-popover-header">
            <strong>Cloud sync</strong>
            <span className={['workspace-sync-popover-pill', toneClass].join(' ')}>
              {presentation.syncStatusLabel}
            </span>
          </div>

          <dl className="workspace-sync-popover-meta">
            <div>
              <dt>Sync</dt>
              <dd>{presentation.syncStatusLabel}</dd>
            </div>
            <div>
              <dt>Health</dt>
              <dd>{presentation.healthLabel}</dd>
            </div>
            <div>
              <dt>Realtime</dt>
              <dd>{presentation.realtimeLabel}</dd>
            </div>
            <div>
              <dt>Last sync</dt>
              <dd>{formatLastSync(syncState.lastSyncAt)}</dd>
            </div>
            <div>
              <dt>Pending</dt>
              <dd>{syncState.pending || 0}</dd>
            </div>
            {syncState.failed || syncState.authErrors || syncState.conflicts ? (
              <div>
                <dt>Queue</dt>
                <dd>
                  {[
                    syncState.failed ? `${syncState.failed} failed` : '',
                    syncState.authErrors ? `${syncState.authErrors} auth` : '',
                    syncState.conflicts ? `${syncState.conflicts} conflicts` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Clear'}
                </dd>
              </div>
            ) : null}
          </dl>

          {presentation.showConflictHint ? (
            <p className="workspace-sync-popover-note workspace-sync-popover-note--warn">
              {presentation.conflictCount} sync conflict
              {presentation.conflictCount === 1 ? '' : 's'} need manual review. Open Sync Monitor,
              compare local vs server changes, and resolve before retrying. Retry does not clear
              conflicts automatically.
            </p>
          ) : null}
          {loginHint ? <p className="workspace-sync-popover-note workspace-sync-popover-note--warn">{loginHint}</p> : null}
          {setupHint && !loginHint ? (
            <p className="workspace-sync-popover-note">{setupHint}</p>
          ) : null}

          <div className="workspace-sync-popover-actions">
            <button
              type="button"
              className="primary-button small-button"
              onClick={() => void onManualSync?.()}
              disabled={!syncState.online || busy}
            >
              {manualSyncBusy || syncState.syncing ? 'Syncing…' : 'Sync now'}
            </button>
            <button
              type="button"
              className="ghost-button small-button"
              onClick={() => void onRefreshFromCloud?.()}
              disabled={!syncState.online || cloudRefreshBusy || !profile}
            >
              {cloudRefreshBusy ? 'Refreshing…' : 'Refresh from cloud'}
            </button>
            {showRepairImportSync ? (
              <button
                type="button"
                className="ghost-button small-button"
                onClick={() => void onRepairImportSync?.()}
                disabled={!syncState.online || busy}
              >
                {repairSyncBusy ? 'Repairing…' : 'Repair & retry'}
              </button>
            ) : null}
            {isMainAdmin ? (
              <button
                type="button"
                className="ghost-button small-button"
                onClick={() => void onForceSync?.()}
                disabled={!syncState.online || busy}
              >
                {forceSyncBusy ? 'Running…' : 'Force sync'}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
