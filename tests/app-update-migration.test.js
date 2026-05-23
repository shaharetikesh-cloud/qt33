import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function read(file) {
  return fs.readFileSync(path.resolve(file), 'utf-8')
}

test('app update migration: guard module and startup hook exist', () => {
  const migration = read('src/lib/appUpdateMigration.js')
  const main = read('src/main.jsx')
  const bootstrapFailure = read('src/components/BootstrapFailureScreen.jsx')

  assert.match(migration, /\[app:update-detected\]/)
  assert.match(migration, /\[app:migration:start\]/)
  assert.match(migration, /\[app:migration:cache-clear\]/)
  assert.match(migration, /\[app:migration:schema-repair\]/)
  assert.match(migration, /\[app:migration:complete\]/)
  assert.match(migration, /\[app:migration:error\]/)
  assert.match(migration, /runAppUpdateMigrationGuard/)
  assert.match(migration, /repairAppAfterUpdate/)
  assert.match(migration, /dlr-records/)
  assert.match(main, /runAppUpdateMigrationGuard\(\)/)
  assert.match(bootstrapFailure, /Repair app after update/)
})

test('app update migration: version numbers aligned for release', () => {
  const appVersion = read('src/lib/appVersion.js')
  const packageJson = read('package.json')
  const buildGradle = read('android/app/build.gradle')

  assert.match(appVersion, /APP_VERSION_NAME = '1\.0\.11'/)
  assert.match(appVersion, /APP_VERSION_CODE = 12/)
  assert.match(packageJson, /"version": "1\.0\.11"/)
  assert.match(buildGradle, /versionCode 12/)
  assert.match(buildGradle, /versionName "1\.0\.11"/)
})

test('app update migration: release scripts include build and cap sync', () => {
  const packageJson = read('package.json')
  const offlineBuild = read('scripts/build-offline-apk.mjs')

  assert.match(packageJson, /"android:aab:release": "npm run build && npm run android:sync/)
  assert.match(offlineBuild, /build:offline/)
  assert.match(offlineBuild, /android:sync/)
})
