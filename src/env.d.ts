/// <reference types="vite/client" />

declare const __APP_VERSION__: string
declare const __APP_VERSION_CODE__: number

interface SelfMediaAppBridge {
  versionName?: string
  versionCode?: number
  downloadAndInstall?: () => void
}

interface Window {
  SelfMediaApp?: SelfMediaAppBridge
  __smCheckUpdate?: (force?: boolean) => string
}
