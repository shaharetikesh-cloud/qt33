import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { shouldPreservePendingLocalRecord } from '../src/lib/pendingRecordMerge.js'

function read(file) {
  return fs.readFileSync(path.resolve(file), 'utf-8')
}

test('server snapshots do not replace newer pending local records', () => {
  assert.equal(
    shouldPreservePendingLocalRecord(
      {
        sync_status: 'pending',
        client_updated_at: '2026-05-22T11:00:00.000Z',
      },
      {
        sync_status: 'synced',
        client_updated_at: '2026-05-22T10:59:00.000Z',
      },
    ),
    true,
  )
  assert.equal(
    shouldPreservePendingLocalRecord(
      {
        sync_status: 'pending',
        client_updated_at: '2026-05-22T11:00:00.000Z',
      },
      {
        sync_status: 'synced',
        client_updated_at: '2026-05-22T11:00:00.000Z',
      },
    ),
    false,
  )
})

test('indexedDb applies pending-local preservation before synced writes', () => {
  const indexedDb = read('src/lib/indexedDb.js')
  assert.match(indexedDb, /shouldPreservePendingLocalRecord/)
  assert.match(indexedDb, /const existing = await idbGetRecord\(scope, record\.id\)/)
  assert.match(indexedDb, /return false/)
})

test('local-sql token refresh revalidates live profile access', () => {
  const authContext = read('src/context/AuthContext.jsx')
  assert.match(authContext, /revalidateLocalSessionForTokenRefresh/)
  assert.match(authContext, /validateProfileWithWorkspaceReferences\(payload\.profile,\s*\{\s*runBootstrap: false,/s)
  assert.match(authContext, /onIdTokenChanged\(firebaseAuth/)
  assert.match(authContext, /handleSyncAuthEvent\('SIGNED_OUT'\)/)
})
