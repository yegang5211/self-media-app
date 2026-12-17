<script setup lang="ts">
import { computed } from 'vue'
import BottomSheet from './BottomSheet.vue'
import { APP_VERSION } from '../version'
import type { UpdateLatest } from '../composables/useUpdate'

const props = defineProps<{ open: boolean; latest: UpdateLatest | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const nativeApp = computed(
  () => typeof window !== 'undefined' && !!(window.SelfMediaApp && typeof window.SelfMediaApp.downloadAndInstall === 'function'),
)
const isAndroid = computed(() => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent))
const apkUrl = computed(() => props.latest?.apk?.url || '')
const notes = computed(() => (props.latest?.notes || '').trim())
const primaryLabel = computed(() => {
  if (nativeApp.value) return '立即更新'
  if (isAndroid.value && apkUrl.value) return '下载并安装'
  return '刷新页面更新'
})
const published = computed(() => (props.latest?.published_at || '').slice(0, 10))

function confirmUpdate() {
  const latest = props.latest
  if (!latest) return
  if (nativeApp.value) {
    window.SelfMediaApp?.downloadAndInstall?.()
    emit('close')
    return
  }
  if (isAndroid.value && apkUrl.value) {
    const a = document.createElement('a')
    a.href = apkUrl.value
    a.download = latest.apk?.name || 'update.apk'
    document.body.appendChild(a)
    a.click()
    a.remove()
    emit('close')
    return
  }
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
      <p class="update-tip">
        <template v-if="nativeApp">点击「立即更新」会自动下载安装包并打开系统安装界面，安装前系统会再确认一次。</template>
        <template v-else-if="isAndroid && apkUrl">点击「下载并安装」开始下载 APK，下载完成后打开安装即可。</template>
        <template v-else>网页版新版本已发布，点击「刷新页面更新」加载最新页面；手机可下载安卓安装包。</template>
      </p>
      <div class="update-links">
        <button type="button" class="link-btn" @click="openRelease">查看发布页</button>
        <a v-if="!nativeApp && apkUrl" class="link-btn" :href="apkUrl" :download="latest?.apk?.name || 'update.apk'">
          下载安卓安装包
        </a>
      </div>
    </div>
    <template #footer>
      <button type="button" class="btn btn--soft" @click="emit('close')">稍后</button>
      <button type="button" class="btn btn--primary" @click="confirmUpdate">{{ primaryLabel }}</button>
    </template>
  </BottomSheet>
</template>
