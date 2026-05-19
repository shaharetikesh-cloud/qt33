import { Link } from 'react-router-dom'
import PublicSiteLayout from '../../components/PublicSiteLayout'

export default function ContactPage() {
  return (
    <PublicSiteLayout
      title="Contact"
      description="Reach the QT33 team for support, privacy requests, and account help."
    >
      <section className="content-card">
        <h2>Email</h2>
        <p>
          General support and privacy requests:{' '}
          <a href="mailto:shaharetikesh@gmail.com">shaharetikesh@gmail.com</a>
        </p>
        <p className="muted-copy">Website: <a href="https://qt33.in">https://qt33.in</a></p>
      </section>

      <section className="content-card">
        <h2>Account and deletion</h2>
        <p>
          For connected accounts, try Session → Delete My Account after login. For step-by-step
          instructions, see <Link to="/delete-account">Delete account information</Link>.
        </p>
        <p>
          Substation admins can reset passwords and disable users from User Management inside the
          workspace.
        </p>
      </section>

      <section className="content-card">
        <h2>Before you write</h2>
        <ul>
          <li>Include your username and assigned substation.</li>
          <li>Describe the module (DLR, faults, reports, etc.).</li>
          <li>Note operational date and browser or app version if reporting a bug.</li>
        </ul>
      </section>
    </PublicSiteLayout>
  )
}
