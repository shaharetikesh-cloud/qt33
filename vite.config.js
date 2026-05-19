/* global process */
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = `http://localhost:${env.LOCAL_SERVER_PORT || '8787'}`

  const isOfflineBuild =
    mode === 'offline' ||
    String(env.VITE_RUNTIME_PROFILE || '').trim().toLowerCase() ===
      'offline-local-single-user'

  return {
    plugins: [react()],
    base: isOfflineBuild ? './' : '/',
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
  }
})
