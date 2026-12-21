<template>
  <div v-loading="loading">
    <el-alert v-if="err" :title="err" type="error" show-icon :closable="false" />

    <el-card shadow="never" class="cm">
      <div class="cm-hd">
        <span class="cm-title">评论互动 · {{ date }}</span>
        <span class="cm-sum" v-if="d">
          作品 {{ d.summary.works }} 档｜有评论 {{ d.summary.with_comments }} 档｜
          新增评论 {{ d.summary.comments_new === null ? '读不到' : d.summary.comments_new }}｜
          我方已回 {{ d.summary.replied === null ? '读不到' : d.summary.replied }}／{{ d.summary.threads === null ? '读不到' : d.summary.threads }}（回复率
          {{ d.summary.reply_rate === null ? '读不到' : (d.summary.reply_rate * 100).toFixed(0) + '%' }}）｜
          对方再接话 {{ d.summary.followup === null ? '读不到' : d.summary.followup }}｜读不到 {{ d.summary.unreadable }} 档
          <template v-if="d.summary.pending">｜待抓取 {{ d.summary.pending }} 档</template>
          <template v-if="d.summary.reply_unknown">｜回复身份未知 {{ d.summary.reply_unknown }} 条</template>
        </span>
        <span class="cm-now">抓取件 {{ d?.at || '无' }}</span>
      </div>

      <el-alert v-if="d && !d.ok" type="warning" :closable="false" show-icon class="cm-warn"
        title="今天还没有可用的评论抓取件：下面的每一档都是「读不到」，不是 0 条评论。" />
      <div v-if="d && d.alt_accounts && !d.alt_accounts.configured" class="cm-warn-line">
        {{ d.alt_accounts.note }}
      </div>

      <el-table :data="d?.rows || []" size="small" class="cm-tb" empty-text="没有数据">
        <el-table-column label=" " width="42" align="center">
          <template #default="{ row }">
            <span class="sym" :class="{ warn: row.sym === '▶' || row.sym === '…', bad: row.sym === '?' }">{{ row.sym }}</span>
          </template>
        </el-table-column>
        <el-table-column label="平台·账号" width="150">
          <template #default="{ row }">
            <b>{{ row.platform }}</b><span v-if="row.account">·{{ row.account }}</span>
            <div class="muted">{{ row.work.slot }}</div>
          </template>
        </el-table-column>
        <el-table-column label="作品" min-width="240">
          <template #default="{ row }">
            <div class="ttl">{{ row.work.title }}</div>
            <div class="muted">{{ row.gid }}</div>
          </template>
        </el-table-column>
        <el-table-column label="新增评论" width="88" align="center">
          <template #default="{ row }">
            <span v-if="row.status === 'pending'" class="pending">待抓取</span>
            <span v-else-if="row.comments_new === null" class="pending">读不到</span>
            <b v-else>{{ row.comments_new }}</b>
            <div class="muted" v-if="row.comments_total !== null">
              总 {{ row.comments_total }}<el-tooltip v-if="row.basis_type && row.basis_type !== 'read'"
                :content="basisText(row)" placement="top">
                <span class="bt" :class="row.basis_type">{{ row.basis_type === 'inferred' ? '*' : '†' }}</span>
              </el-tooltip>
            </div>
            <div class="muted bt-word" v-if="row.basis_type && row.basis_type !== 'read'">
              {{ basisWord(row) }}
            </div>
          </template>
        </el-table-column>
        <el-table-column label="评论原文（作者已脱敏）" min-width="320">
          <template #default="{ row }">
            <div v-if="row.status === 'pending'" class="pending">待抓取：{{ row.why }}</div>
            <div v-else-if="row.status !== 'ok'" class="pending">读不到：{{ row.why }}</div>
            <div v-else-if="row.count_only" class="inferred">
              仅读到评论数 {{ row.comments_total ?? '读不到' }} 条；评论原文和回复情况未接入，不按 0 计
            </div>
            <div v-else-if="!row.thread.length && row.basis_type === 'inferred'" class="inferred">
              推断 0 条（<b>没有直读</b>）：{{ row.basis || row.why }}
            </div>
            <div v-else-if="!row.thread.length" class="muted">到读数时刻 0 条评论——是「读过、真没有」，不是读不到</div>
            <div v-for="(c, i) in row.thread.slice(0, 6)" :key="i" class="cmt">
              <span class="who">{{ c.author_masked }}</span>
              <span class="at">{{ c.at }}</span>
              <span class="txt">{{ c.text }}</span>
              <el-tag v-if="c.replied_by_us" size="small" type="success" effect="plain">我方已回</el-tag>
              <el-tag v-else-if="c.replied_unknown" size="small" type="info" effect="plain">有回复·身份未知</el-tag>
              <el-tag v-else-if="c.replied && c.reply_is_alt" size="small" type="info" effect="plain">仅小号回（不计回复率）</el-tag>
              <el-tag v-else size="small" type="warning" effect="plain">未回</el-tag>
              <el-tag v-if="c.followup" size="small" type="danger" effect="plain">对方再接话</el-tag>
            </div>
            <div v-if="row.thread.length > 6" class="muted">……另有 {{ row.thread.length - 6 }} 条</div>
          </template>
        </el-table-column>
        <el-table-column label="已回／回复率" width="110" align="center">
          <template #default="{ row }">
            <span v-if="row.status === 'pending'" class="pending">待抓取</span>
            <span v-else-if="row.reply_rate === null" class="pending">读不到</span>
            <template v-else>
              <b>{{ row.replied }}</b><span class="muted">/{{ row.thread.length }}</span>
              <div class="muted">{{ (row.reply_rate * 100).toFixed(0) }}%</div>
            </template>
          </template>
        </el-table-column>
        <el-table-column label="再接话" width="80" align="center">
          <template #default="{ row }">
            <span v-if="row.followup === null" class="pending">读不到</span>
            <b v-else :class="{ bad: row.followup > 0 }">{{ row.followup }}</b>
          </template>
        </el-table-column>
        <el-table-column label="连续零回复（天）" width="130" align="center">
          <template #default="{ row }">
            <span v-if="row.zero_reply_days === null" class="pending" :title="row.zero_reply_note">不可判定</span>
            <b v-else :class="{ bad: row.zero_reply_days >= 2 }">{{ row.zero_reply_days }}</b>
          </template>
        </el-table-column>
        <el-table-column label="源" width="150">
          <template #default="{ row }">
            <div v-if="!row.sources.length" class="pending">无源（读不到）</div>
            <a v-for="(s, i) in row.sources" :key="i" class="src" @click="showSrc(row)">{{ s.path.split('/').pop() }}</a>
            <div class="muted" v-if="row.sources.length">{{ row.sources[0].read_at }}</div>
          </template>
        </el-table-column>
      </el-table>

      <div class="cm-foot">
        数据只来自盘上抓取件（运营指挥部/state/comments-{{ date }}.json），页面不直连平台；
        「读不到」与「0 条评论」是两件事，读不到一律如实写、不落 0。回复率只算我方主号回的，小号不计。
      </div>
    </el-card>

    <el-card shadow="never" class="cm">
      <div class="cm-hd">
        <span class="cm-title">互动待发箱（只读） · {{ date }}</span>
        <span class="cm-sum" v-if="ob">
          共 {{ ob.counts.total }} 条｜待发 {{ ob.counts.queued }}｜转人工 {{ ob.counts.manual_review }}｜已发 {{ ob.counts.sent }}｜作废 {{ ob.counts.voided }}
        </span>
        <span class="cm-now">只读盘上文件 · 无发送按钮 · 不直连平台</span>
      </div>
      <el-alert v-if="obErr || (ob && !ob.ok)" type="warning" :closable="false" show-icon class="cm-warn"
        :title="`待发箱读不到：${obErr || (ob && ob.error) || '未知原因'}`" />
      <el-alert v-else-if="ob && ob.bad_lines" type="warning" :closable="false" show-icon class="cm-warn"
        :title="`待发箱有 ${ob.bad_lines} 行坏 JSON 读不出（其余行照常展示）`" />
      <div v-if="ob && ob.ok && !ob.rows.length" class="muted">
        今日待发箱 0 条（已跑过头条评论抓取；确无命中入箱的评论）——这不是读不到。
      </div>
      <el-table :data="ob?.rows || []" size="small" class="cm-tb" empty-text="没有待发箱条目">
        <el-table-column label="平台·账号" width="150">
          <template #default="{ row }"><b>{{ row.platform }}</b>·{{ row.account }}</template>
        </el-table-column>
        <el-table-column label="标题" min-width="190">
          <template #default="{ row }">
            <div class="ttl">{{ row.title }}</div>
            <div class="muted">{{ row.gid }}</div>
          </template>
        </el-table-column>
        <el-table-column label="评论原文" min-width="240">
          <template #default="{ row }">
            <div class="muted">{{ row.target.author || '（无署名）' }} · {{ row.target.comment_at }}</div>
            <div>{{ row.target.text }}</div>
          </template>
        </el-table-column>
        <el-table-column label="分类" width="118">
          <template #default="{ row }">
            <el-tag size="small" :type="row.class === 'normal' ? 'success' : (row.class === 'manual_review' ? 'warning' : 'info')">
              {{ row.class }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="候选回复" min-width="230">
          <template #default="{ row }">
            <template v-if="row.candidate_reply">
              <div>{{ row.candidate_reply.text }}</div>
              <div class="muted">话术 #{{ row.candidate_reply.script_id }} · {{ String(row.candidate_reply.sha256 || '').slice(0, 8) }}</div>
            </template>
            <span v-else class="pending">无候选（转人工）</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'queued' ? 'primary' : (row.status === 'manual_review' ? 'warning' : (row.status === 'sent' ? 'success' : 'info'))">
              {{ statusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="原因" min-width="170">
          <template #default="{ row }"><span class="muted">{{ row.reason || '—' }}</span></template>
        </el-table-column>
        <el-table-column label="时间" width="156">
          <template #default="{ row }"><span class="muted">{{ row.created_at }}</span></template>
        </el-table-column>
      </el-table>
      <div class="cm-foot">
        {{ ob?.foot || '只读待发箱：页面无发送按钮、不直连平台；人工到平台手发后用脚本 --mark-sent 回填。' }}
      </div>
    </el-card>

    <el-drawer v-model="drawer" :title="drawerTitle" size="42%">
      <pre class="json">{{ JSON.stringify(drawerPayload, null, 2) }}</pre>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { api } from '../api'

const props = defineProps<{ date: string }>()
const loading = ref(false)
const err = ref('')
const d = ref<any>(null)
const ob = ref<any>(null)
const obErr = ref('')
const drawer = ref(false)
const drawerTitle = ref('')
const drawerPayload = ref<any>(null)

function basisText(row: any) {
  return row.basis || row.why || '（没有写明成立条件）'
}
function basisWord(row: any) {
  if (row.basis_type === 'inferred') return '推断'
  if (row.basis_type === 'count_only') return '仅条数'
  return ''
}

function statusLabel(s: any) {
  if (s === 'queued') return '待发'
  if (s === 'manual_review') return '转人工'
  if (s === 'sent') return '已发'
  if (s === 'voided') return '作废'
  return s || '读不到'
}

function showSrc(row: any) {
  drawerTitle.value = `${row.platform}·${row.account}｜${row.gid} 的来源`
  drawerPayload.value = {
    作品: row.work,
    抓取件: row.sources,
    状态: row.status,
    依据类型: row.basis_type || '—',
    依据: row.basis || '—',
    判词: row.why || '—',
    回复率口径: '我方主号已回条数 / 读者评论条数；小号回话不计入',
    连续零回复: row.zero_reply_days === null ? row.zero_reply_note : `${row.zero_reply_days} 天`,
  }
  drawer.value = true
}

async function load() {
  loading.value = true; err.value = ''; obErr.value = ''
  try {
    d.value = await api<any>(`/api/comments?date=${props.date}`)
  } catch (e: any) { err.value = String(e.message || e) }
  try {
    ob.value = await api<any>(`/api/comment-outbox?date=${props.date}`)
  } catch (e: any) { obErr.value = String(e.message || e) } finally { loading.value = false }
}
onMounted(load)
watch(() => props.date, load)
</script>

<style scoped>
.sym { font-weight: 700; font-variant-numeric: tabular-nums; }
.sym.warn { color: #e6a23c; }
.sym.bad { color: #909399; }
.cm { margin-bottom: 12px; }
.cm-hd { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
.cm-title { font-size: 16px; font-weight: 700; }
.cm-sum { color: #606266; }
.cm-now { margin-left: auto; color: #909399; font-size: 12px; }
.cm-warn { margin: 6px 0; }
.cm-warn-line { color: #e6a23c; font-size: 12px; margin: 4px 0 8px; }
.cm-tb { margin-top: 6px; }
.muted { color: #909399; font-size: 12px; }
.pending { color: #e6a23c; }
.bt { color: #b1b3b8; cursor: help; margin-left: 2px; font-size: 12px; }
.bt.inferred { color: #b1b3b8; }
.bt.count_only { color: #c8a06a; }
.bt-word { font-size: 11px; color: #b1b3b8; }
.inferred { color: #8a6d3b; font-size: 12px; background: #fdf6ec; padding: 2px 4px; border-radius: 3px; }
.bad { color: #f56c6c; }
.ttl { font-weight: 600; }
.cmt { padding: 2px 0; border-bottom: 1px dashed #ebeef5; }
.cmt .who { font-weight: 600; margin-right: 6px; }
.cmt .at { color: #909399; font-size: 12px; margin-right: 6px; }
.cmt .txt { margin-right: 6px; }
.src { margin-right: 6px; cursor: pointer; color: #409eff; font-size: 12px; }
.cm-foot { margin-top: 8px; color: #909399; font-size: 12px; }
.json { white-space: pre-wrap; font-size: 12px; }
</style>
