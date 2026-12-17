<template>
  <div v-loading="loading">
    <el-alert v-if="err" :title="err" type="error" show-icon :closable="false" />
    <el-card shadow="never">
      <div class="hd">
        <span>{{ date }} 发布清单（{{ rows.length }} 档）</span>
        <el-radio-group size="small" :model-value="view" @change="setView">
          <el-radio-button label="today">今天</el-radio-button>
          <el-radio-button label="yesterday">昨天</el-radio-button>
          <el-radio-button label="pick">指定日期</el-radio-button>
        </el-radio-group>
        <span class="tip">状态只从事件推导；点状态看凭什么</span>
      </div>
      <el-table :data="rows" size="small" border @row-click="open">
        <el-table-column prop="slot" label="档" width="70" />
        <el-table-column prop="platform" label="平台" width="80" />
        <el-table-column prop="account" label="账号" width="200" show-overflow-tooltip />
        <el-table-column prop="title" label="标题" min-width="260" show-overflow-tooltip>
          <template #default="{ row }">
            <a v-if="row.links?.public" :href="row.links.public" target="_blank" @click.stop>{{ row.title }}</a>
            <span v-else>{{ row.title }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="120">
          <template #default="{ row }">
            <el-tag :type="row.tone" effect="dark" @click.stop="open(row)">{{ row.state_label }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="published_at" label="发布时刻" width="160" />
        <el-table-column prop="gid" label="gid" width="180" show-overflow-tooltip />
      </el-table>
    </el-card>
    <SourceDrawer v-model="drawer" :title="`${cur?.slot || ''} ${cur?.state_label || ''}`" :payload="drawerPayload" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { api } from '../api'
import SourceDrawer from '../components/SourceDrawer.vue'

const props = defineProps<{ date: string }>()
const rows = ref<any[]>([])
const view = ref('today')
const curDate = ref(props.date)
const todayStr = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
function shift(d: string, n: number) { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10) }
function setView(v: string) {
  view.value = v
  if (v === 'today') curDate.value = todayStr()
  else if (v === 'yesterday') curDate.value = shift(todayStr(), -1)
  else { curDate.value = props.date; return }
  load()
}
const loading = ref(false)
const err = ref('')
const drawer = ref(false)
const cur = ref<any>(null)
const drawerPayload = ref<any>(null)

async function load() {
  loading.value = true; err.value = ''
  try { const d = await api<any>(`/api/orders?date=${curDate.value}`); rows.value = d.rows }
  catch (e: any) { err.value = String(e.message || e) } finally { loading.value = false }
}
function open(row: any) {
  cur.value = row
  drawerPayload.value = {
    why: row.why,
    sources: row.file ? [{ path: row.file, read_at: new Date().toISOString().slice(0, 19).replace('T', ' ') }] : [],
    detail: [
      { label: '稿子文件', value: row.file || '—' },
      ...((row.events || []).map((e: any) => ({ label: e.type, value: `${e.at || '—'}｜${e.detail}｜${e.source}` }))),
    ],
  }
  drawer.value = true
}
onMounted(() => { curDate.value = props.date; load() })
watch(() => props.date, d => { if (view.value === "pick") { curDate.value = d; load() } })
</script>

<style scoped>
.hd { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 10px; }
.tip { color: #909399; font-size: 12px; }
a { color: #409eff; text-decoration: none; }
</style>
