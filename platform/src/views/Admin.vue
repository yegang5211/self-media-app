<template>
  <div class="admin">
    <div class="tabs">
      <button v-for="m in mods" :key="m.id" :class="['tab', { on: m.id === cur }]" @click="pick(m.id)">
        {{ m.label }}
      </button>
    </div>

    <el-card shadow="never" v-loading="loading" v-if="cur !== 'account-lane' && cur !== 'account-quota'">
      <div class="hd">
        <span class="ttl">{{ data.title }}</span>
        <span class="sub">{{ data.subtitle }}</span>
      </div>

      <div class="kpis" v-if="data.kpis && data.kpis.length">
        <div v-for="(k, i) in data.kpis" :key="i" :class="['kpi', k.tone || '']">
          <div class="n">{{ k.value }}</div>
          <div class="l">{{ k.label }}</div>
        </div>
      </div>

      <el-table :data="tableRows" size="small" border v-if="data.cols && data.cols.length"
                :row-class-name="rowClass">
        <el-table-column v-for="(c, i) in data.cols" :key="i" :prop="'c' + i" :label="c" show-overflow-tooltip />
      </el-table>

      <el-empty v-if="!data.rows || !data.rows.length" description="读不到数据（不是 0，是没读到）" :image-size="70" />

      <div class="note" v-if="data.note">{{ data.note }}</div>
    </el-card>

    <el-card v-if="cur === 'account-quota'" shadow="never" class="quota-card" v-loading="quotaLoading">
      <div class="hd">
        <span class="ttl">每平台账号发文配额</span>
        <span class="sub" v-if="quota && quota.ok">源：{{ quota.source }}｜读于 {{ quota.read_at }}</span>
      </div>
      <template v-if="quota && quota.ok">
        <div class="quota-default">{{ quota.default_quota_note || ('默认配额 ' + (quota.default_quota ?? '—') + ' 篇/天（未单独设置的账号按此值）') }}</div>
        <el-table :data="quota.rows" size="small" border>
          <el-table-column prop="platform" label="平台" width="90" />
          <el-table-column prop="account" label="账号" width="120" />
          <el-table-column prop="name" label="名称" min-width="170" show-overflow-tooltip />
          <el-table-column label="配额" width="130">
            <template #default="{ row }">
              <el-input-number v-model="quotaEditing[row.key]" :min="0" :max="50" :step="1"
                               :precision="0" size="small" controls-position="right" style="width: 105px" />
            </template>
          </el-table-column>
          <el-table-column label="单位" width="75">
            <template #default="{ row }">{{ row.unit === 'week' ? '每周' : '每日' }}</template>
          </el-table-column>
          <el-table-column label="备稿时间" width="110">
            <template #default="{ row }"><span class="time-cell">{{ timeText(row.prep_time) }}</span></template>
          </el-table-column>
          <el-table-column label="进箱时间" min-width="210">
            <template #default="{ row }"><span class="time-cell">{{ timeListText(row.box_time) }}</span></template>
          </el-table-column>
          <el-table-column label="发布时间" min-width="170">
            <template #default="{ row }"><span class="time-cell">{{ timeListText(row.publish_time) }}</span></template>
          </el-table-column>
          <el-table-column prop="status" label="状态" width="80" />
          <el-table-column prop="note" label="备注" min-width="240" show-overflow-tooltip />
          <el-table-column label="今日已排" width="135">
            <template #default="{ row }">
              <span v-if="row.today_count === null || row.today_count === undefined">待接</span>
              <span v-else>今日已排 {{ row.today_count }} 档</span>
            </template>
          </el-table-column>
        </el-table>
        <div class="quota-foot">
          <span class="quota-note">{{ quota.foot_note || ('生效 ' + (quota.effective_from || '—') + ' 起；当日已签排期不会自动改') }}</span>
          <span class="quota-dirty" v-if="quotaDirty">有未保存修改</span>
          <el-button type="primary" size="small" :loading="quotaSaving"
                     :disabled="!quotaDirty || quotaSaving" @click="saveQuota">保存配额</el-button>
        </div>
        <div class="quota-msg" v-if="quotaMsg">{{ quotaMsg }}</div>
      </template>
      <template v-else-if="!quotaLoading">
        <el-alert type="error" :closable="false" show-icon
                  :title="'读不到配额数据：' + ((quota && quota.error) || '数据文件读不到')" />
      </template>
    </el-card>

    <el-card v-if="cur === 'account-lane'" shadow="never" class="lane-card" v-loading="laneLoading">
      <div class="hd">
        <span class="ttl">{{ lane?.title || '心法＋宪法 解读' }}</span>
        <span class="sub" v-if="lane">源：{{ lane.source }}｜读于 {{ lane.read_at || '待接' }}</span>
      </div>
      <template v-if="lane">
        <div class="lane-meta">
          <span class="pill"><b>心法</b> {{ lane.meta?.mindset_version || '待接' }}</span>
          <span class="pill"><b>宪法</b> {{ lane.meta?.constitution_version || '待接' }}</span>
          <span class="pill"><b>生效</b> {{ lane.meta?.effective || '待接' }}</span>
          <span class="pill"><b>数据文件读于</b> {{ lane.read_at || '待接' }}</span>
          <span class="pill" v-if="lane.updated_at"><b>文件更新</b> {{ lane.updated_at }}</span>
        </div>
        <div class="lane-hint">自下而上：底层 → 平台 → 账号（页面自上而下显示第 3 层 → 第 2 层 → 第 1 层）</div>
        <el-alert v-if="lane.ok !== true" type="error" :closable="false" show-icon
                  :title="'读不到完整数据：' + (lane.error || '数据文件缺少必要字段')" class="lane-err" />

        <!-- 顶部：分层金字塔总图（上窄下宽；顶层=第3层，底层=第1层） -->
        <div class="pyramid-wrap" data-viz="pyramid">
          <div class="pyramid-head">
            <span class="pyramid-title"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 18H3L12 3zM12 9l5 10H7l5-10z"/></svg>分层金字塔</span>
            <span class="pyramid-sub">自下而上：底层 → 平台 → 账号｜点击任意一层跳到对应层级</span>
          </div>
          <div class="pyramid" role="group" aria-label="分层金字塔总图">
            <button type="button" class="pyr-tier pyr-accounts" data-tier="accounts"
                    :title="'第 3 层 ' + (lane.layers?.accounts?.name || '账号层·定制') + '（' + counts.accounts + ' 个）'"
                    @click="scrollToLayer('layer-3')">
              <span class="pyr-inner">
                <span class="pyr-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg></span>
                <span class="pyr-no">第 3 层</span>
                <span class="pyr-name">{{ lane.layers?.accounts?.name || '账号层·定制' }}</span>
                <span class="pyr-count">{{ counts.accounts }} 个</span>
              </span>
            </button>
            <button type="button" class="pyr-tier pyr-platform" data-tier="platform"
                    :title="'第 2 层 ' + (lane.layers?.platform?.name || '平台层·分治') + '（' + counts.platform + ' 条）'"
                    @click="scrollToLayer('layer-2')">
              <span class="pyr-inner">
                <span class="pyr-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l10 6-10 6L2 8l10-6zM2 16l10 6 10-6M2 12l10 6 10-6"/></svg></span>
                <span class="pyr-no">第 2 层</span>
                <span class="pyr-name">{{ lane.layers?.platform?.name || '平台层·分治' }}</span>
                <span class="pyr-count">{{ counts.platform }} 条</span>
              </span>
            </button>
            <button type="button" class="pyr-tier pyr-base" data-tier="base"
                    :title="'第 1 层 ' + (lane.layers?.base?.name || '底层·通用') + '（' + counts.base + ' 条）'"
                    @click="scrollToLayer('layer-1')">
              <span class="pyr-inner">
                <span class="pyr-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15z"/></svg></span>
                <span class="pyr-no">第 1 层</span>
                <span class="pyr-name">{{ lane.layers?.base?.name || '底层·通用' }}</span>
                <span class="pyr-count">{{ counts.base }} 条</span>
              </span>
            </button>
          </div>
          <div class="pyr-foot">一张图看全：底层 13 条通用判据 → 平台 5 条分治 → 账号 6 个落地</div>
        </div>

        <!-- 第 3 层：账号层·定制 -->
        <section class="layer layer-accounts" id="layer-3" data-layer-id="accounts"
                 :style="{ '--lc': LAYER_META.accounts.color, '--lbg': LAYER_META.accounts.bg }">
          <div class="layer-hd">
            <span class="layer-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="LAYER_META.accounts.icon"/></svg></span>
            <span class="layer-no">第 3 层</span>
            <span class="layer-name">{{ lane.layers?.accounts?.name || '账号层·定制' }}</span>
            <span class="layer-scope">{{ lane.layers?.accounts?.scope || '' }}</span>
            <span class="layer-count" v-if="lane.layers?.accounts?.items">{{ lane.layers.accounts.items.length }} 个</span>
          </div>
          <template v-if="accountCards.length">
            <div class="acct-cards">
              <article v-for="(a, i) in accountCards" :key="'a' + i" :data-platform="a.platform"
                       :class="['acct-card', { pending: a.pending }]"
                       :style="{ '--pc': a.meta.color, '--pbg': a.meta.bg, '--ptint': a.meta.tint }">
                <div class="acct-hd">
                  <span class="acct-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="a.meta.icon"/></svg></span>
                  <div class="acct-hd-main">
                    <div class="acct-name">{{ a.name }}</div>
                    <div class="acct-sub"><span>{{ a.platform }}</span><span class="dot">·</span><span>{{ a.account }}</span></div>
                  </div>
                  <span :class="['status-badge', a.pending ? 'pending' : 'on']"><span class="dot"></span>{{ a.status || '待接' }}</span>
                </div>
                <div class="acct-tag">{{ a.lane_tag }}</div>
                <div class="acct-bio">{{ a.bio }}</div>
                <div class="acct-fields">
                  <div class="kv"><span class="k"><svg class="k-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z M12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/></svg>定位</span><span class="v">{{ a.positioning }}</span></div>
                  <div class="kv"><span class="k"><svg class="k-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>栏目</span><span class="v">{{ a.columns }}</span></div>
                  <div class="kv"><span class="k"><svg class="k-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.8 5.9 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.4l1.1-6.2L3 9.8l6.2-.9L12 3z"/></svg>重点</span><span class="v">{{ a.focus }}</span></div>
                  <div class="kv"><span class="k"><svg class="k-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zm0-14v4l3 2"/></svg>节奏</span><span class="v">{{ a.rhythm }}</span></div>
                  <div class="kv"><span class="k"><svg class="k-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16v-4M12 8h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>备注</span><span class="v">{{ a.status_note }}</span></div>
                </div>
                <div class="acct-timeline" data-viz="timeline">
                  <div class="tl-hd">
                    <svg class="tl-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zm0-14v4l3 2"/></svg>
                    <span>发布节奏时间轴</span>
                    <span class="tl-src">源：账号发文配额.json</span>
                  </div>
                  <div v-if="a.times.length" class="tl-track">
                    <div v-for="(t, j) in a.times" :key="'t' + j" class="tl-item">
                      <span class="tl-dot"></span>
                      <span class="tl-time">{{ t }}</span>
                    </div>
                  </div>
                  <div v-else class="tl-empty">待定／待接入</div>
                </div>
                <div class="acct-ref"><span class="ref">{{ a.ref }}</span></div>
              </article>
            </div>
          </template>
          <el-empty v-else description="读不到 accounts 层" :image-size="50" />
        </section>

        <!-- 第 2 层：平台层·分治 -->
        <section class="layer layer-platform" id="layer-2" data-layer-id="platform"
                 :style="{ '--lc': LAYER_META.platform.color, '--lbg': LAYER_META.platform.bg }">
          <div class="layer-hd">
            <span class="layer-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="LAYER_META.platform.icon"/></svg></span>
            <span class="layer-no">第 2 层</span>
            <span class="layer-name">{{ lane.layers?.platform?.name || '平台层·分治' }}</span>
            <span class="layer-scope">{{ lane.layers?.platform?.scope || '' }}</span>
            <span class="layer-count" v-if="lane.layers?.platform?.items">{{ lane.layers.platform.items.length }} 条</span>
          </div>
          <div class="layer-sum" v-if="lane.layers?.platform?.summary">{{ lane.layers.platform.summary }}</div>
          <template v-if="platformCards.length">
            <div class="plat-grid">
              <article v-for="g in platformCards" :key="g.key" :data-platform="g.key"
                       :class="['plat-card', { 'plat-pending': g.key === '抖音' }]"
                       :style="{ '--pc': g.meta.color, '--pbg': g.meta.bg, '--ptint': g.meta.tint }">
                <div class="plat-colorbar"></div>
                <div class="plat-hd">
                  <span class="plat-round"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="g.meta.icon"/></svg></span>
                  <span class="plat-name">{{ g.platform }}</span>
                  <span class="plat-chip">{{ g.items.length }} 条</span>
                </div>

                <!-- 头条：推荐池漏斗 -->
                <div v-if="g.key === '头条'" class="mech mech-funnel" data-mech="funnel" aria-label="头条机制：首发、带图、时刻汇入推荐池">
                  <div class="funnel-inputs">
                    <span class="f-chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12l5 5L20 6"/></svg>首发</span>
                    <span class="f-chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12l5 5L20 6"/></svg>带图</span>
                    <span class="f-chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12l5 5L20 6"/></svg>时刻</span>
                  </div>
                  <div class="funnel-flow">
                    <svg class="funnel-svg" viewBox="0 0 120 80" role="img" aria-label="推荐池漏斗">
                      <path d="M6 6h108L78 36v22l-18 10V36L6 6z" fill="#fee2e2" stroke="#ef4444" stroke-width="2" stroke-linejoin="round"/>
                      <path d="M6 6h108L78 36H42L6 6z" fill="#fecaca" opacity=".75"/>
                      <line x1="60" y1="8" x2="60" y2="66" stroke="#ef4444" stroke-width="1" stroke-dasharray="3 4" opacity=".35"/>
                    </svg>
                    <span class="funnel-arrow">→</span>
                    <span class="funnel-out">推荐池</span>
                  </div>
                </div>

                <!-- 公众号：群发放射/喇叭 -->
                <div v-else-if="g.key === '公众号'" class="mech mech-broadcast" data-mech="broadcast" aria-label="公众号机制：群发 total 到阅读">
                  <div class="bc-side">群发 <b>total</b></div>
                  <svg class="bc-svg" viewBox="0 0 150 56" role="img" aria-label="群发放射">
                    <path d="M14 20h12l14-10v36L26 36H14z" fill="#dcfce7" stroke="#16a34a" stroke-width="2" stroke-linejoin="round"/>
                    <path d="M50 22a14 14 0 0 1 0 12M58 16a24 24 0 0 1 0 24M66 10a34 34 0 0 1 0 36" fill="none" stroke="#16a34a" stroke-width="2.4" stroke-linecap="round"/>
                    <circle cx="92" cy="14" r="3" fill="#16a34a" opacity=".7"/>
                    <circle cx="108" cy="28" r="3" fill="#16a34a" opacity=".55"/>
                    <circle cx="94" cy="42" r="3" fill="#16a34a" opacity=".4"/>
                    <circle cx="128" cy="28" r="4" fill="#bbf7d0" stroke="#16a34a" stroke-width="1.5"/>
                  </svg>
                  <div class="bc-side bc-read">阅读 <b>total→阅读</b></div>
                </div>

                <!-- 快手：养号进度/节奏条 -->
                <div v-else-if="g.key === '快手'" class="mech mech-progress" data-mech="progress" aria-label="快手机制：养号进度与节奏条">
                  <div class="mp-head">
                    <span><svg class="mp-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c2.5 3.5 5 5.7 5 9a5 5 0 0 1-10 0c0-1.5.6-2.8 1.5-4 .4 1.6 1.4 2.3 2.2 2.5C11.2 8.2 11.6 5.7 12 3z"/></svg>养号进度</span>
                    <span class="mp-score">V1 15 分</span>
                  </div>
                  <div class="mp-bar"><div class="mp-fill" style="width: 15%"></div></div>
                  <div class="mp-axis"><span>0</span><span>15 分</span><span>100</span></div>
                  <div class="mp-rhythm"><span class="rh-chip">壁纸组 ×2</span><span class="rh-chip">情感图文 ×1</span></div>
                </div>

                <!-- 小红书：主线/副线双条（副线 ≤30%） -->
                <div v-else-if="g.key === '小红书'" class="mech mech-dual" data-mech="dual" aria-label="小红书机制：主线与副线占比，副线不超过 30%">
                  <div class="dual-row">
                    <span class="dual-label">主线</span>
                    <div class="dual-track"><div class="dual-fill main"></div></div>
                    <span class="dual-pct">主战场</span>
                  </div>
                  <div class="dual-row">
                    <span class="dual-label">副线</span>
                    <div class="dual-track"><div class="dual-fill sub"></div><span class="dual-limit"></span></div>
                    <span class="dual-pct">≤30%</span>
                  </div>
                  <div class="dual-note"><svg class="dual-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M5 8h14M7 8l-3 6a3.5 3.5 0 0 0 6 0L7 8zm10 0l-3 6a3.5 3.5 0 0 0 6 0l-3-6z"/></svg>副线 ≤30% · 合集隔离</div>
                </div>

                <!-- 抖音：待接灰徽章 -->
                <div v-else class="mech mech-pending" data-mech="pending" aria-label="抖音机制：待接入">
                  <svg class="pending-svg" viewBox="0 0 120 70" role="img" aria-label="抖音待接入">
                    <rect x="6" y="8" width="108" height="54" rx="10" fill="#f1f5f9" stroke="#94a3b8" stroke-width="2" stroke-dasharray="6 5"/>
                    <path d="M52 24v22l18-11-18-11z" fill="#94a3b8"/>
                  </svg>
                  <span class="pending-pill">待接入 · 灰徽章</span>
                </div>

                <div v-for="(it, i) in g.items" :key="'p' + i" class="plat-item">
                  <div class="item-title">{{ it.title }} <span class="ref">{{ it.ref }}</span></div>
                  <div class="item-text">{{ it.text }}</div>
                </div>
              </article>
            </div>
          </template>
          <el-empty v-else description="读不到 platform 层" :image-size="50" />
        </section>

        <!-- 第 1 层：底层·通用 -->
        <section class="layer layer-base" id="layer-1" data-layer-id="base"
                 :style="{ '--lc': LAYER_META.base.color, '--lbg': LAYER_META.base.bg }">
          <div class="layer-hd">
            <span class="layer-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="LAYER_META.base.icon"/></svg></span>
            <span class="layer-no">第 1 层</span>
            <span class="layer-name">{{ lane.layers?.base?.name || '底层·通用' }}</span>
            <span class="layer-scope">{{ lane.layers?.base?.scope || '' }}</span>
            <span class="layer-count" v-if="lane.layers?.base?.items">{{ lane.layers.base.items.length }} 条</span>
          </div>
          <div class="layer-sum" v-if="lane.layers?.base?.summary">{{ lane.layers.base.summary }}</div>
          <template v-if="baseCards.length">
            <!-- 五环 SVG -->
            <div class="viz-panel five-ring-panel" data-viz="five-ring">
              <div class="viz-title"><span class="viz-dot" style="background:#2563eb"></span>五环 · 归因纪律（一个现象只归一个环）</div>
              <div class="five-ring-wrap">
                <svg class="five-ring" viewBox="0 0 1000 220" role="img" aria-label="五环：M1 题源·上限、M2 机制·可达、M3 结构·味道、M4 表达·人味、M5 数据·迭代">
                  <defs>
                    <marker id="ring-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                      <path d="M0 0L10 5L0 10z" fill="#94a3b8"/>
                    </marker>
                  </defs>
                  <ellipse cx="500" cy="100" rx="460" ry="86" fill="none" stroke="#e2e8f0" stroke-width="2" stroke-dasharray="7 7"/>
                  <g v-for="(n, i) in RING_NODES" :key="n.id">
                    <line v-if="i < RING_NODES.length - 1" :x1="n.x + 62" y1="100" :x2="RING_NODES[i + 1].x - 68" y2="100"
                          stroke="#94a3b8" stroke-width="2" stroke-dasharray="4 5" marker-end="url(#ring-arrow)"/>
                    <circle :cx="n.x" cy="100" r="60" fill="#ffffff" :stroke="n.color" stroke-width="6"/>
                    <circle :cx="n.x" cy="100" r="49" :fill="n.tint"/>
                    <text :x="n.x" y="92" text-anchor="middle" font-size="19" font-weight="700" :fill="n.color">{{ n.id }}</text>
                    <text :x="n.x" y="114" text-anchor="middle" font-size="13.5" font-weight="600" fill="#334155">{{ n.label }}</text>
                    <text :x="n.x" y="190" text-anchor="middle" font-size="12.5" fill="#64748b">{{ n.sub }}</text>
                  </g>
                </svg>
              </div>
              <div class="five-ring-note" v-if="ringNote">{{ ringNote }}</div>
            </div>

            <!-- 四条不可让步 -->
            <div class="viz-panel four-rules-panel" data-viz="four-rules" v-if="fourRulesInfo.rules.length && fourRulesInfo.raw">
              <div class="viz-title"><span class="viz-dot" style="background:#dc2626"></span>四条不可让步</div>
              <div class="four-grid">
                <div v-for="r in fourRulesInfo.rules" :key="r.key" class="rule-block"
                     :style="{ '--rc': r.color, '--rbg': r.bg, '--rb': r.border }" :data-rule="r.key">
                  <span class="rule-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="r.icon"/></svg></span>
                  <div class="rule-body">
                    <div class="rule-label">{{ r.label }} <span class="rule-ref" v-if="fourRulesInfo.ref">{{ fourRulesInfo.ref }}</span></div>
                    <div class="rule-text">{{ r.text || '（见原文）' }}</div>
                  </div>
                </div>
              </div>
              <div class="four-raw" v-if="!fourRulesInfo.split">{{ fourRulesInfo.raw }}</div>
            </div>

            <!-- 13 条图标网格 -->
            <div class="viz-panel base-grid-panel" data-viz="base-grid">
              <div class="viz-title"><span class="viz-dot" style="background:#0d9488"></span>13 条通用判据 · 按类别配色</div>
              <div class="base-grid">
                <article v-for="it in baseCards" :key="it.no" class="base-card"
                         :style="{ '--cc': it.cat.color, '--cbg': it.cat.bg }" :data-cat="it.cat.key">
                  <div class="base-card-top">
                    <span class="base-badge">{{ String(it.no).padStart(2, '0') }}</span>
                    <span class="cat-pill">{{ it.cat.label }}</span>
                  </div>
                  <div class="base-icon-row">
                    <span class="base-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="it.cat.icon"/></svg></span>
                    <h4 class="base-title">{{ it.title }}</h4>
                  </div>
                  <p class="base-text">{{ it.text }}</p>
                  <span class="ref">{{ it.ref }}</span>
                </article>
              </div>
            </div>
          </template>
          <el-empty v-else description="读不到 base 层" :image-size="50" />
        </section>
      </template>
      <el-empty v-else-if="!laneLoading" description="读不到解读数据" :image-size="60" />
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../api'

const props = defineProps<{ date?: string }>()
const mods = [
  { id: 'drafts', label: '备稿管理' },
  { id: 'rhythm', label: '发布节奏' },
  { id: 'platforms', label: '平台管理' },
  { id: 'accounts', label: '账号管理' },
  { id: 'account-lane', label: '心法＋宪法 解读' },
  { id: 'account-quota', label: '每平台账号发文配额' },
  { id: 'patrol', label: '巡检' },
  { id: 'checkup', label: '账号体检' },
  { id: 'keepalive', label: '保活' },
  { id: 'money', label: '指令·钱' },
  { id: 'data', label: '数据分析' },
]
const qmod = new URLSearchParams(location.search).get('mod')
const cur = ref(qmod && mods.some(m => m.id === qmod) ? qmod : 'drafts')
const loading = ref(false)
const data = ref<any>({ title: '', subtitle: '', kpis: [], cols: [], rows: [], note: '' })
const lane = ref<any>(null)
const laneLoading = ref(false)
const quota = ref<any>(null)
const quotaLoading = ref(false)
const quotaEditing = ref<Record<string, number | undefined>>({})
const quotaSaving = ref(false)
const quotaMsg = ref('')

const tableRows = computed(() =>
  (data.value.rows || []).map((r: any[], i: number) => {
    const o: any = {}
    r.forEach((v, j) => { o['c' + j] = v })
    // 行色与主盘同源（T-001）：服务端给 row_tiers，页面只负责上色，不再自己判状态
    o._tier = (data.value.row_tiers || [])[i] || ''
    return o
  })
)
const rowClass = ({ row }: any) => (row._tier ? `tier-${row._tier}` : '')

const platformGroups = computed(() => {
  const g = lane.value?.layers?.platform?.groups
  if (Array.isArray(g) && g.length) return g
  const items = lane.value?.layers?.platform?.items || []
  const map = new Map<string, any>()
  for (const it of items) {
    const p = it.platform || '未分组'
    if (!map.has(p)) map.set(p, { platform: p, items: [] })
    map.get(p)!.items.push(it)
  }
  return [...map.values()]
})

const LAYER_META: Record<string, any> = {
  accounts: {
    color: '#7c3aed', bg: '#f5f3ff',
    icon: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  },
  platform: {
    color: '#0d9488', bg: '#f0fdfa',
    icon: 'M12 2l10 6-10 6L2 8l10-6zM2 16l10 6 10-6M2 12l10 6 10-6',
  },
  base: {
    color: '#2563eb', bg: '#eff6ff',
    icon: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15z',
  },
}

const RING_NODES = [
  { id: 'M1', label: '题源·上限', sub: '选题定上限', color: '#2563eb', tint: '#eff6ff', x: 100 },
  { id: 'M2', label: '机制·可达', sub: '机制定可达', color: '#7c3aed', tint: '#f5f3ff', x: 300 },
  { id: 'M3', label: '结构·味道', sub: '结构定味道', color: '#0d9488', tint: '#f0fdfa', x: 500 },
  { id: 'M4', label: '表达·人味', sub: '表达定人味', color: '#d97706', tint: '#fffbeb', x: 700 },
  { id: 'M5', label: '数据·迭代', sub: '数据定迭代', color: '#e11d48', tint: '#fff1f2', x: 900 },
]

const RULES = [
  { key: 'fact', label: '事实', color: '#dc2626', bg: '#fef2f2', border: '#fecaca', icon: 'M12 2l8 3v6c0 5-3.5 8.5-8 11-4.5-2.5-8-6-8-11V5l8-3z' },
  { key: 'material', label: '素材', color: '#d97706', bg: '#fffbeb', border: '#fde68a', icon: 'M6 2h8l4 4v16H6V2zm8 0v4h4M9 12h6M9 16h6M9 8h2' },
  { key: 'diff', label: '差异', color: '#7c3aed', bg: '#f5f3ff', border: '#ddd6fe', icon: 'M6 3v6a3 3 0 0 0 3 3h6M18 3v6a3 3 0 0 1-3 3H9M6 21v-6M18 21v-6' },
  { key: 'data', label: '数据关系', color: '#0369a1', bg: '#f0f9ff', border: '#bae6fd', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
]

const CATS = [
  { key: 'topic', label: '选题·归因', color: '#2563eb', bg: '#eff6ff', icon: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', re: /一句话|五环/ },
  { key: 'redline', label: '底线·红线', color: '#dc2626', bg: '#fef2f2', icon: 'M12 2l8 3v6c0 5-3.5 8.5-8 11-4.5-2.5-8-6-8-11V5l8-3z', re: /四条|红线/ },
  { key: 'evidence', label: '证据·素材', color: '#d97706', bg: '#fffbeb', icon: 'M6 2h8l4 4v16H6V2zm8 0v4h4M9 12h6M9 16h6M9 8h2', re: /证据|素材/ },
  { key: 'stage', label: '阶段·定位', color: '#7c3aed', bg: '#f5f3ff', icon: 'M5 21V4m0 0l10 2-2 4 2 4H5', re: /阶段/ },
  { key: 'gate', label: '发前·门控', color: '#0d9488', bg: '#f0fdfa', icon: 'M6 11V8a6 6 0 1 1 12 0v3M5 11h14v10H5V11z', re: /发前/ },
  { key: 'writing', label: '标题·写法', color: '#0284c7', bg: '#f0f9ff', icon: 'M4 20l4-1 10-10-3-3L5 16l-1 4zM14 6l3 3', re: /标题|写法/ },
  { key: 'measure', label: '测量·实验', color: '#9333ea', bg: '#faf5ff', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2', re: /测量/ },
  { key: 'audit', label: '审计·去重', color: '#db2777', bg: '#fdf2f8', icon: 'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1', re: /审计/ },
  { key: 'file', label: '文件·分工', color: '#475569', bg: '#f8fafc', icon: 'M3 6h7l2 2h9v12H3V6z', re: /文件分工/ },
]

const PLATFORM_ORDER = ['头条', '公众号', '快手', '小红书', '抖音']
const PLATFORM_META: Record<string, any> = {
  '头条': { color: '#ef4444', bg: '#fef2f2', tint: '#fee2e2', icon: 'M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h5' },
  '公众号': { color: '#16a34a', bg: '#f0fdf4', tint: '#dcfce7', icon: 'M4 5h16v11H9l-5 4V5z M8 9h8 M8 12h5' },
  '快手': { color: '#f97316', bg: '#fff7ed', tint: '#ffedd5', icon: 'M3 6h13v12H3z M16 9l5-3v12l-5-3z' },
  '小红书': { color: '#e11d48', bg: '#fff1f2', tint: '#ffe4e6', icon: 'M12 20s-7-4.35-7-9a4 4 0 0 1 7-2.65A4 4 0 0 1 19 11c0 4.65-7 9-7 9z' },
  '抖音': { color: '#64748b', bg: '#f8fafc', tint: '#e2e8f0', icon: 'M9 18a3 3 0 1 0 0-6v6z M9 12V4c2 3 4 4 7 4' },
  '未分组': { color: '#64748b', bg: '#f8fafc', tint: '#e2e8f0', icon: 'M4 4h16v16H4z' },
}

function normPlat(p: any): string {
  return String(p || '').replace(/\*\*/g, '').trim()
}
function platMeta(p: any) {
  return PLATFORM_META[normPlat(p)] || PLATFORM_META['未分组']
}
function platRank(p: any): number {
  const i = PLATFORM_ORDER.indexOf(normPlat(p))
  return i < 0 ? 99 : i
}
function isPendingAccount(a: any): boolean {
  const s = String(a?.status || '')
  const note = String(a?.status_note || '')
  if (/待接入|未接入/.test(s)) return true
  return ['小红书', '抖音'].includes(normPlat(a?.platform)) && (/待接入|未接入/.test(note) || !s)
}
function catFor(it: any) {
  const title = String(it?.title || '')
  return CATS.find(c => c.re.test(title)) || CATS[CATS.length - 1]
}

const counts = computed(() => ({
  accounts: lane.value?.layers?.accounts?.items?.length ?? lane.value?.counts?.accounts ?? 0,
  platform: lane.value?.layers?.platform?.items?.length ?? lane.value?.counts?.platform ?? 0,
  base: lane.value?.layers?.base?.items?.length ?? lane.value?.counts?.base ?? 0,
}))

const baseItems = computed<any[]>(() => {
  const it = lane.value?.layers?.base?.items
  return Array.isArray(it) ? it : []
})
const baseCards = computed<any[]>(() => baseItems.value.map((it: any, i: number) => ({
  ...it, no: i + 1, cat: catFor(it),
})))

const ringNote = computed(() => {
  const it = baseItems.value.find((x: any) => /五环/.test(String(x?.title || '')))
  return it?.text || ''
})

const fourRulesInfo = computed(() => {
  const it = baseItems.value.find((x: any) => /四条不可让步/.test(String(x?.title || '')))
  const raw = String(it?.text || '')
  const parts = raw.split(/[①②③④⑤]/).map((s: string) => s.trim()).filter(Boolean)
  const split = parts.length >= 4
  const rules = RULES.map((r, i) => {
    const part = split ? (parts[i] || '') : ''
    const detail = part.startsWith(r.label) ? part.slice(r.label.length).trim() : part
    return { ...r, text: detail }
  })
  return { rules, raw, split, ref: it?.ref || '' }
})

const platformCards = computed<any[]>(() => {
  const groups = (platformGroups.value || []).map((g: any) => ({
    ...g,
    key: normPlat(g.platform) || '未分组',
    meta: platMeta(g.platform),
  }))
  return groups.sort((a: any, b: any) => platRank(a.platform) - platRank(b.platform))
})

const accountCards = computed<any[]>(() => {
  const items = lane.value?.layers?.accounts?.items
  if (!Array.isArray(items)) return []
  return items.map((a: any) => {
    const times = Array.isArray(a?.publish_time)
      ? a.publish_time.map((x: any) => String(x ?? '').trim()).filter((x: string) => x !== '')
      : []
    return {
      ...a,
      meta: platMeta(a?.platform),
      pending: isPendingAccount(a),
      times,
    }
  })
})

function scrollToLayer(id: string) {
  if (typeof document === 'undefined') return
  const el = document.getElementById(id)
  if (el && typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}

const quotaDirty = computed(() => {
  if (!quota.value || quota.value.ok !== true) return false
  return (quota.value.rows || []).some((r: any) => quotaEditing.value[r.key] !== r.quota)
})

function timeText(v: any): string {
  if (v === null || v === undefined) return '—'
  const s = String(v).trim()
  return s || '—'
}

function timeListText(v: any): string {
  const arr = Array.isArray(v) ? v : (v === null || v === undefined || v === '' ? [] : [v])
  const list = arr.map((x: any) => String(x ?? '').trim()).filter(Boolean)
  return list.length ? list.join('／') : '—'
}

async function loadLane() {
  if (cur.value !== 'account-lane') { lane.value = null; laneLoading.value = false; return }
  const tgt = cur.value
  laneLoading.value = true
  try {
    const j = await api('/api/admin?mod=account-lane')
    if (cur.value === tgt) lane.value = j
  } catch (e: any) {
    if (cur.value === tgt) {
      lane.value = { ok: false, title: '心法＋宪法 解读', error: String(e?.message || e), meta: {}, layers: {}, read_at: '' }
    }
  } finally {
    if (cur.value === tgt) laneLoading.value = false
  }
}

async function loadQuota() {
  if (cur.value !== 'account-quota') { quota.value = null; quotaLoading.value = false; quotaMsg.value = ''; return }
  const tgt = cur.value
  quotaLoading.value = true
  try {
    const j = await api('/api/admin?mod=account-quota&date=' + encodeURIComponent(props.date || ''))
    if (cur.value === tgt) {
      quota.value = j
      const map: Record<string, number | undefined> = {}
      if (j && j.ok && Array.isArray(j.rows)) for (const r of j.rows) map[r.key] = r.quota
      quotaEditing.value = map
    }
  } catch (e: any) {
    if (cur.value === tgt) {
      quota.value = { ok: false, title: '每平台账号发文配额', error: String(e?.message || e), rows: [] }
    }
  } finally {
    if (cur.value === tgt) quotaLoading.value = false
  }
}

async function saveQuota() {
  if (!quota.value || quota.value.ok !== true) return
  const quotas: Record<string, number | undefined> = {}
  for (const r of quota.value.rows || []) quotas[r.key] = quotaEditing.value[r.key]
  for (const r of quota.value.rows || []) {
    const v = quotas[r.key]
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 50) {
      quotaMsg.value = `配额非法：${r.key}=${JSON.stringify(v)}（必须整数 0–50）`
      ElMessage.error(quotaMsg.value)
      return
    }
  }
  try {
    await ElMessageBox.confirm('确定保存账号发文配额修改？当日已签排期不会自动改。', '确认保存', {
      type: 'warning', confirmButtonText: '保存', cancelButtonText: '取消',
    })
  } catch { return }
  quotaSaving.value = true
  quotaMsg.value = ''
  try {
    const url = '/api/admin?mod=account-quota&date=' + encodeURIComponent(props.date || '')
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quotas }),
    })
    let j: any = null
    try { j = await res.json() } catch { j = { ok: false, error: '返回不是 JSON' } }
    if (!res.ok || !j || j.ok !== true) {
      quotaMsg.value = '保存失败：' + ((j && j.error) || ('HTTP ' + res.status))
      ElMessage.error(quotaMsg.value)
      return
    }
    const okMsg = `已保存：${j.changed_count ?? 0} 项变更` + (j.backup ? `；备份 ${j.backup}` : '')
      + (j.audit_log ? `；账 ${j.audit_log}` : '')
    await loadQuota()
    quotaMsg.value = okMsg
    ElMessage.success('配额已保存')
  } catch (e: any) {
    quotaMsg.value = '保存失败：' + String(e?.message || e)
    ElMessage.error(quotaMsg.value)
  } finally {
    quotaSaving.value = false
  }
}

async function load() {
  const tgt = cur.value
  loading.value = true
  try {
    const q = `?mod=${cur.value}&date=${props.date || ''}`
    const j = await api('/api/admin' + q)
    if (cur.value === tgt) data.value = j
  } catch (e: any) {
    if (cur.value === tgt) data.value = { title: '读不到', subtitle: String(e.message || e), kpis: [], cols: [], rows: [], note: '' }
  } finally {
    if (cur.value === tgt) loading.value = false
  }
  if (cur.value === 'account-lane') { loadLane() }
  else { lane.value = null; laneLoading.value = false }
  if (cur.value === 'account-quota') { loadQuota() }
  else { quota.value = null; quotaLoading.value = false; quotaEditing.value = {}; quotaMsg.value = '' }
}
function pick(id: string) { cur.value = id }
watch(cur, load)
watch(() => props.date, load)
onMounted(load)
</script>

<style scoped>
/* 行色只表达“要不要现在动手”，与主盘同一套 tier */
:deep(.el-table .tier-red td) { background: #fef0f0; }
:deep(.el-table .tier-gray td) { background: #f4f4f5; color: #909399; }
:deep(.el-table .tier-amber td) { background: #fdf6ec; }
:deep(.el-table .tier-green td) { background: #f0f9eb; }
.tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
.tab { border: 1px solid #dcdfe6; background: #fff; padding: 6px 12px; border-radius: 6px; cursor: pointer; font-size: 13px; color: #4b5563; }
.tab:hover { border-color: #409eff; color: #409eff; }
.tab.on { background: #409eff; border-color: #409eff; color: #fff; font-weight: 600; }
.hd { display: flex; align-items: baseline; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
.ttl { font-size: 16px; font-weight: 600; }
.sub { color: #94a3b8; font-size: 12px; }
.kpis { display: flex; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
.kpi { border: 1px solid #e5e7eb; border-radius: 8px; padding: 8px 14px; background: #fafbfd; min-width: 104px; }
.kpi .n { font-size: 20px; font-weight: 700; }
.kpi .l { font-size: 12px; color: #6b7280; }
.kpi.bad .n { color: #b91c1c; }
.kpi.good .n { color: #15803d; }
.note { margin-top: 10px; font-size: 12px; color: #6b7280; background: #fbfcfe; border: 1px dashed #e5e7eb; border-radius: 8px; padding: 8px 10px; }
.quota-card { margin-top: 16px; }
.quota-default { font-size: 12px; color: #1e40af; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 6px; padding: 6px 10px; margin-bottom: 8px; }
.time-cell { display: inline-block; white-space: normal; word-break: break-word; line-height: 1.35; }
.quota-foot { display: flex; align-items: center; gap: 10px; margin-top: 10px; flex-wrap: wrap; }
.quota-foot .el-button { margin-left: auto; }
.quota-note { font-size: 12px; color: #6b7280; }
.quota-dirty { font-size: 12px; color: #b45309; background: #fffbeb; border: 1px solid #fde68a; border-radius: 4px; padding: 1px 6px; }
.quota-msg { margin-top: 8px; font-size: 12px; color: #1e40af; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 6px; padding: 6px 8px; word-break: break-all; }

.lane-card { margin-top: 16px; }
.lane-meta { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.lane-hint { font-size: 12px; color: #64748b; margin: -4px 0 10px; }
.pill { border: 1px solid #dbeafe; background: #eff6ff; color: #1e40af; border-radius: 999px; padding: 3px 10px; font-size: 12px; }
.pill b { font-weight: 600; margin-right: 4px; color: #1d4ed8; }
.lane-err { margin-bottom: 12px; }

/* 分层金字塔总图 */
.pyramid-wrap { border: 1px solid #e2e8f0; border-radius: 14px; padding: 14px 16px 10px; margin: 4px 0 14px; background: linear-gradient(180deg, #f8fafc, #ffffff); }
.pyramid-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.pyramid-title { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; font-weight: 700; color: #0f172a; }
.pyramid-title svg { width: 17px; height: 17px; color: #475569; }
.pyramid-sub { font-size: 12px; color: #64748b; }
.pyramid { display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 2px 0 4px; }
.pyr-tier { border: 0; cursor: pointer; color: #fff; height: 62px; padding: 0 12%; box-sizing: border-box; display: flex; align-items: center; justify-content: center; font-family: inherit; transition: filter .15s, transform .15s; }
.pyr-tier:hover { filter: brightness(1.07); transform: translateY(-1px); }
.pyr-tier:focus-visible { outline: 2px solid #0f172a; outline-offset: 2px; }
.pyr-accounts { width: 58%; background: linear-gradient(135deg, #6d28d9, #8b5cf6 55%, #a78bfa); clip-path: polygon(11% 0, 89% 0, 100% 100%, 0 100%); }
.pyr-platform { width: 79%; background: linear-gradient(135deg, #0f766e, #0d9488 55%, #2dd4bf); clip-path: polygon(8% 0, 92% 0, 100% 100%, 0 100%); }
.pyr-base { width: 100%; background: linear-gradient(135deg, #1d4ed8, #2563eb 55%, #60a5fa); clip-path: polygon(5% 0, 95% 0, 100% 100%, 0 100%); }
.pyr-inner { display: flex; align-items: center; justify-content: center; gap: 8px; min-width: 0; white-space: nowrap; }
.pyr-ic { width: 24px; height: 24px; flex: 0 0 24px; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; background: rgba(255, 255, 255, .2); padding: 4px; box-sizing: border-box; }
.pyr-ic svg { width: 100%; height: 100%; }
.pyr-no { font-size: 11px; font-weight: 700; background: rgba(255, 255, 255, .22); border-radius: 999px; padding: 2px 7px; }
.pyr-name { font-size: 14px; font-weight: 700; letter-spacing: .3px; overflow: hidden; text-overflow: ellipsis; }
.pyr-count { font-size: 12px; font-weight: 700; background: rgba(255, 255, 255, .24); border-radius: 999px; padding: 2px 8px; }
.pyr-foot { text-align: center; font-size: 11px; color: #64748b; margin-top: 3px; }

/* 三层通用 */
.layer { border-top: 1px solid #e5e7eb; padding-top: 14px; margin-top: 18px; scroll-margin-top: 12px; }
.layer-hd { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; padding: 8px 10px; border-radius: 10px; background: var(--lbg); border-left: 4px solid var(--lc); }
.layer-ic { width: 26px; height: 26px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; background: var(--lc); color: #fff; flex: 0 0 26px; }
.layer-ic svg { width: 16px; height: 16px; }
.layer-no { font-size: 12px; background: #1f2d3d; color: #fff; border-radius: 4px; padding: 1px 6px; }
.layer-name { font-weight: 700; font-size: 15px; color: #0f172a; }
.layer-scope { color: #64748b; font-size: 12px; }
.layer-count { color: var(--lc); font-size: 12px; margin-left: auto; font-weight: 600; }
.layer-sum { font-size: 12px; color: #4b5563; background: #f8fafc; border-left: 3px solid var(--lc); padding: 6px 10px; border-radius: 4px; margin-bottom: 10px; line-height: 1.6; }
.item-title { font-weight: 600; font-size: 13px; color: #1f2937; line-height: 1.5; }
.item-title .no { color: #94a3b8; font-weight: 400; }
.ref { font-weight: 400; font-size: 11px; color: #64748b; background: #f1f5f9; border-radius: 3px; padding: 1px 5px; margin-left: 4px; }
.item-text { font-size: 13px; color: #374151; line-height: 1.65; margin-top: 3px; }

/* 图形面板 */
.viz-panel { border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 14px; background: #fff; margin-bottom: 12px; }
.viz-title { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; color: #1e293b; margin-bottom: 10px; }
.viz-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex: 0 0 8px; }

/* 第1层：五环 */
.five-ring-wrap { overflow-x: auto; padding-bottom: 2px; }
.five-ring { display: block; width: 100%; min-width: 720px; height: auto; }
.five-ring-note { font-size: 12px; color: #64748b; line-height: 1.65; margin-top: 6px; }

/* 第1层：四条不可让步 */
.four-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.rule-block { display: flex; gap: 10px; align-items: flex-start; background: var(--rbg); border: 1px solid var(--rb); border-radius: 12px; padding: 12px; min-width: 0; }
.rule-icon { width: 36px; height: 36px; flex: 0 0 36px; border-radius: 10px; background: var(--rc); color: #fff; display: flex; align-items: center; justify-content: center; }
.rule-icon svg { width: 20px; height: 20px; }
.rule-body { min-width: 0; }
.rule-label { font-weight: 700; font-size: 14px; color: var(--rc); margin-bottom: 4px; }
.rule-ref { font-weight: 400; font-size: 10.5px; color: #64748b; background: rgba(255, 255, 255, .65); border-radius: 3px; padding: 1px 4px; }
.rule-text { font-size: 12px; color: #334155; line-height: 1.6; word-break: break-word; }
.four-raw { margin-top: 8px; font-size: 12px; color: #475569; line-height: 1.6; }

/* 第1层：13 条网格 */
.base-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 10px; }
.base-card { position: relative; border: 1px solid #e2e8f0; border-top: 4px solid var(--cc); border-radius: 12px; padding: 12px; background: linear-gradient(180deg, var(--cbg), #fff 46%); display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.base-card-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.base-badge { font-size: 11px; font-weight: 700; color: #fff; background: var(--cc); border-radius: 999px; min-width: 26px; text-align: center; padding: 2px 6px; }
.cat-pill { font-size: 11px; color: var(--cc); background: var(--cbg); border-radius: 999px; padding: 1px 8px; }
.base-icon-row { display: flex; align-items: center; gap: 8px; }
.base-ic { width: 30px; height: 30px; flex: 0 0 30px; border-radius: 8px; background: var(--cbg); color: var(--cc); display: flex; align-items: center; justify-content: center; }
.base-ic svg { width: 18px; height: 18px; }
.base-title { margin: 0; font-size: 13.5px; font-weight: 700; color: #0f172a; line-height: 1.4; }
.base-text { margin: 0; font-size: 12.5px; color: #374151; line-height: 1.65; flex: 1; }

/* 第2层：平台卡 */
.plat-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.plat-card { position: relative; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 14px 12px; background: #fff; overflow: hidden; box-shadow: 0 1px 2px rgba(15, 23, 42, .04); min-width: 0; }
.plat-colorbar { position: absolute; left: 0; right: 0; top: 0; height: 5px; background: linear-gradient(90deg, var(--pc), var(--ptint)); }
.plat-hd { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.plat-round { width: 36px; height: 36px; border-radius: 50%; background: var(--pbg); color: var(--pc); border: 2px solid var(--pc); display: flex; align-items: center; justify-content: center; flex: 0 0 36px; }
.plat-round svg { width: 19px; height: 19px; }
.plat-name { font-size: 15px; font-weight: 700; color: #0f172a; }
.plat-chip { font-size: 11px; color: var(--pc); background: var(--pbg); border-radius: 999px; padding: 2px 8px; margin-left: auto; }
.plat-item { margin-top: 8px; }
.plat-item .item-title { font-weight: 700; font-size: 13.5px; color: #0f172a; line-height: 1.5; }
.plat-item .item-text { font-size: 12.5px; color: #374151; line-height: 1.65; margin-top: 4px; }
.plat-card.plat-pending { background: linear-gradient(180deg, #f8fafc, #fff); border-style: dashed; }
.plat-card.plat-pending .plat-round { background: #f1f5f9; border-color: #cbd5e1; border-style: dashed; color: #64748b; }
.plat-card.plat-pending .plat-colorbar { background: linear-gradient(90deg, #cbd5e1, #e2e8f0); }

/* 平台机制图形 */
.mech { margin: 4px 0 12px; border-radius: 10px; background: #f8fafc; border: 1px dashed #cbd5e1; padding: 10px 12px; }
.mech-funnel { display: flex; flex-direction: column; gap: 6px; align-items: center; }
.funnel-inputs { display: flex; gap: 6px; flex-wrap: wrap; justify-content: center; }
.f-chip { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; font-weight: 600; color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca; border-radius: 999px; padding: 2px 8px; }
.f-chip svg { width: 12px; height: 12px; }
.funnel-flow { display: flex; align-items: center; gap: 8px; }
.funnel-svg { width: 92px; height: 64px; display: block; }
.funnel-arrow { font-size: 15px; color: #f87171; font-weight: 700; }
.funnel-out { font-size: 12px; font-weight: 700; color: #b91c1c; background: #fee2e2; border-radius: 999px; padding: 3px 10px; }
.mech-broadcast { display: flex; align-items: center; gap: 8px; justify-content: center; flex-wrap: wrap; }
.bc-side { font-size: 11.5px; font-weight: 600; color: #166534; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 4px 8px; text-align: center; line-height: 1.4; }
.bc-side b { display: block; font-size: 11.5px; }
.bc-svg { width: 130px; height: 52px; flex: 0 0 auto; }
.mech-progress .mp-head { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; color: #9a3412; font-weight: 600; margin-bottom: 5px; }
.mp-head > span:first-child { display: inline-flex; align-items: center; gap: 4px; }
.mp-ic { width: 13px; height: 13px; }
.mp-bar { position: relative; height: 12px; background: #ffedd5; border-radius: 999px; overflow: hidden; border: 1px solid #fed7aa; }
.mp-fill { height: 100%; width: 15%; background: linear-gradient(90deg, #fb923c, #f97316); border-radius: 999px; }
.mp-axis { display: flex; justify-content: space-between; font-size: 10px; color: #94a3b8; margin-top: 2px; }
.mp-rhythm { display: flex; gap: 6px; margin-top: 7px; flex-wrap: wrap; }
.rh-chip { font-size: 11px; color: #9a3412; background: #ffedd5; border-radius: 999px; padding: 2px 8px; }
.mech-dual .dual-row { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.dual-label { width: 30px; font-size: 11.5px; font-weight: 600; color: #9f1239; flex: 0 0 30px; }
.dual-track { position: relative; flex: 1; height: 12px; background: #ffe4e6; border-radius: 999px; overflow: visible; }
.dual-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #fb7185, #e11d48); }
.dual-fill.main { width: 100%; opacity: .55; }
.dual-fill.sub { width: 30%; background: linear-gradient(90deg, #fda4af, #fb7185); }
.dual-limit { position: absolute; left: 30%; top: -3px; bottom: -3px; border-left: 2px dashed #9f1239; }
.dual-pct { width: 48px; font-size: 11px; color: #9f1239; text-align: right; flex: 0 0 48px; }
.dual-note { display: flex; align-items: center; gap: 4px; font-size: 11px; color: #9f1239; margin-top: 2px; }
.dual-ic { width: 13px; height: 13px; }
.mech-pending { display: flex; align-items: center; gap: 10px; border-color: #cbd5e1; background: #f8fafc; }
.pending-svg { width: 74px; height: 44px; flex: 0 0 74px; }
.pending-pill { font-size: 12px; font-weight: 700; color: #475569; background: #e2e8f0; border-radius: 999px; padding: 3px 10px; }

/* 第3层：账号卡 */
.acct-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.acct-card { border: 1px solid #e2e8f0; border-left: 5px solid var(--pc); border-radius: 14px; padding: 13px 14px 11px; background: linear-gradient(180deg, var(--pbg) 0, #fff 64px); display: flex; flex-direction: column; gap: 8px; box-shadow: 0 1px 2px rgba(15, 23, 42, .04); min-width: 0; }
.acct-card.pending { border-style: dashed; border-left-style: dashed; background: #f8fafc; }
.acct-hd { display: flex; align-items: center; gap: 9px; }
.acct-badge { width: 36px; height: 36px; border-radius: 50%; flex: 0 0 36px; background: var(--pc); color: #fff; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 3px var(--ptint); }
.acct-badge svg { width: 19px; height: 19px; }
.acct-card.pending .acct-badge { background: #cbd5e1; color: #475569; box-shadow: 0 0 0 3px #e2e8f0; }
.acct-hd-main { min-width: 0; flex: 1; }
.acct-name { font-weight: 700; font-size: 14px; color: #0f172a; line-height: 1.35; }
.acct-sub { font-size: 11.5px; color: #64748b; margin-top: 1px; }
.acct-sub .dot { margin: 0 4px; }
.status-badge { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; border-radius: 999px; padding: 2px 8px; white-space: nowrap; flex: 0 0 auto; }
.status-badge .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.status-badge.on { color: #15803d; background: #f0fdf4; border: 1px solid #bbf7d0; }
.status-badge.pending { color: #64748b; background: #e2e8f0; border: 1px solid #cbd5e1; }
.acct-tag { display: inline-block; align-self: flex-start; font-size: 11.5px; font-weight: 600; color: var(--pc); background: var(--pbg); border-radius: 6px; padding: 2px 8px; line-height: 1.5; }
.acct-card.pending .acct-tag { color: #475569; background: #e2e8f0; }
.acct-bio { font-size: 12.5px; color: #334155; line-height: 1.65; background: #fff; border: 1px solid #eef2f7; border-radius: 8px; padding: 7px 9px; white-space: pre-line; }
.acct-fields { display: flex; flex-direction: column; gap: 4px; }
.kv { display: flex; gap: 6px; font-size: 12px; line-height: 1.6; margin: 0; }
.kv .k { flex: 0 0 72px; color: #64748b; display: inline-flex; align-items: flex-start; gap: 3px; }
.kv .k .k-ic { width: 13px; height: 13px; margin-top: 3px; flex: 0 0 13px; color: #94a3b8; }
.kv .v { color: #1f2937; word-break: break-word; flex: 1; min-width: 0; }
.acct-timeline { border-top: 1px dashed #e2e8f0; padding-top: 8px; margin-top: 2px; }
.tl-hd { display: flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 700; color: #475569; margin-bottom: 7px; }
.tl-hd .tl-ic { width: 14px; height: 14px; flex: 0 0 14px; }
.tl-src { font-weight: 400; color: #94a3b8; margin-left: auto; font-size: 10.5px; }
.tl-track { position: relative; display: flex; align-items: flex-start; gap: 0; padding: 2px 2px 0; overflow-x: auto; }
.tl-track::before { content: ''; position: absolute; left: 12px; right: 12px; top: 7px; height: 2px; background: var(--pc); opacity: .28; border-radius: 2px; }
.tl-item { position: relative; flex: 1 1 0; min-width: 64px; text-align: center; padding-top: 12px; }
.tl-dot { position: absolute; top: 2px; left: 50%; transform: translateX(-50%); width: 10px; height: 10px; border-radius: 50%; background: #fff; border: 2px solid var(--pc); box-shadow: 0 0 0 2px #fff; box-sizing: border-box; }
.tl-time { display: block; font-size: 11px; color: #334155; font-weight: 600; line-height: 1.35; word-break: break-word; }
.tl-empty { font-size: 12px; color: #94a3b8; background: #f1f5f9; border-radius: 6px; padding: 6px 8px; text-align: center; }
.acct-ref { margin-top: 2px; }
.acct-card .ref { white-space: normal; line-height: 1.5; display: inline-block; }

/* 响应式 */
@media (min-width: 1680px) {
  .acct-cards { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .base-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@media (max-width: 1180px) {
  .four-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .plat-grid { grid-template-columns: 1fr; }
}
@media (max-width: 860px) {
  .acct-cards { grid-template-columns: 1fr; }
  .four-grid { grid-template-columns: 1fr; }
  .base-grid { grid-template-columns: 1fr; }
  .pyr-accounts { width: 72%; }
  .pyr-platform { width: 86%; }
  .pyr-tier { padding: 0 7%; height: 56px; }
  .pyr-no { display: none; }
  .pyr-name { font-size: 12.5px; }
  .pyr-count { font-size: 11px; padding: 1px 6px; }
  .pyr-inner { gap: 5px; }
}
</style>
