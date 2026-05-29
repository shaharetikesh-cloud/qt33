/**
 * Generates crawler-friendly static HTML mirrors from src/content/publicSiteContent.js
 * Run automatically before vite build (see package.json).
 */
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PUBLIC_HEADER_NAV, SITE_URL, SUPPORT_EMAIL } from '../src/components/public/publicNavLinks.js'
import { PUBLIC_PAGES } from '../src/content/publicSiteContent.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const outDir = path.join(root, 'public', 'mirrors')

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

async function main() {
  await mkdir(outDir, { recursive: true })

  const jobs = Object.values(PUBLIC_PAGES).map(async (page) => {
    let body = ''
    if (page.items?.length) {
      body = renderFaq(page.items)
    } else {
      body = renderSections(page.sections)
    }
    const html = renderPage(page, body)
    const mirrorPath = path.join(outDir, `${page.slug}.html`)
    await writeFile(mirrorPath, html, 'utf8')
    const rootHtmlPath = path.join(root, 'public', `${page.slug}.html`)
    await writeFile(rootHtmlPath, html, 'utf8')
  })

  await Promise.all(jobs)

  const privacyMirror = path.join(outDir, 'privacy-policy.html')
  const privacyRoot = path.join(root, 'public', 'privacy-policy.html')
  await copyFile(privacyMirror, privacyRoot).catch(async () => {
    const legacyMirror = path.join(root, 'public', 'mirrors', 'privacy-policy.html')
    await copyFile(legacyMirror, privacyRoot)
    await copyFile(legacyMirror, privacyMirror)
  })

  console.log(`[generate-public-static-html] Wrote ${Object.keys(PUBLIC_PAGES).length} static pages to public/ and public/mirrors/ (+ privacy-policy.html)`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
