import { Link } from 'react-router-dom'
import PublicSiteLayout from '../../components/PublicSiteLayout'
import { PUBLIC_GUIDE_LINKS } from '../../components/public/publicSiteConfig'

export default function LandingPage() {
  return (
    <PublicSiteLayout>
      <section className="content-card public-landing-hero">
        <p className="eyebrow">33 KV substation operations</p>
        <h1>QT33.in — Daily records, reports, and substation history in one workspace</h1>
        <p>
          QT33 is built for Maharashtra State Electricity Distribution Company Limited (MSEDCL)
          style 33 KV substation teams who maintain daily load registers (DLR), feeder
          interruptions, battery and charger logs, maintenance sheets, fault entries, charge
          handover notes, and month-end reporting. Operators get structured screens instead of
          scattered notebooks, while admins keep substation-wise access control.
        </p>
        <div className="public-landing-actions">
          <Link to="/login" className="primary-button">
            Login to workspace
          </Link>
          <Link to="/how-it-works" className="ghost-button">
            See how it works
          </Link>
        </div>
      </section>

      <section className="content-card">
        <h2>Why substation operators use QT33</h2>
        <ul>
          <li>
            <strong>DLR and interruptions:</strong> Hourly consumption chart, min/max tracking,
            and interruption minutes linked to feeders and operational dates.
          </li>
          <li>
            <strong>Registers in one place:</strong> Battery, maintenance, faults, charge handover,
            feeder history account, asset history account, and history register events.
          </li>
          <li>
            <strong>Report automation:</strong> Monthly consumption, energy balance, feeder load
            trend, data completeness, and printable A4 layouts with your office footer.
          </li>
          <li>
            <strong>Role-based access:</strong> Main admin, substation admin, and operator roles
            with records filtered to assigned substations in the connected app.
          </li>
          <li>
            <strong>Connected and offline:</strong> Cloud sync for multi-user teams, or a local
            offline Android build for single-user on-device storage.
          </li>
        </ul>
      </section>

      <section className="content-card dashboard-grid">
        <article className="detail-card">
          <h2>Connected web &amp; Android</h2>
          <p>
            Sign in with email or username. Data syncs through Firebase Authentication and Supabase.
            Admins create users, assign substations, and audit activity. Operators enter daily work
            from desktop or mobile browsers and the QT33 Connected Android app.
          </p>
          <p>
            Account deletion is available from Session → Delete My Account, with admin-assisted
            removal when required. See our{' '}
            <Link to="/privacy-policy">Privacy Policy</Link> for Connected app details.
          </p>
        </article>
        <article className="detail-card">
          <h2>Guides for your team</h2>
          <p>Step-by-step articles for common substation workflows:</p>
          <ul>
            {PUBLIC_GUIDE_LINKS.map((item) => (
              <li key={item.to}>
                <Link to={item.to}>{item.label}</Link>
              </li>
            ))}
          </ul>
          <p>
            Questions? Visit <Link to="/contact">Contact</Link> or read the{' '}
            <Link to="/faq">FAQ</Link>.
          </p>
        </article>
      </section>

      <section className="content-card">
        <h2>Report and print workflow</h2>
        <p>
          After master data (division, sub-division, feeders, transformers, employees) is configured,
          operators save daily entries. The report center builds monthly PDF-ready views: consumption
          summaries, interruption totals, abnormal consumption flags, and month-end packs. Saved
          records can be reviewed, printed, or exported without ads inside print layouts.
        </p>
        <p className="muted-copy">
          <Link to="/reports-guide">Read the reports guide</Link> ·{' '}
          <Link to="/features">Full feature list</Link>
        </p>
      </section>
    </PublicSiteLayout>
  )
}
