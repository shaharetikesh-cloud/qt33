import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function read(file) {
  return fs.readFileSync(path.resolve(file), 'utf-8')
}

test('auth bootstrap timeout is handled by protected route, not by mutating auth readiness', () => {
  const authContext = read('src/context/AuthContext.jsx')
  const protectedRoute = read('src/App.jsx')

  assert.match(
    protectedRoute,
    /setBootstrapTimedOut\(true\)/,
    'ProtectedRoute should own the visible bootstrap timeout and recovery panel.',
  )
  assert.doesNotMatch(
    authContext,
    /setTimeout\(\(\)\s*=>\s*\{[\s\S]*setProfileLoading\(false\)[\s\S]*setWorkspaceBootstrapLoading\(false\)[\s\S]*setProfileValidationReady\(true\)[\s\S]*\},\s*9000\)/,
    'AuthContext must not mark profile validation ready while bootstrap is still in flight.',
  )
})
