import PublicGuidePage from './PublicGuidePage'

export default function OperatorGuidePage() {
  return (
    <PublicGuidePage
      title="Operator guide"
      description="Daily responsibilities for substation operators using QT33."
      sections={[
        {
          heading: 'Start of shift',
          list: [
            'Confirm operational date and assigned substation on each module.',
            'Review active notices on the notice board.',
            'Check open faults or maintenance items from the previous shift.',
          ],
        },
        {
          heading: 'DLR and interruptions',
          paragraphs: [
            'Enter hourly readings in the Daily Log chart. Record feeder interruptions with from/to time so duration and monthly interruption reports calculate automatically. If a reading is corrected, update the same operational date before generating reports.',
          ],
        },
        {
          heading: 'Registers during the day',
          list: [
            'Battery: log bank voltage, charger status, and remarks.',
            'Faults: capture feeder, type, cause, and duration for the fault sheet.',
            'Maintenance: link assets and describe work done.',
            'Charge handover: document shift transfer notes for the next operator.',
          ],
        },
        {
          heading: 'Saved records and print',
          paragraphs: [
            'Use saved-record tables to verify entries before month-end. View opens a read-only detail grid; print actions use clean layouts without navigation or advertisements. Export only when your office policy allows sharing files outside the substation.',
          ],
        },
        {
          heading: 'When you need help',
          paragraphs: [
            'Use Feedback inside the workspace for product issues. For account or deletion requests, contact your substation admin or email shaharetikesh@gmail.com.',
          ],
        },
      ]}
    />
  )
}
