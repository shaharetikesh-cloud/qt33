/**
 * Standard saved-record row actions: View | Edit | Delete
 */
export default function SavedRecordTableActions({
  onView,
  onEdit,
  onDelete = () => {},
  showView = true,
  showEdit = true,
  showDelete = true,
  disableView = false,
  disableEdit = false,
  disableDelete = false,
  viewLabel = 'View',
}) {
  return (
    <div className="table-actions">
      {showView ? (
        <button
          type="button"
          className="ghost-light-button small-button"
          onClick={onView}
          disabled={disableView}
          title="View saved record"
        >
          {viewLabel}
        </button>
      ) : null}
      {showEdit ? (
        <button
          type="button"
          className="ghost-light-button small-button"
          onClick={onEdit}
          disabled={disableEdit}
        >
          Edit
        </button>
      ) : null}
      {showDelete ? (
        <button
          type="button"
          className="danger-button small-button"
          onClick={onDelete}
          disabled={disableDelete}
        >
          Delete
        </button>
      ) : null}
    </div>
  )
}
