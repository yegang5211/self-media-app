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
            <span class="sym" :class="{ warn: row.sym === '▶', bad: row.sym === '?' }">{{ row.sym }}</span>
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
            <span v-if="row.comments_new === null" class="pending">读不到</span>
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
            <div v-if="row.status !== 'ok'" class="pending">读不到：{{ row.why }}</div>
            <div v-else-if="!row.thread.length && row.basis_type === 'inferred'" class="inferred">
              推断 0 条（<b>没有直读</b>）：{{ row.basis || row.why }}
            </div>
            <div v-else-if="!row.thread.length" class="muted">到读数时刻 0 条评论——是「读过、真没有」，不是读不到</div>
            <div v-for="(c, i) in row.thread.slice(0, 6)" :key="i" class="cmt">
              <span class="who">{{ c.author_masked }}</span>
              <span class="at">{{ c.at }}</span>
              <span class="txt">{{ c.text }}</span>
              <el-tag v-if="c.replied_by_us" size="small" type="success" effect="plain">我方已回</el-tag>
              <el-tag v-else-if="c.replied && c.reply_is_alt" size="small" type="info" effect="plain">仅小号回（不计回复率）</el-tag>
              <el-tag v-else size="small" type="warning" effect="plain">未回</el-tag>
              <el-tag v-if="c.followup" size="small" type="danger" effect="plain">对方再接话</el-tag>
            </div>
            <div v-if="row.thread.length > 6" class="muted">……另有 {{ row.thread.length - 6 }} 条</div>
          </template>
        </el-table-column>
        <el-table-column label="已回／回复率" width="110" align="center">
          <template #default="{ row }">
            <span v-if="row.reply_rate === null" class="pending">读不到</span>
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
  loading.value = true; err.value = ''
  try {
    d.value = await api<any>(`/api/comments?date=${props.date}`)
  } catch (e: any) { err.value = String(e.message || e) } finally { loading.value = false }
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
