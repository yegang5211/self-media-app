<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AppHeader from '../components/AppHeader.vue'
import LoadingBlock from '../components/LoadingBlock.vue'
import Icon from '../components/Icon.vue'
import { api, errText } from '../api'
import type { TemplateItem, TemplatesPayload } from '../types'

const loading = ref(true)
const refreshing = ref(false)
const err = ref('')
const templates = ref<Record<string, TemplateItem>>({})
const origBodies = ref<Record<string, string>>({})
const placeholders = ref<string[]>([])
const updatedAt = ref<string | null>(null)
const updatedBy = ref<string | null>(null)
const savingKey = ref('')
const savedKey = ref('')
const saveErr = ref<Record<string, string>>({})

const keys = computed(() => Object.keys(templates.value))

function ph(p: string): string {
  return '{{' + p + '}}'
}

function apply(d: TemplatesPayload) {
  const next: Record<string, TemplateItem> = {}
  for (const [k, v] of Object.entries(d.templates || {})) {
    next[k] = { title: v.title || k, cron_at: v.cron_at, to: v.to, body: String(v.body ?? '') }
  }
  templates.value = next
  const orig: Record<string, string> = {}
  for (const [k, v] of Object.entries(next)) orig[k] = v.body
  origBodies.value = orig
  placeholders.value = Array.isArray(d.placeholders) ? d.placeholders : []
  updatedAt.value = d.updated_at || null
  updatedBy.value = d.updated_by || null
}

function dirty(key: string): boolean {
  return Boolean(templates.value[key]) && templates.value[key].body !== origBodies.value[key]
}

async function load(silent = false) {
  if (!silent) loading.value = true
  err.value = ''
  try {
    const d = await api<TemplatesPayload>('/api/templates')
    if (d.ok === false) throw new Error(d.error || '读取模板失败')
    apply(d)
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

async function save(key: string) {
  const t = templates.value[key]
  if (!t) return
  saveErr.value = { ...saveErr.value, [key]: '' }
  savedKey.value = ''
  if (!t.body.trim()) {
    saveErr.value = { ...saveErr.value, [key]: '模板不能为空' }
    return
  }
  savingKey.value = key
  try {
    const payload = { templates: templates.value, by: '手机版编辑' }
    const r = await api<TemplatesPayload>('/api/templates', { method: 'POST', body: JSON.stringify(payload) })
    if (r.ok === false) throw new Error(r.error || '保存失败')
    origBodies.value = { ...origBodies.value, [key]: t.body }
    updatedAt.value = r.updated_at || updatedAt.value
    updatedBy.value = r.updated_by || updatedBy.value
    savedKey.value = key
  } catch (e: unknown) {
    saveErr.value = { ...saveErr.value, [key]: errText(e) }
  } finally {
    savingKey.value = ''
  }
}

onMounted(() => void load())
</script>

<template>
  <main class="page">
    <AppHeader title="通知模板" subtitle="晨报 / 复盘 / 就绪清单" back show-refresh :refreshing="refreshing" @refresh="refresh">
      <template #meta>
        <template v-if="updatedAt">上次保存 {{ updatedAt }}</template>
      </template>
    </AppHeader>

    <div v-if="loading && !keys.length" class="page-body page-body--tight">
      <LoadingBlock :rows="4" />
    </div>

    <div v-else-if="err && !keys.length" class="page-body page-body--tight">
      <div class="error-state card">
        <span class="error-ic"><Icon name="alert-triangle" :size="24" /></span>
        <h2>通知模板加载失败</h2>
        <p>{{ err }}</p>
        <button type="button" class="btn btn--primary" @click="load()">重新加载</button>
      </div>
    </div>

    <div v-else class="page-body page-body--tight">
      <div v-if="err" class="alert-box danger slim">
        <span class="alert-dot"></span>
        <div><b>刷新失败</b><p>{{ err }}</p></div>
      </div>

      <section class="card placeholders-card">
        <div class="ph-head">
          <b>可用占位符</b>
          <span v-if="updatedAt">{{ updatedAt }}<template v-if="updatedBy"> · {{ updatedBy }}</template> 保存</span>
        </div>
        <div class="ph-list">
          <code v-for="p in placeholders" :key="p">{{ ph(p) }}</code>
        </div>
        <p class="ph-note">保存写回 Web 版同一份 data/templates.json；每次只改当前这一条，不改其它模板。</p>
      </section>

      <div class="template-list">
        <article v-for="key in keys" :key="key" class="card template-card">
          <div class="template-head">
            <h3>{{ templates[key].title }}</h3>
            <div class="template-tags">
              <span v-if="templates[key].cron_at" class="pill primary subtle">{{ templates[key].cron_at }}</span>
              <span v-if="templates[key].to" class="pill neutral subtle">→ {{ templates[key].to }}</span>
            </div>
          </div>

          <textarea
            v-model="templates[key].body"
            class="template-body"
            rows="8"
            spellcheck="false"
            :aria-label="`${templates[key].title} 模板内容`"
          ></textarea>

          <div class="template-foot">
            <span v-if="saveErr[key]" class="template-msg bad">{{ saveErr[key] }}</span>
            <span v-else-if="savedKey === key && !dirty(key)" class="template-msg ok"><Icon name="check" :size="14" /> 已保存</span>
            <span v-else-if="dirty(key)" class="template-msg warn">有未保存修改</span>
            <span v-else class="template-msg">与盘上一致</span>
            <button
              type="button"
              class="btn btn--primary btn--sm"
              :disabled="!dirty(key) || !templates[key].body.trim() || savingKey === key"
              @click="save(key)"
            >
              {{ savingKey === key ? '保存中…' : '保存这条' }}
            </button>
          </div>
        </article>
      </div>
    </div>
  </main>
</template>
