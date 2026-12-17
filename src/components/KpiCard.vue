<script setup lang="ts">
import { computed } from 'vue'
import type { DashboardCard } from '../types'
import Icon from './Icon.vue'
import { fmtAgeMinutes, isPendingText, parseTokens } from '../api'

const props = defineProps<{ card: DashboardCard }>()
const emit = defineEmits<{ (e: 'select', card: DashboardCard): void }>()

const ICON_BY_ID: Record<string, string> = {
  publish: 'send',
  prepared_unpublished: 'alert-triangle',
  platform: 'bar-chart',
  impressions: 'eye',
  reads: 'trending-up',
  interact: 'heart',
  fans: 'users',
  money: 'wallet',
  violations: 'shield-alert',
  resources: 'cpu',
}

const iconName = computed(() => ICON_BY_ID[props.card.id] || 'bar-chart')
const tokens = computed(() => parseTokens(props.card.value))
const multi = computed(() => tokens.value.length > 1)
const wide = computed(() => props.card.id === 'platform' || props.card.id === 'interact' || (multi.value && String(props.card.value || '').length > 16))
const pending = computed(() => Boolean(props.card.pending) || isPendingText(props.card.value))
const danger = computed(() => props.card.tone === 'danger')

interface TokenView {
  label: string
  value: string
  suffix: string
}
const tokenViews = computed<TokenView[]>(() =>
  tokens.value.map((t) => {
    const m = /^(.+?)\s+([\d,.\-+]+)\s*(.*)$/.exec(t)
    if (m) return { label: m[1], value: m[2], suffix: m[3] || '' }
    return { label: t, value: '', suffix: '' }
  }),
)

const staleClass = computed(() => {
  const s = props.card.stale
  if (s === 'bad' || s === 'danger') return 'bad'
  if (s === 'warn' || s === 'warning') return 'warn'
  if (s === 'unknown') return 'unknown'
  return ''
})

const footLeft = computed(() => {
  const c = props.card
  if (c.stale && c.stale !== 'ok' && c.stale_min !== null && c.stale_min !== undefined) {
    return `读数偏旧 · ${fmtAgeMinutes(c.stale_min)}前`
  }
  if (c.stale === 'unknown') return '读数待接'
  const at = c.reading_at ? String(c.reading_at) : ''
  const m = /(\d{2}:\d{2})/.exec(at.slice(10))
  if (m) return `读于 ${m[1]}`
  return '口径与来源'
})
</script>

<template>
  <button
    type="button"
    class="kpi-card"
    :class="[{ wide, pending, danger }]"
    :aria-label="`${card.label}：${card.value}，查看明细与来源`"
    @click="emit('select', card)"
  >
    <div class="kpi-top">
      <span class="kpi-ic"><Icon :name="iconName" :size="17" /></span>
      <span class="kpi-label">{{ card.label }}</span>
    </div>

    <template v-if="multi">
      <div class="kpi-tokens" :class="{ four: tokenViews.length >= 4 }">
        <div v-for="(t, i) in tokenViews" :key="i" class="tk">
          <span class="tk-label">{{ t.label }}</span>
          <b v-if="t.value" class="tk-value">{{ t.value }}<small>{{ t.suffix }}</small></b>
        </div>
      </div>
    </template>
    <template v-else>
      <div class="kpi-value" :class="{ pending: pending }">
        {{ card.value || '待接' }}
        <small v-if="card.unit">{{ card.unit }}</small>
      </div>
    </template>

    <p v-if="card.warn" class="kpi-warn">{{ card.warn }}</p>
    <p v-if="card.sub" class="kpi-sub">{{ card.sub }}</p>

    <div class="kpi-foot">
      <span class="kpi-fresh" :class="staleClass">{{ footLeft }}</span>
      <span class="kpi-more">明细 <Icon name="chevron-right" :size="13" /></span>
    </div>
  </button>
</template>
