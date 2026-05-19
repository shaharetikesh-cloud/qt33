import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const distDir = path.join(rootDir, 'dist')
const assetsDir = path.join(distDir, 'assets')
const expected = String(process.argv[2] || '').trim().toLowerCase()

const PROFILE_RULES = {
  offline: {
    buildMarker: 'offline-no-login-icon-home',
    viteMode: 'offline',
    runtimeProfile: 'offline-local-single-user',
    forbiddenViteMode: 'connected',
  },
  connected: {
    buildMarker: 'connected-profile-lookup-v3',
    viteMode: 'connected',
    runtimeProfile: 'connected-live-multi-user',
    forbiddenViteMode: 'offline',
  },
}

if (!PROFILE_RULES[expected]) {
  console.error('[assert-dist-profile] Usage: node scripts/assert-dist-profile.mjs <offline|connected>')
  process.exit(1)
}

if (!fs.existsSync(assetsDir)) {
  console.error(`[assert-dist-profile] Missing dist/assets: ${assetsDir}`)
  process.exit(1)
}

const assetJsFiles = fs.readdirSync(assetsDir).filter((name) => name.endsWith('.js'))
const bundledText = assetJsFiles
  .map((name) => fs.readFileSync(path.join(assetsDir, name), 'utf8'))
  .join('\n')

const buildInfoFile = assetJsFiles.find((name) => name.startsWith('buildInfo-'))
const runtimeConfigFile = assetJsFiles.find((name) => name.startsWith('runtimeConfig-'))
const runtimeConfigText = runtimeConfigFile
  ? fs.readFileSync(path.join(assetsDir, runtimeConfigFile), 'utf8')
  : ''

const rules = PROFILE_RULES[expected]
if (!bundledText.includes(rules.buildMarker)) {
  console.error(`[assert-dist-profile] Expected build marker "${rules.buildMarker}" in dist/assets`)
  process.exit(1)
}

if (!bundledText.includes(`viteMode:\`${rules.viteMode}\``)) {
  console.error(`[assert-dist-profile] Expected viteMode ${rules.viteMode} in dist/assets`)
  process.exit(1)
}

if (bundledText.includes(`viteMode:\`${rules.forbiddenViteMode}\``)) {
  console.error(
    `[assert-dist-profile] Forbidden viteMode ${rules.forbiddenViteMode} in dist/assets`,
  )
  process.exit(1)
}

if (runtimeConfigText && !runtimeConfigText.includes(rules.runtimeProfile)) {
  console.error(
    `[assert-dist-profile] Expected runtime profile ${rules.runtimeProfile} in ${runtimeConfigFile}`,
  )
  process.exit(1)
}

if (runtimeConfigText && runtimeConfigText.includes(PROFILE_RULES.offline.runtimeProfile) && expected === 'connected') {
  console.error(`[assert-dist-profile] Offline runtime profile found in connected ${runtimeConfigFile}`)
  process.exit(1)
}

if (runtimeConfigText && runtimeConfigText.includes(PROFILE_RULES.connected.runtimeProfile) && expected === 'offline') {
  console.error(`[assert-dist-profile] Connected runtime profile found in offline ${runtimeConfigFile}`)
  process.exit(1)
}

console.log(`[assert-dist-profile] OK: ${expected} profile (${buildInfoFile || 'bundled assets'})`)
