<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import AppHeader from '../components/AppHeader.vue'
import LoadingBlock from '../components/LoadingBlock.vue'
import StatusPill from '../components/StatusPill.vue'
import Icon from '../components/Icon.vue'
import { activeDate } from '../composables/useApp'
import { api, errText, fmtNum, valueText } from '../api'
import type { TopicNode, TopicPool, TopicsPayload } from '../types'

const loading = ref(true)
const refreshing = ref(false)
const err = ref('')
const data = ref<TopicsPayload | null>(null)
const poolKey = ref('')

const pools = computed<TopicPool[]>(() => (Array.isArray(data.value?.pools) ? data.value?.pools || [] : []))
const nodes = computed<TopicNode[]>(() => {
  const n = data.value?.nodes
  if (Array.isArray(n) && n.length) return n
  const it = data.value?.items
  return Array.isArray(it) ? it : []
})
const hasPools = computed(() => pools.value.length > 0)
const activePool = computed<TopicPool | null>(() => pools.value.find((p) => p.platform === poolKey.value) || pools.value[0] || null)
const missing = computed(() => data.value?.ok === false || data.value?.missing === true)
const sourcePath = computed(() => {
  if (data.value?.source?.path) return data.value.source.path
  if (activePool.value?.source?.path) return activePool.value.source.path
  return pools.value.map((p) => `运营指挥部/选题池/${activeDate.value}-${p.platform}.json`).join('｜')
})

function pickPool(p: string) {
  poolKey.value = p
}

function recStr(rec: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = rec[k]
    if (typeof v === 'string' || typeof v === 'number') return String(v)
  }
  return ''
}
function recNum(rec: Record<string, unknown>, keys: string[]): number | null {
  for (const k of keys) {
    const v = rec[k]
    if (typeof v === 'number' && Number.isFinite(v)) return v
  }
  return null
}
function groupTitle(item: Record<string, unknown>): string {
  return recStr(item, ['title', 'name', 'topic', 'word', 'text']) || '（无标题）'
}
function nodeTitle(n: TopicNode): string {
  return recStr(n, ['title', 'name', 'topic', 'word', 'text']) || '（无标题）'
}
function nodeNum(n: TopicNode, key: string): number | null {
  const v = n[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}
function nodeStr(n: TopicNode, key: string): string {
  const v = n[key]
  return typeof v === 'string' || typeof v === 'number' ? String(v) : ''
}

async function load(silent = false) {
  if (!silent) loading.value = true
  err.value = ''
  try {
    data.value = await api<TopicsPayload>(`/api/topics?date=${activeDate.value}`)
    const ps = Array.isArray(data.value.pools) ? data.value.pools : []
    const withData = ps.find((p) => p.ok !== false && (p.count || 0) > 0)
    poolKey.value = withData?.platform || ps[0]?.platform || ''
  } catch (e: unknown) {
    err.value = errText(e)
  } finally {
    loading.value = false
  }
}

async function refresh() {
  refreshing.value = true
  try {
    await load(true)
  } finally {
    refreshing.value = false
  }
}

onMounted(() => void load())
watch(activeDate, () => {
  data.value = null
  poolKey.value = ''
  void load()
})
</script>

<template>
  <main class="page">
    <AppHeader title="选题池" :subtitle="`${activeDate} · 按平台分开看`" back show-date show-refresh :refreshing="refreshing" @refresh="refresh">
      <template #meta>
        <template v-if="data?.ok && data.count !== undefined">共 {{ data.count }} 条</template>
        <template v-else-if="missing">未落盘</template>
      </template>
    </AppHeader>

    <div v-if="loading && !data" class="page-body page-body--tight">
      <LoadingBlock :rows="3" />
    </div>

    <div v-else-if="err && !data" class="page-body page-body--tight">
      <div class="error-state card">
        <span class="error-ic"><Icon name="alert-triangle" :size="24" /></span>
        <h2>选题池加载失败</h2>
        <p>{{ err }}</p>
        <button type="button" class="btn btn--primary" @click="load()">重新加载</button>
      </div>
    </div>

    <div v-else-if="data" class="page-body page-body--tight">
      <div v-if="err" class="alert-box danger slim">
        <span class="alert-dot"></span>
        <div><b>刷新失败</b><p>{{ err }}</p></div>
      </div>

      <div class="card rule-card">
        <span class="rule-ic"><Icon name="info" :size="16" /></span>
        <p>各平台爆款长在不同地方：头条稿只对标头条爆款、快手稿只对标快手爆款、公众号稿只对标公众号爆款。没落盘的平台不拿别的平台顶替。</p>
      </div>

      <div v-if="missing" class="alert-box amber">
        <span class="alert-dot"></span>
        <div>
          <b>选题池未落盘（不是 0 条）</b>
          <p>{{ data.error || '还没有抓到当天的选题池文件。' }}</p>
          <code v-if="sourcePath" class="alert-path">{{ sourcePath }}</code>
        </div>
      </div>

      <template v-if="hasPools">
        <div class="filter-bar" role="tablist" aria-label="平台选题池">
          <button
            v-for="p in pools"
            :key="p.platform"
            type="button"
            role="tab"
            class="filter-chip"
            :class="{ on: activePool?.platform === p.platform }"
            :aria-selected="activePool?.platform === p.platform"
            @click="pickPool(p.platform)"
          >
            {{ p.label || p.platform }} <span>{{ p.count ?? 0 }}</span>
          </button>
        </div>

        <template v-if="activePool">
          <div v-if="activePool.ok === false" class="alert-box info">
            <span class="alert-dot"></span>
            <div>
              <b>{{ activePool.label || activePool.platform }}选题池未落盘</b>
              <p>{{ activePool.error || `爆款源还没接这个平台（${activePool.where || '待接'}）。` }}</p>
            </div>
          </div>
          <template v-else>
            <div v-if="activePool.stale?.expired" class="alert-box amber">
              <span class="alert-dot"></span>
              <div>
                <b>池子已过期（{{ activePool.stale.hours }} 小时 &gt; 24 小时）</b>
                <p>过期池子只能作题面参考，不许当今天的数据对照。</p>
              </div>
            </div>
            <p class="plan-src">
              <Icon name="clock" :size="13" /> 抓取 {{ activePool.fetched_at || '—' }}｜{{ activePool.count ?? 0 }} 条｜
              <code>{{ activePool.source?.path || sourcePath }}</code>
            </p>

            <div v-if="activePool.groups && activePool.groups.length" class="topic-groups">
              <section v-for="(g, gi) in activePool.groups" :key="gi" class="card topic-group">
                <div class="topic-group__head">
                  <b>{{ g.name }}</b>
                  <span>{{ g.count ?? g.items?.length ?? 0 }} 条</span>
                </div>
                <article v-for="(it, ii) in g.items" :key="ii" class="topic-item">
                  <div class="topic-item__top">
                    <span class="topic-rank">{{ recStr(it, ['rank']) || ii + 1 }}</span>
                    <div class="topic-item__title">{{ groupTitle(it) }}</div>
                  </div>
                  <div class="topic-meta">
                    <span v-if="recStr(it, ['account'])">{{ recStr(it, ['account']) }}</span>
                    <span v-if="recStr(it, ['account_type'])">{{ recStr(it, ['account_type']) }}号</span>
                    <span v-if="recStr(it, ['published_at'])">{{ recStr(it, ['published_at']) }}</span>
                  </div>
                  <div class="topic-metrics">
                    <span>阅读 <b>{{ fmtNum(recNum(it, ['reads', 'read'])) }}</b></span>
                    <span>赞 <b>{{ fmtNum(recNum(it, ['likes', 'like'])) }}</b></span>
                    <span>评 <b>{{ fmtNum(recNum(it, ['comments', 'comment'])) }}</b></span>
                    <span>评分 <b>{{ fmtNum(recNum(it, ['score'])) }}</b></span>
                    <a v-if="recStr(it, ['url'])" :href="recStr(it, ['url'])" target="_blank" rel="noopener" class="topic-link">
                      原文 <Icon name="external-link" :size="12" />
                    </a>
                  </div>
                </article>
              </section>
            </div>
            <div v-else class="card empty-state">
              <span class="empty-ic"><Icon name="hash" :size="26" /></span>
              <h3>这个平台暂时没有选题</h3>
              <p>文件已读到，但分组或条目为空。</p>
            </div>
          </template>
        </template>
      </template>

      <template v-else-if="nodes.length">
        <div class="section-head"><h2>热榜节点</h2><span class="section-hint">共 {{ nodes.length }} 条</span></div>
        <div class="topic-groups">
          <article v-for="(n, i) in nodes" :key="i" class="card topic-node">
            <div class="topic-item__top">
              <span class="topic-rank">{{ nodeStr(n, 'rank') || i + 1 }}</span>
              <div class="topic-item__title">{{ nodeTitle(n) }}</div>
            </div>
            <div class="topic-meta">
              <span v-if="nodeStr(n, 'platform')">{{ nodeStr(n, 'platform') }}</span>
              <span v-if="nodeStr(n, 'account')">{{ nodeStr(n, 'account') }}</span>
              <span v-if="nodeStr(n, 'source')">{{ nodeStr(n, 'source') }}</span>
              <span v-if="nodeStr(n, 'published_at')">{{ nodeStr(n, 'published_at') }}</span>
            </div>
            <div class="topic-metrics">
              <span>阅读 <b>{{ fmtNum(nodeNum(n, 'reads')) }}</b></span>
              <span>赞 <b>{{ fmtNum(nodeNum(n, 'likes')) }}</b></span>
              <span>评 <b>{{ fmtNum(nodeNum(n, 'comments')) }}</b></span>
              <span>分 <b>{{ fmtNum(nodeNum(n, 'score')) }}</b></span>
              <a v-if="nodeStr(n, 'url')" :href="nodeStr(n, 'url')" target="_blank" rel="noopener" class="topic-link">
                原文 <Icon name="external-link" :size="12" />
              </a>
            </div>
          </article>
        </div>
      </template>

      <div v-else-if="!missing" class="card empty-state">
        <span class="empty-ic"><Icon name="hash" :size="26" /></span>
        <h3>选题池为空</h3>
        <p>接口已返回成功，但没有可展示的选题。</p>
      </div>

      <p v-if="sourcePath" class="card admin-note"><Icon name="file-text" :size="14" /> <span>{{ valueText(sourcePath) }}</span></p>
    </div>
  </main>
</template>
