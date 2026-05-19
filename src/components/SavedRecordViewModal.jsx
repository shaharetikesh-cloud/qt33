/**
 * Read-only saved record viewer with Print and Close actions.
 */
export default function SavedRecordViewModal({
  open,
  title,
  onClose,
  onPrint,
  children,
  printPanel = null,
}) {
  if (!open) {
    return null
  }

  return (
    <div
      className="hr-modal-backdrop saved-record-view-backdrop"
      role="presentation"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        className="hr-modal saved-record-view-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="saved-record-view-title"
      >
        <div className="hr-modal-header saved-record-view-header">
          <h3 id="saved-record-view-title">{title}</h3>
          <div className="saved-record-view-header-actions">
            {onPrint ? (
              <button type="button" className="ghost-light-button small-button" onClick={onPrint}>
                Print
              </button>
            ) : null}
            <button type="button" className="ghost-light-button small-button" onClick={onClose}>
              Close
            </button>
            <button type="button" className="hr-modal-close" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
        </div>
        <div className="hr-modal-body saved-record-view-body">{children}</div>
        {printPanel ? (
          <div className="saved-record-view-print-host" aria-hidden="true">
            {printPanel}
          </div>
        ) : null}
      </div>
    </div>
  )
}
