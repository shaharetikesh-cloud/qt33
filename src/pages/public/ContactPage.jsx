import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import PublicSiteLayout from '../../components/PublicSiteLayout'
import { PUBLIC_PAGES } from '../../content/publicSiteContent'

const page = PUBLIC_PAGES.contact

export default function ContactPage() {
  useEffect(() => {
    document.title = page.title
    let meta = document.querySelector('meta[name="description"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'description')
      document.head.appendChild(meta)
    }
    meta.setAttribute('content', page.description)
    let link = document.querySelector('link[rel="canonical"]')
    if (!link) {
      link = document.createElement('link')
      link.setAttribute('rel', 'canonical')
      document.head.appendChild(link)
    }
    link.setAttribute('href', page.canonical)
  }, [])

  return (
    <PublicSiteLayout title={page.h1} description={page.description}>
      {page.sections.map((section) => (
        <section key={section.heading} className="content-card">
          <h2>{section.heading}</h2>
          {section.paragraphs?.map((paragraph) => (
            <p key={paragraph.slice(0, 48)}>{paragraph}</p>
          ))}
          {section.list?.length ? (
            <ul>
              {section.list.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
      <section className="content-card">
        <h2>Account deletion</h2>
        <p>
          Connected users: <Link to="/delete-account">Delete account information</Link> or Session
          → Delete My Account after login.
        </p>
      </section>
    </PublicSiteLayout>
  )
}
