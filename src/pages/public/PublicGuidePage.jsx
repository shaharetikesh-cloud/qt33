import PublicContentAd from '../../components/PublicContentAd'
import PublicSiteLayout from '../../components/PublicSiteLayout'

/**
 * Reusable layout for long-form public guide pages.
 */
export default function PublicGuidePage({
  title,
  description,
  sections = [],
  showGuidesNav = true,
}) {
  return (
    <PublicSiteLayout
      title={title}
      description={description}
      showGuidesNav={showGuidesNav}
    >
      {sections.map((section) => (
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
