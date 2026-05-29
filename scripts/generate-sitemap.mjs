import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SITE_URL } from '../src/components/public/publicNavLinks.js'
import { PUBLIC_PAGES } from '../src/content/publicSiteContent.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const lastmod = new Date().toISOString().slice(0, 10)

const paths = [
  '/',
  '/about',
  '/features',
  '/how-it-works',
  '/operator-guide',
  '/reports-guide',
  '/dlr-guide',
  '/faq',
  '/contact',
  '/terms',
  '/privacy-policy',
  '/delete-account',
  ...Object.values(PUBLIC_PAGES).map((p) => `/${p.slug}.html`),
]

const urls = paths
  .map(
    (p) => `  <url>
    <loc>${SITE_URL}${p === '/' ? '' : p}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>${p === '/' ? '1.0' : '0.8'}</priority>
  </url>`,
  )
  .join('\n')

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`

await writeFile(path.join(root, 'public', 'sitemap.xml'), xml, 'utf8')
console.log('[generate-sitemap] public/sitemap.xml')
