import { PUBLIC_PAGES } from '../../content/publicSiteContent'
import PublicGuidePage from './PublicGuidePage'

const page = PUBLIC_PAGES.howItWorks

export default function HowItWorksPage() {
  return (
    <PublicGuidePage
      title={page.title}
      h1={page.h1}
      description={page.description}
      canonical={page.canonical}
      sections={page.sections}
    />
  )
}
