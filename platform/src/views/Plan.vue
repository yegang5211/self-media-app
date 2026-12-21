<template>
  <div v-loading="loading">
    <el-alert v-if="err" :title="err" type="error" show-icon :closable="false" />

    <!-- 今日台次表：排期（计划）＋状态（从放行单事件推导），一张表看完「几点、谁、发什么、箱几时建、发到哪」
         COO 2026-12-14 12:4x：老板要在 web 上直接看排期，不再问「今天有没有这一档」。 -->
    <el-card shadow="never" class="plan-card">
      <div class="hd">
        <b>{{ date }} 排期</b>
        <span class="sum" v-if="rel">
          {{ rel.summary.line }}｜已发 {{ rel.summary.published }}｜待发 {{ rel.summary.pending }}｜
          过档未发 {{ rel.summary.overdue }}｜作废 {{ rel.summary.cancelled }}｜已改期 {{ rel.summary.rescheduled }}｜
          退回 {{ rel.summary.back_to_draft }}｜缺稿 {{ rel.summary.missing }}｜存疑 {{ rel.summary.suspect || 0 }}
        </span>
        <span class="now" v-if="rel">现读 {{ rel.now }}</span>
      </div>
      <div class="src" v-if="rel">
        排期文件 <code>{{ schedPath }}</code>
        <span v-if="rel.summary.reconcile && !rel.summary.reconcile.ok" class="unbal">
          ｜{{ rel.summary.reconcile.msg }}（台次数与门判不一致，看下行逐档）
        </span>
        <!-- 各状态相加必须等于总档数（老板 2026-12-13 亲自行算过：5 档纸面、4+0+0+0=4）。
             这里现算一次：不相等就明写差多少，页面不替接口圆数。 -->
        <span v-if="rel.summary.suspect" class="unbal">
          ｜存疑 {{ rel.summary.suspect }} 档：单内改期日期不可信，今天还没定论（既不是缺稿、也不是已改期），点明细看原文 date
        </span>
        <span v-if="rescheduledRows.length" class="moved">
          ｜另有 {{ rescheduledRows.length }} 档已改期、不在今天：{{ rescheduledRows.map((r:any)=>r.slot+' '+r.state_label+(r.moved_to ? '→'+r.moved_to : '')).join('、') }}
        </span>
        <span v-if="!balanced" class="unbal">
          ｜各状态相加 {{ stateSum }} ≠ 总 {{ rel.summary.total }}，差 {{ stateSum - rel.summary.total }}（已报技术团队；在那之前以逐档为准）
        </span>
      </div>

      <el-table :data="tableRows" size="small" border class="plan-table">
        <el-table-column prop="slot" label="时刻" width="72" />
        <el-table-column label="平台·账号" width="180" show-overflow-tooltip>
          <template #default="{ row }">
            {{ row.platform }}<span v-if="acctOf(row)">·{{ acctOf(row) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="genre" label="体裁" width="120" show-overflow-tooltip />
        <el-table-column label="题目" min-width="260" show-overflow-tooltip>
          <template #default="{ row }">
            <a v-if="row.links?.public" :href="row.links.public" target="_blank" @click.stop>{{ row.title }}</a>
            <span v-else>{{ row.title }}</span>
            <el-tag v-if="row.extra" size="small" type="info" class="mini">补发</el-tag>
            <el-tag v-if="row.manual" size="small" type="warning" class="mini">需本人动手</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="window" label="建箱窗" width="150" show-overflow-tooltip />
        <el-table-column label="谁发" width="150" show-overflow-tooltip>
          <template #default="{ row }">
            <span>{{ row.who || '未写' }}</span>
            <el-tag v-if="row.publish_mode" size="small" effect="plain" class="mini mode">{{ row.publish_mode }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="150">
          <template #default="{ row }">
            <el-tag :type="row.tone" effect="dark">{{ row.state_label }}</el-tag>
            <div v-if="row.freshness" class="freshness" :class="row.freshness.state">
              读于 {{ row.read_at ? String(row.read_at).slice(11, 19) : '读不到' }}（{{ row.freshness.label }}）
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="published_at" label="发布时刻" width="152" />
      </el-table>
      <div class="foot">
        这张表＝排期（时刻／账号／体裁／建箱窗／谁发）＋放行单事件推导出的状态。两处对不上时不猜，以平台实读为准；
        状态看不明白的，去「发布清单」点那一行看「凭什么判成这个状态」。
      </div>
    </el-card>

    <!-- 接下来几天：排期是每晚 22:30 才落次日，没落盘就明说「还没排」，不拿空白当「没有档」 -->
    <el-card shadow="never" class="future-card">
      <div class="hd">
        <b>接下来几天</b>
        <span class="tip">次日排期每晚 22:30 落盘；下面写着「未落盘」就是还没排，不是没档</span>
      </div>
      <div class="days">
        <div v-for="d in future" :key="d.date" class="day">
          <div class="day-hd">
            <b>{{ d.date }}</b>
            <el-tag size="small" :type="d.ok ? 'success' : 'info'">{{ d.ok ? d.rows.length + ' 档' : '排期未落盘' }}</el-tag>
          </div>
          <div class="day-src">{{ d.source }}</div>
          <div v-if="d.ok" class="day-rows">
            <div v-for="(r, i) in d.rows" :key="i" class="drow">
              <span class="t">{{ r.time }}<template v-if="r.win_end">–{{ r.win_end }}</template></span>
              <span class="p">{{ r.platform || '' }}{{ r.account ? '·' + r.account : '' }}</span>
              <span class="g">{{ r.genre }}</span>
              <span class="w">建箱 {{ r.window || '未写' }}</span>
            </div>
          </div>
          <div v-else class="day-empty">
            还没排档。{{ d.error }}
          </div>
        </div>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { api } from '../api'

const props = defineProps<{ date: string }>()
const rel = ref<any>(null)
const schedPath = ref('')
const future = ref<any[]>([])
const loading = ref(false)
const err = ref('')

// 各状态相加必须等于总档数：接口自己先算一遍，页面再算一遍，不相等就当红字摆出来
const stateSum = computed(() => {
  const s = rel.value?.summary
  if (!s) return 0
  // T-075（COO 2026-12-14 12:4x）：**已改期不在当天台次里**（接口已把这种行从 rows 撤出），
  // 求和时不含 rescheduled，否则永远差 1——这一步以接口的 state_sum 为准，页面不自己另立口径。
  if (s.state_sum && typeof s.state_sum.sum === 'number') return s.state_sum.sum
  return ['published', 'pending', 'overdue', 'cancelled', 'back_to_draft', 'missing', 'failed']
    .reduce((a, k) => a + (s[k] || 0), 0)
})
const balanced = computed(() => {
  const s = rel.value?.summary
  if (!s) return true
  return stateSum.value === s.total
})

// 已改期的档不在今天屏上（老板 2026-12-13 定），单列一句「改到哪天」；
// 只认带时刻的行：接口 13:1x 那次修复曾吐过 14 条无时刻假行，假行不摆上屏。
const isSlotRow = (r: any) => /^\d{1,2}:\d{2}$/.test(String(r?.slot || '').trim())
const rescheduledRows = computed<any[]>(() => (rel.value?.rows || []).filter((r: any) => isSlotRow(r) && r.state === 'rescheduled'))
const tableRows = computed<any[]>(() => (rel.value?.rows || []).filter((r: any) => isSlotRow(r) && r.state !== 'rescheduled'))

function shift(d: string, n: number) {
  const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}
function acctOf(row: any) {
  const a = String(row.account || '')
  const p = String(row.platform || '')
  if (!a) return ''
  if (a.startsWith(p + '·')) return a.slice(p.length + 1)
  if (a === p) return ''
  return a.replace(/^(头条|快手|公众号|抖音|小红书)·/, '')
}

async function load() {
  loading.value = true; err.value = ''
  try {
    const r = await api<any>(`/api/release?date=${props.date}`)
    rel.value = r
    const src = (r.sources || []).find((s: any) => /排期-/.test(s.path || ''))
    schedPath.value = src?.path || `运营指挥部/排期-${props.date}.md`
    const days = [shift(props.date, 1), shift(props.date, 2), shift(props.date, 3)]
    future.value = await Promise.all(days.map(async dd => {
      const path = `运营指挥部/排期-${dd}.md`
      // 排期文件不存在时接口回 404（不是错误，是「还没排」），别把它当异常弹到页面上
      const res = await fetch(`/api/schedule?date=${dd}`)
      if (res.status === 404) return { date: dd, ok: false, rows: [], source: path, error: '排期文件还没生成。' }
      if (!res.ok) throw new Error(`/api/schedule?date=${dd} → HTTP ${res.status}`)
      const s = await res.json()
      return {
        date: dd, ok: !!s.ok, rows: s.rows || [],
        source: (s.source && s.source.path) || path,
        error: s.ok ? '' : '排期文件还没生成。',
      }
    }))
  } catch (e: any) { err.value = String(e.message || e) } finally { loading.value = false }
}
onMounted(load)
watch(() => props.date, load)
</script>

<style scoped>
.hd { display: flex; gap: 14px; align-items: baseline; margin-bottom: 6px; flex-wrap: wrap; }
.hd b { font-size: 15px; }
.sum { color: #303133; font-size: 13px; }
.now { color: #909399; font-size: 12px; margin-left: auto; }
.src { color: #909399; font-size: 12px; margin-bottom: 8px; }
.src code { background: #f2f3f5; padding: 0 4px; border-radius: 3px; }
.unbal { color: #e6a23c; }
.moved { color: #909399; }
.mini { margin-left: 4px; }
.mode { margin-left: 4px; }
.freshness { font-size: 11px; color: #909399; line-height: 1.4; margin-top: 2px; }
.freshness.fresh { color: #67c23a; }
.freshness.aging { color: #e6a23c; }
.freshness.stale, .freshness.unknown { color: #f56c6c; }
.plan-table { margin-bottom: 6px; }
.foot { color: #909399; font-size: 12px; line-height: 1.6; }
a { color: #409eff; text-decoration: none; }
.future-card { margin-top: 12px; }
.tip { color: #606266; font-size: 12px; }
.days { display: flex; gap: 12px; flex-wrap: wrap; }
.day { flex: 1 1 300px; border: 1px solid #ebeef5; border-radius: 4px; padding: 8px 10px; }
.day-hd { display: flex; gap: 8px; align-items: center; margin-bottom: 4px; }
.day-src { color: #a8abb2; font-size: 11px; margin-bottom: 6px; word-break: break-all; }
.drow { font-size: 12px; line-height: 1.9; border-bottom: 1px dashed #f0f2f5; display: flex; gap: 8px; }
.drow .t { color: #303133; font-weight: 600; width: 92px; flex: none; }
.drow .p { color: #409eff; width: 96px; flex: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.drow .g { color: #606266; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.drow .w { color: #909399; flex: none; }
.day-empty { color: #c0c4cc; font-size: 12px; line-height: 1.7; }
</style>
