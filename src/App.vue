<script setup lang="ts">
import { watch } from 'vue'
import { useRoute } from 'vue-router'
import BottomNav from './components/BottomNav.vue'
import DateSheet from './components/DateSheet.vue'
import UpdateDialog from './components/UpdateDialog.vue'
import { useUpdate } from './composables/useUpdate'

const route = useRoute()
const { open: updateOpen, latest: updateLatest, dismiss: dismissUpdate } = useUpdate()
watch(
  () => route.meta.title,
  (t) => {
    document.title = t ? `${String(t)} · 自媒体运营` : '自媒体运营 · 手机版'
  },
  { immediate: true },
)
</script>

<template>
  <div class="app-frame">
    <router-view v-slot="{ Component, route: r }">
      <component :is="Component" :key="r.path" />
    </router-view>
    <BottomNav />
  </div>
  <DateSheet />
  <UpdateDialog :open="updateOpen" :latest="updateLatest" @close="dismissUpdate" />
</template>
