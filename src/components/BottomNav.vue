<script setup lang="ts">
import { useRoute } from 'vue-router'
import Icon from './Icon.vue'

const route = useRoute()
const tabs = [
  { to: '/', label: '首页', icon: 'home', test: (p: string) => p === '/' },
  { to: '/traffic', label: '流量', icon: 'trending-up', test: (p: string) => p.startsWith('/traffic') },
  { to: '/release', label: '发布', icon: 'send', test: (p: string) => p.startsWith('/release') },
  { to: '/plan', label: '排期', icon: 'calendar', test: (p: string) => p.startsWith('/plan') },
  { to: '/comments', label: '互动', icon: 'chat', test: (p: string) => p.startsWith('/comments') },
  { to: '/more', label: '更多', icon: 'grid', test: (p: string) => p.startsWith('/more') },
]
</script>

<template>
  <nav class="bottom-nav" aria-label="主导航">
    <div class="bottom-nav__inner">
      <router-link
        v-for="t in tabs"
        :key="t.to"
        :to="t.to"
        class="bn-item"
        :class="{ active: t.test(route.path) }"
        :aria-current="t.test(route.path) ? 'page' : undefined"
      >
        <span class="bn-ic"><Icon :name="t.icon" :size="21" :stroke-width="t.test(route.path) ? 2.2 : 1.8" /></span>
        <span class="bn-label">{{ t.label }}</span>
      </router-link>
    </div>
  </nav>
</template>
