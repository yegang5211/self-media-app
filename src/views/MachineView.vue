<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import AppHeader from '../components/AppHeader.vue'
import BottomSheet from '../components/BottomSheet.vue'
import LoadingBlock from '../components/LoadingBlock.vue'
import StatusPill from '../components/StatusPill.vue'
import Icon from '../components/Icon.vue'
import { activeDate } from '../composables/useApp'
import { api, errText, shortAcct } from '../api'
import type { MachinePayload, MachineRow, MachineState } from '../types'

const loading = ref(true)
const refreshing = ref(false)
const err = ref('')
const data = ref<MachinePayload | null>(null)
const stateOpen = ref(false)
const current = ref<MachineState | null>(null)

const states = computed<MachineState[]>(() => data.value?.states || [])
const instances = computed<MachineRow[]>(() => {
  const id = current.value?.id
  if (!id) return []
  return (data.value?.rows || []).filter((r) => r.state === id)
})
const counts = computed(() => data.value?.counts || {})

function countOf(id: string): number {
  return Number(counts.value[id]) || 0
}

function openState(s: MachineState) {
  current.value = s
  stateOpen.value = true
}

async function load(silent = false) {
  if (!silent) loading.value = true
  err.value = ''
  try {
    data.value = await api<MachinePayload>(`/api/machine?date=${activeDate.value}`)
  } catch (e: unknown) {
    err.value = errText(e)
  } finally {
    loading.value = false
  }
}

async function refresh() {
  refreshing.value = true
  try {
    await load(true)
  } finally {
    refreshing.value = false
  }
}

onMounted(() => void load())
watch(activeDate, () => {
  data.value = null
  void load()
})
</script>

<template>
  <main class="page">
    <AppHeader title="稿件状态机" :subtitle="`${activeDate} · 唯一状态引擎`" back show-date show-refresh :refreshing="refreshing" @refresh="refresh">
      <template #meta>
        <template v-if="data">今日实例 {{ data.rows.length }} 档</template>
      </template>
    </AppHeader>

    <div v-if="loading && !data" class="page-body page-body--tight">
      <LoadingBlock :rows="4" />
    </div>

    <div v-else-if="err && !data" class="page-body page-body--tight">
      <div class="error-state card">
        <span class="error-ic"><Icon name="alert-triangle" :size="24" /></span>
        <h2>状态机加载失败</h2>
        <p>{{ err }}</p>
        <button type="button" class="btn btn--primary" @click="load()">重新加载</button>
      </div>
    </div>

    <div v-else-if="data" class="page-body page-body--tight">
      <div v-if="err" class="alert-box danger slim">
        <span class="alert-dot"></span>
        <div><b>刷新失败</b><p>{{ err }}</p></div>
      </div>

      <div class="card rule-card">
        <span class="rule-ic"><Icon name="workflow" :size="16" /></span>
        <p>状态只从事实推导，没有手工改状态的入口。点任一状态看「进入条件 / 事实字段 / 退出条件 / 谁推进」和当日实例。</p>
      </div>

      <div class="machine-list">
        <article
          v-for="s in states"
          :key="s.id"
          class="card machine-card"
          role="button"
          tabindex="0"
          @click="openState(s)"
          @keydown.enter="openState(s)"
        >
          <div class="machine-top">
            <StatusPill :label="s.label" :tone="s.tone" :tier="s.tier" />
            <span class="machine-count" :class="{ zero: countOf(s.id) === 0 }">当日 {{ countOf(s.id) }} 档</span>
            <Icon name="chevron-right" :size="16" class="machine-chev" />
          </div>
          <p class="machine-enter">{{ s.enter || '未写进入条件' }}</p>
          <div class="machine-owner"><span>谁推进</span><b>{{ s.owner || '未写' }}</b></div>
        </article>
      </div>

      <p class="page-note">
        唯一引擎在服务端 machine.mjs；状态来自放行单事件、done-watch、G29 与平台真值，页面不另写一套推导。
      </p>
    </div>

    <BottomSheet
      :open="stateOpen"
      :title="current?.label"
      subtitle="进入条件 · 事实字段 · 谁推进 · 退出条件"
      @close="stateOpen = false"
    >
      <template v-if="current">
        <div class="row-detail__pills">
          <StatusPill :label="current.label" :tone="current.tone" :tier="current.tier" />
          <span class="pill neutral subtle">当日实例 {{ instances.length }} 档</span>
        </div>

        <section class="sheet-section">
          <div class="kv-list">
            <div class="kv-row">
              <span class="kv-label">进入条件</span>
              <span class="kv-value">{{ current.enter || '（未写）' }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-label">事实字段</span>
              <span class="kv-value">{{ current.facts || '（未写）' }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-label">谁推进</span>
              <span class="kv-value">{{ current.owner || '（未写）' }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-label">退出条件</span>
              <span class="kv-value">{{ current.exit || '（未写）' }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-label">证据文件</span>
              <span class="kv-value mono">{{ current.evidence || '（未写）' }}</span>
            </div>
          </div>
        </section>

        <section class="sheet-section">
          <h3 class="sheet-section__title">当日实例 <small>{{ activeDate }}</small></h3>
          <div v-if="instances.length" class="machine-instances">
            <div v-for="(r, i) in instances" :key="i" class="machine-instance">
              <div class="machine-instance__top">
                <b>{{ r.slot }}</b>
                <span class="plat-badge" :class="r.platform === '快手' ? 'ks' : r.platform === '公众号' ? 'gzh' : 'tt'">{{ r.platform }}</span>
                <span class="machine-instance__acct">{{ shortAcct(r.account) }}</span>
                <StatusPill :label="r.state_label" :tone="r.tone" />
              </div>
              <div class="machine-instance__title">{{ r.title || '（无标题）' }}</div>
              <p v-if="r.why" class="machine-instance__why">{{ r.why }}</p>
            </div>
          </div>
          <div v-else class="empty-inline">当日没有处于「{{ current.label }}」状态的档位。</div>
        </section>
      </template>
    </BottomSheet>
  </main>
</template>
