import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    strictPort: true,
    proxy: { '/api': loadEnv(mode, '.', 'RIPPLEOPS_').RIPPLEOPS_API_PROXY_TARGET || 'http://127.0.0.1:8000' },
  },
}))
