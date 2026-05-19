import { Link } from 'react-router-dom'
import PublicSiteLayout from '../../components/PublicSiteLayout'

export default function TermsPage() {
  return (
    <PublicSiteLayout
      title="Terms of use"
      description="Terms for using the QT33 website and connected services."
    >
      <section className="content-card">
        <p className="muted-copy">
          <strong>Last updated:</strong> 19 May 2026
        </p>
        <p>
          By accessing QT33 at <a href="https://qt33.in">qt33.in</a> or using the QT33 mobile
          applications, you agree to these terms. If you use the product on behalf of a utility
          organization, you also follow your employer&apos;s IT and data policies.
        </p>
      </section>

      <section className="content-card">
        <h2>Service description</h2>
        <p>
          QT33 provides tools to record, review, and report 33 KV substation operational data. The
          service is provided as-is for legitimate utility operations. Critical safety decisions
          remain the responsibility of licensed staff and local procedures.
        </p>
      </section>

      <section className="content-card">
        <h2>Accounts and acceptable use</h2>
        <ul>
          <li>Do not share passwords or bypass role restrictions.</li>
          <li>Enter accurate operational data; do not falsify records.</li>
          <li>Do not attempt to disrupt sync, databases, or other users.</li>
          <li>Report security concerns to shaharetikesh@gmail.com.</li>
        </ul>
      </section>

      <section className="content-card">
        <h2>Privacy and advertising</h2>
        <p>
          Data handling is described in the <Link to="/privacy-policy">Privacy Policy</Link>.
          Public website pages may display Google AdSense advertisements when enabled. Workspace,
          login, and print flows do not include ads.
        </p>
      </section>

      <section className="content-card">
        <h2>Limitation of liability</h2>
        <p>
          To the extent permitted by law, QT33 is not liable for indirect damages arising from use
          of the software, including loss of data where backups were not maintained by the user or
          organization.
        </p>
      </section>

      <section className="content-card">
        <h2>Changes</h2>
        <p>
          Terms may be updated by publishing a new version on this page. Continued use after
          changes constitutes acceptance.
        </p>
      </section>
    </PublicSiteLayout>
  )
}
