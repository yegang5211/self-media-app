<template>
  <div v-loading="loading">
    <el-card shadow="never">
      <div class="hd">
        <b>稿件状态机</b>
        <span class="tip">状态只从事实推导，没有手工改状态的入口；点任一状态看三列定义与今日实例</span>
      </div>
      <el-table :data="states" size="small" border @row-click="pick" style="cursor:pointer">
        <el-table-column label="状态" width="120">
          <template #default="{ row }"><el-tag :type="row.tone" effect="dark">{{ row.label }}</el-tag></template>
        </el-table-column>
        <el-table-column prop="enter" label="进入条件（事实字段）" min-width="420" show-overflow-tooltip />
        <el-table-column prop="owner" label="谁推进" width="180" />
      </el-table>
      <div class="foot">三列之外（退出条件／证据文件）在点击后的详情里；今日实例来自 /api/orders 的真实放行单与证据文件。</div>
    </el-card>

    <el-dialog v-model="dlg" :title="cur ? `${cur.label}｜进入条件 · 事实字段 · 谁推进` : ''" width="760px">
      <template v-if="cur">
        <el-descriptions :column="1" border size="small">
          <el-descriptions-item label="进入条件">{{ cur.enter }}</el-descriptions-item>
          <el-descriptions-item label="事实字段">{{ cur.facts || '（未写）' }}</el-descriptions-item>
          <el-descriptions-item label="谁推进">{{ cur.owner }}</el-descriptions-item>
          <el-descriptions-item label="退出条件">{{ cur.exit }}</el-descriptions-item>
          <el-descriptions-item label="证据文件">{{ cur.evidence }}</el-descriptions-item>
        </el-descriptions>
        <el-divider content-position="left">今日实例（{{ props.date }}）</el-divider>
        <el-table :data="today" size="small" border>
          <el-table-column prop="slot" label="档" width="70" />
          <el-table-column prop="platform" label="平台" width="80" />
          <el-table-column prop="title" label="标题" min-width="220" show-overflow-tooltip />
          <el-table-column label="状态" width="110"><template #default="{ row }"><el-tag :type="row.tone" size="small">{{ row.state_label }}</el-tag></template></el-table-column>
          <el-table-column prop="why" label="凭什么" min-width="260" show-overflow-tooltip />
        </el-table>
      </template>
    </el-dialog>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { api } from '../api'
const props = defineProps<{ date: string }>()
const states = ref<any[]>([]); const today = ref<any[]>([])
const loading = ref(false); const dlg = ref(false); const cur = ref<any>(null)
function pick(row: any) { cur.value = row; dlg.value = true }
async function load() {
  loading.value = true
  try {
    const m = await api<any>('/api/machine'); states.value = m.states
    const o = await api<any>(`/api/orders?date=${props.date}`); today.value = o.rows
  } finally { loading.value = false }
}
onMounted(load); watch(() => props.date, load)
</script>
<style scoped>
.hd { display: flex; gap: 14px; align-items: baseline; margin-bottom: 10px; flex-wrap: wrap; }
.tip { color: #606266; font-size: 12px; }
.foot { color: #909399; font-size: 12px; margin-top: 10px; }
</style>
