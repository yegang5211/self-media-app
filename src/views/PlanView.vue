<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import AppHeader from '../components/AppHeader.vue'
import LoadingBlock from '../components/LoadingBlock.vue'
import RowDetailSheet from '../components/RowDetailSheet.vue'
import StatusPill from '../components/StatusPill.vue'
import Icon from '../components/Icon.vue'
import { activeDate, shiftDate } from '../composables/useApp'
import { api, errText, platformKey, prettyDate, shortAcct, shortDateTime } from '../api'
import type { ReleasePayload, ReleaseRow, SchedulePayload, ScheduleRow } from '../types'

interface FutureDay {
  date: string
  ok: boolean
  rows: ScheduleRow[]
  source: string
  error: string
}

const loading = ref(true)
const refreshing = ref(false)
const err = ref('')
const data = ref<ReleasePayload | null>(null)
const future = ref<FutureDay[]>([])
const rowOpen = ref(false)
const selectedRow = ref<ReleaseRow | null>(null)

const summary = computed(() => data.value?.summary || null)
const schedPath = computed(() => data.value?.sources?.find((s) => /排期-/.test(s.path))?.path || `运营指挥部/排期-${activeDate.value}.md`)
const isSlotRow = (r: ReleaseRow) => /^\d{1,2}:\d{2}$/.test(String(r.slot || '').trim())
const rows = computed<ReleaseRow[]>(() => (data.value?.rows || []).filter((r) => isSlotRow(r) && r.state !== 'rescheduled'))
const rescheduledRows = computed<ReleaseRow[]>(() => (data.value?.rows || []).filter((r) => isSlotRow(r) && r.state === 'rescheduled'))

const stateSum = computed(() => {
  const s = summary.value
  if (!s) return 0
  if (s.state_sum && typeof s.state_sum.sum === 'number') return s.state_sum.sum
  return ['published', 'pending', 'overdue', 'cancelled', 'back_to_draft', 'missing', 'failed'].reduce(
    (a, k) => a + (Number(s[k]) || 0),
    0,
  )
})
const balanced = computed(() => !summary.value || stateSum.value === summary.value.total)

const planChips = computed(() => {
  const s = summary.value
  if (!s) return []
  const out: Array<{ label: string; value: number; tone: string }> = [
    { label: '已发', value: s.published, tone: 'success' },
    { label: '待发', value: s.pending, tone: 'primary' },
  ]
  const rest: Array<{ label: string; value: number; tone: string }> = [
    { label: '过档未发', value: s.overdue, tone: 'danger' },
    { label: '作废', value: s.cancelled, tone: 'neutral' },
    { label: '退回', value: s.back_to_draft, tone: 'danger' },
    { label: '缺稿', value: s.missing, tone: 'warning' },
    { label: '失败', value: s.failed, tone: 'danger' },
    { label: '存疑', value: s.suspect || 0, tone: 'warning' },
  ]
  for (const x of rest) if (x.value > 0) out.push(x)
  return out
})

function openRow(r: ReleaseRow) {
  selectedRow.value = r
  rowOpen.value = true
}

function inferPlatform(account?: string): string {
  const a = String(account || '')
  if (/^(xhs|xiaohongshu)/i.test(a) || /小红书/.test(a)) return '小红书'
  if (/^(dy|douyin)/i.test(a) || /抖音/.test(a)) return '抖音'
  if (/^(ks|kuaishou)/i.test(a) || /快手/.test(a)) return '快手'
  if (/公众号|gzh/i.test(a)) return '公众号'
  if (/hank|头条/i.test(a)) return '头条'
  return ''
}
function schedAcct(r: ScheduleRow): string {
  const p = r.platform || inferPlatform(r.account)
  const a = shortAcct(r.account)
  if (p && a && a !== p) return `${p}·${a}`
  return p || a || '未写'
}

async function loadDay(dd: string): Promise<FutureDay> {
  const path = `运营指挥部/排期-${dd}.md`
  try {
    const res = await fetch(`/api/schedule?date=${dd}`, { cache: 'no-store' })
    if (res.status === 404) return { date: dd, ok: false, rows: [], source: path, error: '排期文件还没生成。' }
    if (!res.ok) return { date: dd, ok: false, rows: [], source: path, error: `接口 HTTP ${res.status}` }
    const raw: unknown = await res.json()
    const s = raw as SchedulePayload
    return {
      date: dd,
      ok: Boolean(s.ok),
      rows: Array.isArray(s.rows) ? s.rows : [],
      source: s.source?.path || path,
      error: s.ok ? '' : s.error || '排期文件还没生成。',
    }
  } catch (e: unknown) {
    return { date: dd, ok: false, rows: [], source: path, error: errText(e) }
  }
}

async function load(silent = false) {
  if (!silent) loading.value = true
  err.value = ''
  try {
    const base = activeDate.value
    const days = [shiftDate(base, 1), shiftDate(base, 2), shiftDate(base, 3)]
    const [r, ...f] = await Promise.all([api<ReleasePayload>(`/api/release?date=${base}`), ...days.map(loadDay)])
    data.value = r
    future.value = f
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
  future.value = []
  void load()
})
</script>

<template>
  <main class="page">
    <AppHeader title="排期" :subtitle="`${activeDate} 台次表与未来 3 天`" show-date show-refresh :refreshing="refreshing" @refresh="refresh">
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
        <h2>排期加载失败</h2>
        <p>{{ err }}</p>
        <button type="button" class="btn btn--primary" @click="load()">重新加载</button>
      </div>
    </div>

    <div v-else-if="data" class="page-body">
      <div v-if="err" class="alert-box danger slim">
        <span class="alert-dot"></span>
        <div><b>刷新失败</b><p>{{ err }}</p></div>
      </div>

      <section v-if="summary" class="card plan-summary">
        <div class="rs-head">
          <div class="rs-total"><b>{{ summary.total }}</b><span>档台次</span></div>
          <p class="rs-line">{{ summary.line }}</p>
        </div>
        <p class="plan-src"><Icon name="file-text" :size="13" /> <code>{{ schedPath }}</code></p>
        <div class="stat-chips">
          <span v-for="c in planChips" :key="c.label" class="stat-chip" :class="c.tone"><i></i>{{ c.label }} <b>{{ c.value }}</b></span>
        </div>
        <div v-if="!balanced" class="notice amber">各状态相加 {{ stateSum }} ≠ 总 {{ summary.total }}，以逐档为准。</div>
        <div v-if="summary.reconcile && summary.reconcile.ok === false" class="notice amber">{{ summary.reconcile.msg }}</div>
        <div v-if="rescheduledRows.length" class="notice">
          另有 {{ rescheduledRows.length }} 档已改期、不在当天：
          {{ rescheduledRows.map((r) => `${r.slot} ${r.state_label}${r.diff ? `（${r.diff}）` : ''}`).join('、') }}
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2>当天台次</h2>
          <span class="section-hint">点任意档位看状态证据</span>
        </div>
        <div v-if="rows.length" class="plan-list">
          <article
            v-for="(r, i) in rows"
            :key="`${r.slot}-${r.platform}-${i}`"
            class="plan-row"
            :class="{ superseded: r.superseded }"
            role="button"
            tabindex="0"
            @click="openRow(r)"
            @keydown.enter="openRow(r)"
          >
            <div class="plan-row__time">
              <b>{{ r.slot }}</b>
              <span class="plat-badge" :class="platformKey(r.platform)">{{ r.platform }}</span>
            </div>
            <div class="plan-row__main">
              <div class="plan-row__title">{{ r.title || '（无标题）' }}</div>
              <div class="plan-row__meta">
                <span>{{ shortAcct(r.account) }}</span>
                <span v-if="r.genre">{{ r.genre }}</span>
                <span v-if="r.window">建箱窗 {{ r.window }}</span>
                <span v-if="r.who">{{ r.who }}</span>
              </div>
              <div v-if="r.freshness" class="plan-row__fresh" :class="r.freshness.state || 'unknown'">
                <i></i>读于 {{ String(r.freshness.read_at || r.read_at || '').slice(11, 19) || '读不到' }}（{{ r.freshness.label || '时刻未知' }}）
              </div>
            </div>
            <div class="plan-row__right">
              <StatusPill :label="r.state_label" :tone="r.tone" :tier="r.tier" />
              <span v-if="r.published_at" class="plan-pub">{{ shortDateTime(r.published_at, activeDate) }} 发</span>
              <Icon name="chevron-right" :size="15" class="plan-chev" />
            </div>
          </article>
        </div>
        <div v-else class="card empty-state">
          <span class="empty-ic"><Icon name="inbox" :size="26" /></span>
          <h3>当天还没有台次</h3>
          <p>排期文件里没有可展示的档位；如果还没落盘，不是「没有档」。</p>
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2>接下来几天</h2>
          <span class="section-hint">次日排期每晚 22:30 落盘</span>
        </div>
        <div class="future-list">
          <article v-for="d in future" :key="d.date" class="card future-day">
            <div class="future-head">
              <div>
                <b>{{ prettyDate(d.date) }}</b>
                <span class="future-num">{{ d.date }}</span>
              </div>
              <StatusPill :label="d.ok ? `${d.rows.length} 档` : '排期未落盘'" :tone="d.ok ? 'success' : 'info'" />
            </div>
            <p class="future-src"><code>{{ d.source }}</code></p>
            <div v-if="d.ok && d.rows.length" class="future-rows">
              <div v-for="(r, i) in d.rows" :key="i" class="frow">
                <span class="frow-time">{{ r.time }}<template v-if="r.win_end">–{{ r.win_end }}</template></span>
                <span class="frow-acct">{{ schedAcct(r) }}</span>
                <span class="frow-genre">{{ r.genre || '—' }}</span>
                <span class="frow-window">窗 {{ r.window || '未写' }}</span>
              </div>
            </div>
            <div v-else class="future-empty">
              {{ d.ok ? '排期文件里没有档位。' : `还没排档：${d.error || '排期文件还没生成。'}` }}
            </div>
          </article>
        </div>
      </section>

      <p class="page-note">
        这张表＝排期（时刻 / 账号 / 体裁 / 建箱窗 / 谁发）＋放行单事件推导出的状态。两处对不上时不猜，以平台实读为准。
      </p>
    </div>

    <RowDetailSheet :open="rowOpen" :row="selectedRow" @close="rowOpen = false" />
  </main>
</template>
