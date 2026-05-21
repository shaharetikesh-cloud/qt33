# Unified MSEDCL Workspace - Folder/Project Mapping

This reference explains which folder belongs to which project and where future work should happen.

## Canonical working project (web + connected + offline Capacitor)

**Workspace root** — `unified_msedcl_workspace/` (not `projects/web-connected/`)

- Project: QT33.in web release, Connected AAB (`com.qt33.connected`), Offline AAB (`in.qt33.dlr`)
- Use for: all React app changes, sync, reports, Android Capacitor builds
- Key folders/files:
  - `src/`, `public/`, `android/`, `scripts/`, `server/`, `supabase/`
  - `package.json`, `capacitor.config.json`, `vite.config.js`
  - `.project-root.json` (`projectId: web-connected-canonical`)
- Commands (from workspace root):
  - `npm run dev`
  - `npm run build` / `npm run build:connected` / `npm run build:offline`
  - `npm run android:sync`, `npm run android:aab:connected`, `npm run android:apk:offline`

Legacy duplicate `projects/web-connected/` was moved outside the repo to:

`f:\qt33.in\legacy-backup-2026-05-21\projects-web-connected\`

## Other canonical projects under `projects/`

1. `projects/mobile-offline-flutter`
   - Project: Offline Flutter mobile app
   - Commands: `flutter pub get`, `flutter run`, `flutter build apk`

2. `projects/excel-vba-offline`
   - Project: Excel/VBA offline system
   - VBA/forms/docs under that tree only

## Legacy backup (outside repo — read-only)

Moved 2026-05-21 to `f:\qt33.in\legacy-backup-2026-05-21\`:

- `projects-web-connected/` — former `projects/web-connected/`
- `qt33/` — former root `qt33/`
- `archive/` — former `archive/` (includes `legacy-duplicates/qt33-mirror`)

Do not use for active dev, build, or deploy.

## Workspace root support folders

- `docs/` — workspace documentation
- `projects/` — Flutter + Excel/VBA only (web app is at root)
- `local-data/` — SQLite seed for offline APK build (dev)

## Future quick guide

- Web / connected APK / offline APK changes → **workspace root** `src/`
- Flutter offline → `projects/mobile-offline-flutter`
- Excel/VBA → `projects/excel-vba-offline`
- Avoid → legacy backup paths under `f:\qt33.in\legacy-backup-2026-05-21\`
