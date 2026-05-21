# Migration Notice (Project-Wise Working Roots)

## Canonical web + connected + offline React/Capacitor app

**Work only from the workspace root** (marker: `.project-root.json` → `web-connected-canonical`):

- `f:\qt33.in\unified_msedcl_workspace\unified_msedcl_workspace`
- Source: `src/`, `public/`, `android/`, `scripts/`, `server/`, `supabase/`
- Commands: `npm run dev`, `npm run build`, `npm run build:connected`, `npm run build:offline`, `npm run android:*`

## Legacy duplicate trees (moved outside repo — do not edit)

These were removed from the repo on 2026-05-21 and backed up here:

- `f:\qt33.in\legacy-backup-2026-05-21\projects-web-connected\` (was `projects/web-connected/`)
- `f:\qt33.in\legacy-backup-2026-05-21\qt33\`
- `f:\qt33.in\legacy-backup-2026-05-21\archive\`

Reference only. Never run build/deploy from backup paths.

## Other segregated projects (still under `projects/`)

- `projects/mobile-offline-flutter` → offline Flutter mobile app
- `projects/excel-vba-offline` → offline Excel/VBA system

Rules:

- Run web dev/build/android commands from the **workspace root** above.
- Run Flutter commands only from `projects/mobile-offline-flutter`.
- Keep Excel/VBA updates only in `projects/excel-vba-offline`.
