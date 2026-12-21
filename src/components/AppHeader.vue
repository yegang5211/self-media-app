<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import Icon from './Icon.vue'
import { activeDate, openDateSheet, todayBJ } from '../composables/useApp'
import { prettyDate } from '../api'

const AUTO_REFRESH_MS = 10 * 60 * 1000

const props = defineProps<{
  title: string
  subtitle?: string
  back?: boolean
  showDate?: boolean
  showRefresh?: boolean
  refreshing?: boolean
  brand?: boolean
  version?: string
}>()
const emit = defineEmits<{ (e: 'refresh'): void }>()
const router = useRouter()

let autoTimer: number | undefined
let heartbeat: number | undefined
let lastRefreshAt = Date.now()

function goBack() {
  if (!props.back) return
  if (window.history.length > 1) router.back()
  else router.push('/more')
}

function clearAutoTimer() {
  if (autoTimer) {
    window.clearTimeout(autoTimer)
    autoTimer = undefined
  }
}

function scheduleAutoRefresh() {
  clearAutoTimer()
  if (!props.showRefresh) return
  const remaining = Math.max(1000, AUTO_REFRESH_MS - (Date.now() - lastRefreshAt))
  autoTimer = window.setTimeout(() => {
    autoTimer = undefined
    checkRefreshIfDue()
  }, remaining)
}

function triggerAutoRefresh() {
  if (!props.showRefresh) return
  if (props.refreshing) return
  lastRefreshAt = Date.now()
  emit('refresh')
  scheduleAutoRefresh()
}

function checkRefreshIfDue() {
  if (!props.showRefresh) return
  if (Date.now() - lastRefreshAt >= AUTO_REFRESH_MS) {
    if (props.refreshing) {
      // 上一次刷新还没结束：稍后再检查，不要丢掉这次到期
      clearAutoTimer()
      autoTimer = window.setTimeout(checkRefreshIfDue, 5000)
      return
    }
    triggerAutoRefresh()
    return
  }
  scheduleAutoRefresh()
}

function manualRefresh() {
  lastRefreshAt = Date.now()
  emit('refresh')
  scheduleAutoRefresh()
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') {
    checkRefreshIfDue()
  }
}

function onUserInteraction() {
  if (Date.now() - lastRefreshAt >= AUTO_REFRESH_MS) {
    checkRefreshIfDue()
  }
}

onMounted(() => {
  // 供 Android 外壳回到前台时调用
  window.__smRefreshIfDue = checkRefreshIfDue
  scheduleAutoRefresh()
  // 兜底：手机 WebView 后台可能冻结定时器，恢复后最多 60 秒内补刷新
  heartbeat = window.setInterval(() => {
    if (document.visibilityState === 'visible') checkRefreshIfDue()
  }, 60_000)
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('focus', onVisibilityChange)
  window.addEventListener('pageshow', onVisibilityChange)
  document.addEventListener('pointerdown', onUserInteraction, true)
})
onUnmounted(() => {
  clearAutoTimer()
  if (heartbeat) window.clearInterval(heartbeat)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  window.removeEventListener('focus', onVisibilityChange)
  window.removeEventListener('pageshow', onVisibilityChange)
  document.removeEventListener('pointerdown', onUserInteraction, true)
  if (window.__smRefreshIfDue === checkRefreshIfDue) delete window.__smRefreshIfDue
})
watch(() => props.showRefresh, () => {
  lastRefreshAt = Date.now()
  scheduleAutoRefresh()
})
</script>

<template>
  <header class="app-header">
    <div class="app-header__bar">
      <button v-if="back" type="button" class="icon-btn app-header__back" aria-label="返回" @click="goBack">
        <Icon name="arrow-left" :size="21" />
      </button>
      <div v-else-if="brand" class="brand-tile" aria-hidden="true">
        <span class="brand-bar b1"></span>
        <span class="brand-bar b2"></span>
        <span class="brand-bar b3"></span>
      </div>
      <div class="app-header__titles">
        <div class="app-header__title-row">
          <h1>{{ title }}</h1>
          <span v-if="version" class="app-version">v{{ version }}</span>
        </div>
        <p v-if="subtitle">{{ subtitle }}</p>
      </div>
      <div class="app-header__actions">
        <slot name="actions" />
        <button
          v-if="showRefresh"
          type="button"
          class="icon-btn"
          :class="{ spinning: refreshing }"
          aria-label="刷新数据"
          @click="manualRefresh"
        >
          <Icon name="refresh" :size="19" />
        </button>
      </div>
    </div>
    <div v-if="showDate" class="app-header__date">
      <button type="button" class="date-pill" aria-label="切换日期" @click="openDateSheet">
        <Icon name="calendar" :size="15" />
        <span>{{ prettyDate(activeDate, activeDate.slice(0, 4) !== todayBJ().slice(0, 4)) }}</span>
        <span v-if="activeDate === todayBJ()" class="date-flag today">今天</span>
        <span v-else class="date-flag history">历史</span>
        <Icon name="chevron-down" :size="14" />
      </button>
      <span class="app-header__meta"><slot name="meta" /></span>
    </div>
  </header>
</template>
