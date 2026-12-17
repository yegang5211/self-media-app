<template>
  <div v-loading="loading">
    <el-card shadow="never">
      <div class="hd">
        <b>通知模板（晨报／复盘／就绪清单）</b>
        <span class="tip">占位符用 <code v-text="'{{date}}'"></code> 这套；保存写 <code>data/templates.json</code>，脚本读同一份</span>
        <span class="src" v-if="data.updated_at">上次保存 {{ data.updated_at }}（{{ data.updated_by }}）</span>
      </div>
      <el-alert type="info" :closable="false" style="margin-bottom:12px"
        :title="'可用占位符：' + (data.placeholders || []).map(p => '{{' + p + '}}').join('  ')" />
      <el-collapse v-model="open">
        <el-collapse-item v-for="(t, key) in data.templates" :key="key" :name="key">
          <template #title>
            <b style="margin-right:12px">{{ t.title }}</b>
            <el-tag size="small" effect="plain">{{ t.cron_at }} → {{ t.to }}</el-tag>
          </template>
          <el-input v-model="t.body" type="textarea" :autosize="{ minRows: 6, maxRows: 18 }" />
          <div class="row">
            <el-button type="primary" size="small" :loading="saving" @click="save(key)">保存这条</el-button>
            <span class="small">保存前不改其它模板；空模板一律拒绝</span>
          </div>
        </el-collapse-item>
      </el-collapse>
    </el-card>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
const props = defineProps<{ date: string }>()
const data = ref<any>({ templates: {}, placeholders: [] })
const open = ref<string[]>(['morning_gate'])
const loading = ref(false); const saving = ref(false)
async function load() { loading.value = true; try { data.value = await (await fetch('/api/templates')).json() } finally { loading.value = false } }
async function save(key: string) {
  const t = data.value.templates[key]
  if (!t || !String(t.body || '').trim()) { ElMessage.error('模板不能为空'); return }
  saving.value = true
  try {
    const r = await fetch('/api/templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ templates: data.value.templates, by: '页面编辑' }) })
    const j = await r.json()
    if (!r.ok) throw new Error(j.error || r.status)
    data.value.updated_at = j.updated_at; data.value.updated_by = j.updated_by
    ElMessage.success('已保存（data/templates.json）')
  } catch (e: any) { ElMessage.error(String(e.message || e)) } finally { saving.value = false }
}
onMounted(load)
</script>
<style scoped>
.hd { display: flex; gap: 14px; align-items: baseline; margin-bottom: 10px; flex-wrap: wrap; }
.tip { color: #606266; font-size: 12px; }
.src { color: #909399; font-size: 12px; margin-left: auto; }
.row { display: flex; gap: 12px; align-items: center; margin-top: 8px; }
.small { color: #909399; font-size: 12px; }
</style>
