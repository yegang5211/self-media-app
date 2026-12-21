<script setup lang="ts">
import { computed } from 'vue'
import BottomSheet from './BottomSheet.vue'
import { APP_VERSION } from '../version'
import type { UpdateLatest } from '../composables/useUpdate'

const props = defineProps<{ open: boolean; latest: UpdateLatest | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const notes = computed(() => (props.latest?.notes || '').trim())
const published = computed(() => (props.latest?.published_at || '').slice(0, 10))

function confirmUpdate() {
  emit('close')
  const reload = () => window.location.reload()
  try {
    const sw = navigator.serviceWorker
    if (sw) {
      sw.getRegistration()
        .then((reg) => reg?.update())
        .catch(() => undefined)
        .finally(() => window.setTimeout(reload, 300))
      return
    }
  } catch {
    // fall through to reload
  }
  reload()
}

function openRelease() {
  if (props.latest?.html_url) window.open(props.latest.html_url, '_blank', 'noopener')
}
</script>

<template>
  <BottomSheet
    :open="open"
    title="发现新版本"
    :subtitle="latest ? `当前 v${APP_VERSION} → 最新 v${latest.version}` : ''"
    @close="emit('close')"
  >
    <div v-if="latest" class="update-body">
      <div v-if="notes" class="update-notes">{{ notes }}</div>
      <p v-else class="update-notes update-notes--muted">新版本已发布，建议更新后使用。</p>
      <p v-if="published" class="update-meta">发布时间 {{ published }}</p>
      <p class="update-tip">点击「立即更新」会刷新页面，直接加载云端最新网页版，不需要重新安装 App。</p>
      <div class="update-links">
        <button type="button" class="link-btn" @click="openRelease">查看发布页</button>
      </div>
    </div>
    <template #footer>
      <button type="button" class="btn btn--soft" @click="emit('close')">稍后</button>
      <button type="button" class="btn btn--primary" @click="confirmUpdate">立即更新</button>
    </template>
  </BottomSheet>
</template>
