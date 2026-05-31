import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('Cloudflare redirects include exact and nested app SPA rewrites', async () => {
  const redirects = await readFile(new URL('../public/_redirects', import.meta.url), 'utf8')

  assert.match(redirects, /^\s*\/app\s+\/index\.html\s+200\s*$/m)
  assert.match(redirects, /^\s*\/app\/\*\s+\/index\.html\s+200\s*$/m)
  assert.doesNotMatch(redirects, /^\s*\/\*\s+\/index\.html\s+200\s*$/m)
})
