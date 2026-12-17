<script setup lang="ts">
import { computed } from 'vue'
import { APP_VERSION } from '../version'
import type { UpdateLatest } from '../composables/useUpdate'

const props = defineProps<{ open: boolean; latest: UpdateLatest | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const apkUrl = computed(() => props.latest?.apk?.url || '')
const notes = computed(() => (props.latest?.notes || '').trim())
const published = computed(() => (props.latest?.published_at || '').slice(0, 10))

function confirmUpdate() {
  emit('close')
  window.location.reload()
}

function openRelease() {
  if (props.latest?.html_url) window.open(props.latest.html_url, '_blank', 'noopener')
}
</script>

<template>
  <div v-if="open && latest" class="upd-mask" @click.self="emit('close')">
    <div class="upd-card" role="dialog" aria-modal="true" aria-label="发现新版本">
      <div class="upd-head">
        <div>
          <h3>发现新版本</h3>
          <p>当前 v{{ APP_VERSION }} → 最新 v{{ latest.version }}</p>
        </div>
        <button type="button" class="upd-x" aria-label="关闭" @click="emit('close')">×</button>
      </div>
      <div class="upd-body">
        <pre v-if="notes" class="upd-notes">{{ notes }}</pre>
        <p v-else class="upd-notes upd-muted">新版本已发布，建议更新后使用。</p>
        <p v-if="published" class="upd-meta">发布时间 {{ published }}</p>
        <p class="upd-tip">点击「立即更新」会刷新页面加载新版本；也可以下载安卓安装包。</p>
        <div class="upd-links">
          <button type="button" class="upd-link" @click="openRelease">查看发布页</button>
          <a v-if="apkUrl" class="upd-link" :href="apkUrl" :download="latest.apk?.name || 'update.apk'">下载安卓安装包</a>
        </div>
      </div>
      <div class="upd-foot">
        <button type="button" class="upd-btn" @click="emit('close')">稍后</button>
        <button type="button" class="upd-btn upd-btn--primary" @click="confirmUpdate">立即更新</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.upd-mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(15, 28, 51, 0.45);
}

.upd-card {
  width: min(460px, 100%);
  max-height: 82vh;
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 18px 50px rgba(15, 28, 51, 0.28);
  overflow: hidden;
}

.upd-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px 10px;
}

.upd-head h3 {
  margin: 0;
  color: #1f2d3d;
  font-size: 17px;
  line-height: 1.35;
}

.upd-head p {
  margin: 6px 0 0;
  color: #909399;
  font-size: 12px;
}

.upd-x {
  flex: none;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 50%;
  background: #f2f4f7;
  color: #606266;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.upd-body {
  padding: 4px 20px 8px;
  overflow-y: auto;
}

.upd-notes {
  margin: 0;
  padding: 12px 14px;
  border: 1px solid #e4e7ed;
  border-radius: 10px;
  background: #f7f9fc;
  color: #303133;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 220px;
  overflow-y: auto;
}

.upd-muted {
  color: #909399;
}

.upd-meta {
  margin: 8px 0 0;
  color: #909399;
  font-size: 11px;
}

.upd-tip {
  margin: 10px 0 0;
  color: #606266;
  font-size: 12px;
  line-height: 1.65;
}

.upd-links {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin-top: 10px;
}

.upd-link {
  padding: 0;
  border: 0;
  background: none;
  color: #409eff;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}

.upd-foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 12px 20px 18px;
  border-top: 1px solid #f0f2f5;
}

.upd-btn {
  min-width: 88px;
  height: 34px;
  padding: 0 16px;
  border: 1px solid #dcdfe6;
  border-radius: 6px;
  background: #fff;
  color: #606266;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.upd-btn--primary {
  border-color: #409eff;
  background: #409eff;
  color: #fff;
}

.upd-btn--primary:hover {
  background: #66b1ff;
  border-color: #66b1ff;
}
</style>
