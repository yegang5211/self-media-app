<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import BottomSheet from './BottomSheet.vue'
import Icon from './Icon.vue'
import { api, errText } from '../api'
import type { AccountQuotaPayload, AccountQuotaRow, AccountQuotaSaveResult } from '../types'

const props = defineProps<{ data: AccountQuotaPayload; date?: string }>()
const emit = defineEmits<{ (e: 'saved'): void }>()

const editing = ref<Record<string, number>>({})
const saving = ref(false)
const confirmOpen = ref(false)
const msg = ref('')
const msgTone = ref<'ok' | 'bad'>('ok')

const rows = computed<AccountQuotaRow[]>(() => (Array.isArray(props.data.rows) ? props.data.rows : []))
const dirtyRows = computed(() =>
  rows.value.filter((r) => Number(editing.value[r.key]) !== Number(r.quota)),
)
const dirtyCount = computed(() => dirtyRows.value.length)
const invalidRow = computed(() => {
  for (const r of dirtyRows.value) {
    const v = editing.value[r.key]
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 50) return r
  }
  return null
})
const canSave = computed(() => dirtyCount.value > 0 && !invalidRow.value && !saving.value)

function syncEditing() {
  const next: Record<string, number> = {}
  for (const r of rows.value) next[r.key] = Number(r.quota)
  editing.value = next
}
watch(rows, syncEditing, { immediate: true })
watch(() => props.data.read_at, syncEditing)

function unitText(row: AccountQuotaRow): string {
  return row.unit_label || (row.unit === 'week' ? '每周' : '每日')
}

function listText(v: unknown): string {
  if (Array.isArray(v)) {
    const list = v.map((x) => String(x ?? '').trim()).filter(Boolean)
    return list.length ? list.join('／') : '—'
  }
  const s = String(v ?? '').trim()
  return s || '—'
}

function todayText(row: AccountQuotaRow): string {
  if (row.today_count === null || row.today_count === undefined) return row.today_text || '待接'
  return `今日已排 ${row.today_count} 档`
}

function step(row: AccountQuotaRow, delta: number) {
  const cur = Number(editing.value[row.key])
  const base = Number.isFinite(cur) ? cur : Number(row.quota)
  const next = Math.min(50, Math.max(0, Math.round(base + delta)))
  editing.value = { ...editing.value, [row.key]: next }
  msg.value = ''
}

function onInput(row: AccountQuotaRow, event: Event) {
  const raw = (event.target as HTMLInputElement).value
  const n = raw === '' ? NaN : Number(raw)
  editing.value = { ...editing.value, [row.key]: n }
  msg.value = ''
}

function closeConfirm() {
  if (saving.value) return
  confirmOpen.value = false
}

function askSave() {
  if (!canSave.value) return
  msg.value = ''
  confirmOpen.value = true
}

async function save() {
  if (!canSave.value) return
  const quotas: Record<string, number> = {}
  for (const row of rows.value) quotas[row.key] = Number(editing.value[row.key])
  saving.value = true
  try {
    const qs = new URLSearchParams({ mod: 'account-quota', date: props.date || '' }).toString()
    const r = await api<AccountQuotaSaveResult>(`/api/admin?${qs}`, {
      method: 'POST',
      body: JSON.stringify({ quotas }),
    })
    const result = r.quota || null
    const extra = result ? '' : r.message || ''
    if (r.ok === false) throw new Error(r.error || '保存失败')
    msg.value = `已保存：${r.changed_count ?? 0} 项变更` + (r.backup ? `；备份 ${r.backup}` : '') + (extra ? `；${extra}` : '')
    msgTone.value = 'ok'
    confirmOpen.value = false
    editing.value = { ...editing.value }
    emit('saved')
  } catch (e: unknown) {
    msg.value = '保存失败：' + errText(e)
    msgTone.value = 'bad'
    confirmOpen.value = false
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="quota-view">
    <div v-if="data.ok !== true && data.error" class="alert-box danger slim">
      <span class="alert-dot"></span>
      <div><b>读不到配额数据</b><p>{{ data.error }}</p></div>
    </div>

    <section v-if="data.ok === true" class="card quota-meta-card">
      <div class="quota-pills">
        <span><b>默认</b> {{ data.default_quota_note || '待接' }}</span>
        <span><b>生效</b> {{ data.effective_from || '待接' }}</span>
        <span v-if="data.updated_at"><b>更新</b> {{ data.updated_at }}</span>
        <span v-if="data.updated_by"><b>更新人</b> {{ data.updated_by }}</span>
        <span v-if="data.read_at"><b>读取于</b> {{ data.read_at }}</span>
      </div>
      <p v-if="data.foot_note" class="quota-foot-note">{{ data.foot_note }}</p>
      <p v-if="data.today?.error" class="quota-foot-note bad">今日已排读取失败：{{ data.today.error }}</p>
    </section>

    <div v-if="data.ok === true && rows.length" class="quota-list">
      <article v-for="row in rows" :key="row.key" class="card quota-card">
        <div class="quota-card__top">
          <div class="quota-card__title">
            <b>{{ row.name }}</b>
            <small>{{ row.platform }} · {{ row.account }}</small>
          </div>
          <span class="quota-status">{{ row.status || '—' }}</span>
        </div>

        <div class="quota-control" :class="{ changed: Number(editing[row.key]) !== Number(row.quota) }">
          <span class="quota-control__label">配额</span>
          <div class="quota-stepper">
            <button type="button" aria-label="减少配额" @click="step(row, -1)">−</button>
            <input
              type="number"
              min="0"
              max="50"
              step="1"
              inputmode="numeric"
              :value="editing[row.key]"
              :aria-label="`${row.name} 配额`"
              @input="onInput(row, $event)"
            />
            <button type="button" aria-label="增加配额" @click="step(row, 1)">+</button>
          </div>
          <span class="quota-unit">{{ unitText(row) }} 篇</span>
          <span v-if="Number(editing[row.key]) !== Number(row.quota)" class="quota-changed-tag">已改</span>
        </div>

        <div class="quota-fields">
          <div><span>备稿时间</span><b>{{ row.prep_time || '—' }}</b></div>
          <div><span>进箱时间</span><b>{{ listText(row.box_time) }}</b></div>
          <div><span>发布时间</span><b>{{ listText(row.publish_time) }}</b></div>
          <div><span>今日已排</span><b>{{ todayText(row) }}</b></div>
        </div>

        <p v-if="row.note" class="quota-note">{{ row.note }}</p>
      </article>
    </div>

    <div v-else-if="data.ok === true" class="card empty-state">
      <span class="empty-ic"><Icon name="inbox" :size="26" /></span>
      <h3>读不到配额数据</h3>
      <p>不是 0，是没读到。</p>
    </div>

    <p v-if="msg" class="card quota-msg" :class="msgTone">
      <Icon :name="msgTone === 'ok' ? 'check-circle' : 'alert-triangle'" :size="14" />
      <span>{{ msg }}</span>
    </p>

    <div v-if="dirtyCount" class="quota-save-bar">
      <div class="quota-save-bar__info">
        <b>{{ dirtyCount }} 项未保存</b>
        <small v-if="invalidRow">配额必须是 0–50 的整数</small>
        <small v-else>改动会写回 Web 版同一份配额文件</small>
      </div>
      <button type="button" class="btn btn--primary" :disabled="!canSave" @click="askSave">
        {{ saving ? '保存中…' : '保存配额' }}
      </button>
    </div>

    <BottomSheet
      :open="confirmOpen"
      title="确认保存配额"
      :subtitle="`共 ${dirtyCount} 项修改 · 生效 ${data.effective_from || '—'} 起`"
      @close="closeConfirm"
    >
      <div class="quota-confirm-list">
        <div v-for="row in dirtyRows" :key="row.key" class="quota-confirm-row">
          <span>{{ row.name }}</span>
          <b>{{ row.quota }} → {{ editing[row.key] }} {{ unitText(row) }}</b>
        </div>
      </div>
      <p class="quota-confirm-tip">保存后立即写入配额文件并留备份与变更日志；当日已签排期不会自动改。</p>
      <template #footer>
        <button type="button" class="btn btn--soft" :disabled="saving" @click="closeConfirm">取消</button>
        <button type="button" class="btn btn--primary" :disabled="!canSave" @click="save">
          {{ saving ? '保存中…' : '确认保存' }}
        </button>
      </template>
    </BottomSheet>
  </div>
</template>

<style scoped>
.quota-view {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.quota-meta-card {
  margin-bottom: 10px;
  padding: 12px 13px;
}

.quota-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.quota-pills span {
  padding: 4px 8px;
  border-radius: 8px;
  background: var(--brand-soft);
  color: var(--text-2);
  font-size: 10px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.quota-pills b {
  margin-right: 3px;
  color: var(--brand);
  font-weight: 750;
}

.quota-foot-note {
  margin-top: 8px;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.quota-foot-note.bad {
  color: var(--danger);
}

.quota-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.quota-card {
  padding: 12px;
}

.quota-card__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.quota-card__title {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.quota-card__title b {
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 750;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.quota-card__title small {
  color: var(--muted);
  font-size: 10px;
}

.quota-status {
  flex: none;
  padding: 3px 7px;
  border-radius: 999px;
  background: #e7f8ef;
  color: #12805c;
  font-size: 9.5px;
  font-weight: 700;
  white-space: nowrap;
}

.quota-control {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  margin-top: 10px;
  padding: 8px 9px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--surface-2, #f6f8fc);
}

.quota-control.changed {
  border-color: #f0a43a;
  background: #fffaf0;
}

.quota-control__label {
  color: var(--muted);
  font-size: 10px;
  font-weight: 600;
}

.quota-stepper {
  display: inline-flex;
  align-items: center;
  gap: 0;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: #fff;
}

.quota-stepper button {
  width: 30px;
  height: 30px;
  border: 0;
  background: #f6f8fc;
  color: var(--ink);
  font-size: 16px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
}

.quota-stepper button:active {
  background: #e7eefb;
}

.quota-stepper input {
  width: 42px;
  height: 30px;
  padding: 0;
  border: 0;
  border-left: 1px solid var(--line);
  border-right: 1px solid var(--line);
  background: #fff;
  color: var(--ink);
  font: inherit;
  font-size: 13px;
  font-weight: 750;
  text-align: center;
  font-variant-numeric: tabular-nums;
  -moz-appearance: textfield;
}

.quota-stepper input::-webkit-outer-spin-button,
.quota-stepper input::-webkit-inner-spin-button {
  margin: 0;
  -webkit-appearance: none;
}

.quota-unit {
  color: var(--text-2);
  font-size: 10.5px;
  font-weight: 600;
}

.quota-changed-tag {
  padding: 2px 6px;
  border-radius: 6px;
  background: #fef3c7;
  color: #b45309;
  font-size: 9.5px;
  font-weight: 700;
}

.quota-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 10px;
  margin-top: 10px;
}

.quota-fields > div {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.quota-fields span {
  color: var(--muted);
  font-size: 9.5px;
}

.quota-fields b {
  color: var(--text);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.quota-note {
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px dashed var(--line);
  color: var(--muted);
  font-size: 10px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.quota-msg {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 8px;
  padding: 10px 11px;
  font-size: 10.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.quota-msg.ok {
  color: #12805c;
}

.quota-msg.bad {
  color: var(--danger);
}

.quota-save-bar {
  position: sticky;
  bottom: 76px;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.97);
  box-shadow: 0 8px 24px rgba(15, 28, 51, 0.12);
}

.quota-save-bar__info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.quota-save-bar__info b {
  color: var(--ink);
  font-size: 11.5px;
  font-weight: 750;
}

.quota-save-bar__info small {
  color: var(--muted);
  font-size: 9.5px;
  line-height: 1.4;
}

.quota-save-bar .btn {
  flex: none;
}

.quota-confirm-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 45vh;
  overflow-y: auto;
}

.quota-confirm-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-2, #f6f8fc);
}

.quota-confirm-row span {
  min-width: 0;
  color: var(--text);
  font-size: 11px;
  line-height: 1.45;
}

.quota-confirm-row b {
  flex: none;
  color: var(--brand);
  font-size: 11px;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
}

.quota-confirm-tip {
  margin-top: 10px;
  color: var(--muted);
  font-size: 10.5px;
  line-height: 1.6;
}
</style>
