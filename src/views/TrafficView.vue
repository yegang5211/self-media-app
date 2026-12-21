<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import AppHeader from '../components/AppHeader.vue'
import LoadingBlock from '../components/LoadingBlock.vue'
import Icon from '../components/Icon.vue'
import { activeDate } from '../composables/useApp'
import { api, errText } from '../api'

const loading = ref(true)
const refreshing = ref(false)
const err = ref('')
const payload = ref<any>(null)

const data = computed<any>(() => (payload.value && payload.value.ok && payload.value.exists && payload.value.data) ? payload.value.data : null)
const goals = computed<any>(() => (payload.value && payload.value.goals) ? payload.value.goals : null)
const goalRows = computed<any[]>(() => (Array.isArray(goals.value?.rows) ? goals.value.rows.filter(Boolean) : []))
const goalGroups = computed(() => [
  { key: 'total', title: '总计', sub: 'L0 现金到手 / L0-T 总流量', rows: goalRows.value.filter(r => r.level === 'L0' || r.level === 'L0-T') },
  { key: 'platform', title: '平台', sub: 'L1', rows: goalRows.value.filter(r => r.level === 'L1') },
  { key: 'account', title: '账号', sub: 'L2', rows: goalRows.value.filter(r => r.level === 'L2') },
  { key: 'process', title: '过程指标', sub: 'L3；24h 每篇中位，不参与加总', rows: goalRows.value.filter(r => r.level === 'L3') },
].map(g => ({ ...g, rows: g.rows })).filter(g => g.rows.length))
const goalWindowText = computed(() => {
  const w = goals.value?.window
  if (!w || typeof w !== 'object') return '读不到'
  return `${w.from || '读不到'}～${w.to || '读不到'}（${w.days ?? '读不到'} 天）`
})
const goalCoverage = computed(() => goals.value?.coverage?.text || '读不到')

const ov = computed<any>(() => (data.value && data.value.overview && typeof data.value.overview === 'object') ? data.value.overview : {})
const windowText = computed(() => {
  const w = data.value?.window
  if (!w || typeof w !== 'object') return '读不到'
  return `${w.from || '读不到'}～${w.to || '读不到'}（${w.days ?? '读不到'} 天）`
})
const accountRows = computed<any[]>(() => Array.isArray(data.value?.accounts) ? data.value.accounts.filter(Boolean) : [])
const topPosts = computed<any[]>(() => Array.isArray(data.value?.top_posts) ? data.value.top_posts.filter(Boolean).slice(0, 10) : [])
const factorRows = computed<any[]>(() => Array.isArray(data.value?.hot_factors) ? data.value.hot_factors.filter(Boolean) : [])
const loopRows = computed<any[]>(() => Array.isArray(data.value?.closed_loop) ? data.value.closed_loop.filter(Boolean) : [])
const unreadable = computed<string[]>(() => Array.isArray(data.value?.unreadable) ? data.value.unreadable : [])
const sugRows = computed<any[]>(() => Array.isArray(data.value?.suggestions) ? data.value.suggestions.filter(Boolean) : [])
const AREAS = ['选题', '标题', '结构', '配图', '时段']
const sugGroups = computed(() => {
  const groups: Array<{ area: string; rows: any[] }> = []
  for (const area of AREAS) {
    const rows = sugRows.value.filter((s: any) => String(s.area || '').trim() === area)
    if (rows.length) groups.push({ area, rows })
  }
  const rest = sugRows.value.filter((s: any) => !AREAS.includes(String(s.area || '').trim()))
  if (rest.length) groups.push({ area: '其他', rows: rest })
  return groups
})
const loopStats = computed(() => {
  const rows = loopRows.value
  if (!rows.length) return null
  const decided = rows.filter((r: any) => r.adopted === true || r.adopted === false)
  if (!decided.length) return null
  const adopted = decided.filter((r: any) => r.adopted === true).length
  return { adopted, decided: decided.length, rate: ((adopted / decided.length) * 100).toFixed(1) + '%' }
})
const ovItems = computed(() => {
  const o = ov.value || {}
  const plain = (key: string) => entries(o[key]).map(([k, v]) => [k, valOrUnreadable(v)] as [string, string])
  return [
    { label: '发文', entries: plain('posts') },
    { label: '展现', entries: plain('impressions') },
    { label: '阅读', entries: plain('reads') },
    { label: '播放', entries: plain('plays') },
    { label: 'CTR 中位', entries: entries(o.ctr_median).map(([k, v]) => [k, pctOrUnreadable(v)] as [string, string]) },
    { label: '粉丝', entries: plain('followers') },
    { label: '收入与缺口', wide: true, money: o.money && typeof o.money === 'object' ? o.money : null, entries: [] },
  ]
})

const trendDates = computed<string[]>(() => {
  const rows = Array.isArray(data.value?.trend) ? data.value.trend : []
  return Array.from(new Set<string>(rows.map((r: any) => String(r.date || '')).filter(Boolean))).sort()
})
const trendSeries = computed(() => {
  const rows = Array.isArray(data.value?.trend) ? data.value.trend : []
  const dates = trendDates.value
  const map = new Map<string, { name: string; metric: string; values: Map<string, number | null> }>()
  for (const r of rows) {
    if (!r || !r.date) continue
    const isKs = /快手/.test(String(r.platform || ''))
    const metric = isKs ? '播放' : '阅读'
    const label = `${r.platform || '?'}${r.account ? '·' + r.account : ''}·${metric}`
    const raw = isKs ? r.plays : r.reads
    const v = (typeof raw === 'number' && Number.isFinite(raw)) ? raw : null
    if (!map.has(label)) map.set(label, { name: label, metric, values: new Map() })
    map.get(label)!.values.set(String(r.date), v)
  }
  return Array.from(map.values()).map(s => {
    const vals = dates.map((d: string) => s.values.get(d) ?? null)
    const nums = vals.filter((v): v is number => typeof v === 'number')
    const max = nums.length ? Math.max(...nums) : null
    const min = nums.length ? Math.min(...nums) : null
    const points = vals.map((v, i) => {
      if (typeof v !== 'number' || max === null || min === null) return null
      const x = dates.length <= 1 ? 50 : (i / (dates.length - 1)) * 100
      const y = max === min ? 15 : 28 - ((v - min) / (max - min)) * 24
      return `${x.toFixed(1)},${y.toFixed(1)}`
    }).filter(Boolean).join(' ')
    const latest = vals.map((v, i) => ({ v, d: dates[i] })).filter(x => typeof x.v === 'number').pop()
    return { name: s.name, metric: s.metric, points, latest: latest?.v ?? null, latestDate: latest?.d ?? '' }
  })
})

function entries(o: any): [string, any][] {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return []
  return Object.entries(o)
}
function valOrUnreadable(v: any): string {
  if (v === null || v === undefined) return '读不到'
  if (typeof v === 'number') return Number.isFinite(v) ? v.toLocaleString('zh-CN') : '读不到'
  if (typeof v === 'boolean') return v ? '是' : '否'
  return String(v)
}
function pctOrUnreadable(v: any): string {
  if (v === null || v === undefined) return '读不到'
  const n = Number(v)
  return Number.isFinite(n) ? n.toFixed(1) + '%' : '读不到'
}
function fmtPct(v: any): string {
  if (v === null || v === undefined) return '读不到'
  const n = Number(v)
  return Number.isFinite(n) ? (n > 0 ? '+' : '') + n.toFixed(1) + '%' : '读不到'
}
function moneyVal(v: any): string {
  if (v === null || v === undefined) return '读不到'
  const n = Number(v)
  return Number.isFinite(n) ? n.toFixed(2) + ' 元' : '读不到'
}
function goalVal(v: any): string {
  if (v === null || v === undefined) return '读不到'
  if (typeof v === 'number') return Number.isFinite(v) ? v.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '读不到'
  if (typeof v === 'boolean') return v ? '是' : '否'
  return String(v)
}
function goalBaseline(row: any): string {
  const b = row && row.baseline && typeof row.baseline === 'object' ? row.baseline : {}
  if (b.value === null || b.value === undefined) return '读不到'
  return goalVal(b.value) + (b.n !== null && b.n !== undefined ? `（n=${b.n}）` : '')
}
function goalTitle(row: any): string {
  const platform = String(row?.platform || '')
  const account = String(row?.account || '')
  if (!account || account === platform || account === `${platform}（平台）`) return platform || '读不到'
  const clean = account.startsWith(platform)
    ? account.slice(platform.length).replace(/^[·.\-\s]+/, '')
    : account
  return clean ? `${platform}·${clean}` : platform
}
function flagsText(flags: any): string {
  if (Array.isArray(flags)) return flags.length ? flags.join('、') : '—'
  if (flags === null || flags === undefined || flags === '') return '—'
  return String(flags)
}
function deltaClass(v: any): string {
  if (v === null || v === undefined) return ''
  const n = Number(v)
  if (!Number.isFinite(n) || n === 0) return ''
  return n < 0 ? 'down' : 'up'
}

async function load(silent = false) {
  if (!silent) loading.value = true
  err.value = ''
  try {
    payload.value = await api<any>(`/api/traffic-analysis?date=${encodeURIComponent(activeDate.value)}`)
  } catch (e: unknown) {
    err.value = errText(e)
    payload.value = { ok: false, exists: true, message: '流量分析读不到', error: err.value }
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
  payload.value = null
  void load()
})
</script>

<template>
  <main class="page">
    <AppHeader title="流量分析" :subtitle="`${activeDate} · 流量目标与数据分析`" show-date show-refresh :refreshing="refreshing" @refresh="refresh">
      <template #meta>
        <template v-if="data?.generated_at">生成 {{ data.generated_at.slice(11, 16) }}</template>
      </template>
    </AppHeader>

    <div v-if="loading && !payload" class="page-body">
      <LoadingBlock :rows="4" />
    </div>

    <div v-else-if="err && !payload" class="page-body">
      <div class="error-state card">
        <span class="error-ic"><Icon name="alert-triangle" :size="24" /></span>
        <h2>流量分析加载失败</h2>
        <p>{{ err }}</p>
        <button type="button" class="btn btn--primary" @click="load()">重新加载</button>
      </div>
    </div>

    <div v-else-if="payload" class="page-body">
      <div v-if="err" class="alert-box danger slim">
        <span class="alert-dot"></span>
        <div><b>刷新失败</b><p>{{ err }}</p></div>
      </div>

      <section v-if="goals" class="card traffic-card">
        <div class="traffic-head">
          <div>
            <h2>流量目标</h2>
            <p v-if="goals.exists && goals.ok">目标日期 {{ goals.date || '读不到' }}｜窗口 {{ goalWindowText }}｜覆盖 {{ goalCoverage }}</p>
            <p v-else>{{ goals.exists === false ? '流量目标文件不存在' : '流量目标读不到' }}</p>
          </div>
        </div>
        <div v-if="!goals.ok" class="alert-box amber">
          <span class="alert-dot"></span>
          <div><b>流量目标读不到</b><p>{{ goals.error || '校验不过' }}</p></div>
        </div>
        <template v-else>
          <p class="traffic-meta">合计 {{ goalVal(goals.sums?.total) }}（Σ账号 {{ goalVal(goals.sums?.accounts) }}＝Σ平台 {{ goalVal(goals.sums?.platforms) }}）</p>
          <div v-for="g in goalGroups" :key="g.key" class="traffic-goal-group">
            <h3 class="traffic-subhead">{{ g.title }} <small>{{ g.sub }}</small></h3>
            <article v-for="(row, i) in g.rows" :key="i" class="goal-row">
              <div class="goal-row__top">
                <span class="goal-level">{{ row.level }}</span>
                <b>{{ goalTitle(row) }}</b>
                <span class="goal-metric">{{ row.metric || '读不到' }}</span>
                <span class="goal-status" :class="{ pending: row.is_pending }">{{ row.is_pending ? '待基线' : (row.status || '读不到') }}</span>
              </div>
              <div class="goal-grid">
                <div><span>基线</span><b>{{ goalBaseline(row) }}</b></div>
                <div><span>月目标</span><b>{{ row.is_pending || row.target === null || row.target === undefined ? '待基线' : goalVal(row.target) }}</b></div>
                <div><span>日目标</span><b>{{ row.is_pending ? '待基线' : (row.daily_target !== null && row.daily_target !== undefined ? goalVal(row.daily_target) : '—') }}</b></div>
                <div><span>本周累计</span><b>{{ row.is_pending ? '待基线' : (row.week_actual !== null && row.week_actual !== undefined ? goalVal(row.week_actual) : '读不到') }}</b></div>
                <div><span>达成率</span><b>{{ row.is_pending ? '待基线' : (row.achieve_pct !== null && row.achieve_pct !== undefined ? pctOrUnreadable(row.achieve_pct) : '读不到') }}</b></div>
                <div><span>数据日期</span><b>{{ row.data_date || '读不到' }}</b></div>
              </div>
              <p v-if="row.formula" class="goal-formula">{{ row.formula }}</p>
            </article>
          </div>
          <div v-if="goals.todos && goals.todos.length" class="goal-todos">
            <span>待基线：</span>
            <span v-for="(t, i) in goals.todos" :key="i" class="goal-todo">{{ t.level }} {{ goalTitle(t) }}（{{ t.reason }}）</span>
          </div>
        </template>
      </section>

      <section v-if="payload" class="card traffic-card">
        <div class="traffic-head">
          <div>
            <h2>流量分析</h2>
            <p v-if="data">数据日期 {{ data.date || payload.data_date || '读不到' }}｜生成 {{ data.generated_at || '读不到' }}｜读取 {{ payload.read_at || '读不到' }}</p>
            <p v-else>数据日期 {{ payload.date || activeDate }}｜读取 {{ payload.read_at || '读不到' }}</p>
          </div>
        </div>

        <div v-if="!payload.ok" class="alert-box amber">
          <span class="alert-dot"></span>
          <div><b>流量分析读不到</b><p>{{ payload.message || '读取失败' }}（{{ payload.error || '分析文件读不到' }}）</p></div>
        </div>
        <div v-else-if="payload.exists === false || !data" class="traffic-empty">今日流量分析未生成</div>
        <template v-else>
          <p class="traffic-meta">时间窗 {{ windowText }}｜源 {{ payload.source?.path || '读不到' }}</p>

          <h3 class="traffic-subhead">总览</h3>
          <div class="tr-ov-grid">
            <div v-for="item in ovItems" :key="item.label" class="tr-ov-item" :class="{ wide: item.wide }">
              <div class="tr-ov-k">{{ item.label }}</div>
              <div v-if="item.money" class="tr-ov-v">
                <span class="tr-kv">可提现 <b>{{ moneyVal(item.money.available_cny) }}</b></span>
                <span class="tr-kv">距目标缺口 <b>{{ moneyVal(item.money.gap_to_goal_cny) }}</b></span>
                <span class="tr-kv">目标 <b>{{ moneyVal(item.money.target_cny) }}</b></span>
              </div>
              <div v-else-if="item.entries.length" class="tr-ov-v">
                <span v-for="[k, v] in item.entries" :key="k" class="tr-kv">{{ k }} <b>{{ v }}</b></span>
              </div>
              <span v-else class="traffic-unread">读不到</span>
            </div>
          </div>
          <p class="traffic-meta">总览读数时刻 {{ ov.read_at || '读不到' }}</p>

          <h3 class="traffic-subhead">14 天趋势 <small>按平台·账号分线；快手为播放，其余为阅读</small></h3>
          <div v-if="trendSeries.length" class="trend-list">
            <article v-for="s in trendSeries" :key="s.name" class="trend-row">
              <div class="trend-row__head">
                <b>{{ s.name }}</b>
                <span>最新 {{ valOrUnreadable(s.latest) }}<template v-if="s.latestDate">（{{ s.latestDate.slice(5) }}）</template></span>
              </div>
              <svg v-if="s.points" class="trend-svg" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
                <polyline :points="s.points" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke" />
              </svg>
              <span v-else class="traffic-unread">这段时间读不到</span>
            </article>
          </div>
          <div v-else class="traffic-empty">读不到</div>

          <h3 class="traffic-subhead">分账号表</h3>
          <div v-if="accountRows.length" class="traffic-cards">
            <article v-for="(row, i) in accountRows" :key="i" class="data-card">
              <div class="data-card__top">
                <b>{{ row.platform }}·{{ row.account }}</b>
                <span :class="deltaClass(row.delta_pct)">{{ fmtPct(row.delta_pct) }}</span>
              </div>
              <div class="data-grid">
                <div><span>发文</span><b>{{ valOrUnreadable(row.posts) }}</b></div>
                <div><span>展现</span><b>{{ valOrUnreadable(row.impressions) }}</b></div>
                <div><span>阅读</span><b>{{ valOrUnreadable(row.reads) }}</b></div>
                <div><span>24h 中位</span><b>{{ valOrUnreadable(row.median_24h_reads) }}</b></div>
                <div><span>前 7 日中位</span><b>{{ valOrUnreadable(row.prev7d_median) }}</b></div>
              </div>
              <p v-if="row.note" class="data-note">{{ row.note }}</p>
            </article>
          </div>
          <div v-else class="traffic-empty">读不到</div>

          <h3 class="traffic-subhead">爆款榜 Top10 <small>爆款判定与样本量以文件为准</small></h3>
          <div v-if="topPosts.length" class="traffic-cards">
            <article v-for="(p, i) in topPosts" :key="i" class="data-card">
              <div class="data-card__top">
                <b>{{ p.date }} · {{ p.platform }}·{{ p.account }}</b>
                <span class="hot-flag">{{ p.is_hot === true ? '爆款' : flagsText(p.flags) }}</span>
              </div>
              <p class="data-title">{{ p.title }}</p>
              <div class="data-grid">
                <div><span>档位</span><b>{{ p.slot || '—' }}</b></div>
                <div><span>展现</span><b>{{ valOrUnreadable(p.impressions) }}</b></div>
                <div><span>阅读</span><b>{{ valOrUnreadable(p.reads) }}</b></div>
                <div><span>播放</span><b>{{ valOrUnreadable(p.plays) }}</b></div>
                <div><span>CTR</span><b>{{ pctOrUnreadable(p.ctr) }}</b></div>
                <div><span>分类</span><b>{{ p.topic_class || '—' }}</b></div>
              </div>
              <p class="data-note">发布 {{ p.published_at || '—' }}｜标记 {{ flagsText(p.flags) }}</p>
            </article>
          </div>
          <div v-else class="traffic-empty">读不到</div>

          <h3 class="traffic-subhead">爆款因素表 <small>只做描述，不做因果；n&lt;5 标样本不足</small></h3>
          <div v-if="factorRows.length" class="traffic-cards">
            <article v-for="(f, i) in factorRows" :key="i" class="data-card">
              <div class="data-card__top">
                <b>{{ f.factor }}</b>
                <span>{{ fmtPct(f.lift_pct) }}</span>
              </div>
              <div class="data-grid">
                <div><span>有：n</span><b>{{ valOrUnreadable(f.has?.n) }}</b></div>
                <div><span>有：中位阅读</span><b>{{ valOrUnreadable(f.has?.median_reads) }}</b></div>
                <div><span>无：n</span><b>{{ valOrUnreadable(f.none?.n) }}</b></div>
                <div><span>无：中位阅读</span><b>{{ valOrUnreadable(f.none?.median_reads) }}</b></div>
              </div>
              <p v-if="f.note" class="data-note">{{ f.note }}</p>
            </article>
          </div>
          <div v-else class="traffic-empty">读不到</div>

          <h3 class="traffic-subhead">闭环反馈 <small>采纳台账来自 建议采纳.jsonl</small></h3>
          <p class="traffic-meta">
            采纳率：<template v-if="loopStats"><b>{{ loopStats.adopted }}/{{ loopStats.decided }}（{{ loopStats.rate }}）</b></template>
            <span v-else class="traffic-unread">读不到</span>
          </p>
          <div v-if="loopRows.length" class="traffic-cards">
            <article v-for="(l, i) in loopRows" :key="i" class="data-card">
              <div class="data-card__top">
                <b>{{ l.id }} · {{ l.target }}</b>
                <span :class="l.adopted === true ? 'up' : l.adopted === false ? 'down' : ''">{{ l.adopted === true ? '已采纳' : l.adopted === false ? '未采纳' : '读不到' }}</span>
              </div>
              <p class="data-title">{{ l.action }}</p>
              <div class="data-grid">
                <div><span>日期</span><b>{{ l.date || '—' }}</b></div>
                <div><span>生效批次</span><b>{{ l.adopted_batch || '读不到' }}</b></div>
                <div><span>采纳前中位</span><b>{{ valOrUnreadable(l.before_median) }}</b></div>
                <div><span>采纳后中位</span><b>{{ valOrUnreadable(l.after_median) }}</b></div>
                <div><span>前后环比</span><b :class="deltaClass(l.delta_pct)">{{ fmtPct(l.delta_pct) }}</b></div>
                <div><span>状态</span><b>{{ l.status || '读不到' }}</b></div>
              </div>
              <p v-if="l.note" class="data-note">{{ l.note }}</p>
            </article>
          </div>
          <div v-else class="traffic-empty">读不到</div>

          <h3 class="traffic-subhead">优化建议 <small>建议，非事实；每条带依据与样本量</small></h3>
          <div v-if="sugGroups.length" class="traffic-suggest">
            <div v-for="g in sugGroups" :key="g.area" class="sug-group">
              <b>{{ g.area }}</b>
              <article v-for="(s, i) in g.rows" :key="i" class="sug-row">
                <span class="sug-rank">#{{ s.rank ?? i + 1 }}</span>
                <div>
                  <p><b>{{ s.target || '读不到' }}</b>：{{ s.action || '读不到' }}</p>
                  <small>依据：{{ s.evidence || '读不到' }}｜样本量 n={{ valOrUnreadable(s.sample_n) }}</small>
                </div>
              </article>
            </div>
          </div>
          <div v-else class="traffic-empty">读不到</div>

          <div class="traffic-unreadable">
            <b>读不到／未纳入</b>
            <ul v-if="unreadable.length">
              <li v-for="(u, i) in unreadable" :key="i">{{ u }}</li>
            </ul>
            <span v-else>读不到</span>
          </div>

          <p class="traffic-meta traffic-foot">源文件：{{ payload.source?.path || '读不到' }}｜读取时刻：{{ payload.read_at || '读不到' }}｜生成时刻：{{ data.generated_at || '读不到' }}</p>
        </template>
      </section>

      <p class="page-note">
        数据只读盘上文件，页面不直连平台、不现算分析指标；读不到不写 0，优化建议不是事实。
      </p>
    </div>
  </main>
</template>

<style scoped>
.traffic-card {
  padding: 14px;
  margin-bottom: 12px;
}
.traffic-head h2 {
  margin: 0 0 4px;
  font-size: 15px;
  font-weight: 750;
}
.traffic-head p {
  margin: 0;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.6;
}
.traffic-meta {
  margin: 7px 0 0;
  color: var(--muted);
  font-size: 10.5px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.traffic-subhead {
  margin: 16px 0 7px;
  font-size: 13px;
  font-weight: 750;
}
.traffic-subhead small {
  margin-left: 5px;
  color: var(--muted);
  font-size: 10.5px;
  font-weight: 500;
}
.traffic-goal-group {
  margin-top: 8px;
}
.goal-row,
.data-card {
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 10px 11px;
  background: var(--surface-2);
  margin-top: 7px;
}
.goal-row__top,
.data-card__top {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 5px 8px;
  font-size: 12px;
}
.goal-row__top b,
.data-card__top b {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.goal-level {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--brand-soft);
  color: var(--brand);
  font-size: 10px;
  font-weight: 700;
}
.goal-metric {
  color: var(--text-2);
  font-size: 11px;
}
.goal-status {
  color: var(--muted);
  font-size: 10px;
}
.goal-status.pending {
  color: #b45309;
}
.goal-grid,
.data-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-top: 8px;
}
.goal-grid > div,
.data-grid > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 6px 7px;
  border-radius: 9px;
  background: var(--surface);
  border: 1px solid var(--line);
}
.goal-grid span,
.data-grid span {
  color: var(--muted);
  font-size: 9.5px;
  line-height: 1.3;
}
.goal-grid b,
.data-grid b {
  color: var(--text);
  font-size: 12px;
  font-weight: 700;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.goal-formula {
  margin: 7px 0 0;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.55;
}
.goal-todos {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
  margin-top: 10px;
  color: var(--muted);
  font-size: 10.5px;
}
.goal-todo {
  padding: 2px 6px;
  border-radius: 6px;
  background: #fff7e6;
  color: #b45309;
}
.traffic-empty,
.traffic-unread {
  color: var(--muted);
  font-size: 11px;
  padding: 5px 0;
}
.tr-ov-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}
.tr-ov-item {
  border: 1px solid var(--line);
  border-radius: 11px;
  padding: 8px 9px;
  background: var(--surface-2);
  min-width: 0;
}
.tr-ov-item.wide {
  grid-column: 1 / -1;
}
.tr-ov-k {
  color: var(--muted);
  font-size: 10px;
  margin-bottom: 4px;
}
.tr-ov-v {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
  color: var(--text-2);
  line-height: 1.45;
}
.tr-ov-v b {
  color: var(--text);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.trend-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.trend-row {
  border: 1px solid var(--line);
  border-radius: 11px;
  padding: 8px 10px;
  background: var(--surface-2);
}
.trend-row__head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
}
.trend-row__head span {
  color: var(--muted);
  font-size: 10px;
  white-space: nowrap;
}
.trend-svg {
  display: block;
  width: 100%;
  height: 28px;
  margin-top: 5px;
  color: var(--brand);
}
.traffic-cards {
  display: flex;
  flex-direction: column;
  gap: 0;
}
.data-card {
  margin-top: 7px;
}
.data-title {
  margin: 6px 0 0;
  color: var(--text);
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.data-note {
  margin: 7px 0 0;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.hot-flag {
  color: #b45309;
  font-size: 10px;
  font-weight: 700;
}
.up {
  color: #087a55;
}
.down {
  color: var(--danger);
}
.traffic-suggest {
  margin-top: 6px;
  padding: 10px;
  border-left: 3px solid #e6a23c;
  border-radius: 9px;
  background: #fdf6ec;
}
.sug-group {
  margin-top: 8px;
}
.sug-group > b {
  color: #7a5a12;
  font-size: 11px;
}
.sug-row {
  display: flex;
  gap: 5px;
  margin-top: 5px;
  color: #5c4a1e;
  font-size: 10.5px;
  line-height: 1.55;
}
.sug-row p {
  margin: 0;
  overflow-wrap: anywhere;
}
.sug-row small {
  color: #8c6d1f;
  font-size: 9.5px;
  overflow-wrap: anywhere;
}
.sug-rank {
  flex: none;
  font-weight: 700;
}
.traffic-unreadable {
  margin-top: 14px;
  color: var(--muted);
  font-size: 10.5px;
  line-height: 1.6;
}
.traffic-unreadable ul {
  margin: 4px 0 0;
  padding-left: 17px;
}
.traffic-foot {
  margin-top: 14px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
}
@media (max-width: 340px) {
  .goal-grid,
  .data-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
