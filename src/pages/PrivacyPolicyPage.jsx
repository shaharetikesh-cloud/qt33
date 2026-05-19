import { Link } from 'react-router-dom'

const LAST_UPDATED = '19 May 2026'
const CONTACT_EMAIL = 'shaharetikesh@gmail.com'
const SITE_URL = 'https://qt33.in'

export default function PrivacyPolicyPage() {
  return (
    <div className="public-page-shell page-stack privacy-policy-page">
      <div className="public-page-inner">
        <section className="content-card">
          <p className="eyebrow">QT33</p>
          <h1>Privacy Policy</h1>
          <p className="muted-copy">
            <strong>Last updated:</strong> {LAST_UPDATED} | <strong>Website:</strong>{' '}
            <a href={SITE_URL}>{SITE_URL}</a>
          </p>
          <p>
            This Privacy Policy describes how QT33 (33 KV substation record management) collects,
            uses, stores, and deletes information across the QT33 web app (
            <a href={SITE_URL}>{SITE_URL}</a>), the QT33 Connected Android app, and the QT33
            Offline Android app.
          </p>
        </section>

        <section className="content-card">
          <h2>1. Purpose of the apps</h2>
          <p>
            QT33 helps electricity utility teams maintain operational records for 33 KV substations,
            including daily load records (DLR), interruptions, battery registers, maintenance,
            faults, charge handover, feeder and asset history accounts, history registers, notices,
            feedback, and printable reports.
          </p>
        </section>

        <section className="content-card">
          <h2>2. Account and profile data</h2>
          <p>When you create or use an account (web or Connected app), we may process:</p>
          <ul>
            <li>Full name</li>
            <li>Email address</li>
            <li>Username</li>
            <li>Mobile number</li>
            <li>Role (for example main admin, substation admin, operator)</li>
            <li>Assigned substation and access permissions</li>
            <li>Session and login metadata required for security</li>
          </ul>
        </section>

        <section className="content-card">
          <h2>3. Operational records you enter</h2>
          <p>
            Depending on your role and substation assignment, the apps store operational data you
            submit, such as:
          </p>
          <ul>
            <li>Daily log (DLR) and interruption entries</li>
            <li>Battery register readings</li>
            <li>Maintenance records</li>
            <li>Fault entries and fault sheets</li>
            <li>Charge handover records</li>
            <li>Feeder history account and asset history account data</li>
            <li>History register events</li>
            <li>Master data (divisions, feeders, transformers, employees, and related setup)</li>
            <li>Reports, print previews, and exported files you generate</li>
            <li>Notices and feedback you submit</li>
          </ul>
          <p className="muted-copy">
            Connected mode stores this data in online services linked to your account. Offline mode
            stores data on your device unless you export a backup.
          </p>
        </section>

        <section className="content-card">
          <h2>4. Connected app — online services</h2>
          <p>
            The QT33 Connected app and web workspace sync data with online databases. We use
            Firebase Authentication and Supabase (PostgreSQL) for sign-in, profiles, authorization,
            and operational record storage. Data is filtered by your role and assigned substation
            where applicable.
          </p>
          <p>
            Administrators can create, approve, disable, or delete user accounts and manage
            substation assignments according to organizational policy.
          </p>
        </section>

        <section className="content-card">
          <h2>5. Offline app — local storage</h2>
          <p>
            The QT33 Offline Android app is designed for single-user, on-device operation. Records
            are stored locally on your phone or tablet using on-device storage (for example SQLite /
            local database). Data is not uploaded unless you explicitly export or share a backup
            file. Uninstalling the app or clearing app data removes local records.
          </p>
        </section>

        <section className="content-card">
          <h2>6. Advertising (Google AdSense and AdMob)</h2>
          <p>
            The QT33 website may show Google AdSense advertisements. The QT33 Connected and Offline
            Android apps may show Google Mobile Ads (AdMob). Google and its partners may use cookies,
            advertising identifiers, device identifiers, and similar technologies to serve and
            measure ads, subject to your device and browser settings.
          </p>
          <p>
            For more information about how Google uses data in advertising, see the{' '}
            <a
              href="https://policies.google.com/privacy"
              target="_blank"
              rel="noreferrer"
            >
              Google Privacy Policy
            </a>{' '}
            and{' '}
            <a
              href="https://policies.google.com/technologies/ads"
              target="_blank"
              rel="noreferrer"
            >
              How Google uses information from sites or apps that use our services
            </a>
            .
          </p>
          <p className="muted-copy">
            You can manage ad personalization in your Google account and device settings. Ads are not
            shown inside print layouts, password forms, or account-deletion confirmation dialogs on
            the web app.
          </p>
        </section>

        <section className="content-card">
          <h2>7. Data retention and deletion</h2>
          <ul>
            <li>
              <strong>Delete my account:</strong> Signed-in users can delete their own account from
              the Session page (see also{' '}
              <Link to="/delete-account">Delete account information</Link>).
            </li>
            <li>
              <strong>Admin delete:</strong> Authorized administrators may disable or delete user
              accounts and linked personal data according to operational policy.
            </li>
            <li>
              <strong>Offline data:</strong> Clear app storage, use in-app reset options, or
              uninstall the Offline app to remove local data.
            </li>
            <li>
              <strong>Backups:</strong> Operational backups may retain deleted data for a limited
              period before purge.
            </li>
          </ul>
          <p>
            For deletion requests or questions, contact{' '}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> or your organization admin.
          </p>
        </section>

        <section className="content-card">
          <h2>8. Security and children</h2>
          <p>
            We use reasonable technical and organizational measures to protect data in transit and
            at rest for connected services. Device-level security (screen lock, OS updates, and safe
            sharing of exports) remains your responsibility.
          </p>
          <p>
            QT33 is intended for utility operations and is not directed to children under 13.
          </p>
        </section>

        <section className="content-card">
          <h2>9. Changes</h2>
          <p>
            We may update this policy to reflect product, legal, or regulatory changes. The &quot;Last
            updated&quot; date at the top will change when we publish a new version at{' '}
            <a href={`${SITE_URL}/privacy-policy`}>{SITE_URL}/privacy-policy</a>.
          </p>
        </section>

        <section className="content-card privacy-connected-app-section">
          <h2>QT33 Connected App Privacy Policy</h2>
          <p>
            This section applies specifically to the <strong>QT33 Connected</strong> Android app and
            the connected web workspace at {SITE_URL}.
          </p>
          <ul>
            <li>
              The Connected app synchronizes operational records with the online database so your
              team can work from multiple devices.
            </li>
            <li>
              You sign in using your email or username and password (Firebase Authentication).
            </li>
            <li>
              Administrators can create, approve, disable, reset passwords for, and delete users.
            </li>
            <li>
              Records and permissions are linked to your assigned substation and role; you only see
              data your role allows.
            </li>
            <li>
              Google Mobile Ads (AdMob) may collect device and advertising identifiers as described
              in Google&apos;s policies when ads are enabled in the app.
            </li>
            <li>
              You may delete your account from Session → Delete My Account, or request deletion by
              emailing <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </li>
          </ul>
        </section>

        <section className="content-card">
          <h2>10. Contact</h2>
          <p>
            Email: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
          <p>
            <Link to="/login">Return to login</Link>
          </p>
        </section>
      </div>
    </div>
  )
}
