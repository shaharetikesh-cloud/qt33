import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function read(file) {
  return fs.readFileSync(path.resolve(file), 'utf-8')
}

test('adMob config: mobile-only helpers and launcher route gate exist', () => {
  const config = read('src/lib/adMobConfig.js')
  const mobileAds = read('src/lib/mobileAds.js')
  const banner = read('src/components/MobileAdBanner.jsx')
  const home = read('src/pages/OfflineHomeMenuPage.jsx')

  assert.match(config, /isNativeMobileRuntime/)
  assert.match(config, /isAdMobProfileAllowed/)
  assert.match(config, /isAdMobRuntimeEnabled/)
  assert.match(config, /canShowMobileBannerOnRoute/)
  assert.match(config, /ADMOB_TEST_BANNER_UNIT_ID/)
  assert.match(config, /VITE_ADMOB_ANDROID_APP_ID/)
  assert.match(config, /VITE_ADMOB_LAUNCHER_BANNER_ID/)
  assert.match(mobileAds, /ensureMobileAdsInitialized/)
  assert.match(mobileAds, /hideMobileLauncherBanner/)
  assert.match(mobileAds, /import\('@capacitor-community\/admob'\)/)
  assert.match(banner, /showMobileLauncherBanner/)
  assert.match(banner, /hideMobileLauncherBanner/)
  assert.match(home, /MobileAdBanner/)
})

test('adMob config: launcher route gate allows only /app', () => {
  const config = read('src/lib/adMobConfig.js')
  assert.match(config, /normalized === '\/app'/)
})

test('adMob policy: AdSense blocked on native platform', () => {
  const policy = read('src/lib/adsensePolicy.js')
  assert.match(policy, /Capacitor\.isNativePlatform\(\)/)
  assert.match(policy, /canLoadAdsense/)
})

test('adMob android: manifest APPLICATION_ID placeholder wired', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml')
  const gradle = read('android/app/build.gradle')
  assert.match(manifest, /com\.google\.android\.gms\.ads\.APPLICATION_ID/)
  assert.match(manifest, /\$\{admobApplicationId\}/)
  assert.match(gradle, /admobApplicationId/)
})
