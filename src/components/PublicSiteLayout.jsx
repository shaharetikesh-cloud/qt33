import { Link } from 'react-router-dom'
import { PUBLIC_FOOTER_LINKS } from './public/publicSiteConfig'
import { PUBLIC_HEADER_NAV, SUPPORT_EMAIL } from './public/publicNavLinks'
import Qt33OffsiteBrand from './ui/Qt33OffsiteBrand'

export default function PublicSiteLayout({ title, description, children }) {
  return (
    <div className="public-site-layout">
      <header className="public-site-header">
        <div className="public-site-header-inner">
          <Link to="/" className="public-site-brand" aria-label="QT33 home">
            <Qt33OffsiteBrand variant="login" />
          </Link>
          <nav className="public-site-nav" aria-label="Public site">
            {PUBLIC_HEADER_NAV.map((item) => (
              <Link
                key={item.href}
                to={item.href}
                className={item.href === '/login' ? 'public-site-login-link' : undefined}
              >
                {item.label}
              </Link>
            ))}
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
            <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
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
