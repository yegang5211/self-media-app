import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { existsSync, readFileSync } from 'node:fs'

function readAppVersion() {
  const candidates = [
    new URL('./version.json', import.meta.url),
    new URL('../version.json', import.meta.url),
  ]
  for (const url of candidates) {
    if (!existsSync(url)) continue
    try {
      const parsed = JSON.parse(readFileSync(url, 'utf-8')) as { version?: string }
      if (parsed.version) return parsed.version
    } catch {
      // try next candidate
    }
  }
  return '0.0.0'
}

export default defineConfig({
  plugins: [vue()],
  base: '/',
  define: {
    __APP_VERSION__: JSON.stringify(readAppVersion()),
  },
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:3101' },
  },
  build: { outDir: 'dist', emptyOutDir: true },
})
