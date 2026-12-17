<script setup lang="ts">
import { computed } from 'vue'
import Icon from './Icon.vue'
import { cleanMd } from '../api'
import type { AccountLaneAccount, AccountLaneGroup, AccountLaneItem, AccountLanePayload } from '../types'

const props = defineProps<{ data: AccountLanePayload }>()

const meta = computed(() => props.data.meta || {})
const layers = computed(() => props.data.layers || {})
const accountsLayer = computed(() => layers.value.accounts || {})
const platformLayer = computed(() => layers.value.platform || {})
const baseLayer = computed(() => layers.value.base || {})

const accounts = computed<AccountLaneAccount[]>(() => {
  if (Array.isArray(props.data.accounts) && props.data.accounts.length) return props.data.accounts
  const items = accountsLayer.value.items as unknown
  return Array.isArray(items) ? (items as AccountLaneAccount[]) : []
})

const platformGroups = computed<AccountLaneGroup[]>(() => {
  const groups = platformLayer.value.groups
  if (Array.isArray(groups) && groups.length) return groups
  const map = new Map<string, AccountLaneItem[]>()
  for (const it of platformLayer.value.items || []) {
    const p = it.platform || '未分组'
    if (!map.has(p)) map.set(p, [])
    map.get(p)!.push(it)
  }
  return [...map.entries()].map(([platform, items]) => ({ platform, items }))
})

const baseItems = computed(() => baseLayer.value.items || [])
const counts = computed(() => ({
  accounts: accounts.value.length || props.data.counts?.accounts || 0,
  platform: platformLayer.value.count || props.data.counts?.platform || 0,
  base: baseLayer.value.count || props.data.counts?.base || 0,
}))

function isPending(a: AccountLaneAccount): boolean {
  const s = String(a.status || '')
  const note = String(a.status_note || '')
  if (/待接入|未接入/.test(s)) return true
  return ['小红书', '抖音'].includes(String(a.platform || '')) && ((/待接入|未接入/.test(note)) || !s)
}

function text(v: unknown): string {
  return cleanMd(v || '—')
}

function pad(i: number): string {
  return String(i + 1).padStart(2, '0')
}
</script>

<template>
  <div class="lane-view">
    <div v-if="data.ok !== true && data.error" class="alert-box danger slim">
      <span class="alert-dot"></span>
      <div><b>解读数据不完整</b><p>{{ data.error }}</p></div>
    </div>

    <section class="card lane-meta-card">
      <div class="lane-pills">
        <span><b>心法</b> {{ meta.mindset_version || '待接' }}</span>
        <span><b>宪法</b> {{ meta.constitution_version || '待接' }}</span>
        <span><b>生效</b> {{ meta.effective || '待接' }}</span>
        <span v-if="meta.constitution_effective"><b>宪法生效</b> {{ meta.constitution_effective }}</span>
        <span v-if="data.updated_at"><b>文件更新</b> {{ data.updated_at }}</span>
        <span v-if="data.read_at"><b>读取于</b> {{ data.read_at }}</span>
      </div>
      <p v-if="meta.note" class="lane-meta-note">{{ meta.note }}</p>
    </section>

    <section class="lane-block">
      <div class="section-head">
        <h2>分层总览</h2>
        <span class="section-hint">自下而上：底层 → 平台 → 账号</span>
      </div>
      <div class="card lane-pyramid">
        <div class="lane-pyr-row lane-pyr-row--1">
          <span class="lane-pyr-no">第 3 层</span>
          <b>{{ accountsLayer.name || '账号层·定制' }}</b>
          <em>{{ counts.accounts }} 个</em>
        </div>
        <div class="lane-pyr-row lane-pyr-row--2">
          <span class="lane-pyr-no">第 2 层</span>
          <b>{{ platformLayer.name || '平台层·分治' }}</b>
          <em>{{ counts.platform }} 条</em>
        </div>
        <div class="lane-pyr-row lane-pyr-row--3">
          <span class="lane-pyr-no">第 1 层</span>
          <b>{{ baseLayer.name || '底层·通用' }}</b>
          <em>{{ counts.base }} 条</em>
        </div>
      </div>
    </section>

    <section class="lane-block">
      <div class="lane-block__head">
        <span class="lane-badge lane-badge--accounts">第 3 层</span>
        <div>
          <h3>{{ accountsLayer.name || '账号层·定制' }}</h3>
          <p v-if="accountsLayer.scope">{{ accountsLayer.scope }}</p>
        </div>
        <span class="lane-layer-count">{{ accounts.length }} 个</span>
      </div>
      <div v-if="accounts.length" class="lane-account-list">
        <article v-for="(a, i) in accounts" :key="i" class="card lane-account" :class="{ pending: isPending(a) }">
          <div class="lane-account__top">
            <div class="lane-account__title">
              <b>{{ a.name }}</b>
              <small>{{ a.platform }} · {{ a.account }}</small>
            </div>
            <span class="lane-status" :class="isPending(a) ? 'pending' : 'on'">{{ a.status || '待接' }}</span>
          </div>
          <p v-if="a.lane_tag" class="lane-tag">{{ a.lane_tag }}</p>
          <p v-if="a.bio" class="lane-bio">{{ a.bio }}</p>
          <dl class="lane-fields">
            <div><dt>定位</dt><dd>{{ text(a.positioning) }}</dd></div>
            <div><dt>栏目</dt><dd>{{ text(a.columns) }}</dd></div>
            <div><dt>重点</dt><dd>{{ text(a.focus) }}</dd></div>
            <div><dt>节奏</dt><dd>{{ text(a.rhythm) }}</dd></div>
            <div><dt>备注</dt><dd>{{ text(a.status_note) }}</dd></div>
          </dl>
          <div class="lane-timeline">
            <span class="lane-timeline__label">发布节奏时间轴</span>
            <div v-if="a.publish_time && a.publish_time.length" class="lane-time-chips">
              <span v-for="(t, j) in a.publish_time" :key="j">{{ t }}</span>
            </div>
            <span v-else class="lane-timeline__empty">待定／待接入</span>
          </div>
          <p v-if="a.ref" class="lane-ref">{{ a.ref }}</p>
        </article>
      </div>
      <div v-else class="card empty-state">
        <span class="empty-ic"><Icon name="inbox" :size="24" /></span>
        <h3>读不到账号层</h3>
        <p>不是 0，是没读到。</p>
      </div>
    </section>

    <section class="lane-block">
      <div class="lane-block__head">
        <span class="lane-badge lane-badge--platform">第 2 层</span>
        <div>
          <h3>{{ platformLayer.name || '平台层·分治' }}</h3>
          <p v-if="platformLayer.scope">{{ platformLayer.scope }}</p>
        </div>
        <span class="lane-layer-count">{{ platformLayer.count ?? platformGroups.length }} 条</span>
      </div>
      <p v-if="platformLayer.summary" class="lane-summary">{{ platformLayer.summary }}</p>
      <div v-if="platformGroups.length" class="lane-platform-list">
        <article v-for="g in platformGroups" :key="g.platform" class="card lane-platform-card">
          <div class="lane-platform-head">
            <b>{{ g.platform }}</b>
            <span>{{ g.items.length }} 条</span>
          </div>
          <div v-for="(it, i) in g.items" :key="i" class="lane-item">
            <h4>{{ it.title }} <span v-if="it.ref" class="lane-ref-inline">{{ it.ref }}</span></h4>
            <p>{{ it.text }}</p>
          </div>
        </article>
      </div>
      <div v-else class="card empty-state">
        <span class="empty-ic"><Icon name="inbox" :size="24" /></span>
        <h3>读不到平台层</h3>
        <p>不是 0，是没读到。</p>
      </div>
    </section>

    <section class="lane-block">
      <div class="lane-block__head">
        <span class="lane-badge lane-badge--base">第 1 层</span>
        <div>
          <h3>{{ baseLayer.name || '底层·通用' }}</h3>
          <p v-if="baseLayer.scope">{{ baseLayer.scope }}</p>
        </div>
        <span class="lane-layer-count">{{ baseLayer.count ?? baseItems.length }} 条</span>
      </div>
      <p v-if="baseLayer.summary" class="lane-summary">{{ baseLayer.summary }}</p>
      <div v-if="baseItems.length" class="lane-base-list">
        <article v-for="(it, i) in baseItems" :key="i" class="card lane-base-card">
          <div class="lane-base-top">
            <span class="lane-base-no">{{ pad(i) }}</span>
            <span v-if="it.ref" class="lane-ref-inline">{{ it.ref }}</span>
          </div>
          <h4>{{ it.title }}</h4>
          <p>{{ it.text }}</p>
        </article>
      </div>
      <div v-else class="card empty-state">
        <span class="empty-ic"><Icon name="inbox" :size="24" /></span>
        <h3>读不到底层</h3>
        <p>不是 0，是没读到。</p>
      </div>
    </section>

    <p v-if="data.source" class="card admin-note">
      <Icon name="info" :size="14" />
      <span>源：{{ data.source }}<template v-if="data.read_at">｜读于 {{ data.read_at }}</template></span>
    </p>
  </div>
</template>

<style scoped>
.lane-view {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.lane-meta-card {
  margin-bottom: 10px;
  padding: 12px 13px;
}

.lane-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.lane-pills span {
  padding: 4px 8px;
  border-radius: 8px;
  background: var(--brand-soft);
  color: var(--text-2);
  font-size: 10px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.lane-pills b {
  margin-right: 3px;
  color: var(--brand);
  font-weight: 750;
}

.lane-meta-note {
  margin-top: 8px;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.lane-block {
  margin-bottom: 12px;
}

.lane-block__head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 8px;
}

.lane-block__head > div {
  flex: 1;
  min-width: 0;
}

.lane-block__head h3 {
  color: var(--ink);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.35;
}

.lane-block__head p {
  margin-top: 2px;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.5;
}

.lane-badge {
  flex: none;
  padding: 3px 7px;
  border-radius: 8px;
  font-size: 9.5px;
  font-weight: 750;
  line-height: 1.4;
}

.lane-badge--accounts {
  background: #f3e8ff;
  color: #7c3aed;
}

.lane-badge--platform {
  background: #ccfbf1;
  color: #0f766e;
}

.lane-badge--base {
  background: #dbeafe;
  color: #2563eb;
}

.lane-layer-count {
  flex: none;
  color: var(--muted);
  font-size: 10px;
  white-space: nowrap;
}

.lane-pyramid {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 12px;
}

.lane-pyr-row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 8px 10px;
  border-radius: 11px;
  font-size: 11px;
}

.lane-pyr-row--1 { width: 72%; background: #f3e8ff; color: #6d28d9; }
.lane-pyr-row--2 { width: 86%; background: #ccfbf1; color: #0f766e; }
.lane-pyr-row--3 { width: 100%; background: #dbeafe; color: #1d4ed8; }

.lane-pyr-no {
  flex: none;
  font-size: 9.5px;
  font-weight: 700;
  opacity: .8;
}

.lane-pyr-row b {
  flex: 1;
  min-width: 0;
  font-weight: 700;
}

.lane-pyr-row em {
  flex: none;
  font-style: normal;
  font-size: 10px;
  font-weight: 700;
}

.lane-summary {
  margin-bottom: 8px;
  padding: 9px 11px;
  border-radius: 11px;
  background: var(--surface-2, #f6f8fc);
  color: var(--text-2);
  font-size: 10.5px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.lane-account-list,
.lane-platform-list,
.lane-base-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.lane-account {
  padding: 12px;
  border-left: 3px solid #8b5cf6;
}

.lane-account.pending {
  border-left-color: #c4cddb;
  opacity: .86;
}

.lane-account__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.lane-account__title {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.lane-account__title b {
  color: var(--ink);
  font-size: 13px;
  font-weight: 750;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.lane-account__title small {
  color: var(--muted);
  font-size: 10px;
}

.lane-status {
  flex: none;
  padding: 3px 7px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 700;
  white-space: nowrap;
}

.lane-status.on {
  background: #e7f8ef;
  color: #12805c;
}

.lane-status.pending {
  background: #eef2f7;
  color: #7b8798;
}

.lane-tag {
  display: inline-block;
  margin-top: 8px;
  padding: 3px 7px;
  border-radius: 7px;
  background: #f3e8ff;
  color: #6d28d9;
  font-size: 10px;
  font-weight: 650;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.lane-bio {
  margin-top: 8px;
  color: var(--text);
  font-size: 11px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.lane-fields {
  margin: 9px 0 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lane-fields > div {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  gap: 6px;
}

.lane-fields dt {
  color: var(--muted);
  font-size: 10px;
  line-height: 1.55;
}

.lane-fields dd {
  margin: 0;
  color: var(--text);
  font-size: 10.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.lane-timeline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 9px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
}

.lane-timeline__label {
  color: var(--muted);
  font-size: 10px;
  font-weight: 600;
}

.lane-time-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.lane-time-chips span {
  padding: 2px 6px;
  border-radius: 6px;
  background: #eef2ff;
  color: #4338ca;
  font-size: 10px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.lane-timeline__empty {
  color: var(--muted);
  font-size: 10px;
}

.lane-ref {
  margin-top: 8px;
  color: var(--muted);
  font-size: 9.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.lane-platform-card,
.lane-base-card {
  padding: 12px;
}

.lane-platform-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--line);
}

.lane-platform-head b {
  color: var(--ink);
  font-size: 13px;
  font-weight: 750;
}

.lane-platform-head span {
  color: var(--muted);
  font-size: 10px;
}

.lane-item {
  padding-top: 9px;
}

.lane-item + .lane-item {
  margin-top: 9px;
  border-top: 1px dashed var(--line);
}

.lane-item h4,
.lane-base-card h4 {
  color: var(--ink);
  font-size: 11.5px;
  font-weight: 750;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.lane-item p,
.lane-base-card p {
  margin-top: 4px;
  color: var(--text-2);
  font-size: 10.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.lane-ref-inline {
  color: var(--muted);
  font-size: 9.5px;
  font-weight: 500;
}

.lane-base-card {
  border-left: 3px solid #2563eb;
}

.lane-base-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 5px;
}

.lane-base-no {
  padding: 2px 6px;
  border-radius: 6px;
  background: #dbeafe;
  color: #1d4ed8;
  font-size: 9.5px;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
}
</style>
