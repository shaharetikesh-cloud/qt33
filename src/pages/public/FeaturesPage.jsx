import PublicGuidePage from './PublicGuidePage'

export default function FeaturesPage() {
  return (
    <PublicGuidePage
      title="QT33 features"
      description="Modules designed around real substation registers and monthly reporting cycles."
      sections={[
        {
          heading: 'Operational entry modules',
          list: [
            'Daily Log (DLR) with hourly chart, feeder-wise readings, and interruption rows.',
            'Battery register with charger readings and maintenance cross-links.',
            'Fault register with duration, feeder, fault type, and printable fault sheet.',
            'Maintenance records with asset linkage and follow-up notes.',
            'Charge handover between shifts with operator acknowledgement fields.',
            'History register for major events, feeder history account, and asset history account.',
          ],
        },
        {
          heading: 'Masters and setup',
          paragraphs: [
            'Create substations, divisions, sub-divisions, feeders, power transformers, employees, and report footer text. Masters drive dropdowns across every module so operators cannot pick invalid combinations.',
          ],
        },
        {
          heading: 'Reports and exports',
          list: [
            'Monthly consumption, min/max summaries, interruption totals, energy balance.',
            'Feeder load trend, abnormal consumption, event impact, data completeness.',
            'Month-end pack assembly for office submission.',
            'Print, PDF, CSV, and share actions on saved report layouts.',
          ],
        },
        {
          heading: 'Administration',
          list: [
            'User management with roles: main admin, substation admin, operator.',
            'Substation assignment and module permissions.',
            'Notice board and feedback channels.',
            'Audit and sync monitor for connected deployments.',
          ],
        },
      ]}
    />
  )
}
