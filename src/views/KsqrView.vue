<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AppHeader from '../components/AppHeader.vue'
import Icon from '../components/Icon.vue'

const FILES_BASE = `/files/${encodeURI('运营指挥部/平台登录')}`
const tick = ref(Date.now())
const gen = ref('')
const left = ref<number | null>(null)
const imgError = ref(false)
let t1: number | undefined
let t2: number | undefined

const src = computed(() => `${FILES_BASE}/ks-live.png?t=${tick.value}`)
const countdownText = computed(() => {
  if (left.value === null) return ''
  return left.value > 0 ? `｜剩 ${left.value} 秒` : '｜可能已过期，等下一张'
})

function computeLeft(g: string) {
  if (!g) {
    left.value = null
    return
  }
  const parts = g.split(':').map(Number)
  if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) {
    left.value = null
    return
  }
  const now = new Date()
  const at = new Date(now)
  at.setHours(parts[0], parts[1], parts[2], 0)
  const used = Math.floor((now.getTime() - at.getTime()) / 1000)
  left.value = Math.max(0, Math.min(90, 75 - used))
}

async function refreshCode() {
  tick.value = Date.now()
  try {
    const res = await fetch(`${FILES_BASE}/live.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return
    const raw: unknown = await res.json()
    if (raw && typeof raw === 'object') {
      const v = (raw as Record<string, unknown>).gen
      if (typeof v === 'string') {
        gen.value = v
        computeLeft(v)
      }
    }
  } catch {
    /* 读不到 live.json 时仍继续刷新图片 */
  }
}

onMounted(() => {
  void refreshCode()
  t1 = window.setInterval(() => void refreshCode(), 2500)
  t2 = window.setInterval(() => {
    if (left.value !== null && left.value > 0) left.value -= 1
  }, 1000)
})
onUnmounted(() => {
  if (t1) window.clearInterval(t1)
  if (t2) window.clearInterval(t2)
})
</script>

<template>
  <main class="page">
    <AppHeader title="快手扫码登录" subtitle="登录二维码每 2.5 秒自动刷新" back />
    <div class="page-body page-body--tight">
      <section class="card qr-card">
        <div class="qr-frame">
          <img v-if="!imgError" :src="src" alt="快手登录二维码" class="qr-img" @error="imgError = true" @load="imgError = false" />
          <div v-else class="qr-empty">
            <Icon name="qr" :size="44" />
            <b>二维码暂时读不到</b>
            <span>等下一张，或确认盘上登录目录已有 ks-live.png</span>
          </div>
        </div>
        <div class="qr-meta">
          <span v-if="gen">本码 {{ gen }} 生成</span>
          <span v-else>正在取码…</span>
          <span v-if="left !== null" :class="left > 20 ? 'ok' : 'warn'">{{ countdownText }}</span>
        </div>
        <p class="qr-path"><Icon name="file-text" :size="13" /> <code>运营指挥部/平台登录/ks-live.png</code></p>
      </section>

      <section class="card rule-card">
        <span class="rule-ic"><Icon name="info" :size="16" /></span>
        <p>手机快手 App → 右上角「扫一扫」→ 扫上面这张图。看到码就扫，不用刷新；扫完页面会自动跳到「作品管理」。</p>
      </section>

      <p class="page-note">页面只读取盘上二维码文件，不直接请求快手；二维码是否有效以快手 App 扫码结果为准。</p>
    </div>
  </main>
</template>
