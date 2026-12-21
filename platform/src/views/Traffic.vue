<template>
  <div v-loading="loading">
    <el-alert v-if="err" :title="err" type="error" show-icon :closable="false" />

    <!-- 流量目标（COO 2026-12-21 定稿；规范-流量目标设计-2026-12-21.md）：
         单一事实源 运营指挥部/数据/流量目标.json；API /api/traffic-analysis 的 goals 字段；
         总计→平台→账号三层；读不到显示「读不到」，不写 0；抖音/小红书标「待基线」。 -->
    <el-card v-if="goals" shadow="never" class="tr-card goals-card">
      <div class="tr-hd">
        <span class="tr-title">流量目标</span>
        <template v-if="goals.exists && goals.ok">
          <span class="tr-meta">目标日期 {{ goals.date || '读不到' }}｜窗口 {{ goalWindowText }}</span>
          <span class="tr-meta">覆盖 {{ goals.coverage?.text || '读不到' }}</span>
          <span class="tr-meta">合计 {{ goalVal(goals.sums?.total) }}（Σ账号 {{ goalVal(goals.sums?.accounts) }}＝Σ平台 {{ goalVal(goals.sums?.platforms) }}）</span>
          <span class="tr-src" :title="goals.source?.path">源 {{ goals.source?.path || '读不到' }}｜sha16 {{ goals.source?.sha16 || '读不到' }}</span>
        </template>
        <template v-else>
          <span class="tr-meta">{{ goals.exists === false ? '流量目标文件不存在' : '流量目标读不到' }}</span>
        </template>
      </div>
      <el-alert v-if="!goals.ok" :title="goals.error || '流量目标读不到/校验不过'" type="warning" :closable="false" show-icon class="tr-alert" />
      <template v-else>
        <div class="tr-source">
          源文件：{{ goals.source?.path || '读不到' }}｜sha16：{{ goals.source?.sha16 || '读不到' }}｜目标日期：{{ goals.date || '读不到' }}｜基线窗口：{{ goalBaselineWindowText }}｜本周范围：{{ goals.week_range ? (goals.week_range.from + '～' + goals.week_range.to) : '读不到' }}
        </div>
        <div v-for="g in goalGroups" :key="g.key">
          <template v-if="g.rows.length">
            <div class="tr-sec-label">{{ g.title }} <span class="tr-sub">{{ g.sub }}</span></div>
            <div class="tr-table-wrap">
              <el-table :data="g.rows" size="small" border style="width: 100%">
                <el-table-column label="层级·对象" min-width="150" show-overflow-tooltip>
                  <template #default="{ row }">
                    <el-tag size="small" effect="plain" class="goal-lv">{{ row.level }}</el-tag>
                    {{ row.account && row.account !== row.platform && row.account !== (row.platform + '（平台）') ? row.platform + '·' + row.account : row.platform }}
                  </template>
                </el-table-column>
                <el-table-column label="指标" min-width="130" show-overflow-tooltip>
                  <template #default="{ row }">{{ row.metric || '读不到' }}</template>
                </el-table-column>
                <el-table-column label="基线" min-width="110" align="right">
                  <template #default="{ row }"><span :title="goalBaselineTitle(row)">{{ goalBaseline(row) }}</span></template>
                </el-table-column>
                <el-table-column label="月目标" min-width="100" align="right">
                  <template #default="{ row }">
                    <el-tag v-if="row.is_pending || row.target === null || row.target === undefined" size="small" type="warning" effect="plain">待基线</el-tag>
                    <b v-else>{{ goalVal(row.target) }}</b>
                  </template>
                </el-table-column>
                <el-table-column label="日目标" min-width="90" align="right">
                  <template #default="{ row }">
                    <el-tag v-if="row.is_pending" size="small" type="warning" effect="plain">待基线</el-tag>
                    <span v-else-if="row.daily_target !== null && row.daily_target !== undefined">{{ goalVal(row.daily_target) }}</span>
                    <span v-else class="tr-unread">—</span>
                  </template>
                </el-table-column>
                <el-table-column label="本周累计" min-width="100" align="right">
                  <template #default="{ row }">
                    <el-tag v-if="row.is_pending" size="small" type="warning" effect="plain">待基线</el-tag>
                    <span v-else-if="row.week_actual !== null && row.week_actual !== undefined" class="goal-num">{{ goalVal(row.week_actual) }}</span>
                    <span v-else class="tr-unread">读不到</span>
                  </template>
                </el-table-column>
                <el-table-column label="达成率" min-width="90" align="right">
                  <template #default="{ row }">
                    <el-tag v-if="row.is_pending" size="small" type="warning" effect="plain">待基线</el-tag>
                    <span v-else-if="row.achieve_pct !== null && row.achieve_pct !== undefined">{{ pctOrUnreadable(row.achieve_pct) }}</span>
                    <span v-else class="tr-unread">读不到</span>
                  </template>
                </el-table-column>
                <el-table-column label="数据日期" width="100">
                  <template #default="{ row }">{{ row.data_date || '读不到' }}</template>
                </el-table-column>
                <el-table-column label="状态" width="86">
                  <template #default="{ row }">
                    <el-tag size="small" :type="row.is_pending ? 'warning' : 'success'" effect="plain">{{ row.status || '读不到' }}</el-tag>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </template>
        </div>
        <div v-if="goals.todos && goals.todos.length" class="goal-todos">
          <span class="tr-sub">待基线：</span>
          <el-tag v-for="(t, i) in goals.todos" :key="i" size="small" type="warning" effect="plain" class="goal-todo">
            {{ t.level }} {{ t.platform }}·{{ t.account }} 待基线（{{ t.reason }}）
          </el-tag>
        </div>
      </template>
    </el-card>

    <!-- 流量分析（老板 2026-12-20 15:10；需求 技术部门/需求-流量分析-20261220.md）：
         只读数据分析部门产出的 运营指挥部/数据/流量分析-<date>.json；不调模型、不现算分析指标、不直连平台。 -->
    <el-card v-if="ins" shadow="never" class="tr-card">
      <div class="tr-hd">
        <span class="tr-title">流量分析</span>
        <template v-if="ins.exists && ins.data">
          <span class="tr-meta">数据日期 {{ ins.data.date || ins.data_date || '读不到' }}</span>
          <span class="tr-meta">生成时刻 {{ ins.data.generated_at || '读不到' }}</span>
          <span class="tr-meta">读取时刻 {{ ins.read_at || ins.source?.read_at || '读不到' }}</span>
          <span class="tr-src" :title="ins.source?.path">源 {{ ins.source?.path || '读不到' }}</span>
        </template>
        <template v-else>
          <span class="tr-meta">数据日期 {{ ins.date || '读不到' }}｜读取时刻 {{ ins.read_at || ins.source?.read_at || '读不到' }}</span>
        </template>
      </div>

      <div v-if="ins.ok && !ins.exists" class="tr-empty">今日流量分析未生成</div>
      <el-alert v-else-if="!ins.ok" :title="(ins.message || '读不到') + '（' + (ins.error || '分析文件读不到') + '）'" type="warning" :closable="false" show-icon class="tr-alert" />
      <div v-else-if="!ins.data" class="tr-empty">今日流量分析未生成</div>
      <template v-else>
        <!-- 数据来源行 -->
        <div class="tr-source">
          源文件：{{ ins.source?.path || '读不到' }}｜读取时刻：{{ ins.read_at || '读不到' }}｜生成时刻：{{ data.generated_at || '读不到' }}｜时间窗：{{ windowText }}
        </div>

        <!-- ① 总览 -->
        <div class="tr-sec-label">总览 <span class="tr-sub">（数据来自文件 overview；null 写「读不到」，不写 0）</span></div>
        <div class="tr-ov-grid">
          <div class="tr-ov-item">
            <div class="tr-ov-k">发文</div>
            <div class="tr-ov-v">
              <template v-if="entries(ov.posts).length"><span v-for="[k, v] in entries(ov.posts)" :key="'p-' + k" class="tr-kv">{{ k }} <b>{{ valOrUnreadable(v) }}</b></span></template>
              <span v-else class="tr-unread">读不到</span>
            </div>
          </div>
          <div class="tr-ov-item">
            <div class="tr-ov-k">展现</div>
            <div class="tr-ov-v">
              <template v-if="entries(ov.impressions).length"><span v-for="[k, v] in entries(ov.impressions)" :key="'i-' + k" class="tr-kv">{{ k }} <b>{{ valOrUnreadable(v) }}</b></span></template>
              <span v-else class="tr-unread">读不到</span>
            </div>
          </div>
          <div class="tr-ov-item">
            <div class="tr-ov-k">阅读</div>
            <div class="tr-ov-v">
              <template v-if="entries(ov.reads).length"><span v-for="[k, v] in entries(ov.reads)" :key="'r-' + k" class="tr-kv">{{ k }} <b>{{ valOrUnreadable(v) }}</b></span></template>
              <span v-else class="tr-unread">读不到</span>
            </div>
          </div>
          <div class="tr-ov-item">
            <div class="tr-ov-k">播放</div>
            <div class="tr-ov-v">
              <template v-if="entries(ov.plays).length"><span v-for="[k, v] in entries(ov.plays)" :key="'pl-' + k" class="tr-kv">{{ k }} <b>{{ valOrUnreadable(v) }}</b></span></template>
              <span v-else class="tr-unread">读不到</span>
            </div>
          </div>
          <div class="tr-ov-item">
            <div class="tr-ov-k">CTR 中位</div>
            <div class="tr-ov-v">
              <template v-if="entries(ov.ctr_median).length"><span v-for="[k, v] in entries(ov.ctr_median)" :key="'c-' + k" class="tr-kv">{{ k }} <b>{{ pctOrUnreadable(v) }}</b></span></template>
              <span v-else class="tr-unread">读不到</span>
            </div>
          </div>
          <div class="tr-ov-item">
            <div class="tr-ov-k">粉丝</div>
            <div class="tr-ov-v">
              <template v-if="entries(ov.followers).length"><span v-for="[k, v] in entries(ov.followers)" :key="'f-' + k" class="tr-kv">{{ k }} <b>{{ valOrUnreadable(v) }}</b></span></template>
              <span v-else class="tr-unread">读不到</span>
            </div>
          </div>
          <div class="tr-ov-item tr-ov-wide">
            <div class="tr-ov-k">收入与缺口</div>
            <div class="tr-ov-v">
              <template v-if="ov.money && typeof ov.money === 'object'">
                <span class="tr-kv">可提现 <b>{{ moneyVal(ov.money.available_cny) }}</b></span>
                <span class="tr-kv">距目标缺口 <b>{{ moneyVal(ov.money.gap_to_goal_cny) }}</b></span>
                <span class="tr-kv">目标 <b>{{ moneyVal(ov.money.target_cny) }}</b></span>
              </template>
              <span v-else class="tr-unread">读不到</span>
            </div>
          </div>
        </div>
        <div class="tr-meta-line">总览读数时刻 {{ ov.read_at || '读不到' }}</div>

        <!-- ② 成果分析 -->
        <div class="tr-sec-label">成果分析 <span class="tr-sub">（事实区；数据来自文件，页面不现算指标）</span></div>

        <div class="tr-sub-label">14 天趋势 <span class="tr-sub">（按平台·账号分线；快手为播放，其余为阅读）</span></div>
        <div v-if="trendRows.length">
          <div ref="trendEl" class="tr-chart"></div>
        </div>
        <div v-else class="tr-empty-inline">读不到</div>

        <div class="tr-sub-label">分账号表</div>
        <div v-if="accountRows.length" class="tr-table-wrap">
          <el-table :data="accountRows" size="small" border style="width: 100%">
            <el-table-column label="平台·账号" min-width="150" show-overflow-tooltip>
              <template #default="{ row }">{{ row.platform }}·{{ row.account }}</template>
            </el-table-column>
            <el-table-column label="发文" width="70" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.posts) }}</template>
            </el-table-column>
            <el-table-column label="展现" width="90" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.impressions) }}</template>
            </el-table-column>
            <el-table-column label="阅读" width="90" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.reads) }}</template>
            </el-table-column>
            <el-table-column label="24h 中位阅读" width="120" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.median_24h_reads) }}</template>
            </el-table-column>
            <el-table-column label="前 7 日中位" width="110" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.prev7d_median) }}</template>
            </el-table-column>
            <el-table-column label="环比" width="100" align="right">
              <template #default="{ row }"><span :class="deltaClass(row.delta_pct)">{{ fmtPct(row.delta_pct) }}</span></template>
            </el-table-column>
          </el-table>
        </div>
        <div v-else class="tr-empty-inline">读不到</div>

        <div class="tr-sub-label">爆款榜 Top10 <span class="tr-sub">（爆款判定与样本量以文件为准）</span></div>
        <div v-if="topPosts.length" class="tr-table-wrap">
          <el-table :data="topPosts" size="small" border style="width: 100%">
            <el-table-column prop="date" label="日期" width="95" />
            <el-table-column label="平台·账号" width="130" show-overflow-tooltip>
              <template #default="{ row }">{{ row.platform }}·{{ row.account }}</template>
            </el-table-column>
            <el-table-column prop="slot" label="档位" width="66" />
            <el-table-column prop="title" label="标题" min-width="230" show-overflow-tooltip />
            <el-table-column prop="published_at" label="发布时刻" width="150" />
            <el-table-column label="展现" width="80" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.impressions) }}</template>
            </el-table-column>
            <el-table-column label="阅读" width="80" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.reads) }}</template>
            </el-table-column>
            <el-table-column label="播放" width="80" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.plays) }}</template>
            </el-table-column>
            <el-table-column label="CTR" width="82" align="right">
              <template #default="{ row }">{{ pctOrUnreadable(row.ctr) }}</template>
            </el-table-column>
            <el-table-column prop="topic_class" label="分类" width="110" show-overflow-tooltip />
            <el-table-column label="标记" min-width="110" show-overflow-tooltip>
              <template #default="{ row }">{{ flagsText(row.flags) }}</template>
            </el-table-column>
          </el-table>
        </div>
        <div v-else class="tr-empty-inline">读不到</div>

        <div class="tr-sub-label">爆款因素表 <span class="tr-sub">（只做描述，不做因果；n&lt;5 标样本不足）</span></div>
        <div v-if="factorRows.length" class="tr-table-wrap">
          <el-table :data="factorRows" size="small" border style="width: 100%">
            <el-table-column prop="factor" label="因素" min-width="150" show-overflow-tooltip />
            <el-table-column label="有：n" width="80" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.has?.n) }}</template>
            </el-table-column>
            <el-table-column label="有：中位阅读" width="110" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.has?.median_reads) }}</template>
            </el-table-column>
            <el-table-column label="无：n" width="80" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.none?.n) }}</template>
            </el-table-column>
            <el-table-column label="无：中位阅读" width="110" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.none?.median_reads) }}</template>
            </el-table-column>
            <el-table-column label="提升" width="96" align="right">
              <template #default="{ row }">{{ fmtPct(row.lift_pct) }}</template>
            </el-table-column>
            <el-table-column label="备注" min-width="150" show-overflow-tooltip>
              <template #default="{ row }">
                <el-tag v-if="/样本不足/.test(row.note || '')" size="small" type="warning">样本不足</el-tag>
                <span class="tr-note">{{ row.note || '' }}</span>
              </template>
            </el-table-column>
          </el-table>
        </div>
        <div v-else class="tr-empty-inline">读不到</div>

        <!-- ③ 闭环反馈 -->
        <div class="tr-sec-label">闭环反馈 <span class="tr-sub">（采纳台账来自 建议采纳.jsonl，前后对比由数据生成器计算；不编造）</span></div>
        <div class="tr-loop-sum">
          采纳率（按台账 adopted 统计）：
          <b v-if="loopStats">{{ loopStats.adopted }}/{{ loopStats.decided }}（{{ loopStats.rate }}）</b>
          <span v-else class="tr-unread">读不到</span>
        </div>
        <div v-if="loopRows.length" class="tr-table-wrap">
          <el-table :data="loopRows" size="small" border style="width: 100%">
            <el-table-column prop="id" label="编号" width="130" show-overflow-tooltip />
            <el-table-column prop="date" label="日期" width="95" />
            <el-table-column prop="target" label="对象" min-width="140" show-overflow-tooltip />
            <el-table-column prop="action" label="建议动作" min-width="200" show-overflow-tooltip />
            <el-table-column prop="source" label="来源" min-width="150" show-overflow-tooltip />
            <el-table-column label="是否采纳" width="95">
              <template #default="{ row }">
                <el-tag size="small" :type="row.adopted === true ? 'success' : row.adopted === false ? 'info' : 'warning'" effect="plain">{{ row.adopted === true ? '已采纳' : row.adopted === false ? '未采纳' : '读不到' }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="adopted_batch" label="生效批次" width="105">
              <template #default="{ row }">{{ row.adopted_batch || '读不到' }}</template>
            </el-table-column>
            <el-table-column label="采纳前中位" width="105" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.before_median) }}</template>
            </el-table-column>
            <el-table-column label="采纳后中位" width="105" align="right">
              <template #default="{ row }">{{ valOrUnreadable(row.after_median) }}</template>
            </el-table-column>
            <el-table-column label="前后环比" width="95" align="right">
              <template #default="{ row }"><span :class="deltaClass(row.delta_pct)">{{ fmtPct(row.delta_pct) }}</span></template>
            </el-table-column>
            <el-table-column prop="status" label="状态" width="105">
              <template #default="{ row }">{{ row.status || '读不到' }}</template>
            </el-table-column>
            <el-table-column prop="note" label="备注" min-width="140" show-overflow-tooltip>
              <template #default="{ row }">{{ row.note || '' }}</template>
            </el-table-column>
          </el-table>
        </div>
        <div v-else class="tr-empty-inline">读不到</div>

        <!-- ④ 优化建议（建议区，不是事实；与事实区视觉分开） -->
        <div class="tr-sug-block">
          <div class="tr-sec-label">优化建议 <span class="tr-sub"><el-tag size="small" type="warning" effect="plain">建议，非事实</el-tag>（分区展示；每条带依据与样本量；不替代事实区）</span></div>
          <template v-if="sugGroups.length">
            <div v-for="g in sugGroups" :key="g.area" class="tr-sug-area">
              <div class="tr-sug-area-name">{{ g.area }}</div>
              <ol class="tr-sug-list">
                <li v-for="(s, i) in g.rows" :key="i">
                  <span class="tr-sug-rank">#{{ s.rank ?? i + 1 }}</span>
                  <span class="tr-sug-target">{{ s.target || '读不到' }}</span>
                  <span class="tr-sug-action">{{ s.action || '读不到' }}</span>
                  <span class="tr-sug-ev">依据：{{ s.evidence || '读不到' }}｜样本量 n={{ valOrUnreadable(s.sample_n) }}</span>
                </li>
              </ol>
            </div>
          </template>
          <div v-else class="tr-empty-inline">读不到</div>
        </div>

        <!-- ⑤ 读不到 / 未纳入 -->
        <div class="tr-unreadable">
          <span class="tr-sub">读不到／未纳入：</span>
          <template v-if="unreadable.length">
            <ul><li v-for="(u, i) in unreadable" :key="i">{{ u }}</li></ul>
          </template>
          <span v-else class="tr-unread">读不到</span>
        </div>

        <!-- 数据来源行（页脚再列一次） -->
        <div class="tr-source tr-source-foot">
          源文件：{{ ins.source?.path || '读不到' }}｜读取时刻：{{ ins.read_at || '读不到' }}｜生成时刻：{{ data.generated_at || '读不到' }}
        </div>
      </template>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api } from '../api'
import * as echarts from 'echarts'

const props = defineProps<{ date: string }>()
const loading = ref(false)
const err = ref('')
const ins = ref<any>(null)
const trendEl = ref<HTMLElement>()
let trendChart: echarts.ECharts | null = null

const data = computed<any>(() => (ins.value && ins.value.ok && ins.value.exists && ins.value.data) ? ins.value.data : null)
const goals = computed<any>(() => (ins.value && ins.value.goals) ? ins.value.goals : null)
const goalRows = computed<any[]>(() => Array.isArray(goals.value?.rows) ? goals.value.rows.filter(Boolean) : [])
const goalGroups = computed<any[]>(() => [
  { key: 'total', title: '总计', sub: '（L0 现金到手 / L0-T 总流量）', rows: goalRows.value.filter((r: any) => r.level === 'L0' || r.level === 'L0-T') },
  { key: 'platform', title: '平台', sub: '（L1）', rows: goalRows.value.filter((r: any) => r.level === 'L1') },
  { key: 'account', title: '账号', sub: '（L2）', rows: goalRows.value.filter((r: any) => r.level === 'L2') },
  { key: 'process', title: '过程指标', sub: '（L3；24h 每篇中位，不参与加总）', rows: goalRows.value.filter((r: any) => r.level === 'L3') },
])
const goalWindowText = computed<string>(() => {
  const w = goals.value?.window
  if (!w || typeof w !== 'object') return '读不到'
  return `${w.from || '读不到'}～${w.to || '读不到'}（${w.days ?? '读不到'} 天）`
})
const goalBaselineWindowText = computed<string>(() => {
  const w = goals.value?.baseline_window
  if (!w || typeof w !== 'object') return '读不到'
  return `${w.from || '读不到'}～${w.to || '读不到'}（${w.days ?? '读不到'} 天，读于 ${w.read_at || '读不到'}）`
})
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
function goalBaselineTitle(row: any): string {
  const b = row && row.baseline && typeof row.baseline === 'object' ? row.baseline : {}
  const w = b.window && typeof b.window === 'object' ? `${b.window.from || '?'}～${b.window.to || '?'}（${b.window.days ?? '?'} 天）` : '读不到'
  return `窗口 ${w}｜读数时刻 ${b.read_at || '读不到'}｜来源 ${b.source || '读不到'}`
}
const ov = computed<any>(() => (data.value && data.value.overview && typeof data.value.overview === 'object') ? data.value.overview : {})
const windowText = computed<string>(() => {
  const w = data.value?.window
  if (!w || typeof w !== 'object') return '读不到'
  return `${w.from || '读不到'}～${w.to || '读不到'}（${w.days ?? '读不到'} 天）`
})
const trendRows = computed<any[]>(() => Array.isArray(data.value?.trend) ? data.value.trend.filter(Boolean) : [])
const accountRows = computed<any[]>(() => Array.isArray(data.value?.accounts) ? data.value.accounts.filter(Boolean) : [])
const topPosts = computed<any[]>(() => Array.isArray(data.value?.top_posts) ? data.value.top_posts.filter(Boolean).slice(0, 10) : [])
const factorRows = computed<any[]>(() => Array.isArray(data.value?.hot_factors) ? data.value.hot_factors.filter(Boolean) : [])
const loopRows = computed<any[]>(() => Array.isArray(data.value?.closed_loop) ? data.value.closed_loop.filter(Boolean) : [])
const unreadable = computed<string[]>(() => Array.isArray(data.value?.unreadable) ? data.value.unreadable : [])
const loopStats = computed<any>(() => {
  const rows = loopRows.value
  if (!rows.length) return null
  const decided = rows.filter((r: any) => r.adopted === true || r.adopted === false)
  if (!decided.length) return null
  const adopted = decided.filter((r: any) => r.adopted === true).length
  return { adopted, decided: decided.length, rate: ((adopted / decided.length) * 100).toFixed(1) + '%' }
})
const AREAS = ['选题', '标题', '结构', '配图', '时段']
const sugRows = computed<any[]>(() => Array.isArray(data.value?.suggestions) ? data.value.suggestions.filter(Boolean) : [])
const sugGroups = computed<any[]>(() => {
  const groups: any[] = []
  for (const area of AREAS) {
    const rows = sugRows.value.filter((s: any) => String(s.area || '').trim() === area)
    if (rows.length) groups.push({ area, rows })
  }
  const rest = sugRows.value.filter((s: any) => !AREAS.includes(String(s.area || '').trim()))
  if (rest.length) groups.push({ area: '其他', rows: rest })
  return groups
})

function entries(o: any): [string, any][] {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return []
  return Object.entries(o)
}
function valOrUnreadable(v: any): string {
  if (v === null || v === undefined) return '读不到'
  if (typeof v === 'number') return Number.isFinite(v) ? v.toLocaleString() : '读不到'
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

function renderTrend() {
  const rows = trendRows.value
  if (!trendEl.value || !rows.length) return
  const dates = Array.from(new Set(rows.map((r: any) => String(r.date || '')).filter(Boolean))).sort()
  const seriesMap = new Map<string, Map<string, number | null>>()
  for (const r of rows) {
    if (!r || !r.date) continue
    const isKs = /快手/.test(String(r.platform || ''))
    const metric = isKs ? 'plays' : 'reads'
    const label = `${r.platform || '?'}${r.account ? '·' + r.account : ''}·${isKs ? '播放' : '阅读'}`
    const v = metric === 'plays' ? r.plays : r.reads
    if (!seriesMap.has(label)) seriesMap.set(label, new Map())
    seriesMap.get(label)!.set(String(r.date), (v === null || v === undefined) ? null : Number(v))
  }
  const series = Array.from(seriesMap.entries()).map(([name, m]) => ({
    name, type: 'line', smooth: false, connectNulls: false,
    data: dates.map((d: string) => m.has(d) ? m.get(d) : null),
  }))
  if (!trendChart) trendChart = echarts.init(trendEl.value)
  trendChart.setOption({
    tooltip: { trigger: 'axis' },
    legend: { type: 'scroll', bottom: 0, textStyle: { fontSize: 11 } },
    grid: { left: 48, right: 18, top: 20, bottom: 46 },
    xAxis: { type: 'category', data: dates, axisLabel: { fontSize: 10 } },
    yAxis: { type: 'value', axisLabel: { fontSize: 10 } },
    series,
  }, true)
  trendChart.resize()
}

async function load() {
  loading.value = true
  err.value = ''
  try {
    const q = props.date ? `?date=${encodeURIComponent(props.date)}` : ''
    ins.value = await api<any>(`/api/traffic-analysis${q}`)
    await nextTick()
    renderTrend()
  } catch (e: any) {
    ins.value = { ok: false, exists: true, message: '读不到', error: String(e.message || e) }
  } finally {
    loading.value = false
  }
}

onMounted(load)
watch(() => props.date, load)
onBeforeUnmount(() => { if (trendChart) { trendChart.dispose(); trendChart = null } })
</script>

<style scoped>
.tr-card { margin-bottom: 14px; border-left: 4px solid #409eff; }
.tr-hd { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.tr-title { font-weight: 700; font-size: 15px; }
.tr-meta { color: #606266; font-size: 12px; }
.tr-src { color: #909399; font-size: 12px; margin-left: auto; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.goals-card { border-left-color: #67c23a; }
.goal-lv { margin-right: 4px; }
.goal-num { font-variant-numeric: tabular-nums; }
.goal-todos { margin-top: 10px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.goal-todo { white-space: normal; max-width: 100%; }
.tr-empty { color: #909399; padding: 10px 2px; }
.tr-alert { margin: 6px 0; }
.tr-source { color: #909399; font-size: 12px; margin: 6px 0 10px; line-height: 1.5; word-break: break-all; }
.tr-source-foot { margin-top: 12px; border-top: 1px dashed #ebeef5; padding-top: 6px; }
.tr-sec-label { font-weight: 600; margin: 14px 0 6px; font-size: 13px; }
.tr-sub-label { font-weight: 600; margin: 10px 0 4px; font-size: 12px; color: #303133; }
.tr-sub { color: #909399; font-weight: 400; font-size: 12px; margin-left: 4px; }
.tr-ov-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
.tr-ov-item { border: 1px solid #ebeef5; border-radius: 6px; padding: 8px 10px; background: #fafafa; }
.tr-ov-wide { grid-column: 1 / -1; }
.tr-ov-k { color: #909399; font-size: 12px; margin-bottom: 4px; }
.tr-ov-v { display: flex; flex-wrap: wrap; gap: 10px; font-size: 12px; color: #606266; }
.tr-ov-v b { color: #303133; font-size: 13px; font-variant-numeric: tabular-nums; }
.tr-kv { white-space: nowrap; }
.tr-meta-line { color: #909399; font-size: 11px; margin-top: 5px; }
.tr-chart { height: 280px; width: 100%; }
.tr-table-wrap { overflow-x: auto; }
.tr-empty-inline { color: #909399; font-size: 12px; padding: 4px 0; }
.tr-unread { color: #909399; }
.tr-note { color: #909399; font-size: 12px; margin-left: 4px; }
.tr-loop-sum { font-size: 12px; color: #606266; margin: 4px 0 6px; }
.tr-sug-block { margin-top: 16px; padding: 10px 12px; background: #fdf6ec; border-left: 3px solid #e6a23c; border-radius: 4px; }
.tr-sug-block .tr-sec-label { margin-top: 0; }
.tr-sug-area { margin-top: 8px; }
.tr-sug-area-name { font-weight: 600; font-size: 12px; color: #7a5a12; margin-bottom: 2px; }
.tr-sug-list { margin: 0; padding-left: 18px; font-size: 12px; color: #5c4a1e; line-height: 1.7; }
.tr-sug-rank { font-weight: 600; margin-right: 4px; }
.tr-sug-target { font-weight: 600; margin-right: 4px; }
.tr-sug-action { margin-right: 4px; }
.tr-sug-ev { color: #8c6d1f; display: inline-block; }
.tr-unreadable { margin-top: 12px; font-size: 12px; color: #909399; }
.tr-unreadable ul { margin: 4px 0 0; padding-left: 18px; }
.tr-card .up { color: #67c23a; }
.tr-card .down { color: #f56c6c; }
@media (max-width: 640px) {
  .tr-ov-grid { grid-template-columns: 1fr; }
  .tr-src { white-space: normal; }
  .tr-hd { gap: 6px; }
  .tr-chart { height: 240px; }
}
</style>
