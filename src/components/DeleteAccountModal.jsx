import { useMemo, useState } from 'react'

export default function DeleteAccountModal({
  open,
  isAdminUser,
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

  if (!open) {
    return null
  }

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
    await onConfirm()
    setAcknowledged(false)
    setConfirmText('')
  }

  return (
    <div
      className="hr-modal-backdrop"
      onClick={(event) => event.target === event.currentTarget && handleClose()}
    >
      <motionlessModal>
        <ModalHeader onClose={handleClose} />
        <form className="hr-modal-body form-stack" onSubmit={handleSubmit}>
          <p>
            This action will permanently delete your account and associated data. You will not be
            able to login again.
          </p>
          {isAdminUser ? (
            <div className="callout warning-callout">
              <p>
                Admin accounts cannot be self-deleted from this screen. Contact support at{' '}
                <a href="mailto:shaharetikesh@gmail.com">shaharetikesh@gmail.com</a>.
              </p>
            </div>
          ) : (
            <>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(event) => setAcknowledged(event.target.checked)}
                  disabled={busy}
                />
                <span>I understand that this action cannot be undone.</span>
              </label>
              <div>
                <label htmlFor="delete-account-confirm-text">
                  Type <strong>DELETE</strong> to confirm
                </label>
                <input
                  id="delete-account-confirm-text"
                  type="text"
                  value={confirmText}
                  onChange={(event) => setConfirmText(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                />
              </div>
            </>
          )}
          <div className="hr-modal-footer">
            <button type="button" className="ghost-button" onClick={handleClose} disabled={busy}>
              Cancel
            </button>
            {!isAdminUser ? (
              <button type="submit" className="danger-button" disabled={!canConfirm}>
                {busy ? 'Deleting...' : 'Delete my account'}
              </button>
            ) : null}
          </div>
        </form>
      </motionlessModal>
    </div>
  )
}

function motionlessModal({ children }) {
  return (
    <div className="hr-modal" role="dialog" aria-modal="true" aria-labelledby="delete-account-title">
      {children}
    </div>
  )
}

function ModalHeader({ onClose }) {
  return (
    <div className="hr-modal-header">
      <h3 id="delete-account-title">Delete My Account</h3>
      <button type="button" className="hr-modal-close" onClick={onClose} aria-label="Close">
        ✕
      </button>
    </div>
  )
}
