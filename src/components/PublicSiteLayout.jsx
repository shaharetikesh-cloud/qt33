import { Link } from 'react-router-dom'
import { PUBLIC_FOOTER_LINKS } from './public/publicSiteConfig'
import Qt33OffsiteBrand from './ui/Qt33OffsiteBrand'

export default function PublicSiteLayout({
  title,
  description,
  children,
  showGuidesNav = false,
}) {
  return (
    <div className="public-site-layout">
      <header className="public-site-header">
        <div className="public-site-header-inner">
          <Link to="/" className="public-site-brand" aria-label="QT33 home">
            <Qt33OffsiteBrand variant="login" />
          </Link>
          <nav className="public-site-nav" aria-label="Public site">
            <Link to="/features">Features</Link>
            <Link to="/how-it-works">How it works</Link>
            {showGuidesNav ? (
              <>
                <Link to="/operator-guide">Guides</Link>
              </>
            ) : (
              <Link to="/operator-guide">Guides</Link>
            )}
            <Link to="/faq">FAQ</Link>
            <Link to="/contact">Contact</Link>
            <Link to="/login" className="public-site-login-link">
              Login
            </Link>
          </nav>
        </div>
      </header>

      <main className="public-site-main">
        <div className="public-page-inner page-stack">
          {title ? (
            <section className="content-card public-site-hero">
              <p className="eyebrow">QT33.in</p>
              <h1>{title}</h1>
              {description ? <p className="muted-copy">{description}</p> : null}
            </section>
          ) : null}
          {children}
        </div>
      </main>

      <footer className="public-site-footer">
        <div className="public-site-footer-inner">
          <p className="muted-copy">
            QT33 — 33 KV substation record management for utility operators.{' '}
            <a href="mailto:shaharetikesh@gmail.com">shaharetikesh@gmail.com</a>
          </p>
          <nav className="public-site-footer-links" aria-label="Site footer">
            {PUBLIC_FOOTER_LINKS.map((item) => (
              <Link key={item.to} to={item.to}>
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  )
}
