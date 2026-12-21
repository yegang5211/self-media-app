<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import AppHeader from '../components/AppHeader.vue'
import BottomSheet from '../components/BottomSheet.vue'
import LoadingBlock from '../components/LoadingBlock.vue'
import SourcesList from '../components/SourcesList.vue'
import StatusPill from '../components/StatusPill.vue'
import Icon from '../components/Icon.vue'
import { activeDate } from '../composables/useApp'
import { api, errText } from '../api'
import type { CommentRow, CommentThreadItem, CommentsPayload } from '../types'

const loading = ref(true)
const refreshing = ref(false)
const err = ref('')
const data = ref<CommentsPayload | null>(null)
const detailOpen = ref(false)
const detail = ref<CommentRow | null>(null)

const summary = computed(() => data.value?.summary || null)

function numText(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '读不到'
  return String(v)
}

function repliedRate(r: CommentRow): string {
  if (r.reply_rate === null || r.reply_rate === undefined) return '读不到'
  const total = r.thread?.length ?? 0
  return `${r.replied ?? 0}/${total} · ${Math.round(r.reply_rate * 100)}%`
}

function threadLabel(c: CommentThreadItem): string {
  if (c.replied_by_us) return '我方已回'
  if (c.replied_unknown) return '有回复·身份未知'
  if (c.replied && c.reply_is_alt) return '仅小号回'
  if (c.replied) return '已回'
  return '未回'
}
function threadTone(c: CommentThreadItem): string {
  if (c.replied_by_us) return 'success'
  if (c.replied_unknown) return 'neutral'
  if (c.replied) return 'neutral'
  return 'warning'
}
function detailStatusLabel(r: CommentRow): string {
  if (r.status === 'pending') return '待抓取'
  if (r.status !== 'ok') return '读不到'
  if (r.count_only) return '仅条数'
  return r.basis_type === 'read' ? '直读' : basisWord(r)
}
function detailStatusTone(r: CommentRow): string {
  if (r.status === 'pending' || r.count_only) return 'warning'
  if (r.status !== 'ok') return 'danger'
  return r.basis_type === 'read' ? 'success' : 'warning'
}

function basisWord(r: CommentRow): string {
  return r.basis_type === 'inferred' ? '推断值（没有直读）' : '推定值（非直读）'
}
function basisText(r: CommentRow): string {
  return r.basis || r.why || '接口未写依据'
}

function openDetail(r: CommentRow) {
  detail.value = r
  detailOpen.value = true
}

async function load(silent = false) {
  if (!silent) loading.value = true
  err.value = ''
  try {
    data.value = await api<CommentsPayload>(`/api/comments?date=${activeDate.value}`)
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
  void load()
})

const detailRate = computed(() => (detail.value ? repliedRate(detail.value) : ''))
</script>

<template>
  <main class="page">
    <AppHeader
      title="评论互动"
      :subtitle="`${activeDate} · 抓取件 ${data?.at || '无'}`"
      show-date
      show-refresh
      :refreshing="refreshing"
      @refresh="refresh"
    >
      <template #meta>
        <template v-if="data">作品 {{ data.summary.works }} 档</template>
      </template>
    </AppHeader>

    <div v-if="loading && !data" class="page-body">
      <LoadingBlock :rows="4" />
    </div>

    <div v-else-if="err && !data" class="page-body">
      <div class="error-state card">
        <span class="error-ic"><Icon name="alert-triangle" :size="24" /></span>
        <h2>评论数据加载失败</h2>
        <p>{{ err }}</p>
        <button type="button" class="btn btn--primary" @click="load()">重新加载</button>
      </div>
    </div>

    <div v-else-if="data && summary" class="page-body">
      <div v-if="err" class="alert-box danger slim">
        <span class="alert-dot"></span>
        <div><b>刷新失败</b><p>{{ err }}</p></div>
      </div>

      <div v-if="!data.ok" class="alert-box amber">
        <span class="alert-dot"></span>
        <div>
          <b>还没有可用的评论抓取件</b>
          <p>{{ data.why || '下面的每一档显示「读不到」，不是 0 条评论。' }}</p>
        </div>
      </div>

      <section class="card comments-summary">
        <div class="cs-top">
          <div>
            <span class="cs-kicker">新增评论</span>
            <div class="cs-big" :class="{ pending: summary.comments_new === null }">
              {{ summary.comments_new === null ? '读不到' : summary.comments_new }}
            </div>
          </div>
          <div class="cs-side">
            <div><b>{{ summary.works }}</b><span>作品</span></div>
            <div><b>{{ summary.with_comments }}</b><span>有评论</span></div>
          </div>
        </div>
        <div class="cs-grid">
          <div>
            <span>我方已回</span>
            <b>{{ summary.replied === null || summary.threads === null ? '读不到' : `${summary.replied}/${summary.threads}` }}</b>
          </div>
          <div>
            <span>回复率</span>
            <b>{{ summary.reply_rate === null ? '读不到' : `${Math.round(summary.reply_rate * 100)}%` }}</b>
          </div>
          <div>
            <span>对方再接话</span>
            <b :class="{ bad: (summary.followup || 0) > 0 }">{{ numText(summary.followup) }}</b>
          </div>
          <div>
            <span>读不到</span>
            <b :class="{ bad: summary.unreadable > 0 }">{{ summary.unreadable }}</b>
          </div>
        </div>
      </section>

      <div v-if="summary.pending" class="info-line">
        <Icon name="clock" :size="14" />
        <span>另有 {{ summary.pending }} 档在最近一次评论抓取后发布，待下一轮抓取后更新（不计入读不到）。</span>
      </div>
      <div v-if="summary.reply_unknown" class="info-line">
        <Icon name="info" :size="14" />
        <span>有 {{ summary.reply_unknown }} 条评论的回复人身份读不到，我方已回／回复率暂不计算。</span>
      </div>

      <div v-if="data.alt_accounts && data.alt_accounts.configured === false && data.alt_accounts.note" class="info-line">
        <Icon name="info" :size="14" />
        <span>{{ data.alt_accounts.note }}</span>
      </div>

      <div v-if="data.rows.length" class="comment-list">
        <article
          v-for="(r, i) in data.rows"
          :key="`${r.gid}-${i}`"
          class="card comment-card"
          role="button"
          tabindex="0"
          @click="openDetail(r)"
          @keydown.enter="openDetail(r)"
        >
          <div class="cc-top">
            <span class="cc-sym" :class="{ warn: r.sym === '▶' || r.sym === '…', bad: r.sym === '?' }">{{ r.sym || '·' }}</span>
            <div class="cc-head">
              <b>{{ r.platform }}<template v-if="r.account">·{{ r.account }}</template></b>
              <span>{{ r.work?.slot || '—' }} · {{ r.gid || '无 gid' }}</span>
            </div>
            <span class="cc-new" :class="{ pending: r.status !== 'ok' || r.comments_new === null || r.comments_new === undefined }">
              {{ r.status === 'pending' ? '待抓取' : (r.comments_new === null || r.comments_new === undefined ? '读不到' : `+${r.comments_new}`) }}
            </span>
          </div>

          <h3 class="cc-title">{{ r.work?.title || '（无标题）' }}</h3>

          <div v-if="r.status !== 'ok'" class="cc-unread" :class="{ 'cc-unread--pending': r.status === 'pending' }">
            <Icon :name="r.status === 'pending' ? 'clock' : 'alert-triangle'" :size="14" />
            {{ r.status === 'pending' ? '待抓取：' : '读不到：' }}{{ r.why || '没有说明' }}
          </div>
          <template v-else>
            <div class="cc-stats" :class="{ 'cc-stats--two': r.count_only }">
              <div>
                <span>评论总数</span>
                <b>{{ numText(r.comments_total) }}</b>
              </div>
              <div v-if="r.count_only">
                <span>新增评论</span>
                <b>{{ numText(r.comments_new) }}</b>
              </div>
              <template v-else>
                <div>
                  <span>已回 / 回复率</span>
                  <b>{{ repliedRate(r) }}</b>
                </div>
                <div>
                  <span>再接话</span>
                  <b :class="{ bad: (r.followup || 0) > 0 }">{{ numText(r.followup) }}</b>
                </div>
                <div>
                  <span>连续零回复</span>
                  <b :class="{ bad: (r.zero_reply_days || 0) >= 2 }">
                    {{ r.zero_reply_days === null || r.zero_reply_days === undefined ? '不可判定' : `${r.zero_reply_days} 天` }}
                  </b>
                </div>
              </template>
            </div>

            <div v-if="r.count_only" class="cc-unread cc-unread--info">
              <Icon name="info" :size="14" /> 仅读到平台评论数；评论原文和回复情况未接入
            </div>
            <div v-else-if="r.reply_unknown" class="cc-unread cc-unread--info">
              <Icon name="info" :size="14" /> 其中 {{ r.reply_unknown }} 条评论有回复，但接口不提供回复人，回复率按「读不到」显示
            </div>

            <template v-if="r.thread && r.thread.length">
              <div v-for="(c, j) in r.thread.slice(0, 2)" :key="j" class="thread-preview">
                <span class="tp-who">{{ c.author_masked || '读者' }}</span>
                <span class="tp-text">{{ c.text }}</span>
                <span class="tp-tag" :class="threadTone(c)">{{ threadLabel(c) }}</span>
              </div>
              <div v-if="r.thread.length > 2" class="tp-more">另有 {{ r.thread.length - 2 }} 条评论，点开看全部 ›</div>
            </template>
            <div v-else-if="!r.count_only" class="cc-zero">
              {{ r.basis_type === 'inferred' ? '推断 0 条（没有直读）' : '读过，到读数时刻 0 条评论' }}
            </div>
          </template>

          <div class="cc-foot">
            <span>读于 {{ r.read_at || '—' }}</span>
            <span class="rc-why">全部详情 <Icon name="chevron-right" :size="13" /></span>
          </div>
        </article>
      </div>

      <div v-else class="card empty-state">
        <span class="empty-ic"><Icon name="chat" :size="26" /></span>
        <h3>当天没有评论记录</h3>
        <p>抓取件里没有作品行。读不到与 0 条评论是两件事。</p>
      </div>

      <p class="page-note">
        数据只来自盘上抓取件（运营指挥部/state/comments-{{ activeDate }}.json），页面不直连平台；回复率只算我方主号回的，小号不计。
      </p>
    </div>

    <BottomSheet
      :open="detailOpen"
      :title="detail ? `${detail.platform}${detail.account ? `·${detail.account}` : ''}` : '评论详情'"
      :subtitle="detail ? `${detail.work?.slot || '—'} · ${detail.work?.published_at || '未发'} · ${detail.gid || ''}` : ''"
      @close="detailOpen = false"
    >
      <template v-if="detail">
        <div class="row-detail__head">
          <div class="row-detail__pills">
            <StatusPill
              :label="detailStatusLabel(detail)"
              :tone="detailStatusTone(detail)"
            />
            <span v-if="detail.read_at" class="fresh-tag"><i></i>{{ detail.read_at }}</span>
          </div>
          <h3 class="row-detail__title">{{ detail.work?.title || '（无标题）' }}</h3>
        </div>

        <div v-if="detail.status === 'ok'" class="cc-stats cc-stats--detail" :class="{ 'cc-stats--two': detail.count_only }">
          <div><span>评论总数</span><b>{{ numText(detail.comments_total) }}</b></div>
          <div v-if="detail.count_only"><span>新增评论</span><b>{{ numText(detail.comments_new) }}</b></div>
          <template v-else>
            <div><span>新增评论</span><b>{{ numText(detail.comments_new) }}</b></div>
            <div><span>已回 / 回复率</span><b>{{ detailRate }}</b></div>
            <div><span>对方再接话</span><b :class="{ bad: (detail.followup || 0) > 0 }">{{ numText(detail.followup) }}</b></div>
            <div>
              <span>连续零回复</span>
              <b :class="{ bad: (detail.zero_reply_days || 0) >= 2 }">
                {{ detail.zero_reply_days === null || detail.zero_reply_days === undefined ? '不可判定' : `${detail.zero_reply_days} 天` }}
              </b>
            </div>
            <div><span>状态符</span><b>{{ detail.sym || '—' }}</b></div>
          </template>
        </div>

        <div v-if="detail.status === 'pending'" class="alert-box amber">
          <span class="alert-dot"></span>
          <div><b>待抓取</b><p>{{ detail.why || '该作品发布晚于最近一次评论抓取，待下一轮抓取后更新。' }}</p></div>
        </div>
        <div v-else-if="detail.status !== 'ok'" class="alert-box danger">
          <span class="alert-dot"></span>
          <div><b>这一档读不到</b><p>{{ detail.why || '没有说明' }}</p></div>
        </div>
        <div v-else-if="detail.count_only" class="alert-box amber">
          <span class="alert-dot"></span>
          <div><b>仅读到评论数</b><p>平台指标能读到评论 {{ numText(detail.comments_total) }} 条；评论原文和回复情况未接入，不按 0 计。</p></div>
        </div>
        <div v-else-if="detail.reply_unknown" class="alert-box amber">
          <span class="alert-dot"></span>
          <div><b>回复情况读不到</b><p>其中 {{ detail.reply_unknown }} 条评论有回复，但平台接口不提供回复人，无法判断是否我方已回；回复率不计算，不当作 0%。</p></div>
        </div>

        <section v-if="detail.thread && detail.thread.length" class="sheet-section">
          <h3 class="sheet-section__title">评论原文 <small>作者已脱敏，共 {{ detail.thread.length }} 条</small></h3>
          <div class="thread-list">
            <div v-for="(c, i) in detail.thread" :key="i" class="thread-item">
              <div class="thread-item__top">
                <b>{{ c.author_masked || '读者' }}</b>
                <span>{{ c.at || '—' }}</span>
              </div>
              <p>{{ c.text }}</p>
              <div class="thread-item__tags">
                <span class="pill" :class="threadTone(c)">{{ threadLabel(c) }}</span>
                <span v-if="c.followup" class="pill danger">对方再接话</span>
              </div>
            </div>
          </div>
        </section>
        <section v-else class="sheet-section">
          <h3 class="sheet-section__title">评论原文</h3>
          <div v-if="detail.status === 'pending'" class="cc-unread cc-unread--pending">待抓取：{{ detail.why || '待下一轮评论抓取后更新' }}</div>
          <div v-else-if="detail.status !== 'ok'" class="cc-unread">读不到：{{ detail.why || '没有说明' }}</div>
          <div v-else-if="detail.count_only" class="cc-zero">仅读到平台评论数（{{ numText(detail.comments_total) }} 条），评论原文未接入。</div>
          <div v-else-if="detail.basis_type === 'inferred'" class="alert-box amber">
            <span class="alert-dot"></span>
            <div><b>推断 0 条（没有直读）</b><p>{{ basisText(detail) }}</p></div>
          </div>
          <div v-else class="cc-zero">到读数时刻 0 条评论——是「读过、真没有」，不是读不到。</div>
        </section>

        <div v-if="detail.zero_reply_note" class="why-box">
          <span class="why-box__label">连续零回复说明</span>
          <p>{{ detail.zero_reply_note }}</p>
        </div>

        <div v-if="detail.basis_type && detail.basis_type !== 'read'" class="why-box">
          <span class="why-box__label">{{ basisWord(detail) }}</span>
          <p>{{ basisText(detail) }}</p>
        </div>

        <div v-if="detail.scrape_source" class="why-box">
          <span class="why-box__label">抓取来源</span>
          <p><code>{{ detail.scrape_source }}</code></p>
        </div>

        <section class="sheet-section">
          <h3 class="sheet-section__title">数据来源 <small>文件路径与读取时刻</small></h3>
          <SourcesList :sources="detail.sources" />
        </section>
      </template>
    </BottomSheet>
  </main>
</template>
