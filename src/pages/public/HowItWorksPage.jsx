import PublicGuidePage from './PublicGuidePage'

export default function HowItWorksPage() {
  return (
    <PublicGuidePage
      title="How QT33 works"
      description="From first login to daily entries and month-end reports."
      sections={[
        {
          heading: '1. Access and substation setup',
          paragraphs: [
            'An administrator creates your account and assigns a substation. After login you verify masters: feeders, transformers, employees, and report footer. Without masters, DLR charts and reports cannot resolve feeder names correctly.',
          ],
        },
        {
          heading: '2. Daily operations',
          paragraphs: [
            'Each operational date, operators open Daily Log to enter hourly readings and interruptions. Parallel registers capture battery checks, faults, maintenance, and handover notes. Every save stores a substation snapshot for audit traceability.',
          ],
        },
        {
          heading: '3. Review saved records',
          paragraphs: [
            'List screens show saved rows for the selected date. You can view detail grids, open print-friendly layouts, or delete entries when policy allows. Modals are used only for review — not for bulk data entry — to keep focus on accurate fields.',
          ],
        },
        {
          heading: '4. Monthly reporting',
          paragraphs: [
            'Report Center aggregates the month, applies filters, and renders preview layouts. Use print or export when numbers are verified.',
          ],
          list: [
            'DLR guide for hourly entry conventions.',
            'Reports guide for monthly output types.',
            'Operator guide for role-specific tips.',
          ],
        },
        {
          heading: '5. Privacy and account lifecycle',
          paragraphs: [
            'Connected users can change password, update profile, or delete account from Session. See the Privacy Policy and Delete account pages linked in the site footer.',
          ],
        },
      ]}
    />
  )
}
