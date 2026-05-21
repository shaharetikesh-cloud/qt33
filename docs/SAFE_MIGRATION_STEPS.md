# Safe Migration Steps

## Objective

Prevent wrong deploy/build and keep all three projects independently stable.

## Phase 1 (completed in this change set)

- Canonical root markers added (`.project-root.json`)
- Legacy duplicate root marker added with deploy block
- Guarded scripts added in both web roots
- Mapping docs and checklists added
- History Register cloud-snapshot sync bridge added

## Phase 2 (manual validation gate)

Run from canonical root only:

1. `npm run guard:web`
2. `npm run build`
3. `npm run android:sync`
4. Open app and verify:
   - Daily Log sync across two devices
   - Battery/Fault/Maintenance/Charge Handover sync
   - History Register asset/event visibility across two devices

## Phase 3 (completed 2026-05-21)

- Legacy duplicate trees moved outside repo to `f:\qt33.in\legacy-backup-2026-05-21\` (`projects-web-connected`, `qt33`, `archive`)
- Single active deployment pipeline: workspace root (`src/`, `npm run build`, etc.)
- See `MIGRATION_NOTICE.md` for canonical vs backup paths

## Rollback

- Restore trees from `f:\qt33.in\legacy-backup-2026-05-21\` into the workspace if needed
- Revert git commit that removed legacy paths from the repo
