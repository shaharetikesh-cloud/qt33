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

test('app update migration: legacy local data is migrated before cache repair', () => {
  const main = read('src/main.jsx')
  const legacyMigrationCall = main.indexOf('await migrateLegacyLocalScopesToIndexedDb()')
  const updateMigrationCall = main.indexOf('await runAppUpdateMigrationGuard()')

  assert.notEqual(legacyMigrationCall, -1, 'legacy migration call missing')
  assert.notEqual(updateMigrationCall, -1, 'app update migration call missing')
  assert.ok(
    legacyMigrationCall < updateMigrationCall,
    'legacy localStorage data must be copied to IndexedDB before update repair refreshes mirrors',
  )
})

test('app update migration: version numbers aligned for release', () => {
  const appVersion = read('src/lib/appVersion.js')
  const packageJson = read('package.json')
  const buildGradle = read('android/app/build.gradle')
  const versionCodeMatch = buildGradle.match(/versionCode\s+(\d+)/)
  const versionNameMatch = buildGradle.match(/versionName\s+"([^"]+)"/)
  const appCodeMatch = appVersion.match(/APP_VERSION_CODE\s*=\s*(\d+)/)
  const appNameMatch = appVersion.match(/APP_VERSION_NAME\s*=\s*'([^']+)'/)

  assert.ok(versionCodeMatch, 'Gradle versionCode missing')
  assert.ok(versionNameMatch, 'Gradle versionName missing')
  assert.equal(appCodeMatch?.[1], versionCodeMatch[1])
  assert.equal(appNameMatch?.[1], versionNameMatch[1])
  assert.match(packageJson, new RegExp(`"version": "${versionNameMatch[1].replaceAll('.', '\\.')}"`))
})

test('app update migration: release scripts include build and cap sync', () => {
  const packageJson = read('package.json')
  const offlineBuild = read('scripts/build-offline-apk.mjs')

  assert.match(packageJson, /"android:aab:release": "npm run build && npm run android:sync/)
  assert.match(offlineBuild, /build:offline/)
  assert.match(offlineBuild, /android:sync/)
})
