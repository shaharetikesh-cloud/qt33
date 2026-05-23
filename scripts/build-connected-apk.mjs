import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const rootDir = path.resolve(__dirname, '..')
const androidDir = path.join(rootDir, 'android')
const distDir = path.join(rootDir, 'dist')
const releaseDir = path.join(rootDir, 'release-artifacts', 'connected')
const releaseApkPath = path.join(releaseDir, 'unified-msedcl-connected-release.apk')
const releaseAabPath = path.join(releaseDir, 'unified-msedcl-connected-release.aab')
const gradleApkPath = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
const gradleAabPath = path.join(androidDir, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab')

function run(command, args, options = {}) {
  const result =
    process.platform === 'win32'
      ? spawnSync(
          'cmd.exe',
          [
            '/d',
            '/s',
            '/c',
            [command, ...args]
              .map((part) => {
                const value = String(part)
                return /[\s"]/u.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value
              })
              .join(' '),
          ],
          { stdio: 'inherit', shell: false, ...options },
        )
      : spawnSync(command, args, { stdio: 'inherit', shell: false, ...options })

  if (result.error) {
    throw result.error
  }
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}`)
  }
}

function getCommand(base) {
  return process.platform === 'win32' ? `${base}.cmd` : base
}

function cleanDist() {
  if (fs.existsSync(distDir)) {
    fs.rmSync(distDir, { recursive: true, force: true })
  }
}

function copyArtifact(source, target) {
  if (!fs.existsSync(source)) {
    throw new Error(`Build output not found: ${source}`)
  }
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.copyFileSync(source, target)
}

function readConnectedEnvValue(key) {
  const envPath = path.join(rootDir, '.env.connected')
  if (!fs.existsSync(envPath)) {
    return ''
  }
  const content = fs.readFileSync(envPath, 'utf8')
  const match = content.match(new RegExp(`^${key}=(.+)$`, 'm'))
  return match ? String(match[1]).trim() : ''
}

function getConnectedAdmobApplicationId() {
  return (
    readConnectedEnvValue('VITE_ADMOB_APP_ID') ||
    readConnectedEnvValue('VITE_ADMOB_APP_ID_CONNECTED') ||
    'ca-app-pub-2550659541295125~1604750963'
  )
}

console.log('[connected-build] Cleaning dist and building connected web bundle…')
cleanDist()
run(getCommand('npm'), ['run', 'build:connected'], { cwd: rootDir })
run('node', ['scripts/assert-dist-profile.mjs', 'connected'], { cwd: rootDir })
run(getCommand('npm'), ['run', 'android:sync'], { cwd: rootDir })

const admobApplicationId = getConnectedAdmobApplicationId()

const gradleArgs = [
  'clean',
  'assembleRelease',
  'bundleRelease',
  '-PconnectedBuild=true',
  '-PofflineBuild=false',
  '-PappIdOverride=com.qt33.connected',
  `-PadmobApplicationId=${admobApplicationId}`,
]

run(process.platform === 'win32' ? 'gradlew.bat' : './gradlew', gradleArgs, { cwd: androidDir })

copyArtifact(gradleApkPath, releaseApkPath)
copyArtifact(gradleAabPath, releaseAabPath)

console.log(`[connected-build] APK: ${releaseApkPath}`)
console.log(`[connected-build] AAB: ${releaseAabPath}`)
console.log('[connected-build] Package: com.qt33.connected | Profile: connected-live-multi-user')
