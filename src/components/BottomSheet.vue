<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'
import Icon from './Icon.vue'
import { lockScroll, unlockScroll } from '../composables/useScrollLock'

const props = defineProps<{ open: boolean; title?: string; subtitle?: string }>()
const emit = defineEmits<{ (e: 'close'): void }>()

let locked = false
function sync(v: boolean) {
  if (v && !locked) {
    lockScroll()
    locked = true
  } else if (!v && locked) {
    unlockScroll()
    locked = false
  }
}
watch(() => props.open, sync, { immediate: true })
onBeforeUnmount(() => {
  if (locked) unlockScroll()
})
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) emit('close')
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <Teleport to="body">
    <Transition name="sheet">
      <div v-if="open" class="sheet-root" role="presentation" @click.self="emit('close')">
        <section class="sheet-panel" role="dialog" aria-modal="true" :aria-label="title || '详情'" tabindex="-1">
          <div class="sheet-handle" aria-hidden="true"></div>
          <header class="sheet-head">
            <div class="sheet-head__titles">
              <h2 v-if="title">{{ title }}</h2>
              <p v-if="subtitle">{{ subtitle }}</p>
            </div>
            <button type="button" class="icon-btn" aria-label="关闭" @click="emit('close')">
              <Icon name="close" :size="20" />
            </button>
          </header>
          <div class="sheet-body">
            <slot />
          </div>
          <footer v-if="$slots.footer" class="sheet-foot">
            <slot name="footer" />
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
