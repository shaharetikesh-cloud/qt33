/**
 * Generates crawler-friendly static HTML at extensionless paths:
 * public/{slug}/index.html (Cloudflare Pages serves /slug/ without .html redirects).
 */
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PUBLIC_HEADER_NAV, SITE_URL, SUPPORT_EMAIL } from '../src/components/public/publicNavLinks.js'
import { PUBLIC_PAGES } from '../src/content/publicSiteContent.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const publicDir = path.join(root, 'public')
const mirrorsDir = path.join(publicDir, 'mirrors')

const MARKETING_SLUGS = Object.values(PUBLIC_PAGES).map((page) => page.slug)

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderNav() {
  return PUBLIC_HEADER_NAV.map(
    (item) => `<a href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a>`,
  ).join('\n        ')
}

function renderFooter() {
  const links = PUBLIC_HEADER_NAV.filter((item) => item.href !== '/login')
    .map((item) => `<a href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a>`)
    .join('\n      ')
  return `<footer class="site wrap">
      <p>Contact: <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> · <a href="${SITE_URL}">${SITE_URL}</a></p>
      <nav class="footer-nav" aria-label="Footer">
      ${links}
      </nav>
    </footer>`
}

function renderSections(sections = []) {
  return sections
    .map((section) => {
      const parts = [`<h2>${escapeHtml(section.heading)}</h2>`]
      for (const p of section.paragraphs || []) {
        parts.push(`<p>${escapeHtml(p)}</p>`)
      }
      if (section.list?.length) {
        parts.push('<ul>')
        for (const item of section.list) {
          parts.push(`<li>${escapeHtml(item)}</li>`)
        }
        parts.push('</ul>')
      }
      return `<section>${parts.join('\n')}</section>`
    })
    .join('\n')
}

function renderFaq(items = []) {
  return items
    .map(
      (item) =>
        `<section class="faq-item"><h2>${escapeHtml(item.question)}</h2><p>${escapeHtml(item.answer)}</p></section>`,
    )
    .join('\n')
}

function renderPage(page, bodyHtml) {
  const lastUpdated =
    page.lastUpdated ? `<p class="meta"><strong>Last updated:</strong> ${escapeHtml(page.lastUpdated)}</p>` : ''
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(page.title)}</title>
    <meta name="description" content="${escapeHtml(page.description)}" />
    <link rel="canonical" href="${escapeHtml(page.canonical)}" />
    <link rel="stylesheet" href="/static-page.css" />
  </head>
  <body>
    <header class="site">
      <strong><a href="/">QT33.in</a></strong>
      <nav aria-label="Site">
        ${renderNav()}
      </nav>
    </header>
    <main class="wrap">
      <article class="card">
        <h1>${escapeHtml(page.h1 || page.title)}</h1>
        <p class="lead">${escapeHtml(page.description)}</p>
        ${lastUpdated}
        ${bodyHtml}
      </article>
    </main>
    ${renderFooter()}
  </body>
</html>
`
}

async function writeExtensionlessPage(page, html) {
  const pageDir = path.join(publicDir, page.slug)
  await mkdir(pageDir, { recursive: true })
  await writeFile(path.join(pageDir, 'index.html'), html, 'utf8')

  const mirrorDir = path.join(mirrorsDir, page.slug)
  await mkdir(mirrorDir, { recursive: true })
  await writeFile(path.join(mirrorDir, 'index.html'), html, 'utf8')
}

async function removeLegacyArtifacts(slug) {
  for (const legacy of [
    path.join(publicDir, `${slug}.html`),
    path.join(mirrorsDir, `${slug}.html`),
  ]) {
    try {
      await unlink(legacy)
    } catch {
      /* already removed */
    }
  }
}

async function main() {
  for (const page of Object.values(PUBLIC_PAGES)) {
    let body = ''
    if (page.items?.length) {
      body = renderFaq(page.items)
    } else {
      body = renderSections(page.sections)
    }
    const html = renderPage(page, body)
    await writeExtensionlessPage(page, html)
    await removeLegacyArtifacts(page.slug)
  }

  const privacyDir = path.join(publicDir, 'privacy-policy')
  const privacyMirrorDir = path.join(mirrorsDir, 'privacy-policy')
  await mkdir(privacyDir, { recursive: true })
  await mkdir(privacyMirrorDir, { recursive: true })

  const privacyLegacyHtml = path.join(mirrorsDir, 'privacy-policy.html')
  let privacyHtml = await readFile(privacyLegacyHtml, 'utf8').catch(() => null)
  if (privacyHtml) {
    privacyHtml = privacyHtml
      .replace(
        /<link rel="canonical" href="https:\/\/qt33\.in\/privacy-policy\/?" \/>/,
        '<link rel="canonical" href="https://qt33.in/privacy-policy/" />',
      )
      .replace(/href="\/privacy-policy\/?"/g, 'href="/privacy-policy/"')
    await writeFile(path.join(privacyDir, 'index.html'), privacyHtml, 'utf8')
    await writeFile(path.join(privacyMirrorDir, 'index.html'), privacyHtml, 'utf8')
    await removeLegacyArtifacts('privacy-policy')
  }

  console.log(
    `[generate-public-static-html] Wrote ${MARKETING_SLUGS.length + 1} routes at public/{slug}/index.html (no root .html files)`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
