<template>
  <div v-loading="loading">
    <el-alert v-if="!data.ok" type="warning" show-icon :closable="false"
      :title="`选题池未落盘：${rel}`"
      :description="`${data.error || ''}——各平台爆款要分别抓、分别落盘；没有的平台显示「未接入」，不许拿别的平台的池子顶替。`" />

    <el-card shadow="never" style="margin-top:12px">
      <div class="hd">
        <b>{{ date }} 选题池（按平台维度）</b>
        <span class="tip" v-if="data.ok">共 {{ data.count }} 条</span>
      </div>
      <div class="rule">
        各平台的爆款长在不同地方：<b>头条稿只对标头条爆款</b>、<b>快手稿只对标快手爆款</b>、<b>公众号稿只对标公众号爆款</b>。
        拿别的平台的爆款当对标，标题句式、开头切口、配图思路全不对。
      </div>

      <el-tabs v-model="tab" class="ptabs">
        <el-tab-pane v-for="p in pools" :key="p.platform" :name="p.platform">
          <template #label>
            <span class="tlabel">
              {{ p.label }}
              <em class="cnt" :class="{ zero: !p.count }">{{ p.count }}</em>
            </span>
          </template>

          <!-- 该平台没落盘 -->
          <el-alert v-if="!p.ok" type="info" show-icon :closable="false"
            :title="`${p.label}选题池未落盘（${p.where}）`"
            :description="`${p.error || ''}——爆款源还没接这个平台。**不许拿别的平台的池子顶**：${p.label}的爆款必须从${p.where}里找。`" />
          <el-alert v-else-if="p.stale && p.stale.expired" type="warning" show-icon :closable="false"
            :title="`${p.label}池子已过期（${p.stale.hours} 小时 > 24 小时）`"
            description="过期池子只能作题面参考，不许当今天的数据对照。今晚 22:00 的新池子才是准的。" />

          <template v-else>
            <div class="hd2">
              <span class="tip">抓取时刻 {{ p.fetched_at }}｜{{ p.count }} 条｜来源 {{ p.source?.path }}</span>
            </div>

            <!-- 分组 -->
            <div v-for="g in p.groups" :key="g.name" class="grp">
              <div class="gname">{{ g.name }}<em>（{{ g.count }} 条）</em></div>
              <el-table :data="g.items" size="small" border>
                <el-table-column label="组内第 N" width="86">
                  <template #default="{ row }"><b>{{ row.rank ?? '—' }}</b></template>
                </el-table-column>
                <el-table-column prop="title" label="标题（逐字）" min-width="240" show-overflow-tooltip />
                <el-table-column prop="account" label="账号" width="150" show-overflow-tooltip />
                <el-table-column label="号型" width="80">
                  <template #default="{ row }">{{ row.account_type || '—' }}</template>
                </el-table-column>
                <el-table-column label="阅读" width="90" sortable prop="reads">
                  <template #default="{ row }">{{ fmt(row.reads) }}</template>
                </el-table-column>
                <el-table-column label="赞" width="70" sortable prop="likes">
                  <template #default="{ row }">{{ fmt(row.likes) }}</template>
                </el-table-column>
                <el-table-column label="评" width="70" sortable prop="comments">
                  <template #default="{ row }">{{ fmt(row.comments) }}</template>
                </el-table-column>
                <el-table-column label="发布" width="150">
                  <template #default="{ row }">{{ row.published_at || '—' }}</template>
                </el-table-column>
                <el-table-column label="赞评分" width="90" sortable prop="score">
                  <template #default="{ row }">{{ fmt(row.score) }}</template>
                </el-table-column>
                <el-table-column label="链接" width="80">
                  <template #default="{ row }">
                    <a v-if="row.url" :href="row.url" target="_blank" rel="noopener">原文</a>
                    <span v-else>—</span>
                  </template>
                </el-table-column>
              </el-table>
            </div>

            <!-- 题材验证区：媒体号/低粉门未过，只借题材不进首选区；接口单独给，不能漏给老板 -->
            <div v-if="p.validation_only && p.validation_only.items && p.validation_only.items.length" class="grp validation-only">
              <div class="gname">题材验证区（媒体号，不进首选区）<em>（{{ p.validation_only.items.length }} 条）</em></div>
              <el-table :data="p.validation_only.items" size="small" border>
                <el-table-column prop="title" label="标题（逐字）" min-width="240" show-overflow-tooltip />
                <el-table-column prop="account" label="账号" width="150" show-overflow-tooltip />
                <el-table-column label="号型" width="80">
                  <template #default="{ row }">{{ row.account_type || '—' }}</template>
                </el-table-column>
                <el-table-column label="阅读" width="90" sortable prop="reads">
                  <template #default="{ row }">{{ fmt(row.reads) }}</template>
                </el-table-column>
                <el-table-column label="年龄" width="100">
                  <template #default="{ row }">{{ row.age_hours != null ? row.age_hours + ' 小时' : '—' }}</template>
                </el-table-column>
                <el-table-column label="链接" width="80">
                  <template #default="{ row }">
                    <a v-if="row.url" :href="row.url" target="_blank" rel="noopener">原文</a>
                    <span v-else>—</span>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </template>
        </el-tab-pane>
      </el-tabs>
    </el-card>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { api, fmt } from '../api'
const props = defineProps<{ date: string }>()
const data = ref<any>({ ok: false, pools: [], items: [], count: 0 })
const loading = ref(false)
const tab = ref('tt')
const rel = ref('运营指挥部/选题池/<date>-<platform>.json')
const pools = computed<any[]>(() => data.value.pools || [])
async function load() {
  loading.value = true
  try {
    data.value = await api<any>(`/api/topics?date=${props.date}`)
    const ps = data.value.pools || []
    rel.value = ps.length
      ? ps.map((p: any) => `运营指挥部/选题池/${props.date}-${p.platform}.json`).join('｜')
      : '运营指挥部/选题池/<date>-<platform>.json'
    // 优先落在有数据的平台上
    const withData = ps.find((p: any) => p.ok && p.count)
    if (withData) tab.value = withData.platform
  } finally { loading.value = false }
}
onMounted(load); watch(() => props.date, load)
</script>
<style scoped>
.hd { display: flex; gap: 14px; align-items: baseline; margin-bottom: 10px; }
.hd2 { display: flex; align-items: baseline; margin: 6px 0 10px; }
.tip { color: #606266; font-size: 12px; }
.rule { font-size: 13px; color: #606266; background: #f4f4f5; border-left: 3px solid #909399; padding: 8px 10px; border-radius: 3px; margin-bottom: 10px; }
.tlabel { font-weight: 600; }
.cnt { font-style: normal; font-size: 12px; color: #909399; margin-left: 4px; }
.cnt.zero { color: #c0c4cc; }
.grp { margin-bottom: 16px; }
.gname { font-size: 13px; font-weight: 600; margin: 10px 0 6px; color: #303133; }
.gname em { font-style: normal; font-weight: 400; color: #909399; }
</style>
