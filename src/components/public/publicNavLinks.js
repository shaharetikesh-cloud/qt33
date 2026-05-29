/** Shared header navigation for public marketing pages (web + static HTML). */
export const PUBLIC_HEADER_NAV = [
  { href: '/', label: 'Home' },
  { href: '/about/', label: 'About' },
  { href: '/features/', label: 'Features' },
  { href: '/how-it-works/', label: 'How it works' },
  { href: '/operator-guide/', label: 'Guides' },
  { href: '/faq/', label: 'FAQ' },
  { href: '/contact/', label: 'Contact' },
  { href: '/privacy-policy/', label: 'Privacy Policy' },
  { href: '/terms/', label: 'Terms' },
  { href: '/login', label: 'Login' },
]

export const SUPPORT_EMAIL = 'shaharetikesh@gmail.com'
export const SITE_URL = 'https://qt33.in'

/** Cloudflare Pages directory URLs use a trailing slash; keep canonicals aligned. */
export function marketingCanonical(slug) {
  return `${SITE_URL}/${slug}/`
}
