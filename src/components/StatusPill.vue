<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ label: string; tone?: string | null; tier?: string | null; subtle?: boolean }>()

const cls = computed(() => {
  const map: Record<string, string> = {
    success: 'success',
    green: 'success',
    warning: 'warning',
    amber: 'warning',
    danger: 'danger',
    error: 'danger',
    red: 'danger',
    info: 'neutral',
    gray: 'neutral',
    primary: 'primary',
    blue: 'primary',
  }
  return map[String(props.tone ?? props.tier ?? 'info')] || 'neutral'
})
</script>

<template>
  <span class="pill" :class="[cls, { subtle }]">{{ label }}</span>
</template>
