<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import AppHeader from '../components/AppHeader.vue'
import LoadingBlock from '../components/LoadingBlock.vue'
import RowDetailSheet from '../components/RowDetailSheet.vue'
import StatusPill from '../components/StatusPill.vue'
import Icon from '../components/Icon.vue'
import { activeDate } from '../composables/useApp'
import { api, errText, platformKey, shortAcct, shortDateTime, tierClass } from '../api'
import type { ReleaseRow, ReleasePayload } from '../types'

type FilterId = 'all' | 'todo' | 'issue' | 'published' | 'closed'

const loading = ref(true)
const refreshing = ref(false)
const err = ref('')
const data = ref<ReleasePayload | null>(null)
const filter = ref<FilterId>('all')
const rowOpen = ref(false)
const selectedRow = ref<ReleaseRow | null>(null)

const rows = computed<ReleaseRow[]>(() => data.value?.rows || [])
const summary = computed(() => data.value?.summary || null)
const blockers = computed(() => data.value?.blockers || [])

function isTodo(r: ReleaseRow): boolean {
  return !r.superseded && r.tier === 'amber' && !['published', 'voided', 'rescheduled'].includes(r.state)
}
function isIssue(r: ReleaseRow): boolean {
  return (
    !r.superseded &&
    (r.tier === 'red' ||
      ['back_to_draft', 'removed', 'box_revoked', 'stuck', 'failed', 'suspect', 'unreadable', 'passed_no_box'].includes(r.state))
  )
}
function isPublished(r: ReleaseRow): boolean {
  return !r.superseded && r.state === 'published'
}
function isClosed(r: ReleaseRow): boolean {
  return Boolean(r.superseded) || ['voided', 'rescheduled'].includes(r.state)
}

const filters = computed<Array<{ id: FilterId; label: string; count: number }>>(() => [
  { id: 'all', label: '全部', count: rows.value.length },
  { id: 'todo', label: '待办', count: rows.value.filter(isTodo).length },
  { id: 'issue', label: '异常', count: rows.value.filter(isIssue).length },
  { id: 'published', label: '已发', count: rows.value.filter(isPublished).length },
  { id: 'closed', label: '作废·改期', count: rows.value.filter(isClosed).length },
])

const displayRows = computed<ReleaseRow[]>(() => {
  switch (filter.value) {
    case 'todo':
      return rows.value.filter(isTodo)
    case 'issue':
      return rows.value.filter(isIssue)
    case 'published':
      return rows.value.filter(isPublished)
    case 'closed':
      return rows.value.filter(isClosed)
    default:
      return rows.value
  }
})

const summaryChips = computed(() => {
  const s = summary.value
  if (!s) return []
  const out: Array<{ label: string; value: number; tone: string }> = [
    { label: '已发', value: s.published, tone: 'success' },
    { label: '待发', value: s.pending, tone: 'primary' },
  ]
  const rest: Array<{ label: string; value: number; tone: string }> = [
    { label: '过档未发', value: s.overdue, tone: 'danger' },
    { label: '退回草稿', value: s.back_to_draft, tone: 'danger' },
    { label: '缺稿', value: s.missing, tone: 'warning' },
    { label: '发布失败', value: s.failed, tone: 'danger' },
    { label: '存疑', value: s.suspect || 0, tone: 'warning' },
    { label: '作废', value: s.cancelled, tone: 'neutral' },
    { label: '改期', value: s.rescheduled, tone: 'neutral' },
    { label: '被取代', value: s.superseded || 0, tone: 'neutral' },
  ]
  for (const x of rest) if (x.value > 0) out.push(x)
  return out
})

function primaryLink(r: ReleaseRow): { href: string; label: string } | null {
  if (r.links?.public) return { href: r.links.public, label: r.state === 'published' ? '打开原文' : '查看原文' }
  if (r.manual && r.links?.handoff && !['voided', 'rescheduled'].includes(r.state)) {
    return { href: r.links.handoff, label: '打开手贴包' }
  }
  if (r.links?.draft) return { href: r.links.draft, label: '打开草稿' }
  if (r.box_link && r.box_link_type === 'draft-deep') return { href: r.box_link, label: '打开草稿' }
  return null
}

function openRow(r: ReleaseRow) {
  selectedRow.value = r
  rowOpen.value = true
}

function focusBlocker(b: { row_slot?: string; slot?: string; platform?: string }) {
  const r = rows.value.find((x) => (x.slot === b.row_slot || x.slot === b.slot) && (!b.platform || x.platform === b.platform))
  if (r) openRow(r)
}

async function load(silent = false) {
  if (!silent) loading.value = true
  err.value = ''
  try {
    data.value = await api<ReleasePayload>(`/api/release?date=${activeDate.value}`)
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
  filter.value = 'all'
  void load()
})
</script>

<template>
  <main class="page">
    <AppHeader
      title="发布清单"
      :subtitle="`${activeDate} · 共 ${rows.length} 档记录`"
      show-date
      show-refresh
      :refreshing="refreshing"
      @refresh="refresh"
    >
      <template #meta>
        <template v-if="data">现读 {{ data.now }}</template>
      </template>
    </AppHeader>

    <div v-if="loading && !data" class="page-body">
      <LoadingBlock :rows="4" />
    </div>

    <div v-else-if="err && !data" class="page-body">
      <div class="error-state card">
        <span class="error-ic"><Icon name="alert-triangle" :size="24" /></span>
        <h2>发布清单加载失败</h2>
        <p>{{ err }}</p>
        <button type="button" class="btn btn--primary" @click="load()">重新加载</button>
      </div>
    </div>

    <div v-else-if="data" class="page-body">
      <div v-if="err" class="alert-box danger slim">
        <span class="alert-dot"></span>
        <div><b>刷新失败</b><p>{{ err }}</p></div>
      </div>

      <section v-if="summary" class="card release-summary">
        <div class="rs-head">
          <div class="rs-total"><b>{{ summary.total }}</b><span>档台次</span></div>
          <p class="rs-line">{{ summary.line }}</p>
        </div>
        <div class="stat-chips">
          <span v-for="c in summaryChips" :key="c.label" class="stat-chip" :class="c.tone">
            <i></i>{{ c.label }} <b>{{ c.value }}</b>
          </span>
        </div>
        <div v-if="summary.reconcile && summary.reconcile.ok === false" class="notice amber">
          {{ summary.reconcile.msg || '台次数与门判不一致' }}
        </div>
        <div v-if="summary.state_sum && summary.state_sum.ok === false" class="notice amber">
          各状态相加 {{ summary.state_sum.sum }} ≠ 总档数 {{ summary.state_sum.total }}，以逐档为准
        </div>
      </section>

      <section v-if="blockers.length" class="card blocker-card">
        <div class="blocker-head">
          <span class="blocker-ic"><Icon name="alert-triangle" :size="18" /></span>
          <b>卡点 {{ blockers.length }} 处</b>
          <span>点一条定位到那一档</span>
        </div>
        <button v-for="(b, i) in blockers" :key="i" type="button" class="blocker-row" @click="focusBlocker(b)">
          <span>{{ b.row_slot || b.slot }} {{ b.platform }}</span>
          <span>{{ b.label || b.message || '卡住了' }}</span>
          <Icon name="chevron-right" :size="15" />
        </button>
      </section>

      <div class="filter-bar" role="tablist" aria-label="按状态筛选">
        <button
          v-for="f in filters"
          :key="f.id"
          type="button"
          role="tab"
          class="filter-chip"
          :class="{ on: filter === f.id }"
          :aria-selected="filter === f.id"
          @click="filter = f.id"
        >
          {{ f.label }} <span>{{ f.count }}</span>
        </button>
      </div>

      <div v-if="displayRows.length" class="release-list">
        <article
          v-for="(r, i) in displayRows"
          :key="`${r.slot}-${r.platform}-${i}`"
          class="release-card"
          :class="[`tier-${tierClass(r.tier)}`, { superseded: r.superseded }]"
          role="button"
          tabindex="0"
          @click="openRow(r)"
          @keydown.enter="openRow(r)"
        >
          <div class="rc-top">
            <span class="rc-time">{{ r.slot }}</span>
            <span class="plat-badge" :class="platformKey(r.platform)">{{ r.platform }}</span>
            <span class="rc-acct">{{ shortAcct(r.account) }}</span>
            <StatusPill class="rc-pill" :label="r.state_label" :tone="r.tone" :tier="r.tier" />
          </div>

          <h3 class="rc-title">{{ r.title || '（无标题）' }}</h3>

          <div class="rc-meta">
            <span v-if="r.genre">{{ r.genre }}</span>
            <span v-if="r.who">{{ r.who }}</span>
            <span v-if="r.published_at">发 {{ shortDateTime(r.published_at, activeDate) }}</span>
            <span v-else-if="r.window">窗 {{ r.window }}</span>
          </div>

          <div
            v-if="r.extra || r.manual || r.superseded || (r.g29 && r.g29.verdict && r.g29.verdict !== 'still_published')"
            class="rc-tags"
          >
            <span v-if="r.extra" class="mini-tag primary">补发</span>
            <span v-if="r.manual" class="mini-tag warning">需本人动手</span>
            <span v-if="r.superseded" class="mini-tag neutral">已被补发取代</span>
            <span v-if="r.g29 && r.g29.verdict && r.g29.verdict !== 'still_published'" class="mini-tag danger">
              G29 {{ r.g29.verdict }}
            </span>
          </div>

          <div v-if="r.diff" class="rc-diff"><Icon name="info" :size="13" /> {{ r.diff }}</div>

          <div class="rc-foot">
            <span class="rc-why">状态凭什么 <Icon name="chevron-right" :size="13" /></span>
            <a
              v-if="primaryLink(r)"
              :href="primaryLink(r)?.href"
              target="_blank"
              rel="noopener"
              class="rc-action"
              @click.stop
            >
              {{ primaryLink(r)?.label }} <Icon name="external-link" :size="13" />
            </a>
          </div>
        </article>
      </div>

      <div v-else class="card empty-state">
        <span class="empty-ic"><Icon name="inbox" :size="26" /></span>
        <h3>这个筛选下没有档位</h3>
        <p>切回「全部」查看所有记录；读不到数据时不会补 0。</p>
        <button type="button" class="btn btn--soft" @click="filter = 'all'">查看全部 {{ rows.length }} 条</button>
      </div>

      <p v-if="data.sources && data.sources.length" class="page-note">
        来源：{{ data.sources.map((s) => s.path).filter(Boolean).slice(0, 2).join('｜') }} 等。点任意档位可看完整事件链。
      </p>
    </div>

    <RowDetailSheet :open="rowOpen" :row="selectedRow" @close="rowOpen = false" />
  </main>
</template>
