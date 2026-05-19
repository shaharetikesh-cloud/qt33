import PublicGuidePage from './PublicGuidePage'

export default function FaqPage() {
  return (
    <PublicGuidePage
      title="Frequently asked questions"
      description="Answers about accounts, data, reports, and privacy."
      sections={[
        {
          heading: 'Who can create my login?',
          paragraphs: [
            'In connected mode, a main admin or substation admin creates accounts and assigns substations. Self-signup may be enabled but accounts stay inactive until an admin approves them.',
          ],
        },
        {
          heading: 'Can I use QT33 without internet?',
          paragraphs: [
            'Yes. The QT33 Offline Android app stores everything locally. The connected web app needs internet for sync but can cache recent work in the browser depending on deployment.',
          ],
        },
        {
          heading: 'How do I delete my account?',
          paragraphs: [
            'Signed-in users: open Session → Delete My Account, type DELETE, and confirm. You can also read the Delete account information page. Admins can permanently delete users from User Management.',
          ],
        },
        {
          heading: 'Are ads shown inside reports?',
          paragraphs: [
            'No. Advertisements, when enabled for the public website, appear only on informational pages such as About or guides — not on login, workspace, dashboards, forms, modals, or print layouts.',
          ],
        },
        {
          heading: 'What data goes to Firebase and Supabase?',
          paragraphs: [
            'Connected mode uses Firebase Authentication for sign-in and Supabase for profiles and operational records. See the Privacy Policy for categories, retention, and the QT33 Connected App section.',
          ],
        },
        {
          heading: 'How do I contact support?',
          paragraphs: [
            'Email shaharetikesh@gmail.com or use the Contact page. Include your username, substation name, and a screenshot if reporting a screen issue.',
          ],
        },
      ]}
    />
  )
}
