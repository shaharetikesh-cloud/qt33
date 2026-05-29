import { useEffect } from 'react'
import PublicContentAd from '../../components/PublicContentAd'
import PublicSiteLayout from '../../components/PublicSiteLayout'

/**
 * Reusable layout for long-form public guide pages.
 */
export default function PublicGuidePage({
  title,
  h1,
  description,
  canonical,
  sections = [],
  faqItems = [],
  lastUpdated,
}) {
  useEffect(() => {
    if (title) {
      document.title = title
    }
    let meta = document.querySelector('meta[name="description"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'description')
      document.head.appendChild(meta)
    }
    if (description) {
      meta.setAttribute('content', description)
    }

    let link = document.querySelector('link[rel="canonical"]')
    if (canonical) {
      if (!link) {
        link = document.createElement('link')
        link.setAttribute('rel', 'canonical')
        document.head.appendChild(link)
      }
      link.setAttribute('href', canonical)
    } else {
      link?.remove()
    }
  }, [title, description, canonical])

  return (
    <PublicSiteLayout title={h1 || title} description={description}>
      {lastUpdated ? (
        <p className="muted-copy public-last-updated">
          <strong>Last updated:</strong> {lastUpdated}
        </p>
      ) : null}

      {faqItems.length
        ? faqItems.map((item) => (
            <section key={item.question} className="content-card public-faq-item">
              <h2>{item.question}</h2>
              <p>{item.answer}</p>
            </section>
          ))
        : sections.map((section) => (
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

      <PublicContentAd placement="publicGuide" className="public-guide-ad-slot" />
    </PublicSiteLayout>
  )
}
