<script setup lang="ts">
import type { Source } from '../types'
import Icon from './Icon.vue'

defineProps<{ sources?: Source[] | null }>()
</script>

<template>
  <div class="src-list">
    <template v-if="sources && sources.length">
      <div v-for="(s, i) in sources" :key="i" class="src-item">
        <div class="src-item__top">
          <Icon name="file-text" :size="14" />
          <code class="src-path">{{ s.path }}</code>
        </div>
        <div class="src-meta">
          <span v-if="s.read_at">读取 {{ s.read_at }}</span>
          <span v-if="s.mtime">修改 {{ s.mtime }}</span>
          <span v-if="s.via">{{ s.via }}</span>
          <span v-if="s.gate_ok === false" class="src-bad">门控失败{{ s.gate_err ? `：${s.gate_err}` : '' }}</span>
          <span v-else-if="s.gate_ok === true" class="src-ok">门控通过</span>
          <span v-if="s.upstream">上游抓取件</span>
        </div>
      </div>
    </template>
    <div v-else class="src-empty">暂无来源记录</div>
  </div>
</template>
