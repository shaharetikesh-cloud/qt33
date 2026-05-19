/* global process */
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = `http://localhost:${env.LOCAL_SERVER_PORT || '8787'}`

  const isOfflineBuild = mode === 'offline'
  const isConnectedBuild = mode === 'connected'

  if (isOfflineBuild && env.VITE_RUNTIME_PROFILE !== 'offline-local-single-user') {
    throw new Error(
      'Offline build requires VITE_RUNTIME_PROFILE=offline-local-single-user in .env.offline',
    )
  }

  if (isConnectedBuild && env.VITE_RUNTIME_PROFILE !== 'connected-live-multi-user') {
    throw new Error(
      'Connected build requires VITE_RUNTIME_PROFILE=connected-live-multi-user in .env.connected',
    )
  }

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
