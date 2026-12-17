import { onMounted, onUnmounted, ref } from 'vue'
import { api } from '../api'
import { APP_VERSION } from '../version'

export interface UpdateAsset {
  name: string
  size: number
  url: string
  download_url?: string
}

export interface UpdateLatest {
  version: string
  tag?: string
  name?: string
  notes?: string
  published_at?: string
  html_url?: string
  apk?: UpdateAsset | null
}

interface UpdatePayload {
  ok: boolean
  repo?: string
  latest: UpdateLatest | null
  error?: string
}

const DISMISS_KEY = 'sm_dismissed_update'
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
const CHECK_ON_FOCUS_MS = 60 * 60 * 1000

export function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    String(v || '')
      .replace(/^v/i, '')
      .split('.')
      .map((part) => {
        const n = parseInt(part, 10)
        return Number.isFinite(n) ? n : 0
      })
  const x = parse(a)
  const y = parse(b)
  const len = Math.max(x.length, y.length)
  for (let i = 0; i < len; i++) {
    const diff = (x[i] || 0) - (y[i] || 0)
    if (diff !== 0) return diff
  }
  return 0
}

export function useUpdate() {
  const latest = ref<UpdateLatest | null>(null)
  const open = ref(false)
  const checking = ref(false)
  let timer: number | undefined
  let focusTimer: number | undefined
  let lastCheck = 0

  async function check(force = false) {
    if (checking.value) return
    checking.value = true
    try {
      const data = await api<UpdatePayload>(`/api/update${force ? '?refresh=1' : ''}`)
      lastCheck = Date.now()
      if (!data.ok || !data.latest) return
      latest.value = data.latest
      if (compareVersions(data.latest.version, APP_VERSION) <= 0) return
      let dismissed = ''
      try {
        dismissed = localStorage.getItem(DISMISS_KEY) || ''
      } catch {
        dismissed = ''
      }
      if (!force && dismissed === data.latest.version) return
      open.value = true
    } catch {
      // 更新检查是增强功能，离线或 GitHub 暂时不可达时静默忽略
    } finally {
      checking.value = false
    }
  }

  function dismiss() {
    if (latest.value) {
      try {
        localStorage.setItem(DISMISS_KEY, latest.value.version)
      } catch {
        // ignore storage errors
      }
    }
    open.value = false
  }

  function onVisibility() {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > CHECK_ON_FOCUS_MS) {
      void check()
    }
  }

  onMounted(() => {
    // 供 Android 外壳在 App 回到前台 / 手动「检查更新」时调用
    window.__smCheckUpdate = (force = false) => {
      void check(force)
      return 'ok'
    }
    timer = window.setTimeout(() => void check(), 2500)
    focusTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void check()
    }, CHECK_INTERVAL_MS)
    document.addEventListener('visibilitychange', onVisibility)
  })

  onUnmounted(() => {
    if (timer) window.clearTimeout(timer)
    if (focusTimer) window.clearInterval(focusTimer)
    document.removeEventListener('visibilitychange', onVisibility)
    if (window.__smCheckUpdate) delete window.__smCheckUpdate
  })

  return { latest, open, checking, check, dismiss }
}
