import PublicGuidePage from './PublicGuidePage'

export default function DlrGuidePage() {
  return (
    <PublicGuidePage
      title="DLR guide"
      description="Daily Load Register entry, interruptions, and chart conventions in QT33."
      sections={[
        {
          heading: 'What the DLR captures',
          paragraphs: [
            'The Daily Log (DLR) module stores hourly demand readings per feeder, main incomer checks, and interruption events for one operational date. The chart view helps operators spot missing hours before the day is closed.',
          ],
        },
        {
          heading: 'Entering hourly readings',
          list: [
            'Select operational date and substation (auto-filled for operators).',
            'Enter readings for each hour block; use office rounding rules consistently.',
            'Save frequently; the workspace stores a substation snapshot on each record.',
          ],
        },
        {
          heading: 'Interruption rows',
          paragraphs: [
            'Add interruption entries with feeder, from time, to time, and reason. Duration feeds monthly interruption reports. Overlapping times on the same feeder should be avoided — correct the row instead of adding duplicates.',
          ],
        },
        {
          heading: 'Relationship to reports',
          paragraphs: [
            'Monthly consumption, min/max, energy balance, and completeness reports all depend on DLR saves. If a report shows gaps, return to Daily Log for the flagged date and complete missing hours or interruptions.',
          ],
        },
        {
          heading: 'Offline vs connected',
          paragraphs: [
            'Connected mode syncs entries to the online database for your team. Offline mode keeps DLR rows on the device until you export a backup. Both modes use the same screen layout so operators can switch products with minimal retraining.',
          ],
        },
      ]}
    />
  )
}
