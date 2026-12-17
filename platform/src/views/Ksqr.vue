<template>
  <div class="wrap">
    <div class="card">
      <div class="hd">快手扫码登录</div>
      <img class="qr" :src="src" alt="快手登录二维码" />
      <div class="meta">
        <span v-if="info.gen">本码 {{ info.gen }} 生成</span>
        <span v-else>正在取码…</span>
        <span v-if="left !== null" :class="left > 20 ? 'ok' : 'warn'">｜{{ left > 0 ? '剩 ' + left + ' 秒' : '可能已过期，等下一张' }}</span>
      </div>
      <div class="tip">
        手机快手 App → 右上角「扫一扫」→ 扫上面这张图。<br />
        这一页每 2.5 秒自动换图，**看到码就扫，不用刷新**；扫完什么都不用点，页面会自己跳到「作品管理」。
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

const BASE = '/files/' + encodeURI('运营指挥部/平台登录')
const src = ref(`${BASE}/ks-live.png?t=${Date.now()}`)
const info = ref<any>({})
const left = ref<number | null>(null)
let t1: any = null, t2: any = null

async function tick() {
  src.value = `${BASE}/ks-live.png?t=${Date.now()}`
  try {
    const r = await fetch(`${BASE}/live.json?t=${Date.now()}`)
    if (r.ok) info.value = await r.json()
  } catch (e) { /* 读不到就只换图 */ }
  const g = info.value?.gen
  if (g) {
    const [h, m, s] = String(g).split(':').map(Number)
    const now = new Date()
    const gen = new Date(now); gen.setHours(h, m, s, 0)
    const used = Math.floor((now.getTime() - gen.getTime()) / 1000)
    left.value = Math.max(0, 75 - used)
  }
}

onMounted(() => { tick(); t1 = setInterval(tick, 2500); t2 = setInterval(() => { if (left.value !== null && left.value > 0) left.value -= 1 }, 1000) })
onUnmounted(() => { clearInterval(t1); clearInterval(t2) })
</script>

<style scoped>
.wrap { display: flex; justify-content: center; padding: 18px 0; }
.card { background: #fff; border-radius: 10px; padding: 18px 22px; box-shadow: 0 2px 12px rgba(0,0,0,.08); text-align: center; max-width: 640px; }
.hd { font-size: 17px; font-weight: 600; margin-bottom: 10px; }
.qr { width: min(58vh, 480px); height: auto; image-rendering: pixelated; border: 1px solid #eee; padding: 8px; background: #fff; }
.meta { font-size: 13px; color: #606266; margin: 10px 0 6px; }
.ok { color: #67c23a; }
.warn { color: #e6a23c; }
.tip { font-size: 13px; color: #909399; line-height: 1.9; }
</style>
