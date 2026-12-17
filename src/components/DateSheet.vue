<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { api, errText, weekdayCN } from '../api'
import { activeDate, dateSheetOpen, closeDateSheet, setActiveDate, todayBJ, shiftDate } from '../composables/useApp'
import type { DatesPayload } from '../types'
import BottomSheet from './BottomSheet.vue'
import Icon from './Icon.vue'

const apiDates = ref<string[]>([])
const loadError = ref('')
const customDate = ref(activeDate.value)

const today = computed(() => todayBJ())
const yesterday = computed(() => shiftDate(todayBJ(), -1))

const dateList = computed(() => {
  const set = new Set<string>([today.value, activeDate.value, ...apiDates.value])
  return [...set].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse().slice(0, 18)
})

async function loadDates() {
  loadError.value = ''
  try {
    const d = await api<DatesPayload>('/api/dates')
    apiDates.value = Array.isArray(d.dates) ? d.dates : []
  } catch (e: unknown) {
    loadError.value = errText(e)
  }
}

watch(dateSheetOpen, (v) => {
  if (v) {
    customDate.value = activeDate.value
    void loadDates()
  }
})

function pick(d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return
  setActiveDate(d)
}

function onNative(e: Event) {
  const v = (e.target as HTMLInputElement).value
  if (v) pick(v)
}
</script>

<template>
  <BottomSheet :open="dateSheetOpen" title="选择日期" subtitle="切换后各页面同步刷新" @close="closeDateSheet">
    <div class="date-quick">
      <button type="button" class="date-quick__btn" :class="{ on: activeDate === today }" @click="pick(today)">
        <span class="dq-label">今天</span>
        <span class="dq-date">{{ today.slice(5) }} · {{ weekdayCN(today) }}</span>
      </button>
      <button type="button" class="date-quick__btn" :class="{ on: activeDate === yesterday }" @click="pick(yesterday)">
        <span class="dq-label">昨天</span>
        <span class="dq-date">{{ yesterday.slice(5) }} · {{ weekdayCN(yesterday) }}</span>
      </button>
    </div>

    <label class="date-native">
      <span>选择其他日期</span>
      <span class="date-native__control">
        <Icon name="calendar" :size="16" />
        <input type="date" :value="customDate" @change="onNative" />
      </span>
    </label>

    <div class="date-list-head">
      <span>有记录的日期</span>
      <span v-if="loadError" class="muted">{{ loadError }}</span>
    </div>
    <div class="date-grid">
      <button
        v-for="d in dateList"
        :key="d"
        type="button"
        class="date-cell"
        :class="{ on: d === activeDate }"
        @click="pick(d)"
      >
        <b>{{ d.slice(5) }}</b>
        <small>{{ weekdayCN(d) }}</small>
      </button>
    </div>
  </BottomSheet>
</template>
