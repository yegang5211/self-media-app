<template>
  <div v-loading="loading">
    <el-alert v-if="err" :title="err" type="error" show-icon :closable="false" />

    <!-- 第一屏＝老板今天/明天要动手的事（T-060／COO 2026-12-12 18:32）
         只放「未发且手动／助手代点」和「缺稿」；已发不进这一屏（有下面的明细）。
         每行字段全部来自 /api/today-actions（门控产物），页面不自己算、不手填。 -->
    <el-card v-if="acts" shadow="never" class="acts">
      <div class="acts-hd">
        <span class="acts-title">{{ acts.title }}</span>
        <span class="acts-sum">{{ acts.summary_line }}</span>
        <span class="acts-now">现读 {{ acts.now }}</span>
      </div>
      <div v-if="!acts.rows.length" class="acts-empty">
        今天没有要你动手的档。已发 {{ acts.counts.published }} 档在下面明细里。
      </div>
      <div v-for="(r, i) in acts.rows" :key="i" class="act-row" :class="{ gray: r.gray, red: r.red }">
        <span class="act-sym">{{ r.sym }}</span>
        <span class="act-slot">{{ r.slot }}</span>
        <span class="act-psym">{{ r.platform_sym }}</span>
        <span class="act-plat">{{ r.platform }}<template v-if="r.short_account">·{{ r.short_account }}</template></span>
        <span class="act-act">{{ r.action }}</span>
        <span class="act-state">{{ r.status_text }}</span>
        <!-- 救不救／草稿在哪（COO 2026-12-13 16:0x）：三态徽标＋草稿入口＋窗口说明；
             建议单列一行并写明「不是事实」，不许与状态混读 -->
        <span v-if="r.rescuable === true" class="act-rescue">可救</span>
        <span v-else-if="r.rescuable === false" class="act-rescue no">不可救</span>
        <span v-else-if="r.rescuable === 'unknown'" class="act-rescue unknown">读不到</span>
        <a v-if="r.box_link_type === 'draft-deep'" :href="r.box_link" target="_blank" class="act-boxlink">{{ r.box_link_text }}</a>
        <span v-else-if="r.box_link" class="act-boxlink txt">{{ r.box_link }}</span>
        <span v-if="r.window_left" class="act-win">{{ r.window_left }}</span>
        <span class="act-meta">备箱 {{ r.box_built_at || '未建箱' }}｜发布 {{ r.published_at || '未发' }}｜{{ r.wait_text }}</span>
        <a v-if="r.has_link" :href="r.link" target="_blank" class="act-link">{{ r.link_text }}</a>
        <span v-else class="act-link muted" :class="{ dead: r.gray }">{{ r.link_text }}</span>
        <span class="act-src" @click="openAct(r)">源</span>
        <div v-if="r.reason" class="act-reason">原因：{{ r.reason }}</div>
        <div v-if="r.advisory" class="act-adv">建议（不是事实、不进计数、不进任何卡）：{{ r.advisory.advice }}</div>
      </div>
      <div class="acts-foot">{{ acts.foot }}</div>
    </el-card>

    <!-- 今日发布清单：首页第一屏最上（COO 2026-12-08 09:3x 加令） -->
    <div v-if="rel" class="rel">
      <el-alert v-if="rel.red" type="error" :closable="false" show-icon class="blocker">
        <template #title>
          <span>卡点 {{ rel.blockers.length }} 处（点一条跳到那一行）：</span>
          <a v-for="(b, i) in rel.blockers" :key="i" class="blk" @click="focusBlocker(b)">
            {{ i ? '；' : '' }}{{ b.slot }} {{ b.platform }} · {{ b.label }}
          </a>
        </template>
      </el-alert>
      <el-card shadow="never" class="rel-card">
        <div class="rel-hd">
          <span class="rel-title">{{ rel.date }} 今日发布清单</span>
          <span class="rel-sum">
            <b>{{ rel.summary.line }}</b>｜已发 {{ rel.summary.published }}｜
            待发 {{ rel.summary.pending }}｜过档未发 {{ rel.summary.overdue }}｜今日作废 {{ rel.summary.cancelled }}｜已改期 {{ rel.summary.rescheduled }}｜
            退回草稿 {{ rel.summary.back_to_draft }}｜缺稿 {{ rel.summary.missing }}｜红档 {{ rel.summary.failed }}
            <span v-if="rel.summary.extras" class="extra">（含补发单 {{ rel.summary.extras }}）</span>
            <span v-if="rel.summary.activity" class="extra">｜另有活动稿 {{ rel.summary.activity }} 档（{{ rel.summary.activity_rows.map((a:any)=>a.slot+' '+a.platform).join('、') }}，节点待定，不计入 {{ rel.summary.total }} 档）</span>
          </span>
          <span class="rel-now">现读 {{ rel.now }}</span>
        </div>
        <div class="legend">
          <el-tag size="small" type="success" effect="dark">已发</el-tag>
          <span class="lg">不用管·已发完</span>
          <el-tag size="small" type="info" effect="dark">今日作废</el-tag>
          <span class="lg">不用管·今天不发</span>
          <el-tag size="small" type="warning" effect="dark">待推进</el-tag>
          <span class="lg">还没到点或还在推进</span>
          <el-tag size="small" type="danger" effect="dark">已出事</el-tag>
          <span class="lg">过档未发／退回／下架／箱未建</span>
        </div>
        <div class="rel-subs">
          <el-tag v-for="p in rel.platforms" :key="p.key" size="small" effect="plain" class="sub-tag">
            {{ p.key }} {{ p.total }}（已发 {{ p.published }}／待发 {{ p.pending }}／过档未发 {{ p.overdue }}／作废 {{ p.cancelled }}／改期 {{ p.rescheduled }}／退回 {{ p.back_to_draft }}／缺稿 {{ p.missing }}）
            <span v-if="!p.balanced" class="unbal">｜{{ p.balance_text }}</span>
          </el-tag>
        </div>
        <el-table :data="rel.rows" size="small" border>
          <el-table-column prop="slot" label="时刻" width="68" />
          <el-table-column label="平台·账号" width="190" show-overflow-tooltip>
            <template #default="{ row }">{{ row.platform }}<span v-if="row.account && !row.account.startsWith(row.platform)">·{{ shortAcct(row.account) }}</span></template>
          </el-table-column>
          <el-table-column prop="genre" label="体裁" width="110" show-overflow-tooltip />
          <el-table-column label="标题" min-width="230" show-overflow-tooltip>
            <template #default="{ row }">
              <a v-if="row.links?.public" :href="row.links.public" target="_blank" @click.stop>{{ row.title }}</a>
              <span v-else>{{ row.title }}</span>
              <el-tag v-if="row.extra" size="small" type="info" class="mini">补发</el-tag>
              <el-tag v-if="row.manual" size="small" type="warning" class="mini">需本人动手</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="110">
            <template #default="{ row }">
              <el-tag :type="row.tone" effect="dark" @click.stop="openState(row)" style="cursor:pointer">{{ row.state_label }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="谁发" width="170" show-overflow-tooltip>
            <template #default="{ row }">
              <span>{{ row.who || '未写' }}</span>
              <el-tag v-if="row.publish_mode" size="small" effect="plain" class="mini mode">{{ row.publish_mode }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="published_at" label="实际发布时刻" width="150" />
          <el-table-column label="动作" width="250">
            <template #default="{ row }">
              <template v-if="row.manual">
                <el-tooltip :content="row.links?.handoff ? '' : '手贴包未落盘（无飞书 message_id）——待接'" placement="top">
                  <el-button size="small" type="primary" :disabled="!row.links?.handoff" @click.stop="openLink(row.links?.handoff)">打开手贴包</el-button>
                </el-tooltip>
                <el-button size="small" @click.stop="openLink(row.links?.draft)">打开草稿箱</el-button>
              </template>
              <template v-else-if="row.state === 'published'">
                <el-link type="primary" :href="row.links?.public || undefined" :disabled="!row.links?.public" target="_blank">打开原文</el-link>
              </template>
              <template v-else-if="row.state === 'back_to_draft'">
                <el-button size="small" @click.stop="openLink(row.links?.draft)">打开草稿</el-button>
                <span class="g29">G29：{{ row.g29?.note || row.why }}</span>
              </template>
              <template v-else-if="row.state === 'missing'">
                <el-button size="small" @click.stop="openState(row)">看排期</el-button>
                <span class="miss">{{ row.note || '排期未写谁在写' }}</span>
              </template>
              <template v-else-if="row.state === 'voided'">
                <span class="muted">已作废（不用动手）：{{ row.why }}</span>
              </template>
              <template v-else-if="row.state === 'suspect'">
                <span class="muted">{{ row.action || '存疑：改期目标不可信，先核单' }}</span>
                <div class="reason">{{ row.reason }}</div>
              </template>
              <template v-else-if="row.state === 'rescheduled'">
                <span class="muted">改到 {{ row.moved_to || row.rescheduled_to || '别的日子' }}，今天不用动（不计台次）</span>
              </template>
              <template v-else-if="row.overdue_unpublished">
                <el-button size="small" :disabled="!row.links?.draft" @click.stop="openLink(row.links?.draft)">打开草稿</el-button>
                <div class="reason">过档未发：{{ row.reason }}</div>
              </template>
              <template v-else>
                <el-button size="small" :disabled="!row.links?.draft" @click.stop="openLink(row.links?.draft)">打开草稿</el-button>
              </template>
              <div v-if="row.diff" class="diff">{{ row.diff }}</div>
              <div v-if="row.state !== 'rescheduled' && (row.rescuable || row.advisory)" class="rescue-line">
                <span v-if="row.rescuable === true" class="act-rescue">可救</span>
                <span v-else-if="row.rescuable === false" class="act-rescue no">不可救</span>
                <span v-else-if="row.rescuable === 'unknown'" class="act-rescue unknown">读不到</span>
                <a v-if="row.box_link_type === 'draft-deep'" :href="row.box_link" target="_blank" class="act-boxlink">{{ row.box_link_text }}</a>
                <span v-else-if="row.box_link" class="act-boxlink txt">{{ row.box_link }}</span>
                <span v-if="row.window_left" class="act-win">{{ row.window_left }}</span>
                <div v-if="row.advisory" class="act-adv">建议（不是事实）：{{ row.advisory.advice }}</div>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </div>

    <div class="grid">
      <el-card v-for="c in cards" :key="c.id" class="card" :class="c.tone === 'danger' ? 'card-danger' : ''" shadow="hover" @click="open(c)">
        <div class="label">{{ c.label }}</div>
        <div class="value" :class="{ pending: c.pending }">{{ c.value }}</div>
        <div class="unit">{{ c.unit }}</div>
        <div class="sub">{{ c.sub }}</div>
        <div v-if="c.warn" class="card-warn">{{ c.warn }}</div>
        <div v-if="c.reading_at" class="rdate" :class="c.stale">
          读数于 {{ c.reading_at }}<span v-if="c.stale_min !== null && c.stale_min !== undefined">（{{ c.stale_min }} 分钟前）</span>
        </div>
        <div class="hint">点开看来源 ›</div>
      </el-card>
    </div>
    <el-card class="chart" shadow="never">
      <div class="chart-hd">各平台今日已发（数据来自发布清单同一批放行单）</div>
      <div ref="chartEl" style="height: 260px"></div>
    </el-card>
    <SourceDrawer v-model="drawer" :title="drawerTitle" :payload="drawerPayload" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch, nextTick } from 'vue'
import { api } from '../api'
import * as echarts from 'echarts'
import SourceDrawer from '../components/SourceDrawer.vue'

const props = defineProps<{ date: string }>()
const loading = ref(false)
const err = ref('')
const cards = ref<any[]>([])
const rel = ref<any>(null)
const acts = ref<any>(null)
const drawer = ref(false)
const drawerTitle = ref('')
const drawerPayload = ref<any>(null)
const chartEl = ref<HTMLElement>()
let chart: echarts.ECharts | null = null

function open(c: any) { drawerTitle.value = c.label; drawerPayload.value = c; drawer.value = true }
function openAct(r: any) {
  drawerTitle.value = `${r.slot} ${r.platform}｜${r.action}`
  drawerPayload.value = {
    why: r.why || r.missing_what || '',
    sources: (r.sources || []).map((p: string) => ({ path: p })),
    detail: [
      { label: '状态符', value: `${r.sym}（行首字符）` },
      { label: '档期', value: r.slot },
      { label: '平台·账号', value: `${r.platform}${r.short_account ? '·' + r.short_account : ''}` },
      { label: '动作', value: `${r.action}｜${r.status_text}` },
      { label: '备箱时刻', value: r.box_built_at || '未建箱（门控产物里没有建箱回执）' },
      { label: '发布时刻', value: r.published_at || '未发' },
      { label: '间隔／已等', value: r.wait_text || '—' },
      { label: '链接', value: r.link || r.link_text },
      { label: '链接类型', value: r.link_type },
      ...(r.missing_what ? [{ label: '缺哪一样', value: r.missing_what }] : []),
    ],
  }
  drawer.value = true
}
function openLink(u?: string | null) { if (u) window.open(u, '_blank') }
function shortAcct(a: string) { return String(a || '').replace(/^头条·|^快手·|^公众号·/, '').slice(0, 18) }
// 颜色只由状态标签承担（COO 2026-12-08 10:5x：行底色不参与语义，红一片会看不清哪条真出事）
function focusBlocker(b: any) {
  const row = (rel.value?.rows || []).find((r: any) => r.slot === b.row_slot && r.platform === b.platform)
  if (row) openState(row)
}
function openState(row: any) {
  drawerTitle.value = `${row.slot} ${row.state_label}`
  drawerPayload.value = {
    why: row.why,
    sources: row.sources || [],
    detail: [
      { label: '排期时刻', value: `${row.slot}（建箱窗 ${row.window || '未写'}）` },
      { label: '谁发', value: row.who || '未写' },
      { label: '放行单', value: row.file || '（无，排期有单无）' },
      { label: 'published.key', value: row.gid || '未落' },
      { label: 'box_id', value: row.box_id || '未落' },
      { label: 'G29 判词', value: row.g29 ? `${row.g29.verdict}｜${row.g29.note || ''}（${row.g29.checked_at || ''}）` : '无' },
      { label: '排期备注', value: row.note || '无' },
      ...((row.events || []).map((e: any) => ({ label: `事件 ${e.type}`, value: `${e.at || '—'}｜${e.detail}｜${e.source}` }))),
    ],
  }
  drawer.value = true
}

async function load() {
  loading.value = true; err.value = ''
  try {
    const d = await api<any>(`/api/dashboard?date=${props.date}`)
    cards.value = d.cards
    rel.value = d.release || null
    try { acts.value = await api<any>(`/api/today-actions?date=${props.date}`) } catch { acts.value = null }
    await nextTick()
    renderChart(d.cards)
  } catch (e: any) { err.value = String(e.message || e) } finally { loading.value = false }
}

function renderChart(cs: any[]) {
  const p = cs.find(c => c.id === 'platform')
  const detail = (p?.detail || []).map((d: any) => ({ name: d.label, value: Number(String(d.value).replace(/[^\d]/g, '')) || 0 }))
  if (!chartEl.value) return
  if (!chart) chart = echarts.init(chartEl.value)
  chart.setOption({
    tooltip: {},
    grid: { left: 40, right: 20, top: 20, bottom: 30 },
    xAxis: { type: 'category', data: detail.map((d: any) => d.name) },
    yAxis: { type: 'value' },
    series: [{ type: 'bar', data: detail.map((d: any) => d.value), barWidth: 36, itemStyle: { color: '#409eff' } }],
  })
}

onMounted(load)
watch(() => props.date, load)
</script>

<style scoped>
.acts { margin-bottom: 12px; border-left: 4px solid #e6a23c; }
.acts-hd { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.acts-title { font-size: 17px; font-weight: 700; }
.acts-sum { color: #606266; }
.acts-now { color: #909399; font-size: 12px; }
.acts-empty { color: #67c23a; padding: 10px 2px; }
.act-row { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap;
  padding: 8px 4px; border-top: 1px dashed #ebeef5; }
.act-row.gray { color: #909399; background: #fafafa; }
.act-row.gray .act-link { color: #b1b3b8; cursor: not-allowed; }
.act-sym { font-size: 16px; font-weight: 700; width: 18px; }
.act-row.gray .act-sym { color: #c0c4cc; }
.act-row.red { color: #f56c6c; background: #fef0f0; }
.act-row.red .act-sym { color: #f56c6c; font-weight: 800; }
.act-reason { flex-basis: 100%; color: #c45656; font-size: 12px; padding-top: 2px; }
.reason { color: #c45656; font-size: 12px; margin-top: 3px; }
.unbal { color: #f56c6c; }
/* 规则顺序坑（视觉验收 2026-12-13 14:1x：过档未发的 ✕ 是琥珀色不是红色）：
   这条与上面的 `.act-row.red .act-sym` 同权重，写在后面就把红盖成琥珀；排除 .red。 */
.act-row:not(.gray):not(.red) .act-sym { color: #e6a23c; }
.act-slot { font-weight: 700; font-variant-numeric: tabular-nums; }
.act-psym { display: inline-block; width: 18px; height: 18px; line-height: 18px; text-align: center;
  border-radius: 3px; background: #303133; color: #fff; font-size: 12px; }
.act-plat { font-weight: 600; }
.act-act { color: #409eff; }
.act-state { color: #909399; font-size: 12px; }
.act-meta { color: #606266; font-size: 12px; font-variant-numeric: tabular-nums; }
.act-link { font-size: 12px; }
.act-link.muted { color: #909399; }
.act-src { margin-left: auto; color: #409eff; cursor: pointer; font-size: 12px; }
.acts-foot { margin-top: 8px; color: #909399; font-size: 12px; }
.rel { margin-bottom: 14px; }
.blocker { margin-bottom: 8px; }
.rel-card { border-left: 4px solid #409eff; }
.rel-hd { display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap; }
.rel-title { font-weight: 700; font-size: 15px; }
.rel-sum { color: #303133; font-size: 13px; }
.rel-now { margin-left: auto; color: #909399; font-size: 12px; }
.extra { color: #909399; }
.rel-subs { margin: 8px 0; display: flex; gap: 8px; flex-wrap: wrap; }
.legend { margin: 8px 0 2px; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.legend .lg { color: #909399; font-size: 12px; margin-right: 10px; }
.blk { color: #f56c6c; text-decoration: underline; cursor: pointer; font-weight: 600; }
.sub-tag { font-size: 12px; }
.mini { margin-left: 6px; }
.g29 { color: #e6a23c; font-size: 12px; margin-left: 6px; }
.miss { color: #f56c6c; font-size: 12px; margin-left: 6px; }
.diff { color: #e6a23c; font-size: 12px; margin-top: 4px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.card { cursor: pointer; }
.card-danger { border: 1px solid #f56c6c; background: #fef0f0; }
.card-warn { color: #c45656; font-size: 12px; margin-top: 4px; font-weight: 600; }
.label { color: #909399; font-size: 13px; }
.value { font-size: 26px; font-weight: 700; margin: 6px 0 2px; color: #303133; }
.value.pending { color: #e6a23c; }
.unit { color: #909399; font-size: 12px; }
.sub { color: #606266; font-size: 12px; margin-top: 8px; line-height: 1.5; }
.hint { color: #c0c4cc; font-size: 12px; margin-top: 8px; }
.chart { margin-top: 12px; }
.chart-hd { font-weight: 600; margin-bottom: 8px; }

/* 救不救／草稿入口／窗口说明（COO 2026-12-13 16:0x）——建议与事实视觉分开 */
.act-rescue { font-size: 12px; padding: 1px 6px; border-radius: 3px; font-weight: 700;
  color: #fff; background: #67c23a; }
.act-rescue.no { background: #f56c6c; }
.act-rescue.unknown { background: #909399; }
.act-boxlink { font-size: 12px; color: #409eff; }
.act-boxlink.txt { color: #606266; }
.act-win { font-size: 12px; color: #909399; }
.act-adv { flex-basis: 100%; font-size: 12px; color: #8a6d3b; background: #fdf6ec;
  border-left: 3px solid #e6a23c; padding: 2px 6px; margin-top: 3px; }
.rescue-line { margin-top: 4px; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
</style>

<style scoped>
.rdate{font-size:12px;margin-top:6px;color:#909399}
.rdate.warn{color:#e6a23c}
.rdate.bad{color:#f56c6c;font-weight:600}
.mini.mode{margin-left:6px}

/* 救不救／草稿入口／窗口说明（COO 2026-12-13 16:0x）——建议与事实视觉分开 */
.act-rescue { font-size: 12px; padding: 1px 6px; border-radius: 3px; font-weight: 700;
  color: #fff; background: #67c23a; }
.act-rescue.no { background: #f56c6c; }
.act-rescue.unknown { background: #909399; }
.act-boxlink { font-size: 12px; color: #409eff; }
.act-boxlink.txt { color: #606266; }
.act-win { font-size: 12px; color: #909399; }
.act-adv { flex-basis: 100%; font-size: 12px; color: #8a6d3b; background: #fdf6ec;
  border-left: 3px solid #e6a23c; padding: 2px 6px; margin-top: 3px; }
.rescue-line { margin-top: 4px; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
</style>
