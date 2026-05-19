import PublicGuidePage from './PublicGuidePage'

export default function ReportsGuidePage() {
  return (
    <PublicGuidePage
      title="Reports guide"
      description="How monthly and daily reports are built from your saved entries."
      sections={[
        {
          heading: 'Report Center overview',
          paragraphs: [
            'Report Center reads DLR, interruption, and related records for the selected month and substation. Choose a report type, set the period, then preview before print or PDF export. Reports use your configured office footer and substation name from masters.',
          ],
        },
        {
          heading: 'Common report types',
          list: [
            'Monthly consumption and daily min/max summaries.',
            'Monthly interruption totals by feeder.',
            'Monthly energy balance and loss indicators.',
            'Feeder load trend and abnormal consumption flags.',
            'Data completeness to find missing operational dates.',
            'Main incomer vs child feeder reconciliation.',
          ],
        },
        {
          heading: 'Month-end pack',
          paragraphs: [
            'Month-end pack combines multiple outputs required for office submission. Generate individual reports first to validate numbers, then assemble the pack when the month is closed.',
          ],
        },
        {
          heading: 'Module-level print sheets',
          paragraphs: [
            'Fault, battery, maintenance, and handover modules include their own printable sheets for a single operational date. These are separate from Report Center but use the same saved-record data.',
          ],
        },
        {
          heading: 'Quality checks before printing',
          list: [
            'Verify operational date range matches the billing month.',
            'Confirm feeder names resolve (masters not deleted).',
            'Re-open Daily Log for dates flagged in data completeness.',
            'Use print preview; ads and navigation are hidden in print CSS.',
          ],
        },
      ]}
    />
  )
}
