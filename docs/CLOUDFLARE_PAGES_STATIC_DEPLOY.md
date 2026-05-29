# Cloudflare Pages — static public pages

## Build settings (required)

| Setting | Value |
|---------|--------|
| Build command | `npm run build:web:connected` (Connected web + static pages + attendance Supabase sync) |
| Build output directory | `dist` |
| Root directory | `unified_msedcl_workspace` (if monorepo) |

`npm run build` runs `build:public-static`, Vite, then `verify-dist-public-static.mjs`.  
Deploy **must** upload the full `dist/` folder (including `*.html`, `sitemap.xml`, `robots.txt`, `_redirects`, `_routes.json`).

## After deploy — smoke test

```bash
curl -L https://qt33.in/how-it-works.html | head -80
curl -L https://qt33.in/sitemap.xml | head -10
curl -L https://qt33.in/robots.txt | head -20
```

Expected:

- `.html` responses contain `<article class="card">` and long article text (not `<div id="root">`).
- `sitemap.xml` starts with `<?xml`.
- `robots.txt` is plain text only (no HTML).

## Cloudflare dashboard

1. **Robots.txt**: If “Cloudflare Managed robots” is enabled and overrides your file, disable it for this zone or ensure `dist/robots.txt` is deployed (custom file should take precedence when present).
2. **SPA fallback**: Do not add a second catch-all in the dashboard if `public/_redirects` already ends with `/* /index.html 200`.
3. **Functions**: `public/_routes.json` uses `"include": []` (no Functions). Excludes list documents static paths for future use.
4. **Redirects**: Never add `/* /index.html 200`; Cloudflare ignores it and static files may fall through incorrectly.
5. **Trailing slash**: Canonical URLs and nav links use `/how-it-works/` style paths to match Cloudflare directory redirects (avoids canonical redirect loops).
6. **Robots.txt**: Disable **Cloudflare Managed robots.txt** in the zone dashboard so `dist/robots.txt` is served as plain text only.

## Static marketing pages (extensionless)

Cloudflare Pages redirects `/page.html` → `/page` automatically. Do **not** add `_redirects` rules that rewrite `/page` → `/page.html`.

Marketing content is generated at:

- `public/about/index.html` → `https://qt33.in/about`
- `public/how-it-works/index.html` → `https://qt33.in/how-it-works`
- (same pattern for features, operator-guide, faq, contact, terms, privacy-policy)

## Redirect order

`public/_redirects` contains **SPA routes only** (`/app/*`, `/login`, … → `/index.html`).

Do **not** use `/* /index.html 200` — Cloudflare rejects it as an infinite loop.

Do **not** rewrite extensionless marketing URLs to `.html` files.
