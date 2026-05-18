import { useMemo, useState } from 'react'

export default function AdminDeleteUserModal({
  open,
  user,
  busy,
  onClose,
  onConfirm,
}) {
  const [acknowledged, setAcknowledged] = useState(false)
  const [confirmText, setConfirmText] = useState('')

  const canConfirm = useMemo(
    () => acknowledged && confirmText.trim().toUpperCase() === 'DELETE' && !busy,
    [acknowledged, busy, confirmText],
  )

  if (!open || !user) {
    return null
  }

  const displayName = user.username || user.full_name || user.email || `User #${user.id}`

  function handleClose() {
    if (busy) {
      return
    }
    setAcknowledged(false)
    setConfirmText('')
    onClose()
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!canConfirm) {
      return
    }
    await onConfirm(user)
    setAcknowledged(false)
    setConfirmText('')
  }

  return (
    <motionlessModal>
      <div
        className="hr-modal-backdrop"
        onClick={(event) => event.target === event.currentTarget && handleClose()}
      >
        <div
          className="hr-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-delete-user-title"
        >
          <ModalHeader onClose={handleClose} />
          <form className="hr-modal-body form-stack" onSubmit={handleSubmit}>
            <p>
              <strong>{displayName}</strong> हा user आणि त्याचा संबंधित data कायमचा delete होईल. हा
              action undo होणार नाही.
            </p>
            <div className="callout danger-callout">
              <p>Profile, related records, आणि login access कायमचे remove होतील.</p>
            </div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(event) => setAcknowledged(event.target.checked)}
                disabled={busy}
              />
              <span>मला समजले की हा user आणि त्याचा data कायमचा delete होईल.</span>
            </label>
            <div>
              <label htmlFor="admin-delete-user-confirm-text">
                Confirm करण्यासाठी <strong>DELETE</strong> टाइप करा
              </label>
              <input
                id="admin-delete-user-confirm-text"
                type="text"
                value={confirmText}
                onChange={(event) => setConfirmText(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
              />
            </div>
            <div className="hr-modal-footer">
              <button type="button" className="ghost-button" onClick={handleClose} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="danger-button" disabled={!canConfirm}>
                {busy ? 'Deleting...' : 'Permanently delete user'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </motionlessModal>
  )
}

function motionlessModal({ children }) {
  return children
}

function ModalHeader({ onClose }) {
  return (
    <div className="hr-modal-header">
      <h3 id="admin-delete-user-title">Permanently delete user</h3>
      <button type="button" className="hr-modal-close" onClick={onClose} aria-label="Close">
        ✕
      </button>
    </div>
  )
}
