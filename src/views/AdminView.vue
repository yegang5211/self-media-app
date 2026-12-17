<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppHeader from '../components/AppHeader.vue'
import LoadingBlock from '../components/LoadingBlock.vue'
import Icon from '../components/Icon.vue'
import AccountLaneView from '../components/AdminAccountLane.vue'
import AccountQuotaView from '../components/AdminAccountQuota.vue'
import { activeDate } from '../composables/useApp'
import { api, cleanMd, errText, tierClass } from '../api'
import { ADMIN_MODULES, moduleById } from '../data/modules'
import type { AccountLanePayload, AccountQuotaPayload, AdminPayload } from '../types'

const route = useRoute()
const router = useRouter()

const modId = computed(() => String(route.params.mod || 'drafts'))
const current = computed(() => moduleById(modId.value))
const isLane = computed(() => modId.value === 'account-lane')
const isQuota = computed(() => modId.value === 'account-quota')
const loading = ref(true)
const refreshing = ref(false)
const err = ref('')
const data = ref<AdminPayload | null>(null)
const lane = ref<AccountLanePayload | null>(null)
const quota = ref<AccountQuotaPayload | null>(null)

const cols = computed(() => data.value?.cols || [])
const rows = computed(() => data.value?.rows || [])
const kpis = computed(() => data.value?.kpis || [])
const isKeyValue = computed(() => cols.value.length === 2)
const hasContent = computed(() => Boolean(data.value || lane.value || quota.value))
const pageSubtitle = computed(() => {
  if (isLane.value) {
    if (lane.value?.subtitle) return lane.value.subtitle
    if (lane.value) return `源：${lane.value.source || '—'}｜读于 ${lane.value.read_at || '待接'}`
    return '心法＋宪法 解读'
  }
  if (isQuota.value) {
    if (quota.value?.subtitle) return quota.value.subtitle
    if (quota.value) return `源：${quota.value.source || '—'}｜读于 ${quota.value.read_at || '待接'}`
    return '每平台账号发文配额'
  }
  return data.value?.subtitle || '运营模块'
})

function cell(row: Array<string | number | null>, i: number): string {
  return cleanMd(row[i])
}
function cellLong(row: Array<string | number | null>, i: number): boolean {
  const label = String(cols.value[i] || '')
  const val = cell(row, i)
  if (val.length > 18) return true
  return /标题|用途|证据|口径|备注|时间|结果|说明/.test(label) && val.length > 10
}
function tierOf(index: number): string {
  const tiers = data.value?.row_tiers
  return tierClass(Array.isArray(tiers) ? tiers[index] : '')
}

function resetContent() {
  data.value = null
  lane.value = null
  quota.value = null
  err.value = ''
}

async function load(silent = false) {
  if (!silent) loading.value = true
  err.value = ''
  const target = modId.value
  try {
    const qs = `?mod=${encodeURIComponent(target)}&date=${encodeURIComponent(activeDate.value)}`
    if (target === 'account-lane') {
      const res = await api<AccountLanePayload>(`/api/admin${qs}`)
      if (modId.value === target) lane.value = res
    } else if (target === 'account-quota') {
      const res = await api<AccountQuotaPayload>(`/api/admin${qs}`)
      if (modId.value === target) quota.value = res
    } else {
      const res = await api<AdminPayload>(`/api/admin${qs}`)
      if (modId.value === target) data.value = res
    }
  } catch (e: unknown) {
    if (modId.value === target) err.value = errText(e)
  } finally {
    if (modId.value === target) loading.value = false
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

onMounted(() => {
  if (!ADMIN_MODULES.some((m) => m.id === modId.value)) {
    void router.replace('/more/admin/drafts')
    return
  }
  void load()
})

watch(modId, (id) => {
  if (!ADMIN_MODULES.some((m) => m.id === id)) {
    void router.replace('/more/admin/drafts')
    return
  }
  resetContent()
  void load()
})

watch(activeDate, () => {
  resetContent()
  void load()
})
</script>

<template>
  <main class="page">
    <AppHeader
      :title="current.label"
      :subtitle="pageSubtitle"
      back
      show-date
      show-refresh
      :refreshing="refreshing"
      @refresh="refresh"
    />

    <div class="admin-tabs" role="tablist" aria-label="运营模块">
      <router-link
        v-for="m in ADMIN_MODULES"
        :key="m.id"
        :to="`/more/admin/${m.id}`"
        class="admin-tab"
        :class="{ on: m.id === modId }"
        role="tab"
        :aria-selected="m.id === modId"
      >
        <Icon :name="m.icon" :size="14" />
        {{ m.label }}
      </router-link>
    </div>

    <div v-if="loading && !hasContent" class="page-body page-body--tight">
      <LoadingBlock :rows="4" />
    </div>

    <div v-else-if="err && !hasContent" class="page-body page-body--tight">
      <div class="error-state card">
        <span class="error-ic"><Icon name="alert-triangle" :size="24" /></span>
        <h2>{{ current.label }}加载失败</h2>
        <p>{{ err }}</p>
        <button type="button" class="btn btn--primary" @click="load()">重新加载</button>
      </div>
    </div>

    <div v-else class="page-body page-body--tight">
      <div v-if="err" class="alert-box danger slim">
        <span class="alert-dot"></span>
        <div><b>刷新失败</b><p>{{ err }}</p></div>
      </div>

      <AccountLaneView v-if="isLane && lane" :data="lane" />

      <AccountQuotaView
        v-else-if="isQuota && quota"
        :data="quota"
        :date="activeDate"
        @saved="load(true)"
      />

      <template v-else-if="data">
        <section class="card admin-head">
          <div class="admin-head__icon"><Icon :name="current.icon" :size="21" /></div>
          <div>
            <h2>{{ data.title || current.label }}</h2>
            <p v-if="data.subtitle">{{ data.subtitle }}</p>
            <p v-else class="muted">数据日期 {{ activeDate }}</p>
          </div>
        </section>

        <section v-if="kpis.length" class="admin-kpis">
          <div v-for="(k, i) in kpis" :key="i" class="card admin-kpi" :class="k.tone || ''">
            <b>{{ k.value }}</b>
            <span>{{ k.label }}</span>
          </div>
        </section>

        <section v-if="rows.length" class="admin-rows" :class="{ 'is-kv': isKeyValue }">
          <article v-for="(row, ri) in rows" :key="ri" class="card admin-row" :class="`tier-${tierOf(ri)}`">
            <template v-if="isKeyValue">
              <div class="kv-line">
                <span class="kv-line__label">{{ cell(row, 0) }}</span>
                <span class="kv-line__value" :class="{ mono: /时刻|截止/.test(cell(row, 0)) }">{{ cell(row, 1) }}</span>
              </div>
            </template>
            <template v-else>
              <div class="admin-row__index">{{ String(ri + 1).padStart(2, '0') }}</div>
              <div class="admin-row__grid">
                <div v-for="(v, ci) in row" :key="ci" class="data-cell" :class="{ full: cellLong(row, ci) }">
                  <span>{{ cols[ci] || `列 ${ci + 1}` }}</span>
                  <b>{{ cell(row, ci) }}</b>
                </div>
              </div>
            </template>
          </article>
        </section>

        <div v-else class="card empty-state">
          <span class="empty-ic"><Icon name="inbox" :size="26" /></span>
          <h3>读不到数据</h3>
          <p>不是 0，是没读到。可以稍后刷新，或切换日期再看。</p>
        </div>

        <p v-if="data.note" class="card admin-note"><Icon name="info" :size="14" /> <span>{{ data.note }}</span></p>
      </template>
    </div>
  </main>
</template>
