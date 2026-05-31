/**
 * Fails the build if dist/ is missing extensionless static pages or SEO files.
 */
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dist = path.resolve(__dirname, '..', 'dist')

const MARKETING_ROUTES = [
  { slug: 'about', minWords: 400 },
  { slug: 'features', minWords: 400 },
  { slug: 'how-it-works', minWords: 400 },
  { slug: 'operator-guide', minWords: 400 },
  { slug: 'faq', minWords: 400 },
  { slug: 'contact', minWords: 250 },
  { slug: 'terms', minWords: 400 },
  { slug: 'privacy-policy', minWords: 200 },
]

const HTML_MARKERS = ['<article class="card">', 'QT33.in']
const SPA_SHELL_MARKERS = ['<div id="root"></div>', '/assets/index-']

async function readText(filePath) {
  return readFile(filePath, 'utf8')
}

function marketingIndexPath(slug) {
  return path.join(dist, slug, 'index.html')
}

async function main() {
  const errors = []

  for (const { slug, minWords } of MARKETING_ROUTES) {
    const filePath = marketingIndexPath(slug)
    try {
      const info = await stat(filePath)
      if (!info.isFile() || info.size < 200) {
        errors.push(`${slug}/index.html: missing or too small (${info.size} bytes)`)
        continue
      }
      const text = await readText(filePath)
      if (SPA_SHELL_MARKERS.some((m) => text.includes(m))) {
        errors.push(`${slug}/index.html: looks like SPA shell`)
      }
      if (slug !== 'privacy-policy' && !HTML_MARKERS.every((m) => text.includes(m))) {
        errors.push(`${slug}/index.html: missing static article markers`)
      }
      if (slug === 'privacy-policy' && !text.includes('Privacy Policy')) {
        errors.push(`${slug}/index.html: missing Privacy Policy heading`)
      }
      const wordCount = text.split(/\s+/).filter(Boolean).length
      if (wordCount < minWords) {
        errors.push(`${slug}/index.html: only ~${wordCount} words (expected ${minWords}+)`)
      }
      const expectedCanonical = `https://qt33.in/${slug}/`
      if (!text.includes(`<link rel="canonical" href="${expectedCanonical}"`)) {
        errors.push(`${slug}/index.html: canonical must be ${expectedCanonical}`)
      }
    } catch {
      errors.push(`${slug}/index.html: not found in dist/`)
    }
  }

  for (const legacy of MARKETING_ROUTES.map((r) => `${r.slug}.html`)) {
    try {
      await stat(path.join(dist, legacy))
      errors.push(`${legacy}: legacy root file should not be deployed (use ${legacy.replace('.html', '')}/index.html)`)
    } catch {
      /* good — no legacy root html */
    }
  }

  for (const name of ['sitemap.xml', 'robots.txt', '_redirects']) {
    const filePath = path.join(dist, name)
    try {
      const info = await stat(filePath)
      if (!info.isFile() || info.size < 50) {
        errors.push(`${name}: missing or too small`)
      }
    } catch {
      errors.push(`${name}: not found in dist/`)
    }
  }

  try {
    const sitemap = await readText(path.join(dist, 'sitemap.xml'))
    if (!sitemap.trimStart().startsWith('<?xml')) {
      errors.push('sitemap.xml: does not start with XML declaration')
    }
    if (sitemap.includes('<!doctype html>')) {
      errors.push('sitemap.xml: contains HTML')
    }
    if (sitemap.includes('.html</loc>')) {
      errors.push('sitemap.xml: must use extensionless URLs only')
    }
    if (!sitemap.includes('<loc>https://qt33.in/how-it-works/</loc>')) {
      errors.push('sitemap.xml: missing how-it-works trailing-slash URL')
    }
    if (sitemap.includes('.html</loc>')) {
      errors.push('sitemap.xml: must not list .html URLs')
    }
  } catch {
    /* already reported */
  }

  try {
    const robots = await readText(path.join(dist, 'robots.txt'))
    if (robots.includes('<!doctype html>') || robots.includes('<html')) {
      errors.push('robots.txt: contains HTML')
    }
    if (!robots.includes('Sitemap:')) {
      errors.push('robots.txt: missing Sitemap directive')
    }
  } catch {
    /* already reported */
  }

  try {
    const redirects = await readText(path.join(dist, '_redirects'))
    if (/^\s*\/\*\s+\/index\.html\s+200\s*$/m.test(redirects)) {
      errors.push('_redirects: must not use /* /index.html 200')
    }
    if (/\/how-it-works/.test(redirects)) {
      errors.push('_redirects: must not mention /how-it-works (static directory only)')
    }
    if (/\/sitemap\.xml/.test(redirects) || /\/robots\.txt/.test(redirects)) {
      errors.push('_redirects: must not rewrite sitemap.xml or robots.txt')
    }
    if (!/^\s*\/app\s+\/index\.html\s+200\s*$/m.test(redirects)) {
      errors.push('_redirects: missing /app SPA rewrite')
    }
    if (!/^\s*\/app\/\*\s+\/index\.html\s+200\s*$/m.test(redirects)) {
      errors.push('_redirects: missing /app/* SPA rewrite')
    }
  } catch {
    errors.push('_redirects: not found in dist/')
  }

  try {
    const routes = await readText(path.join(dist, '_routes.json'))
    if (/"include":\s*\[\s*"\/\*"\s*\]/.test(routes)) {
      errors.push('_routes.json: include must be empty (no /* Functions routing)')
    }
  } catch {
    errors.push('_routes.json: not found in dist/')
  }

  if (errors.length) {
    console.error('[verify-dist-public-static] FAILED:\n' + errors.map((e) => `  - ${e}`).join('\n'))
    process.exit(1)
  }

  console.log('[verify-dist-public-static] OK — extensionless static routes present in dist/')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
