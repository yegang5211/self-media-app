<template>
  <div v-loading="loading">
    <el-card shadow="never">
      <div class="hd">
        <b>定时发布管理</b>
        <span class="tip">发布相关 cron {{ data.crons?.length || 0 }} 条｜老板看的是「今日结果」，不是频率</span>
        <span class="src">{{ data.source?.path }}｜读取 {{ data.read_at }}</span>
      </div>
      <el-table :data="data.crons" size="small" border>
        <el-table-column prop="label" label="任务" min-width="220" />
        <el-table-column prop="cron" label="cron（发布段）" min-width="260" show-overflow-tooltip />
        <el-table-column label="今日结果" min-width="320" show-overflow-tooltip>
          <template #default="{ row }">
            <el-tag :type="row.result_tone" size="small" effect="plain" style="margin-right:6px">{{ row.result_tone === 'bad' ? '红' : row.result_tone === 'ok' ? '绿' : '待看' }}</el-tag>
            {{ row.today_result }}
          </template>
        </el-table-column>
        <el-table-column prop="last_at" label="最后记录" width="160" />
        <el-table-column label="crontab" width="80">
          <template #default="{ row }"><el-tag :type="row.present ? 'success' : 'danger'" size="small">{{ row.present ? '在' : '缺' }}</el-tag></template>
        </el-table-column>
        <el-table-column prop="log" label="日志" min-width="220" show-overflow-tooltip />
      </el-table>
    </el-card>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { api } from '../api'
const props = defineProps<{ date: string }>()
const data = ref<any>({ crons: [] })
const loading = ref(false)
async function load() { loading.value = true; try { data.value = await api<any>(`/api/crons?date=${props.date}`) } finally { loading.value = false } }
onMounted(load); watch(() => props.date, load)
</script>
<style scoped>
.hd { display: flex; gap: 14px; align-items: baseline; margin-bottom: 10px; flex-wrap: wrap; }
.tip { color: #606266; font-size: 12px; }
.src { color: #909399; font-size: 12px; margin-left: auto; }
</style>
