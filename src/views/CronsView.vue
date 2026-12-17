<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import AppHeader from '../components/AppHeader.vue'
import LoadingBlock from '../components/LoadingBlock.vue'
import StatusPill from '../components/StatusPill.vue'
import Icon from '../components/Icon.vue'
import { activeDate } from '../composables/useApp'
import { api, errText } from '../api'
import type { CronsPayload } from '../types'

const loading = ref(true)
const refreshing = ref(false)
const err = ref('')
const data = ref<CronsPayload | null>(null)

const crons = computed(() => data.value?.crons || [])
const presentCount = computed(() => crons.value.filter((c) => c.present).length)

function toneOf(t?: string): string {
  if (t === 'ok') return 'success'
  if (t === 'bad') return 'danger'
  return 'warning'
}
function toneLabel(t?: string): string {
  if (t === 'ok') return '正常'
  if (t === 'bad') return '异常'
  return '待看'
}

async function load(silent = false) {
  if (!silent) loading.value = true
  err.value = ''
  try {
    data.value = await api<CronsPayload>(`/api/crons?date=${activeDate.value}`)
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
    <AppHeader
      title="定时任务"
      :subtitle="`${activeDate} · 发布相关 cron ${crons.length} 条`"
      back
      show-date
      show-refresh
      :refreshing="refreshing"
      @refresh="refresh"
    >
      <template #meta>
        <template v-if="data?.read_at">读取 {{ data.read_at.slice(11, 19) }}</template>
      </template>
    </AppHeader>

    <div v-if="loading && !data" class="page-body page-body--tight">
      <LoadingBlock :rows="4" />
    </div>

    <div v-else-if="err && !data" class="page-body page-body--tight">
      <div class="error-state card">
        <span class="error-ic"><Icon name="alert-triangle" :size="24" /></span>
        <h2>定时任务加载失败</h2>
        <p>{{ err }}</p>
        <button type="button" class="btn btn--primary" @click="load()">重新加载</button>
      </div>
    </div>

    <div v-else-if="data" class="page-body page-body--tight">
      <div v-if="err" class="alert-box danger slim">
        <span class="alert-dot"></span>
        <div><b>刷新失败</b><p>{{ err }}</p></div>
      </div>

      <section class="card crons-summary">
        <div>
          <b>{{ crons.length }}</b>
          <span>任务总数</span>
        </div>
        <div>
          <b>{{ presentCount }}</b>
          <span>crontab 在</span>
        </div>
        <div>
          <b :class="{ bad: crons.length - presentCount > 0 }">{{ crons.length - presentCount }}</b>
          <span>crontab 缺</span>
        </div>
        <p class="crons-src"><Icon name="file-text" :size="13" /> <code>{{ data.source?.path || 'crontab -l' }}</code></p>
      </section>

      <div class="cron-list">
        <article v-for="(c, i) in crons" :key="c.id || i" class="card cron-card">
          <div class="cron-head">
            <h3>{{ c.label }}</h3>
            <div class="cron-pills">
              <StatusPill :label="c.present ? 'crontab 在' : 'crontab 缺'" :tone="c.present ? 'success' : 'danger'" />
              <StatusPill :label="toneLabel(c.result_tone)" :tone="toneOf(c.result_tone)" />
            </div>
          </div>

          <div class="cron-result">
            <span class="cron-label">今日结果</span>
            <p>{{ c.today_result || '今天还没有结果记录（不是成功）' }}</p>
          </div>

          <div class="cron-meta">
            <span>最后记录 <b>{{ c.last_at || '—' }}</b></span>
            <span v-if="c.log">日志 <code>{{ c.log }}</code></span>
          </div>

          <details class="cron-details">
            <summary>查看 cron 命令与日志来源</summary>
            <div class="cron-details__body">
              <span class="cron-label">cron（发布段）</span>
              <code>{{ c.cron || '—' }}</code>
              <span class="cron-label">日志来源</span>
              <code>{{ c.source?.path || c.log || '—' }}</code>
              <span v-if="c.source?.read_at" class="cron-read">读取 {{ c.source.read_at }}</span>
            </div>
          </details>
        </article>
      </div>

      <p class="page-note">老板看的是「今日结果」，不是频率；结果只读日志，读不到不写成功。</p>
    </div>
  </main>
</template>
