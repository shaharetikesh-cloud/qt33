import { Link } from 'react-router-dom'

export default function DeleteAccountInfoPage() {
  return (
    <PublicInfoShell>
      <section className="content-card">
        <p className="eyebrow">QT33 DLR</p>
        <h1>Delete your QT33 DLR account</h1>
        <p className="muted-copy">
          <strong>App / Developer:</strong> QT33 DLR (Daily Log Register) by QT33 utility operations
          team. This page explains how to permanently delete your account from the connected web and
          mobile app.
        </p>
      </section>

      <section className="content-card">
        <h2>How to delete your account</h2>
        <ol className="numbered-steps">
          <li>Sign in to QT33 with your username or email.</li>
          <li>
            Open <strong>Session</strong> from the sidebar (profile / account settings).
          </li>
          <li>
            Scroll to <strong>Delete My Account</strong> and follow the confirmation steps.
          </li>
          <li>
            Type <strong>DELETE</strong>, confirm the checkbox, and submit the final delete action.
          </li>
        </ol>
        <p>
          Logged-in users:{' '}
          <Link to="/session">Go to Session / Delete My Account</Link>
        </p>
      </section>

      <section className="content-card">
        <h2>What data is removed</h2>
        <ul>
          <li>Login profile (name, email, username, mobile) is disabled and anonymized.</li>
          <li>Your user settings and personal workspace preferences on the device are cleared.</li>
          <li>User-specific substation mappings assigned only to you are removed.</li>
          <li>
            Records you created and own in sync storage (DLR entries, feedback, notices you own,
            report snapshots, attendance sheets, and similar user-owned data) are deleted.
          </li>
        </ul>
        <p className="muted-copy">
          Shared master data (feeders, divisions, office substation masters) and records created by
          other users are not deleted.
        </p>
      </section>

      <section className="content-card">
        <h2>Backups and retention</h2>
        <p>
          Deleted accounts are blocked from login immediately. Operational backups may retain copies
          of deleted data for up to <strong>90 days</strong> before automatic purge, as described in
          our{' '}
          <a href="./privacy-policy.html" target="_blank" rel="noreferrer">
            Privacy Policy
          </a>
          .
        </p>
      </section>

      <section className="content-card">
        <h2>Support</h2>
        <p>
          Email:{' '}
          <a href="mailto:shaharetikesh@gmail.com">shaharetikesh@gmail.com</a>
        </p>
        <p>
          <Link to="/login">Return to login</Link>
        </p>
      </section>
    </PublicInfoShell>
  )
}

function PublicInfoShell({ children }) {
  return (
    <div className="public-page-shell page-stack">
      <div className="public-page-inner">{children}</div>
    </div>
  )
}
