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

## Redirect order

`public/_redirects` lists `sitemap.xml`, `robots.txt`, and all marketing `.html` paths **before** `/* /index.html 200`.

Extensionless URLs (`/about`, `/faq`, …) rewrite to the matching `.html` file for crawlers and no-JS clients.
