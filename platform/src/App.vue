<template>
  <el-container class="app">
    <el-header class="hd">
      <div class="brand">自媒体运营平台 <span class="ver">v{{ APP_VERSION }}</span><span class="tag">只读</span></div>
      <div class="nav">
        <router-link to="/">数据大盘</router-link>
        <router-link to="/traffic">流量分析</router-link>
        <router-link to="/orders">发布清单</router-link>
        <router-link to="/plan">排期</router-link>
        <router-link to="/machine">状态机</router-link>
        <router-link to="/schedule">定时发布</router-link>
        <router-link to="/templates">通知模板</router-link>
        <router-link to="/comments">评论互动</router-link>
        <router-link to="/topics">选题池</router-link>
        <router-link to="/admin">后台管理</router-link>
      </div>
      <div class="date">
        <el-date-picker v-model="date" type="date" value-format="YYYY-MM-DD" :clearable="false" size="small" @change="onDate" />
      </div>
    </el-header>
    <el-main>
      <router-view :date="date" />
    </el-main>
    <el-footer class="ft">数据只读盘上文件；每个数字都能点开看「文件路径＋读取时刻」。页面不直连任何平台。</el-footer>
  </el-container>
  <UpdateDialog :open="updateOpen" :latest="updateLatest" @close="dismissUpdate" />
</template>

<script setup lang="ts">
import { provide, ref } from 'vue'
import UpdateDialog from './components/UpdateDialog.vue'
import { useUpdate } from './composables/useUpdate'
import { APP_VERSION } from './version'

const { open: updateOpen, latest: updateLatest, dismiss: dismissUpdate } = useUpdate()
const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
// 支持 ?date=YYYY-MM-DD 直接定住某一天（T-060：晚一天要看明天的第一屏，也让自检能把两天都渲染一遍）
const qs = new URLSearchParams(location.search).get('date') || ''
const date = ref(/^\d{4}-\d{2}-\d{2}$/.test(qs) ? qs : today)
provide('date', date)
function onDate(v: string) { if (v) date.value = v }
</script>

<style>
body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif; background: #f5f7fa; }
.hd { display: flex; align-items: center; gap: 24px; background: #1f2d3d; color: #fff; }
.brand { font-weight: 600; font-size: 16px; white-space: nowrap; }
.ver { margin-left: 6px; color: #9fb3c8; font-size: 11px; font-weight: 500; vertical-align: 1px; }
.tag { font-size: 12px; background: #409eff; padding: 1px 6px; border-radius: 3px; margin-left: 6px; }
.nav { display: flex; gap: 16px; }
.nav a { color: #c0c4cc; text-decoration: none; }
.nav a.router-link-active { color: #fff; font-weight: 600; }
.date { margin-left: auto; }
.ft { color: #909399; font-size: 12px; text-align: center; }
</style>
