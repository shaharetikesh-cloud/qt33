import { PUBLIC_PAGES } from '../../content/publicSiteContent'
import PublicGuidePage from './PublicGuidePage'

const page = PUBLIC_PAGES.terms

export default function TermsPage() {
  return (
    <PublicGuidePage
      title={page.title}
      h1={page.h1}
      description={page.description}
      canonical={page.canonical}
      sections={page.sections}
      lastUpdated={page.lastUpdated}
    />
  )
}
