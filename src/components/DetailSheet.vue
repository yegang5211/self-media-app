<script setup lang="ts">
import { computed } from 'vue'
import BottomSheet from './BottomSheet.vue'
import SourcesList from './SourcesList.vue'
import type { KpiDetail, Source } from '../types'
import { isPendingText } from '../api'

const props = defineProps<{
  open: boolean
  title?: string
  subtitle?: string
  hero?: string
  unit?: string
  tone?: string | null
  warn?: string | null
  why?: string
  details?: KpiDetail[]
  sources?: Source[]
}>()
const emit = defineEmits<{ (e: 'close'): void }>()

const heroLong = computed(() => String(props.hero || '').length > 14 || /[｜|]/.test(String(props.hero || '')))
const heroPending = computed(() => isPendingText(props.hero))
</script>

<template>
  <BottomSheet :open="open" :title="title" :subtitle="subtitle" @close="emit('close')">
    <div v-if="hero" class="detail-hero" :class="{ long: heroLong, pending: heroPending, danger: tone === 'danger' }">
      <div class="detail-hero__value">{{ hero }}</div>
      <div v-if="unit" class="detail-hero__unit">{{ unit }}</div>
    </div>

    <div v-if="warn" class="alert-box danger">
      <span class="alert-dot"></span>
      <div>
        <b>需要留意</b>
        <p>{{ warn }}</p>
      </div>
    </div>

    <div v-if="why" class="why-box">
      <span class="why-box__label">凭什么这样判</span>
      <p>{{ why }}</p>
    </div>

    <section v-if="details && details.length" class="sheet-section">
      <h3 class="sheet-section__title">明细</h3>
      <div class="kv-list">
        <div v-for="(d, i) in details" :key="i" class="kv-row">
          <span class="kv-label">{{ d.label }}</span>
          <span class="kv-value">{{ d.value }}</span>
        </div>
      </div>
    </section>

    <section v-if="sources && sources.length" class="sheet-section">
      <h3 class="sheet-section__title">数据来源 <small>文件路径与读取时刻</small></h3>
      <SourcesList :sources="sources" />
    </section>
  </BottomSheet>
</template>
