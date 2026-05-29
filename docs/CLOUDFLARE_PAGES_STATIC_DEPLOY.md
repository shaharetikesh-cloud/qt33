# Cloudflare Pages — static public pages

## Build settings (required)

| Setting | Value |
|---------|--------|
| Build command | `npm run build` |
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
3. **Functions**: `public/_routes.json` excludes static paths from Pages Functions so they are not intercepted.
4. **Redirects**: Never add `/* /index.html 200`; Cloudflare ignores it and static files may fall through incorrectly.

## Redirect order

`public/_redirects` rewrites extensionless marketing URLs to `.html` files (e.g. `/about` → `/about.html`).

Do **not** use `/* /index.html 200` on Cloudflare Pages — it is rejected as an infinite loop.

`sitemap.xml`, `robots.txt`, and `*.html` files are served directly from `dist/` with no rewrite rules.

SPA routes use targeted rules only: `/app/*`, `/login`, `/delete-account`, `/reports-guide`, `/dlr-guide` → `/index.html`.
