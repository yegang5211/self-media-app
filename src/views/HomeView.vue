<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import AppHeader from '../components/AppHeader.vue'
import DetailSheet from '../components/DetailSheet.vue'
import KpiCard from '../components/KpiCard.vue'
import LoadingBlock from '../components/LoadingBlock.vue'
import RowDetailSheet from '../components/RowDetailSheet.vue'
import StatusPill from '../components/StatusPill.vue'
import Icon from '../components/Icon.vue'
import { api, errText, platformKey, prettyDate, shortAcct, valueText } from '../api'
import { activeDate, setActiveDate, todayBJ } from '../composables/useApp'
import { APP_VERSION } from '../version'
import type {
  DashboardCard,
  DashboardPayload,
  KpiDetail,
  ReleaseRow,
  ReleaseSummary,
  Source,
  TodayAction,
  TodayActionsPayload,
} from '../types'

const loading = ref(true)
const refreshing = ref(false)
const err = ref('')
const dash = ref<DashboardPayload | null>(null)
const actions = ref<TodayActionsPayload | null>(null)

const cardOpen = ref(false)
const selectedCard = ref<DashboardCard | null>(null)
const actionOpen = ref(false)
const selectedAction = ref<TodayAction | null>(null)
const rowOpen = ref(false)
const selectedRow = ref<ReleaseRow | null>(null)

let reqSeq = 0
let timer: number | undefined

const release = computed(() => dash.value?.release || null)
const EMPTY_SUMMARY: ReleaseSummary = {
  total: 0,
  published: 0,
  pending: 0,
  back_to_draft: 0,
  missing: 0,
  overdue: 0,
  failed: 0,
  cancelled: 0,
  rescheduled: 0,
  line: '',
}
const summary = computed<ReleaseSummary>(() => release.value?.summary || dash.value?.summary || EMPTY_SUMMARY)
const progress = computed(() => (summary.value.total > 0 ? Math.min(100, Math.round((summary.value.published / summary.value.total) * 100)) : 0))
const ringDash = computed(() => {
  const circ = 2 * Math.PI * 20
  return `${(circ * progress.value) / 100} ${circ}`
})
const blockers = computed(() => release.value?.blockers || [])
const activeRows = computed<ReleaseRow[]>(() =>
  (release.value?.rows || []).filter((r) => /^\d{1,2}:\d{2}$/.test(String(r.slot || '').trim()) && r.state !== 'rescheduled'),
)
const upcoming = computed<ReleaseRow[]>(() =>
  activeRows.value
    .filter((r) => !r.superseded && !['published', 'voided', 'rescheduled'].includes(r.state))
    .slice(0, 3),
)

const heroStats = computed(() => {
  const s = summary.value
  const base: Array<{ key: string; label: string; value: number; tone: string }> = [
    { key: 'pending', label: '待发', value: s.pending || 0, tone: '' },
    { key: 'overdue', label: '过档未发', value: s.overdue || 0, tone: 'bad' },
    { key: 'missing', label: '缺稿', value: s.missing || 0, tone: 'bad' },
    { key: 'back', label: '退回', value: s.back_to_draft || 0, tone: 'warn' },
    { key: 'cancelled', label: '作废', value: s.cancelled || 0, tone: '' },
  ]
  if ((s.failed || 0) > 0) base.splice(2, 0, { key: 'failed', label: '发布失败', value: s.failed, tone: 'bad' })
  return base
})

const actionDetails = computed<KpiDetail[]>(() => {
  const a = selectedAction.value
  if (!a) return []
  const out: KpiDetail[] = [
    { label: '状态符', value: `${a.sym || '—'}（${a.action || '—'}）` },
    { label: '档期', value: valueText(a.slot) },
    { label: '平台 · 账号', value: `${valueText(a.platform)}${a.short_account || a.account ? ` · ${a.short_account || shortAcct(a.account)}` : ''}` },
    { label: '动作', value: `${valueText(a.action)}｜${valueText(a.status_text)}` },
    { label: '备箱时刻', value: a.box_built_at || '未建箱（门控产物里没有建箱回执）' },
    { label: '发布时刻', value: a.published_at || '未发' },
    { label: '间隔 / 已等', value: a.wait_text || '—' },
  ]
  if (a.box_link || a.box_link_text) out.push({ label: '草稿入口', value: a.box_link || a.box_link_text || '—' })
  if (a.link || a.link_text) out.push({ label: '链接', value: a.link || a.link_text || '—' })
  if (a.missing_what) out.push({ label: '缺哪一样', value: a.missing_what })
  return out
})
const actionSources = computed<Source[]>(() => (selectedAction.value?.sources || []).map((path) => ({ path })))
const actionSubtitle = computed(() => {
  const a = selectedAction.value
  return a ? `${a.slot || ''} · ${a.platform || ''}${a.short_account ? ` · ${a.short_account}` : ''}` : ''
})

async function load(silent = false) {
  const seq = ++reqSeq
  if (!silent) loading.value = true
  err.value = ''
  try {
    const [d, a] = await Promise.allSettled([
      api<DashboardPayload>(`/api/dashboard?date=${activeDate.value}`),
      api<TodayActionsPayload>(`/api/today-actions?date=${activeDate.value}`),
    ])
    if (seq !== reqSeq) return
    if (d.status === 'rejected') throw d.reason
    dash.value = d.value
    actions.value = a.status === 'fulfilled' ? a.value : null
  } catch (e: unknown) {
    if (seq === reqSeq) err.value = errText(e)
  } finally {
    if (seq === reqSeq) loading.value = false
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

function openCard(c: DashboardCard) {
  selectedCard.value = c
  cardOpen.value = true
}
function openAction(a: TodayAction) {
  selectedAction.value = a
  actionOpen.value = true
}
function openRow(r: ReleaseRow) {
  selectedRow.value = r
  rowOpen.value = true
}
function focusBlocker(b: { row_slot?: string; slot?: string; platform?: string }) {
  const r = activeRows.value.find((x) => (x.slot === b.row_slot || x.slot === b.slot) && (!b.platform || x.platform === b.platform))
  if (r) openRow(r)
}

onMounted(() => {
  void load()
  timer = window.setInterval(() => {
    if (document.visibilityState === 'visible' && activeDate.value === todayBJ()) void load(true)
  }, 60000)
})
onUnmounted(() => {
  if (timer) window.clearInterval(timer)
})
watch(activeDate, () => {
  dash.value = null
  actions.value = null
  void load()
})

const selectedCardSub = computed(() => {
  const c = selectedCard.value
  if (!c) return ''
  if (c.reading_at) return `读取时刻 ${c.reading_at}`
  return c.sub || ''
})
</script>

<template>
  <main class="page">
    <AppHeader title="自媒体运营" :version="APP_VERSION" subtitle="移动数据台 · 只读" brand show-date show-refresh :refreshing="refreshing" @refresh="refresh">
      <template #meta>
        <template v-if="dash">更新 {{ dash.generated_at.slice(11, 19) }}</template>
        <template v-else-if="err">读取失败</template>
        <template v-else>数据加载中</template>
      </template>
    </AppHeader>

    <div v-if="loading && !dash" class="page-body">
      <LoadingBlock :rows="4" hero />
    </div>

    <div v-else-if="err && !dash" class="page-body">
      <div class="error-state card">
        <span class="error-ic"><Icon name="alert-triangle" :size="24" /></span>
        <h2>数据加载失败</h2>
        <p>{{ err }}</p>
        <button type="button" class="btn btn--primary" @click="load()">重新加载</button>
      </div>
    </div>

    <div v-else-if="dash" class="page-body">
      <div v-if="activeDate !== todayBJ()" class="history-banner">
        <span><Icon name="clock" :size="15" /> 正在查看历史日期 {{ activeDate }}</span>
        <button type="button" @click="setActiveDate(todayBJ())">回到今天</button>
      </div>

      <div v-if="err" class="alert-box danger slim">
        <span class="alert-dot"></span>
        <div><b>刷新失败</b><p>{{ err }}（当前显示的是上次加载的数据）</p></div>
      </div>

      <section class="hero-card">
        <div class="hero-card__glow"></div>
        <div class="hero-top">
          <div>
            <span class="hero-kicker">{{ activeDate === todayBJ() ? 'TODAY' : 'ARCHIVE' }} · 发布进度</span>
            <h2 class="hero-title">
              {{ prettyDate(activeDate) }}
              <span v-if="activeDate === todayBJ()" class="hero-today">今天</span>
            </h2>
          </div>
          <div class="ring-wrap" :aria-label="`发布进度 ${progress}%`">
            <svg viewBox="0 0 48 48" class="ring" aria-hidden="true">
              <circle cx="24" cy="24" r="20" class="ring-bg" />
              <circle cx="24" cy="24" r="20" class="ring-fg" :stroke-dasharray="ringDash" transform="rotate(-90 24 24)" />
            </svg>
            <span class="ring-text">{{ progress }}<small>%</small></span>
          </div>
        </div>

        <div class="hero-main">
          <b>{{ summary.published }}</b>
          <span>/ {{ summary.total }} 档已发</span>
        </div>
        <div class="hero-progress"><i :style="{ width: progress + '%' }"></i></div>

        <div class="hero-stats">
          <div v-for="st in heroStats" :key="st.key" :class="st.tone">
            <b>{{ st.value }}</b>
            <span>{{ st.label }}</span>
          </div>
        </div>

        <div class="hero-foot">
          <span><Icon name="clock" :size="13" /> 现读 {{ release?.now || '—' }}</span>
          <span v-if="summary.reconcile?.msg">{{ summary.reconcile.msg }}</span>
        </div>
      </section>

      <section v-if="blockers.length" class="card blocker-card">
        <div class="blocker-head">
          <span class="blocker-ic"><Icon name="alert-triangle" :size="18" /></span>
          <b>卡点 {{ blockers.length }} 处</b>
          <span>点一条看那一档的完整状态</span>
        </div>
        <button v-for="(b, i) in blockers" :key="i" type="button" class="blocker-row" @click="focusBlocker(b)">
          <span>{{ b.row_slot || b.slot }} {{ b.platform }}</span>
          <span>{{ b.label || b.message || '卡住了' }}</span>
          <Icon name="chevron-right" :size="15" />
        </button>
      </section>

      <section v-if="actions && actions.rows.length" class="card actions-card">
        <div class="section-head section-head--in-card">
          <div>
            <h2>{{ actions.title }}</h2>
            <p>{{ actions.summary_line }}</p>
          </div>
          <span class="section-side">现读 {{ actions.now }}</span>
        </div>
        <div class="action-list">
          <button
            v-for="(a, i) in actions.rows"
            :key="i"
            type="button"
            class="action-row"
            :class="{ red: a.red, gray: a.gray }"
            @click="openAction(a)"
          >
            <span class="action-sym">{{ a.sym || '!' }}</span>
            <span class="action-body">
              <span class="action-title">
                <b>{{ a.slot }}</b>
                <span class="plat-badge" :class="platformKey(a.platform)">{{ a.platform }}</span>
                <span class="action-name">{{ a.action }}</span>
                <span class="action-state">{{ a.status_text }}</span>
              </span>
              <span class="action-sub">
                {{ a.short_account || shortAcct(a.account) }}
                <template v-if="a.wait_text"> · {{ a.wait_text }}</template>
              </span>
              <span v-if="a.reason" class="action-reason">{{ a.reason }}</span>
              <span v-if="a.advisory?.advice" class="action-advice">建议：{{ a.advisory.advice }}</span>
            </span>
            <Icon name="chevron-right" :size="16" class="action-chev" />
          </button>
        </div>
      </section>

      <div v-else-if="actions" class="all-clear">
        <span class="all-clear__ic"><Icon name="check-circle" :size="19" /></span>
        <div>
          <b>没有要你动手的档</b>
          <p>{{ actions.summary_line }}</p>
        </div>
      </div>

      <section class="section">
        <div class="section-head">
          <h2>接下来</h2>
          <router-link to="/release" class="section-link">
            全部 {{ activeRows.length }} 档 <Icon name="chevron-right" :size="14" />
          </router-link>
        </div>
        <div v-if="upcoming.length" class="card list-card">
          <article
            v-for="(r, i) in upcoming"
            :key="i"
            class="mini-row"
            role="button"
            tabindex="0"
            @click="openRow(r)"
            @keydown.enter="openRow(r)"
          >
            <span class="mini-time">{{ r.slot }}</span>
            <div class="mini-main">
              <div class="mini-title">{{ r.title }}</div>
              <div class="mini-meta">{{ r.platform }} · {{ shortAcct(r.account) }}</div>
            </div>
            <StatusPill :label="r.state_label" :tone="r.tone" :tier="r.tier" />
          </article>
        </div>
        <router-link v-else to="/release" class="card all-done-link">
          <Icon name="check-circle" :size="18" />
          <span>查看完整发布清单 · {{ activeRows.length }} 档</span>
          <Icon name="chevron-right" :size="15" />
        </router-link>
        <router-link v-if="upcoming.length" to="/release" class="card list-more">
          查看完整发布清单 <Icon name="chevron-right" :size="15" />
        </router-link>
      </section>

      <section class="section">
        <div class="section-head">
          <h2>核心指标</h2>
          <span class="section-hint">点卡片看明细与来源</span>
        </div>
        <div class="kpi-grid">
          <KpiCard v-for="c in dash.cards" :key="c.id" :card="c" @select="openCard" />
        </div>
      </section>

      <p class="page-note">
        数据只读盘上文件；每个数字都能点开看「文件路径 + 读取时刻」。读不到显示「待接」，页面不直连任何平台。
      </p>
    </div>

    <DetailSheet
      :open="cardOpen"
      :title="selectedCard?.label"
      :subtitle="selectedCardSub"
      :hero="selectedCard?.value"
      :unit="selectedCard?.unit"
      :tone="selectedCard?.tone"
      :warn="selectedCard?.warn"
      :details="selectedCard?.detail"
      :sources="selectedCard?.sources"
      @close="cardOpen = false"
    />

    <DetailSheet
      :open="actionOpen"
      :title="selectedAction?.action || '需要你动手'"
      :subtitle="actionSubtitle"
      :hero="selectedAction?.status_text"
      :tone="selectedAction?.red ? 'danger' : undefined"
      :why="selectedAction?.reason || selectedAction?.why"
      :details="actionDetails"
      :sources="actionSources"
      @close="actionOpen = false"
    />

    <RowDetailSheet :open="rowOpen" :row="selectedRow" @close="rowOpen = false" />
  </main>
</template>
