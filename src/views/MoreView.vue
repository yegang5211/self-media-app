<script setup lang="ts">
import { onMounted, ref } from 'vue'
import AppHeader from '../components/AppHeader.vue'
import Icon from '../components/Icon.vue'
import { api, errText, todayBJ } from '../api'
import { ADMIN_MODULES } from '../data/modules'
import { APP_VERSION } from '../version'
import type { HealthPayload } from '../types'

const health = ref<HealthPayload | null>(null)
const healthErr = ref('')
const refreshing = ref(false)

const contentMenu = [
  { to: '/traffic', icon: 'trending-up', label: '流量分析', desc: '流量目标、14 天趋势与爆款分析' },
  { to: '/more/topics', icon: 'hash', label: '选题池', desc: '各平台爆款与热点池' },
  { to: '/more/machine', icon: 'workflow', label: '稿件状态机', desc: '状态定义与当日实例' },
  { to: '/more/crons', icon: 'clock', label: '定时任务', desc: '发布相关 cron 运行结果' },
  { to: '/more/templates', icon: 'bell', label: '通知模板', desc: '晨报 / 复盘 / 就绪通知' },
  { to: '/more/ksqr', icon: 'qr', label: '快手扫码登录', desc: '登录二维码实时刷新' },
]

async function loadHealth(silent = false) {
  if (!silent) refreshing.value = true
  healthErr.value = ''
  try {
    health.value = await api<HealthPayload>('/api/health')
  } catch (e: unknown) {
    healthErr.value = errText(e)
  } finally {
    refreshing.value = false
  }
}

onMounted(() => void loadHealth())
</script>

<template>
  <main class="page">
    <AppHeader title="更多" subtitle="全部运营模块与系统状态" show-refresh :refreshing="refreshing" @refresh="loadHealth(true)">
      <template #meta>
        <template v-if="health?.at">现读 {{ health.at.slice(11, 19) }}</template>
      </template>
    </AppHeader>

    <div class="page-body">
      <section class="card health-card" :class="{ bad: healthErr || health?.ok === false }">
        <div class="health-top">
          <span class="health-dot" :class="healthErr ? 'bad' : 'ok'"></span>
          <div class="health-titles">
            <b>{{ healthErr ? '数据服务连接异常' : '数据服务正常' }}</b>
            <p>{{ healthErr || '只读盘上文件 · 不直连任何平台' }}</p>
          </div>
          <button type="button" class="icon-btn" aria-label="重新检查服务" @click="loadHealth(true)">
            <Icon name="refresh" :size="18" :class="{ spinning: refreshing }" />
          </button>
        </div>
        <div v-if="health" class="health-grid">
          <div>
            <span>读取时刻</span>
            <b>{{ health.at ? health.at.slice(11, 19) : '—' }}</b>
          </div>
          <div>
            <span>数据日期</span>
            <b>{{ todayBJ() }}</b>
          </div>
          <div>
            <span>数据根目录</span>
            <b class="mono">{{ health.root || '—' }}</b>
          </div>
        </div>
        <p v-if="healthErr" class="health-error">{{ healthErr }}</p>
      </section>

      <section class="section">
        <div class="section-head">
          <h2>运营管理</h2>
          <span class="section-hint">与 Web 版后台同一套接口</span>
        </div>
        <div class="module-grid">
          <router-link v-for="m in ADMIN_MODULES" :key="m.id" :to="`/more/admin/${m.id}`" class="module-card card">
            <span class="module-ic" :class="`tone-${m.tone}`"><Icon :name="m.icon" :size="20" /></span>
            <span class="module-text">
              <b>{{ m.label }}</b>
              <small>{{ m.desc }}</small>
            </span>
            <Icon name="chevron-right" :size="15" class="module-chev" />
          </router-link>
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2>内容与流程</h2>
        </div>
        <div class="card menu-list">
          <router-link v-for="m in contentMenu" :key="m.to" :to="m.to" class="menu-row">
            <span class="menu-ic"><Icon :name="m.icon" :size="19" /></span>
            <span class="menu-text">
              <b>{{ m.label }}</b>
              <small>{{ m.desc }}</small>
            </span>
            <Icon name="chevron-right" :size="16" class="menu-chev" />
          </router-link>
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h2>像 App 一样使用</h2></div>
        <div class="card install-card">
          <div class="install-ic"><Icon name="download" :size="22" /></div>
          <div>
            <b>添加到手机主屏幕</b>
            <p>在手机浏览器菜单里选择「添加到主屏幕」或「安装应用」，之后可全屏打开，像原生 App 一样查看数据。</p>
            <p class="install-note">离线时只能打开应用外壳，实时数据仍需要连接数据服务。</p>
          </div>
        </div>
      </section>

      <p class="page-note">自媒体运营平台 · 手机版 v{{ APP_VERSION }}。页面与接口只读盘上文件；读不到的数据显示「待接 / 读不到」，不会填 0。</p>
    </div>
  </main>
</template>
