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
let lastRefreshAt = Date.now()

function goBack() {
  if (!props.back) return
  if (window.history.length > 1) router.back()
  else router.push('/more')
}

function triggerAutoRefresh() {
  if (!props.showRefresh || props.refreshing) return
  lastRefreshAt = Date.now()
  emit('refresh')
}

function manualRefresh() {
  lastRefreshAt = Date.now()
  emit('refresh')
}

function syncAutoTimer() {
  if (autoTimer) {
    window.clearInterval(autoTimer)
    autoTimer = undefined
  }
  if (!props.showRefresh) return
  autoTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') triggerAutoRefresh()
  }, AUTO_REFRESH_MS)
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible' && Date.now() - lastRefreshAt >= AUTO_REFRESH_MS) {
    triggerAutoRefresh()
  }
}

onMounted(() => {
  syncAutoTimer()
  document.addEventListener('visibilitychange', onVisibilityChange)
})
onUnmounted(() => {
  if (autoTimer) window.clearInterval(autoTimer)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
watch(() => props.showRefresh, syncAutoTimer)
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
