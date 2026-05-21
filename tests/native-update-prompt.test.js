import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function read(file) {
  return fs.readFileSync(path.resolve(file), 'utf-8')
}

test('native update: offline android guard and Marathi prompt exist', () => {
  const lib = read('src/lib/nativeUpdatePrompt.js')
  const component = read('src/components/NativeUpdatePrompt.jsx')
  const app = read('src/App.jsx')
  const plugin = read('android/app/src/main/java/com/unified/msedcl/workspace/PlayInAppUpdatePlugin.java')
  const main = read('android/app/src/main/java/com/unified/msedcl/workspace/MainActivity.java')

  assert.match(lib, /shouldCheckNativeAppUpdate/)
  assert.match(lib, /isOfflineAppProfile/)
  assert.match(lib, /नवीन अपडेट उपलब्ध/)
  assert.match(lib, /registerPlugin\('PlayInAppUpdate'\)/)
  assert.match(component, /NativeUpdatePrompt/)
  assert.match(app, /<NativeUpdatePrompt \/>/)
  assert.match(plugin, /PlayInAppUpdate/)
  assert.match(main, /registerPlugin\(PlayInAppUpdatePlugin\.class\)/)
})

test('offline env: production AdMob IDs configured', () => {
  const env = read('.env.offline')
  assert.match(env, /VITE_ADMOB_ANDROID_APP_ID=ca-app-pub-2550659541295125~4454275589/)
  assert.match(env, /VITE_ADMOB_LAUNCHER_BANNER_ID=ca-app-pub-2550659541295125\/2746442247/)
  assert.match(env, /VITE_ADMOB_USE_TEST_ADS=false/)
})
