import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function read(file) {
  return fs.readFileSync(path.resolve(file), 'utf-8')
}

test('sync pull protects records with unsynced outbox rows', () => {
  const indexedDb = read('src/lib/indexedDb.js')
  const syncEngine = read('src/lib/syncEngine.js')

  assert.match(indexedDb, /idbGetOutboxBlockedRecordKeys/)
  for (const status of ['pending', 'syncing', 'failed', 'auth_error', 'conflict']) {
    assert.match(indexedDb, new RegExp(`'${status}'`))
  }

  assert.match(syncEngine, /idbGetOutboxBlockedRecordKeys/)
  assert.match(syncEngine, /blockedRecordKeys\.has\(recordKey\)/)
  assert.doesNotMatch(syncEngine, /idbGetOutboxConflictRecordKeys/)
})
