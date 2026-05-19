import PublicGuidePage from './PublicGuidePage'

export default function AboutPage() {
  return (
    <PublicGuidePage
      title="About QT33"
      description="Utility-focused software for 33 KV substation record keeping, reporting, and team access control."
      sections={[
        {
          heading: 'Who we serve',
          paragraphs: [
            'QT33 supports desk and field staff at 33 KV substations who must maintain accurate daily operational evidence for audits, shift handovers, and monthly reviews. The product replaces inconsistent spreadsheets with validated forms, substation snapshots on each record, and role-aware visibility.',
          ],
        },
        {
          heading: 'Connected and offline products',
          list: [
            'QT33 web workspace and Connected Android app — multi-user sync with Firebase Auth and Supabase.',
            'QT33 Offline Android app — single-user local database with optional backup export.',
          ],
          paragraphs: [
            'Both products share the same operational vocabulary: DLR, interruptions, battery, maintenance, faults, charge handover, and printable reports.',
          ],
        },
        {
          heading: 'Data responsibility',
          paragraphs: [
            'Connected accounts can be deleted by the user or an authorized admin. Offline data remains on the device until the user clears storage or uninstalls. Advertising, when enabled, appears only on public information pages on the website — never inside login forms, workspace screens, or print previews.',
          ],
        },
      ]}
    />
  )
}
