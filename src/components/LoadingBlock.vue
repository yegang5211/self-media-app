<script setup lang="ts">
withDefaults(defineProps<{ rows?: number; hero?: boolean }>(), { rows: 3, hero: false })
</script>

<template>
  <div class="loading-block" aria-hidden="true">
    <div v-if="hero" class="sk sk-hero"></div>
    <div v-for="n in rows" :key="n" class="sk sk-card">
      <div class="sk sk-line w35"></div>
      <div class="sk sk-line w70 tall"></div>
      <div class="sk sk-line w50"></div>
    </div>
  </div>
</template>
