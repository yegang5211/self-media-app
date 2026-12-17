<template>
  <el-drawer :model-value="modelValue" :title="title" size="520px" @update:model-value="$emit('update:modelValue', $event)">
    <div v-if="!payload" class="empty">没有可展示的来源</div>
    <template v-else>
      <div class="why">{{ payload.why || payload.sub || '' }}</div>
      <el-divider content-position="left">来源（文件路径＋读取时刻）</el-divider>
      <div v-for="(s, i) in sources" :key="i" class="src">
        <div class="p">{{ s.path }}</div>
        <div class="t">读取 {{ s.read_at }}<span v-if="s.mtime">｜文件 mtime {{ s.mtime }}</span></div>
      </div>
      <el-divider content-position="left">明细</el-divider>
      <el-table :data="(payload.detail || []).map(d => ({ k: d.label, v: d.value }))" size="small" border>
        <el-table-column prop="k" label="项" width="180" />
        <el-table-column prop="v" label="值" />
      </el-table>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ modelValue: boolean; title: string; payload: any }>()
defineEmits(['update:modelValue'])
const sources = computed(() => {
  const p = props.payload || {}
  const arr = p.sources || (p.source ? [p.source] : [])
  return arr.filter(Boolean)
})
</script>

<style scoped>
.why { color: #606266; line-height: 1.6; margin-bottom: 8px; white-space: pre-wrap; }
.src { border-left: 3px solid #409eff; padding: 4px 10px; margin: 8px 0; background: #f8f9fb; }
.src .p { font-family: ui-monospace, Menlo, monospace; font-size: 12px; word-break: break-all; }
.src .t { color: #909399; font-size: 12px; margin-top: 2px; }
.empty { color: #909399; }
</style>
