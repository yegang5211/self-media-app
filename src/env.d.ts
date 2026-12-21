/// <reference types="vite/client" />

declare const __APP_VERSION__: string
declare const __APP_VERSION_CODE__: number

interface Window {
  __smCheckUpdate?: (force?: boolean) => string
  __smRefreshIfDue?: () => void
}
