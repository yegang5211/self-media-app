<script setup lang="ts">
import { computed } from 'vue'
import type { ReleaseRow } from '../types'
import BottomSheet from './BottomSheet.vue'
import SourcesList from './SourcesList.vue'
import StatusPill from './StatusPill.vue'
import Icon from './Icon.vue'
import { valueText, shortAcct } from '../api'

const props = defineProps<{ open: boolean; row: ReleaseRow | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const links = computed(() => {
  const r = props.row
  if (!r) return []
  const out: Array<{ href: string; label: string; icon: string }> = []
  const seen = new Set<string>()
  const add = (href: string | null | undefined, label: string, icon: string) => {
    if (!href || seen.has(href)) return
    seen.add(href)
    out.push({ href, label, icon })
  }
  add(r.links?.public, r.state === 'published' ? '打开原文' : '查看原文', 'external-link')
  add(r.links?.draft, '打开草稿', 'file-text')
  add(r.links?.handoff, '打开手贴包', 'inbox')
  if (r.box_link && r.box_link_type === 'draft-deep') add(r.box_link, r.box_link_text || '打开草稿箱', 'file-text')
  return out
})

const kv = computed(() => {
  const r = props.row
  if (!r) return []
  const rows: Array<{ label: string; value: string }> = [
    { label: '平台 · 账号', value: `${r.platform}${r.account && r.account !== r.platform ? ` · ${shortAcct(r.account)}` : ''}` },
    { label: '体裁', value: valueText(r.genre) },
    { label: '谁发', value: `${valueText(r.who)}${r.publish_mode ? `（${r.publish_mode}）` : ''}` },
    { label: '建箱窗', value: valueText(r.window) },
    { label: '备箱时刻', value: valueText(r.box_built_at) },
    { label: '实际发布时刻', value: valueText(r.published_at) },
    { label: 'published.key', value: valueText(r.gid) },
    { label: 'box_id', value: valueText(r.box_id) },
    { label: '放行单', value: valueText(r.file) },
  ]
  if (r.note) rows.push({ label: '排期备注', value: r.note })
  if (r.overdue_min !== null && r.overdue_min !== undefined) rows.push({ label: '已过档', value: `${r.overdue_min} 分钟` })
  if (r.freshness?.read_at || r.read_at) {
    const at = r.freshness?.read_at || r.read_at || ''
    rows.push({ label: '证据读取', value: `${at}${r.freshness?.label ? `（${r.freshness.label}）` : ''}` })
  }
  return rows
})
</script>

<template>
  <BottomSheet :open="open" :title="row ? `${row.slot} ${row.platform}` : '档位详情'" :subtitle="row ? shortAcct(row.account) : ''" @close="emit('close')">
    <template v-if="row">
      <div class="row-detail__head">
        <div class="row-detail__pills">
          <StatusPill :label="row.state_label" :tone="row.tone" :tier="row.tier" />
          <span v-if="row.extra" class="pill primary subtle">补发</span>
          <span v-if="row.manual" class="pill warning subtle">需本人动手</span>
          <span v-if="row.superseded" class="pill neutral subtle">已被补发取代</span>
          <span v-if="row.freshness?.state" class="fresh-tag" :class="row.freshness.state">
            <i></i>{{ row.freshness.label || '读数时刻' }}
          </span>
        </div>
        <h3 class="row-detail__title">{{ row.title || '（无标题）' }}</h3>
      </div>

      <div v-if="row.why" class="why-box">
        <span class="why-box__label">凭什么判成这个状态</span>
        <p>{{ row.why }}</p>
      </div>

      <div v-if="row.diff" class="alert-box amber slim">
        <span class="alert-dot"></span>
        <div><b>排期 / 放行单差异</b><p>{{ row.diff }}</p></div>
      </div>

      <div v-if="row.advisory?.advice" class="alert-box amber">
        <span class="alert-dot"></span>
        <div>
          <b>建议（不是事实，不进计数）</b>
          <p>{{ row.advisory.advice }}</p>
        </div>
      </div>

      <div v-if="row.window_left || row.rescuable !== null && row.rescuable !== undefined" class="rescue-row">
        <span v-if="row.rescuable === true" class="pill success">可救</span>
        <span v-else-if="row.rescuable === false" class="pill danger">不可救</span>
        <span v-else-if="row.rescuable === 'unknown'" class="pill neutral">读不到能不能救</span>
        <span v-if="row.window_left" class="rescue-window">{{ row.window_left }}</span>
      </div>

      <div v-if="links.length" class="row-detail__links">
        <a v-for="l in links" :key="l.href" :href="l.href" target="_blank" rel="noopener" class="btn btn--primary btn--sm">
          <Icon :name="l.icon" :size="15" />
          <span>{{ l.label }}</span>
        </a>
        <span v-if="row.box_link && row.box_link_type === 'app-path'" class="path-hint">
          <Icon name="info" :size="14" /> {{ row.box_link }}
        </span>
      </div>

      <div v-if="row.g29" class="alert-box" :class="row.g29.verdict && row.g29.verdict !== 'still_published' ? 'danger' : 'ok'">
        <span class="alert-dot"></span>
        <div>
          <b>G29 发后复查 · {{ row.g29.verdict || '已核' }}</b>
          <p>{{ row.g29.note || '平台实读状态' }}{{ row.g29.checked_at ? `（${row.g29.checked_at}）` : '' }}</p>
        </div>
      </div>

      <section class="sheet-section">
        <h3 class="sheet-section__title">档位信息</h3>
        <div class="kv-list">
          <div v-for="(item, i) in kv" :key="i" class="kv-row">
            <span class="kv-label">{{ item.label }}</span>
            <span class="kv-value" :class="{ mono: item.label.includes('key') || item.label.includes('id') || item.label === '放行单' }">{{ item.value }}</span>
          </div>
        </div>
      </section>

      <section v-if="row.events && row.events.length" class="sheet-section">
        <h3 class="sheet-section__title">事件时间线 <small>状态只从事实推导</small></h3>
        <ol class="timeline">
          <li v-for="(ev, i) in row.events" :key="i" class="timeline__item">
            <span class="timeline__dot"></span>
            <div class="timeline__body">
              <div class="timeline__top">
                <b>{{ ev.type || '事件' }}</b>
                <span>{{ ev.at || '—' }}</span>
              </div>
              <p>{{ ev.detail || '—' }}</p>
              <code v-if="ev.source">{{ ev.source }}</code>
            </div>
          </li>
        </ol>
      </section>

      <section v-if="row.sources && row.sources.length" class="sheet-section">
        <h3 class="sheet-section__title">数据来源 <small>文件路径与读取时刻</small></h3>
        <SourcesList :sources="row.sources" />
      </section>
    </template>
  </BottomSheet>
</template>
