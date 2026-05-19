/** Read-only label/value grid for saved record view modals. */
export default function SavedRecordDetailGrid({ fields = [] }) {
  return (
    <div className="details-grid saved-record-readonly-grid">
      {fields.map(({ label, value }) => (
        <div key={label}>
          <label>{label}</label>
          <input readOnly disabled value={String(value ?? '-')} />
        </div>
      ))}
    </div>
  )
}
