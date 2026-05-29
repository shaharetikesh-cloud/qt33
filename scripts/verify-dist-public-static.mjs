/**
 * Fails the build if dist/ is missing public static artifacts or they look like SPA shell.
 */
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dist = path.resolve(__dirname, '..', 'dist')

const REQUIRED_FILES = [
  'about.html',
  'features.html',
  'how-it-works.html',
  'operator-guide.html',
  'faq.html',
  'contact.html',
  'terms.html',
  'privacy-policy.html',
  'sitemap.xml',
  'robots.txt',
  '_redirects',
]

const HTML_MARKERS = ['<article class="card">', 'QT33.in']
const SPA_SHELL_MARKERS = ['<div id="root"></div>', '/assets/index-']
const MIN_WORDS = {
  'contact.html': 250,
  default: 400,
}

async function readText(filePath) {
  return readFile(filePath, 'utf8')
}

async function main() {
  const errors = []

  for (const name of REQUIRED_FILES) {
    const filePath = path.join(dist, name)
    try {
      const info = await stat(filePath)
      if (!info.isFile() || info.size < 200) {
        errors.push(`${name}: missing or too small (${info.size} bytes)`)
      }
    } catch {
      errors.push(`${name}: not found in dist/`)
    }
  }

  for (const name of REQUIRED_FILES.filter((f) => f.endsWith('.html'))) {
    const filePath = path.join(dist, name)
    try {
      const text = await readText(filePath)
      if (SPA_SHELL_MARKERS.some((m) => text.includes(m))) {
        errors.push(`${name}: looks like SPA index shell, not static article`)
      }
      if (name !== 'privacy-policy.html' && !HTML_MARKERS.every((m) => text.includes(m))) {
        errors.push(`${name}: missing expected static article markers`)
      }
      if (name === 'privacy-policy.html' && !text.includes('Privacy Policy')) {
        errors.push(`${name}: missing Privacy Policy heading`)
      }
      const wordCount = text.split(/\s+/).filter(Boolean).length
      const minWords = MIN_WORDS[name] ?? MIN_WORDS.default
      if (wordCount < minWords) {
        errors.push(`${name}: only ~${wordCount} words (expected ${minWords}+)`)
      }
    } catch {
      /* already reported */
    }
  }

  try {
    const sitemap = await readText(path.join(dist, 'sitemap.xml'))
    if (!sitemap.trimStart().startsWith('<?xml')) {
      errors.push('sitemap.xml: does not start with XML declaration')
    }
    if (sitemap.includes('<!doctype html>')) {
      errors.push('sitemap.xml: contains HTML (SPA fallback leaked in)')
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
      errors.push('_redirects: must not use /* /index.html 200 (Cloudflare infinite-loop)')
    }
    if (!/\/how-it-works\s+\/how-it-works\.html\s+200/.test(redirects)) {
      errors.push('_redirects: missing /how-it-works → how-it-works.html rewrite')
    }
    if (!redirects.includes('/app/*')) {
      errors.push('_redirects: missing targeted /app/* SPA rewrite')
    }
  } catch {
    errors.push('_redirects: not found in dist/')
  }

  if (errors.length) {
    console.error('[verify-dist-public-static] FAILED:\n' + errors.map((e) => `  - ${e}`).join('\n'))
    process.exit(1)
  }

  console.log('[verify-dist-public-static] OK — public static pages present in dist/')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
