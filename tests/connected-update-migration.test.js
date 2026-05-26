import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function read(file) {
  return fs.readFileSync(path.resolve(file), 'utf-8')
}

test('connected update migration module exports startup repair hooks', () => {
  const source = read('src/lib/connectedUpdateMigration.js')
  assert.match(source, /runConnectedUpdateMigrationIfNeeded/)
  assert.match(source, /repairAppAfterUpdate/)
  assert.match(source, /consumePendingCloudBootstrap/)
  assert.match(source, /\[connected:update-detected\]/)
  assert.match(source, /\[connected:migration:start\]/)
  assert.match(source, /\[connected:auth-cache-check\]/)
  assert.match(source, /\[connected:workspace-refresh\]/)
  assert.match(source, /\[connected:migration:complete\]/)
  assert.match(source, /\[connected:migration:error\]/)
})

test('connected update migration is gated to connected app profile only', () => {
  const source = read('src/lib/connectedUpdateMigration.js')

  assert.doesNotMatch(source, /isLocalSqlMode/)
  assert.match(source, /if \(!isConnectedAppProfile\) \{/)
})

test('connected update migration retries failed automatic repairs', () => {
  const source = read('src/lib/connectedUpdateMigration.js')
  const versionWrites = source.match(/writeStoredVersionInfo\(current\)/g) || []
  const automaticMigration = source.slice(source.indexOf('export async function runConnectedUpdateMigrationIfNeeded'))
  const catchBlock = automaticMigration.match(/catch \(error\) \{[\s\S]*?\n  \}/)?.[0] || ''

  assert.equal(versionWrites.length, 2)
  assert.doesNotMatch(catchBlock, /writeStoredVersionInfo\(current\)/)
  assert.match(catchBlock, /throw error/)
})

test('main bootstrap invokes connected update migration', () => {
  const source = read('src/main.jsx')
  assert.match(source, /runConnectedUpdateMigrationIfNeeded/)
})

test('AuthContext consumes pending cloud bootstrap after update', () => {
  const source = read('src/context/AuthContext.jsx')
  assert.match(source, /consumePendingCloudBootstrap/)
  assert.match(source, /forceBootstrap/)
})

test('Session page exposes repair app after update action', () => {
  const source = read('src/pages/SessionPage.jsx')
  assert.match(source, /Repair app after update/)
  assert.match(source, /repairAppAfterUpdate/)
})

test('android and web versions are aligned for connected release', () => {
  const gradle = read('android/app/build.gradle')
  const appVersion = read('src/lib/appVersion.js')
  const versionCodeMatch = gradle.match(/versionCode\s+(\d+)/)
  const versionNameMatch = gradle.match(/versionName\s+"([^"]+)"/)
  const appCodeMatch = appVersion.match(/APP_VERSION_CODE\s*=\s*(\d+)/)
  const appNameMatch = appVersion.match(/APP_VERSION_NAME\s*=\s*'([^']+)'/)

  assert.ok(versionCodeMatch, 'Gradle versionCode missing')
  assert.ok(versionNameMatch, 'Gradle versionName missing')
  assert.equal(appCodeMatch?.[1], versionCodeMatch[1])
  assert.equal(appNameMatch?.[1], versionNameMatch[1])
})

test('connected build script runs gradle clean before bundleRelease', () => {
  const source = read('scripts/build-connected-apk.mjs')
  assert.match(source, /'clean'/)
  assert.match(source, /bundleRelease/)
})
