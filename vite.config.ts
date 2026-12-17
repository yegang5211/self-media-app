import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import process from 'node:process'
import { readFileSync } from 'node:fs'

const API_TARGET = process.env.API_TARGET || 'http://127.0.0.1:3081'
const versionInfo = JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf-8')) as {
  version: string
  versionCode: number
}

export default defineConfig({
  plugins: [vue()],
  base: '/',
  define: {
    __APP_VERSION__: JSON.stringify(versionInfo.version),
    __APP_VERSION_CODE__: JSON.stringify(versionInfo.versionCode),
  },
  server: {
    host: '0.0.0.0',
    port: 5174,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: true },
      '/files': { target: API_TARGET, changeOrigin: true },
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
})
