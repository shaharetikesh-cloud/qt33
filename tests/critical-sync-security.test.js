import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function read(file) {
  return fs.readFileSync(path.resolve(file), 'utf-8')
}

test('delete sync uses the ownership-aware ERP row builder', () => {
  const syncEngine = read('src/lib/syncEngine.js')
  const applyDeleteBlock = syncEngine.slice(
    syncEngine.indexOf('async function applyDelete'),
    syncEngine.indexOf('function nextBackoffDelayMs'),
  )

  assert.match(applyDeleteBlock, /buildErpRecordRow\(operation,\s*authReady,\s*operation\.payload \|\| \{\}\)/)
  assert.match(applyDeleteBlock, /row\.deleted = true/)
  assert.doesNotMatch(applyDeleteBlock, /payload:\s*\{\}/)
})

test('cloud pulls do not overwrite pending local records', () => {
  const syncEngine = read('src/lib/syncEngine.js')
  const indexedDb = read('src/lib/indexedDb.js')
  const cloudBootstrap = read('src/lib/cloudBootstrap.js')

  assert.match(indexedDb, /export async function idbPutSyncedRecordUnlessPending/)
  assert.match(indexedDb, /existing\?\.sync_status && existing\.sync_status !== 'synced'/)
  assert.equal((syncEngine.match(/idbPutSyncedRecordUnlessPending/g) || []).length, 3)
  assert.match(cloudBootstrap, /idbPutSyncedRecordUnlessPending/)
})

test('resolve-login-profile does not expose username-to-email lookup without auth', () => {
  const edgeFunction = read('supabase/functions/resolve-login-profile/index.ts')
  const intentBlock = edgeFunction.slice(
    edgeFunction.indexOf("if (intent === 'email_for_username')"),
    edgeFunction.indexOf('const actor = await verifyFirebaseTokenFromRequest'),
  )

  assert.match(intentBlock, /jsonResponse\(401/)
  assert.doesNotMatch(intentBlock, /\.select\('email'\)/)
})
