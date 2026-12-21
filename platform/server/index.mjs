// 只读后端：127.0.0.1:3101。只读盘上文件，绝不请求任何平台。
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  ROOT, src, readJson, readOrders, readReadings, readSchedule, readG29,
  readDoneWatch, readTruth, readMoney, readResources,
  readAccountFacts, readMoneySnapshot, readKsStats, readTodayList,
  readComments, readCommentsHistory, readCommentOutbox, readAltAccounts,
  readCrons, readTemplates, writeTemplates, readTopics, readBuildFails, readTtAutopubLog,
  readHistoryInsights, readTrafficAnalysis, availableDates, stats,
} from './sources.mjs'
import { derive, STATES, GRACE_MIN } from './machine.mjs'
import { buildRetryBoard, RETRY_WINDOW_MIN, MIN_GAP_MIN, MAX_ATTEMPTS, STEP_MIN } from './retry.mjs'
import { buildAdmin, MODULES } from './admin.mjs'
import { writeAccountQuota } from './account_quota.mjs'
import { handleUpdate, handleUpdateApk } from './update.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(__dirname, '..', 'dist')
const PORT = Number(process.env.SMP_PORT) || 3101
const HOST = '127.0.0.1'

// 平台后台链接模板放在 data/platform-links.json（不在 src/server 内），保持「零直连平台」红线；
// 这里只做本地字符串拼装，不发任何平台请求。
const PLATFORM_LINKS = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'platform-links.json'), 'utf8')) || {}
  } catch {
    return {}
  }
})()
const fillLink = (tpl, vars = {}) => String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (
  vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''
))
// 小红书 HOLD（INC-2026-12-19-01）：HOLD 文件在时小红书台次按「停排」处理，
// 与 slot-publish-gate.py／truth-gate.py 同口径：不计台次、不读平台、不判一致/未发。
const xhsHoldActive = () => {
  try { return fs.readFileSync(path.join(ROOT, '运营指挥部', 'state', 'xhs-HOLD'), 'utf8').trim().length > 0 } catch { return false }
}

const PLAT = (account = '', fallback = '') => {
  const s = String(account)
  if (/^(xhs|xiaohongshu)([-_.]|$)/i.test(s) || /小红书/.test(s)) return '小红书'
  if (/^(dy|douyin)([-_.]|$)/i.test(s) || /抖音/.test(s)) return '抖音'
  if (/^(ks|kuaishou)([-_.]|$)/i.test(s) || /快手/.test(s)) return '快手'
  if (/公众号|gzh/i.test(s)) return '公众号'
  if (/头条|hank/i.test(s)) return '头条'
  return fallback || '其他'
}
// 平台分组名（COO 2026-12-18 05:1x）：按实际 platform 名分组。认得的归一成标准中文名，
// 认不出的**保留原名**——不许三选一兜底成「头条」（旧写法把小红书 10:00/10:30 并进头条，
// 首页 line 成了「头条 9」，看不到小红书和抖音）。
const PLATFORM_GROUP_RE = [
  [/^(tt|toutiao)$|头条|hank/i, '头条'],
  [/^(ks|kuaishou)$|快手/i, '快手'],
  [/^(gzh|weixin|wechat)$|公众号/i, '公众号'],
  [/^(xhs|xiaohongshu)$|小红书/i, '小红书'],
  [/^(dy|douyin)$|抖音/i, '抖音'],
]
const platformGroup = (name = '') => {
  const s = String(name == null ? '' : name).trim()
  for (const [re, label] of PLATFORM_GROUP_RE) if (re.test(s)) return label
  return s || '其他'
}
const groupPlatformCounts = (rows = []) => {
  const out = {}
  for (const r of rows) {
    const k = platformGroup(r && r.platform)
    out[k] = (out[k] || 0) + 1
  }
  return out
}
const num = v => (typeof v === 'number' && isFinite(v) ? v : null)
const readOfRow = r => {
  const v = [r.reads, r.read, r.plays, r.play].find(x => typeof x === 'number')
  return typeof v === 'number' ? v : null
}

function todayBJ() {
  const d = new Date(Date.now() + 8 * 3600 * 1000)
  return d.toISOString().slice(0, 10)
}
function shiftDate(date, n) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function buildDashboard(date) {
  const dates = availableDates()
  const orders = readOrders(date)
  const readings = readReadings(date)
  const money = readMoney()
  const g29 = readG29()
  const res = readResources()
  const facts = readAccountFacts()
  const moneySnap = readMoneySnapshot()
  const dwToday = readDoneWatch(date)

  const cards = []

  // 1) 发布总数：**必须叠加状态机判词**——published.key 有值但 G29 判 back_to_draft／removed 的不算已发
  const yDate = shiftDate(date, -1)
  const yOrders = readOrders(yDate)
  const ctxOf = dd => ({ date: dd, g29: (g29.ok && g29.date === dd) ? (g29.items || {}) : {}, doneWatch: readDoneWatch(dd) })
  const stateOf = (o, dd) => derive(o, ctxOf(dd)).state
  const pubCount = (list, dd) => (list || []).filter(x => stateOf(x, dd) === 'published').length
  const todayPublished = pubCount(orders.orders, date)
  const yPublished = pubCount(yOrders.orders, yDate)
  let total = 0
  const perDate = []
  let withKeyLe = 0
  const histExcluded = []
  for (const d of dates) {
    if (d > date) continue
    const ds = readOrders(d)
    const n = pubCount(ds.orders, d)
    total += n
    perDate.push(`${d} ${n}`)
    for (const x of ds.orders) {
      if (x.published && x.published.key) {
        withKeyLe++
        if (ctxOf(d) && stateOf(x, d) !== 'published') histExcluded.push(`${d} ${x.slot} ${derive(x, ctxOf(d)).label}`)
      }
    }
  }
  const excluded = orders.orders.filter(x => (x.published && x.published.key) && stateOf(x, date) !== 'published')
  cards.push({
    id: 'publish', label: '发布总数', icon: 'Tickets',
    value: String(todayPublished), unit: '条（今日，状态机口径）',
    // 累计数一改就必须给减法（COO 2026-12-08 10:5x：87→84 没说明另外几条被哪条规则排除）
    sub: `昨日 ${yPublished}｜累计 ${total}` + (excluded.length ? `｜不计入 ${excluded.length}（${excluded.map(x => `${x.slot} ${derive(x, ctxOf(date)).label}`).join('、')}）` : '')
      + `｜累计＝有 published.key 的 ${withKeyLe} 张 − 状态机判非已发 ${histExcluded.length} 张`,
    sources: [orders.dir_source, yOrders.dir_source, { path: '运营指挥部/放行/（全部日期）', read_at: stats().at }, g29.source],
    detail: [
      { label: '今日已发', value: String(todayPublished) },
      { label: '今日不计入', value: excluded.length ? excluded.map(x => `${x.slot} ${derive(x, ctxOf(date)).state}（${x.published?.key || '无 key'}）`).join('；') : '无' },
      { label: '昨日已发', value: String(yPublished) },
      { label: '累计已发', value: `${total}（＝有 published.key ${withKeyLe} 张 − 判非已发 ${histExcluded.length} 张）` },
      { label: '累计排除清单', value: histExcluded.length ? histExcluded.join('；') : '无' },
      { label: '累计逐日构成', value: perDate.join('｜') },
      { label: '口径', value: '仅 state=published 计入；back_to_draft／removed 即使 published.key 有值也不计入（状态机 machine.mjs + G29）。累计只算 ≤ 当天，未来日期的单不计' },
    ],
  })


  // 1b) 「已备稿未发」独立一格（COO 2026-12-13 10:3x 令）
  // 口径：箱已建（box_id 有）＋ 没 published ＋ 已过档（宽限 15 分钟，与 machine.mjs GRACE_MIN 同源）。
  // 点开看四件事：为什么没发（1/2/3 哪类）、箱号、准备几点重试、还剩几次机会。
  // 间隔**按账号各算各的**；补发窗口＝slot+45 分钟（COO 2026-12-13 10:3x 拍板）。
  const rlog = readTtAutopubLog()
  const sched = readSchedule(date)
  const retryRows = buildRetryBoard({
    date,
    orders: orders.orders,
    scheduleRows: sched.ok ? sched.rows : [],
    logText: rlog.ok ? rlog.text : '',
    nowHM: new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(11, 16),
    today: todayBJ(),
  })
  const t1n = retryRows.filter(r => r.fail_class === 'T1').length
  const t2n = retryRows.filter(r => r.fail_class === 'T2').length
  const t3n = retryRows.filter(r => r.fail_class === 'T3').length
  const tqn = retryRows.filter(r => r.fail_class === '?').length
  const pendingN = retryRows.length
  cards.push({
    id: 'prepared_unpublished', label: '已备稿未发', icon: 'WarningFilled',
    value: pendingN ? String(pendingN) : '0',
    unit: pendingN ? '档卡在箱里没发出去' : '（今日无卡住的档）',
    sub: pendingN
      ? `资源类 ${t1n}／依赖类 ${t2n}／规则类 ${t3n}／待查 ${tqn}`
        + `｜补发窗口＝slot+${RETRY_WINDOW_MIN} 分钟｜同账号间隔 ${MIN_GAP_MIN} 分钟`
      : `按「箱已建＋未发布＋已过档」判定｜读于 ${stats().at}`,
    sources: [orders.dir_source, rlog.ok ? rlog.source : { path: '运营指挥部/state/tt-autopub.log', read_at: stats().at }],
    pending: false,
    tone: pendingN ? 'danger' : null,
    warn: pendingN ? `${pendingN} 档卡在箱里：稿子写好了、箱子建好了，但没发出去——点开看原因与重试时刻` : null,
    detail: retryRows.length
      ? retryRows.flatMap(r => [
          { label: `${r.slot}｜${r.account || r.account_key}｜${r.title || '（无标题）'}`, value:
              `未发原因：${r.fail_label}（${r.fail_class}）｜箱号 ${r.box_id || '无'}｜重试时刻 ${r.retry_at || (r.retry_would_at ? `${r.retry_would_at}（已错过）` : '不重试')}｜剩余机会 ${r.attempts_left}/${r.max_attempts}` },
          { label: `　└ ${r.slot} 细节`, value:
              `失败原文：${r.fail_why || '日志里没读到（待查）'}｜已尝试 ${r.attempts} 次｜补发窗口到 ${r.window_end}｜${r.note}` },
          { label: `　└ ${r.slot} 让位与证据`, value:
              `${r.retry_why || ''}${r.retry_would_note ? '｜' + r.retry_would_note : ''}`
              + `｜上一已发档 ${r.retry_prev ? `${r.retry_prev.label} ${r.retry_prev.min}` : '无'}`
              + `｜下一未发档 ${r.retry_next ? `${r.retry_next.label} ${r.retry_next.min}` : '无'}`
              + `｜放行单 ${r.file || '无'}` },
        ])
      : [{ label: '口径', value: `箱已建（box_id 有）＋无 published＋已过档 ${GRACE_MIN} 分钟；读不到日志写「待查」，不猜` }],
  })

  // 2) 各平台条数
  const byPlat = {}
  for (const o of orders.orders) {
    if (stateOf(o, date) !== 'published') continue
    const p = o.platform || PLAT(o.account)
    byPlat[p] = (byPlat[p] || 0) + 1
  }
  cards.push({
    id: 'platform', label: '各平台条数（已发）', icon: 'Histogram',
    // 旧版 value 是「2 个平台」——读的人分不清是 2 个平台还是 2 条（COO 2026-12-08 10:5x）。
    // 现在 value 直接写「头条 3｜快手 3」，平台数单独放 detail。
    value: Object.entries(byPlat).map(([k, v]) => `${k} ${v}`).join('｜') || '今日无发布',
    unit: '',
    sub: `按平台拆条数（已发 ${Object.values(byPlat).reduce((a, b) => a + b, 0)} 条）｜有产出的平台 ${Object.keys(byPlat).length} 个`,
    sources: [orders.dir_source],
    detail: Object.entries(byPlat).map(([k, v]) => ({ label: k, value: String(v) + ' 条' }))
      .concat([{ label: '平台数', value: `${Object.keys(byPlat).length} 个平台有已发内容（不是条数）` },
               { label: '口径', value: '只数 state=published；退回草稿／下架不计' }]),
  })

  // 3) 展现总量（缺字段＝待接，不落 0；带读数时刻与过期判级）
  // ── 读数源优先级（T-058／COO 2026-12-12 18:1x）────────────────────────────
  // 现读文件 > 数据/读数-<date>.json > daily.csv（daily.csv 只当历史落库，本卡不用它）。
  // 为什么：卡片一直停在 @15:31／展现 6,972／阅读 769，而 17:00 的现读文件里是 7,361／825。
  // 两个数都真实，只是时刻不同——**不许替来源挑一个**，两个都写、各带时刻与文件名。
  const ksStats = readKsStats(date)
  const ksAt = ksStats.ok ? ksStats.at : null
  const ksRows = ksStats.ok
    ? Object.entries(ksStats.items || {}).map(([k, v]) => ({
        account: 'ks', gid: k, plays: v.plays, likes: v.likes, comments: v.comments,
        shares: v.shares, favorites: v.favorites, read_at: v.read_at || ksAt,
      }))
    : []
  const todayList = readTodayList()
  const todayGids = new Set((orders.orders || [])
    .map(o => String((o.published && o.published.key) || o.gid || ''))
    .filter(Boolean))
  // 「当日稿件」= published_at 属于请求日，或 gid 命中当日放行单（现读文件里还挂着老作品，不能整表求和：
  // 全表 show 是 17,860，当日六档只有 7,361）
  const listRows = (() => {
    if (!todayList.ok) return []
    const at = String(todayList.at || '')
    if (!at.startsWith(date)) return []          // 不是当日的现读 ⇒ 不当当日用
    const out = []
    for (const [key, acc] of Object.entries(todayList.accounts || {})) {
      const acct = key === 'main' ? 'hankal' : key
      for (const w of (acc && acc.works) || []) {
        const pubAt = String(w.published_at || '')
        if (!pubAt.startsWith(date) && !todayGids.has(String(w.gid))) continue
        out.push({
          account: acct, gid: String(w.gid),
          impressions: typeof w.show === 'number' ? w.show : null,
          reads: typeof w.read === 'number' ? w.read : null,
          likes: typeof w.like === 'number' ? w.like : null,
          comments: typeof w.comment === 'number' ? w.comment : null,
          status: w.status || '', read_at: at,
          source_path: todayList.source?.path || '运营指挥部/state/today-list-read.json',
        })
      }
    }
    return out
  })()
  const rd = readings.ok ? readings.rows : []
  const useList = listRows.length > 0
  const rdTt = rd.filter(r => PLAT(r.account) !== '快手')
  // 头条／公众号：当日现读优先；没有当日现读才退回「读数-<date>.json」（历史日期就是这条）
  const ttRows = useList ? listRows : rdTt
  const ttSourcePath = useList ? (todayList.source?.path || '运营指挥部/state/today-list-read.json')
                                : (readings.source?.path || `数据/读数-${date}.json`)
  const mergedRows = [...ttRows, ...ksRows]
  const rowsOf = p => mergedRows.filter(r => PLAT(r.account) === p)
  const agg = (rows, f) => {
    const v = rows.map(f).filter(x => typeof x === 'number' && isFinite(x))
    return v.length ? v.reduce((a, b) => a + b, 0) : null
  }
  const fmt = v => (v === null ? '待接' : v.toLocaleString())
  const ageMin = t => (t ? Math.round((Date.now() - Date.parse(String(t).replace(' ', 'T').replace(/（.*$/, '') + '+08:00')) / 60000) : null)
  const grade = m => (m === null ? 'unknown' : (m > 120 ? 'bad' : (m > 30 ? 'warn' : 'ok')))
  const SAME_AGE_MIN = 10
  const platAt = p => {
    if (p === '快手') return ksRows.length ? ksAt : null
    const ts = rowsOf(p).map(r => r.read_at).filter(Boolean)
    return ts.length ? ts.sort()[ts.length - 1] : null
  }
  const hhmm = t => (t ? String(t).replace('T', ' ').slice(11, 16) : '')
  // 每个指标只看**真有这个字段的平台**：快手没有「展现」口径，就不能让它把合计拖成「不合计」
  const hasField = (r, f) => typeof f(r) === 'number' && isFinite(f(r))
  const platWith = f => ['头条', '快手', '公众号', '抖音', '小红书'].filter(p => rowsOf(p).some(r => hasField(r, f)))
  const sumOf = (f, exclude) => {
    const ps = platWith(f).filter(p => !exclude.includes(p))
    if (!ps.length) return { v: null, ps, mixed: false }
    const ages = ps.map(p => ageMin(platAt(p))).filter(m => m !== null)
    const mixed = ages.length >= 2 && (Math.max(...ages) - Math.min(...ages) > SAME_AGE_MIN)
    if (mixed) return { v: null, ps, mixed: true }
    const v = agg(mergedRows.filter(r => ps.includes(PLAT(r.account))), f)
    return { v, ps, mixed: false }
  }
  const latestRead = (() => {
    const ts = mergedRows.map(r => r.read_at).filter(Boolean).sort()
    return ts.length ? ts[ts.length - 1] : null
  })()
  const staleMin = ageMin(latestRead)
  const stale = grade(staleMin)
  const staleText = (useList ? `头条现读于 ${todayList.at}（${ageMin(todayList.at)} 分钟前，${ttSourcePath}）` : '')
    + (useList && readings.ok ? `｜另有 数据/读数-${date}.json 于 ${(rd[0] && (rd[0].at || rd[0].read_at)) || '—'}（旧一次读，见 detail）` : '')
    + (ksStats.ok ? `｜快手播放读于 ${ksAt}（${ageMin(ksAt)} 分钟前，${ksStats.source?.path || `运营指挥部/state/ks-stats-${date}.json`}）` : '')
  const plats3 = ['头条', '快手', '公众号', '抖音', '小红书']
  const platLine = f => plats3.map(p => {
    const v = agg(rowsOf(p), f)
    const at = hhmm(platAt(p))
    return `${p} ${v === null ? '待接' : fmt(v)}${at ? `（@${at}）` : ''}`
  }).join('｜')
  // 另一来源（读数-<date>.json）与现读不一致时：两个值都写出来，不替它们挑一个
  const otherSourceLine = (f, label) => {
    if (!useList || !readings.ok) return null
    const otherV = agg(rdTt, f)
    const mineV = agg(ttRows, f)
    if (otherV === null || mineV === null) return null
    const otherAt = rd[0] ? (rd[0].at || rd[0].read_at || '') : ''
    const same = otherV === mineV
    return {
      label: '另一来源',
      value: `数据/读数-${date}.json 于 ${otherAt}：${label} ${fmt(otherV)}`
        + (same ? '（与现读相同）' : `｜现读 ${ttSourcePath} 于 ${todayList.at}：${label} ${fmt(mineV)}——两个都列，不替你挑（差额 ${fmt(mineV - otherV)} 是这段时差里的增量）`),
    }
  }

  // 3) 展现总量（缺字段＝待接，不落 0；带读数时刻与来源文件）
  const impS = sumOf(r => r.impressions, [])
  const impSum = impS.v
  const missImp = plats3.filter(p => rowsOf(p).length && !rowsOf(p).some(r => hasField(r, r => r.impressions)))
  cards.push({
    id: 'impressions', label: '展现总量', icon: 'DataLine',
    value: impSum === null ? (impS.mixed ? '不合计' : '待接') : fmt(impSum),
    unit: impSum === null ? '' : '次（当日现读）',
    sub: platLine(r => r.impressions)
      + (impS.mixed ? '｜各平台读数时刻相差超过 ±' + SAME_AGE_MIN + ' 分钟，不相加'
                      : `｜头条读数 ${hhmm(platAt('头条')) || hhmm(latestRead) || '—'}`)
      + `｜源：${ttSourcePath}`,
    reading_at: useList ? todayList.at : latestRead, stale, stale_min: staleMin,
    sources: [useList ? todayList.source : readings.source, readings.source, ksStats.source].filter(Boolean),
    pending: !(useList || readings.ok),
    detail: plats3.map(p => {
      const v = agg(rowsOf(p), r => r.impressions)
      const at = platAt(p)
      const srcPath = p === '快手' ? (ksStats.source?.path || `运营指挥部/state/ks-stats-${date}.json`) : ttSourcePath
      return { label: p, value: v === null ? '待接（该平台无展现口径或没读到）' : `${fmt(v)}（读于 ${at || '—'}，${srcPath}）` }
    })
      .concat([{ label: '合计', value: impSum === null ? (impS.mixed ? '各平台读数时刻不同，不相加' : '待接') : `${fmt(impSum)}（${impS.ps.join('＋')}）` }])
      .concat([{ label: '读数时刻／来源', value: staleText || '没有可用的现读文件' }])
      .concat([otherSourceLine(r => r.impressions, '展现')].filter(Boolean))
      .concat(missImp.length ? [{ label: '缺字段', value: missImp.join('、') + ' 无 impressions 字段（不是 0，是读不到）' }] : [])
      .concat([{ label: '口径', value: '当日现读（today-list-read.json）优先，其次 数据/读数-<date>.json；daily.csv 只当历史落库，不当现值；缺字段写「待接」，不落 0' }]),
  })

  // 4) 阅读总量（快手播放另计，不并进「阅读」里）
  const readS = sumOf(readOfRow, ['快手'])
  const readsSum = readS.v
  const ksPlays = agg(rowsOf('快手'), r => r.plays)
  cards.push({
    id: 'reads', label: '阅读总量', icon: 'View',
    value: readsSum === null ? (readS.mixed ? '不合计' : '待接') : fmt(readsSum),
    unit: readsSum === null ? '' : '次（当日现读）',
    sub: platLine(readOfRow)
      + (ksPlays === null ? '' : `｜快手播放 ${fmt(ksPlays)}（@${hhmm(ksAt)}，另计不并入阅读）`)
      + `｜源：${ttSourcePath}`,
    reading_at: useList ? todayList.at : latestRead, stale, stale_min: staleMin,
    sources: [useList ? todayList.source : readings.source, readings.source, ksStats.source].filter(Boolean),
    pending: !(useList || readings.ok),
    detail: plats3.map(p => {
      const v = p === '快手' ? agg(rowsOf(p), r => r.plays) : agg(rowsOf(p), readOfRow)
      const at = platAt(p)
      const srcPath = p === '快手' ? (ksStats.source?.path || `运营指挥部/state/ks-stats-${date}.json`) : ttSourcePath
      return { label: p, value: v === null ? '待接' : `${fmt(v)}${p === '快手' ? '（快手口径是播放 plays，不并入阅读合计）' : ''}（读于 ${at || '—'}，${srcPath}）` }
    })
      .concat([{ label: '合计', value: readsSum === null ? (readS.mixed ? '各平台读数时刻不同，不相加' : '待接') : `${fmt(readsSum)}（头条＋公众号；快手播放另计 ${ksPlays === null ? '待接' : fmt(ksPlays)}）` }])
      .concat([{ label: '读数时刻／来源', value: staleText || '没有可用的现读文件' }])
      .concat([otherSourceLine(readOfRow, '阅读')].filter(Boolean))
      .concat([{ label: '口径', value: '头条 reads；快手 plays 单独标、不并入阅读；当日现读优先，读数文件次之；缺字段写「待接」' }]),
  })


  // 5) 互动：赞／收藏／转发／评论
  const inter = [
    ['点赞', r => r.likes],
    ['评论', r => r.comments],
    ['转发', r => r.share ?? r.shares],
    ['收藏', r => r.collect ?? r.favorites],
  ]
  const fnum = v => (v === null ? '待接' : v.toLocaleString())
  cards.push({
    id: 'interact', label: '点赞／评论／转发／收藏', icon: 'ChatDotRound',
    value: readings.ok ? inter.map(([k, f]) => `${k} ${fnum(agg(mergedRows, f))}`).join('｜') : '待接',
    unit: '', sub: '四项各自求和；字段缺失的分平台写「待接」，不按 0 计',
    reading_at: latestRead, stale, stale_min: staleMin,
    sources: [readings.source, ksStats.source], pending: !readings.ok,
    detail: inter.map(([k, f]) => ({ label: k, value: readings.ok ? fnum(agg(mergedRows, f)) : '待接' })),
  })

  // 6) 粉丝总数：账号级真值旁挂。daily.csv 的 followers 列口径错（2026-12-08 09:0x COO 判），不再当源
  const fanEntries = Object.entries(facts.ok ? (facts.fans || {}) : {}).filter(([, v]) => typeof v === 'number')
  const fansTotal = fanEntries.reduce((a, [, v]) => a + v, 0)
  const fansPending = ['公众号', '快手', '抖音', '小红书']
  cards.push({
    id: 'fans', label: '粉丝总数', icon: 'User',
    value: facts.ok && fanEntries.length ? String(fansTotal) : '待接',
    unit: facts.ok && fanEntries.length ? '人（头条两号；公众号/快手待接）' : '',
    sub: (fanEntries.map(([k, v]) => `${k} ${v}`).join('｜') || '无数据') + '｜公众号 待接｜快手 待接',
    reading_at: facts.ok ? facts.at : null, stale: 'ok',
    sources: [facts.source], pending: !(facts.ok && fanEntries.length),
    detail: fanEntries.map(([k, v]) => ({ label: k, value: `${v} 人` }))
      .concat(fansPending.map(p => ({ label: p, value: '待接（无粉丝读取通路，不填 0）' })))
      .concat([
        { label: '读数时刻', value: facts.ok ? `头条后台 total_fans_count 实读于 ${facts.at}` : '待接' },
        { label: '口径', value: '头条后台 total_fans_count；不用 daily.csv 的 followers（该列口径错：写 21／3，真值 26／4）' },
      ]),
  })

  // 7) 收益／可提现／缺口：可提现取 money-snapshot 最后一行的 withdrawable（daily.csv 的 revenue 列不是余额）
  const moneyData = money.ok ? money.data : {}
  const snap = moneySnap.ok ? moneySnap.last : null
  const cash = snap && typeof snap.withdrawable === 'number' ? snap.withdrawable : null
  const target = moneyData.target_yuan ?? null
  const gap = (cash !== null && target !== null) ? (target - cash) : null
  cards.push({
    id: 'money', label: '收益／可提现／缺口', icon: 'Money',
    value: cash === null ? '待接' : cash.toFixed(2), unit: '元（提现中心可提现口径）',
    sub: target !== null && gap !== null ? `目标 ${target} 元｜缺口 ${gap.toFixed(2)} 元` : '目标读不到',
    reading_at: snap ? snap.at : null,
    stale: snap ? (() => { const m = Math.round((Date.now() - Date.parse(String(snap.at).replace(' ', 'T') + '+08:00')) / 60000); return m > 120 ? 'bad' : (m > 30 ? 'warn' : 'ok') })() : 'unknown',
    stale_min: snap ? Math.round((Date.now() - Date.parse(String(snap.at).replace(' ', 'T') + '+08:00')) / 60000) : null,
    sources: [moneySnap.source, money.source], pending: cash === null,
    detail: [
      { label: '可提现合计', value: cash === null ? '待接' : `${cash.toFixed(2)} 元` },
      { label: 'hankal', value: snap && typeof snap.sum_hankal === 'number' ? `${snap.sum_hankal.toFixed(2)} 元` : '待接' },
      { label: 'hankle', value: snap && typeof snap.sum_hankle === 'number' ? `${snap.sum_hankle.toFixed(2)} 元` : '待接' },
      { label: '公众号／快手／抖音／小红书', value: '平台无显示，记 0（不是读不到）' },
      { label: '读数时刻', value: snap ? `提现中心实读于 ${snap.at}（${snap.note || ''}）` : '待接' },
      { label: '目标', value: target === null ? '读不到' : `${target} 元（${moneyData.deadline || '截止未写'}）` },
      { label: '缺口', value: gap === null ? '算不出' : `${gap.toFixed(2)} 元` },
      { label: '口径', value: 'money-snapshot.json 最后一行 withdrawable；不用 daily.csv 的 revenue 列' },
    ],
  })

  // 8) 违规／异常
  // T-058（COO 2026-12-12 18:1x）：这张卡一直「待接」，是因为旧代码拿 **顶层 date**（停在 12-08）
  // 跟请求日期比，不等就当没有——可 items 里今天有 9 条 checked_at=2026-12-12 的复查记录。
  // 判据改成「按每条自己的 checked_at 取当天」，顶层 date 只是「这批记录里最早那天的标签」，不参与判。
  const g29All = Object.entries(g29.items || {}).map(([k, x]) => ({ ...(x || {}), gid: (x && x.gid) || k }))
  const g29Today = g29All.filter(x => String(x.checked_at || '').slice(0, 10) === String(date))
  const g29SameDay = g29.ok && g29Today.length > 0
  const alerts = g29Today.filter(x => x.alert)
  const g29Dates = [...new Set(g29All.map(x => String(x.checked_at || '').slice(0, 10)).filter(Boolean))].sort()
  cards.push({
    id: 'violations', label: '违规／异常', icon: 'Warning',
    value: g29SameDay ? String(alerts.length) : '待接', unit: '条（G29 发后复查告警）',
    sub: g29SameDay
      ? `${alerts.length} 条违规／${g29Today.length} 条已核（checked_at 属 ${date}）` +
        (alerts.map(a => `｜${a.note}（${a.gid}）`).join('') || '｜全 still_published')
      : (g29.ok ? `无记录：${date} 没有带 checked_at 的 G29 复查（文件里有 ${g29Dates.join('、') || '—'} 的记录）` : 'G29 状态文件读不到'),
    reading_at: g29Today.map(x => x.checked_at).filter(Boolean).sort().pop() || null,
    stale: (() => { const m = ageMin(g29Today.map(x => x.checked_at).filter(Boolean).sort().pop() || null); return grade(m) })(),
    stale_min: ageMin(g29Today.map(x => x.checked_at).filter(Boolean).sort().pop() || null),
    sources: [g29.source], pending: !g29.ok,
    detail: (g29Today.length
      ? g29Today.map(a => ({ label: `${a.verdict || '—'}${a.alert ? '（告警）' : ''}`,
                             value: `gid ${a.gid}，发布 ${a.at || '—'}，复查 ${a.checked_at}，${a.note || ''}` }))
      : [{ label: '无记录', value: `${date} 的 items 里没有 checked_at 属当日的条目` }])
      .concat([{ label: '口径', value: '按每条自己的 checked_at 日期过滤；顶层 date 只是这批记录的标签，不参与「当天有没有」的判断' }]),
  })

  // 9) 服务资源
  cards.push({
    id: 'resources', label: '服务资源', icon: 'Cpu',
    value: res.mem ? `${res.mem.avail_mb} MB` : '待接', unit: '可用内存',
    sub: `CPU load1 ${res.cpu ? res.cpu.load1 : '待接'}｜磁盘 ${res.disk ? res.disk.used_pct : '待接'}｜chrome ${res.chrome ?? '待接'}`,
    sources: [res.source], pending: !res.mem,
    tone: (() => { const p = res.disk ? parseFloat(String(res.disk.used_pct)) : null; return p !== null && p >= 85 ? 'danger' : null })(),
    warn: res.disk && parseFloat(String(res.disk.used_pct)) >= 85 ? `磁盘 ${res.disk.used_pct} ≥ 85%：独立标红` : null,
    detail: [
      { label: 'CPU', value: res.cpu ? `load1 ${res.cpu.load1}／${res.cpu.cores} 核` : '待接' },
      { label: '内存', value: res.mem ? `可用 ${res.mem.avail_mb} MB／共 ${res.mem.total_mb} MB` : '待接' },
      { label: '磁盘', value: res.disk ? `已用 ${res.disk.used_pct}（${res.disk.used_mb} MB／${res.disk.total_mb} MB）` : '待接' },
      { label: 'chrome 实例', value: String(res.chrome ?? '待接') },
    ],
  })

  const st0 = stats()
  return {
    date, generated_at: st0.at, cards, dates,
    stats: { at: st0.at, file_reads: st0.reads, file_reads_note: '本轮后端读了多少个盘上文件（不是阅读数，别当指标）' },
    summary: buildReleaseList(date).summary,
    release: buildReleaseList(date),
  }
}

function buildOrders(date) {
  const o = readOrders(date)
  const g29 = readG29()
  const dw = readDoneWatch(date)
  const bf = readBuildFails(date)
  const buildFail = {}
  for (const it of (bf.items || [])) {
    if (it.exists === false) continue
    if (!it.slot) continue
    if (it.target_date && it.target_date !== date) continue   // 建箱失败只对目标日期那档生效
    buildFail[it.slot] = it
  }
  const ctx = { date, g29: g29.items || {}, doneWatch: dw, buildFail }
  const rows = o.orders.map(order => {
    const d = derive(order, ctx)
    return {
      date, slot: order.slot, platform: order.platform, account: order.account,
      title: order.title, status: order.status, gid: order.published?.key || order.gid || '',
      published_at: order.published?.at || null, box_id: order.box_id || null,
      state: d.state, state_label: d.label, tone: d.tone, why: d.why,
      events: d.events, file: order.__path,
      links: {
        public: order.published?.url || (order.published?.key ? `https://www.toutiao.com/w/${order.published.key}/` : null),
        platform: order.published?.content_url || null,
      },
    }
  })
  // 排期里有、放行单里没有的档 → 缺稿
  const sch = readSchedule(date)
  if (sch.ok) {
    const have = new Set(rows.map(r => String(r.slot).replace('：', ':')))
    for (const s of sch.rows) {
      const t = s.time
      if (have.has(t)) continue
      if (!/^\d{2}:\d{2}$/.test(t)) continue
      const d = derive(null, { date, g29: {}, doneWatch: dw })
      rows.push({ date, slot: t, platform: s.platform, account: s.account, title: '（排期有、放行单无）', status: null, gid: '', state: d.state, state_label: d.label, tone: d.tone, why: '排期里有这一档，放行单目录里没有对应单', events: [], file: null, links: {} })
    }
  }
  // 建箱失败但放行单里没有这一档（例如次日档还没签单）：也作为一行显示，状态=发不出去
  const haveSlots = new Set(rows.map(r => String(r.slot)))
  for (const [slot, it] of Object.entries(buildFail)) {
    if (haveSlots.has(slot)) continue
    rows.push({
      date, slot, platform: '公众号', account: '公众号·老叶写日子', title: `（建箱失败：${(it.dir || '').replace(/^build-/, '')}）`,
      status: null, gid: '', published_at: null, box_id: null,
      state: 'stuck', state_label: '发不出去', tone: 'warning',
      why: `建箱前置失败：${it.reason || it.text || '回读不成立'}（${it.at || '时刻未写'}）——箱没建成，不是发布失败`,
      events: [{ type: 'build_fail', at: it.at, detail: it.reason, source: it.source?.path }], file: it.source?.path, links: {},
    })
  }
  rows.sort((a, b) => String(a.slot).localeCompare(String(b.slot)))
  // 2026-12-08 11:1x：本接口 deprecated。同一件事两个接口两个答案（06:00 一边「待发」一边「缺稿」）
  // 已经害 COO 拉错过一次，所以这里连 state 也取自 /api/release 的同一套行，不在两处各判一次。
  try {
    const rel = buildReleaseList(date)
    const bySlot = new Map(rel.rows.map(r => [String(r.slot), r]))
    for (const r of rows) {
      const rr = bySlot.get(String(r.slot))
      if (!rr) continue
      r.state = rr.state; r.state_label = rr.state_label; r.tone = rr.tone; r.why = rr.why
      r.diff = rr.diff || null; r.owner = rr.owner; r.publish_mode = rr.publish_mode
      r.links = { ...(r.links || {}), ...(rr.links || {}) }
    }
  } catch (e) { /* 对齐失败不吞掉本接口：仍在响应里标 deprecated，让人知道该换接口 */ }
  return {
    date, rows, build_fail: buildFail,
    deprecated: 'use /api/release',
    deprecated_note: '本接口只保留给旧脚本；行形状、状态、汇总一律以 /api/release 为准（2026-12-08 11:1x 起同一套判词）',
    sources: { orders: o.dir_source, schedule: sch.source, g29: g29.source, done_watch: dw.source, build_fail: bf.source },
  }
}


// ---------------- 今日发布清单（COO 2026-12-08 09:3x 加令，需求第三节） ----------------
const hm2min = s => { const m = /(\d{1,2}):(\d{2})/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null }
// 每行 read_at 与新鲜度（COO 2026-12-15 12:1x 令，任务 5）：
// read_at = 该行证据源的读取时刻（北京时 "YYYY-MM-DD HH:MM:SS"）；freshness 按距当前秒数分三档。
const freshInfo = (readAt) => {
  const at = readAt ? String(readAt) : ''
  if (!at) return { read_at: null, age_sec: null, label: '读不到（无 read_at）', state: 'unknown' }
  const t = Date.parse(at.replace(' ', 'T') + '+08:00')
  if (!Number.isFinite(t)) return { read_at: at, age_sec: null, label: '读不到（read_at 不可解析）', state: 'unknown' }
  const age = Math.max(0, Math.round((Date.now() - t) / 1000))
  const label = age < 60 ? `${age} 秒前` : (age < 3600 ? `${Math.floor(age / 60)} 分钟前` : `${Math.floor(age / 3600)} 小时前`)
  const state = age <= 60 ? 'fresh' : (age <= 1200 ? 'aging' : 'stale')
  return { read_at: at, age_sec: age, label, state }
}
const winEnd = w => { const m = /(\d{1,2}:\d{2})\s*[–\-~]\s*(\d{1,2}:\d{2})/.exec(String(w || '')); return m ? m[2] : null }
const baseName = p => String(p || '').split('/').pop()

// ── 这一档救不救、草稿在哪（COO 2026-12-13 13:5x 追加，16:0x 追问「老板看不到能不能救」）──
// 四样：rescuable／box_link／window_left／advisory。**advisory 是建议，不是事实**：
// 它不进 counts、不进 summary_line、不进任何卡的数值（COO 纪律：并进去冒烟必须 FAIL，
// 判据在 scripts/smoke-advisory-isolation.mjs）。rescuable 三态：true／false／'unknown'，
// 读不到就是 unknown——不许替平台落 false（那等于说「这档没救」）。
const RESCUE_WINDOW = {
  头条: '无自动重试，需人工',
  快手: '平台定时窗口已过',
  公众号: '草稿长期有效',
}

function rescueInfo(r, kind, date) {
  const platform = String(r.platform || '')
  // 「救不救」只对**已过档**的档有意义：17:20 那种档还没到、建箱窗 16:20 才开，
  // 写成「箱没建成，今天救不了」就是拿建议当事实吓人（16:1x 现读发现，改了）。
  const nowB = new Date(Date.now() + 8 * 3600e3)
  const nowMin = nowB.getUTCHours() * 60 + nowB.getUTCMinutes()
  const todayStr = nowB.toISOString().slice(0, 10)
  const dateStr = String(date || r.date || '')
  const sm = /(\d{1,2}):(\d{2})/.exec(String(r.slot || ''))
  const slotMin = sm ? Number(sm[1]) * 60 + Number(sm[2]) : null
  const passed = dateStr === todayStr && slotMin !== null ? nowMin >= slotMin : (!!dateStr && dateStr < todayStr)
  const boxId = String(r.box_id || '')
  const state = String(r.state || '')
  const k = kind || (state === 'published' ? 'published'
    : state === 'rescheduled' ? 'rescheduled'
      : state === 'suspect' ? 'suspect'
        : state === 'voided' ? 'voided'
        : r.overdue_unpublished ? 'overdue'
          : ['missing', 'drafting', 'stuck', 'box_revoked'].includes(state) ? 'missing'
            : (r.manual ? 'manual' : 'auto'))
  const platKey = Object.keys(RESCUE_WINDOW).find(x => platform.includes(x)) || ''
  // published 必须先算：上面那版把它写在 windowLeft 之后，变量进了 TDZ，
  // 接口直接 500「Cannot access 'published' before initialization」（16:1x 现读抓到，当场改）
  const published = k === 'published' || !!r.published_at
  const windowLeft = platKey && !published ? RESCUE_WINDOW[platKey] : ''
  // 箱在＋未发＋有发布通路 ⇒ true；没箱但有单 ⇒ false（单就是箱的台账）；连单都没有 ⇒ unknown
  let rescuable = null
  if (!published) {
    if (k === 'rescheduled' || k === 'voided' || k === 'suspect') rescuable = false   // 已定局／数据存疑：先核单，不建议动手
    else if (passed) {
      if (boxId) rescuable = true
      else if (r.file) rescuable = false
      else rescuable = 'unknown'
    }
  }
  // 草稿链接：头条按 box_id 给后台深链格式；快手／公众号网页端没有按稿深链，
  // 给「App→草稿箱口令」而不是编一条假深链（编了就是死链，COO 2026-12-12 18:32 明令）。
  let boxLink = null, boxLinkType = null, boxLinkText = ''
  if (!published && boxId && /头条/.test(platform)) {
    boxLink = fillLink(PLATFORM_LINKS.toutiao_draft, { id: boxId })
    boxLinkType = 'draft-deep'; boxLinkText = `头条草稿箱（draft_id=${boxId}）`
  } else if (!published && boxId && /快手/.test(platform)) {
    boxLink = 'App→草稿箱：快手 App → 我 → 作品 → 草稿箱（按时间倒序找这一条）'
    boxLinkType = 'app-path'; boxLinkText = '快手 App→草稿箱口令'
  } else if (!published && boxId && /公众号/.test(platform)) {
    boxLink = '公众号后台 → 草稿箱 → 按标题找这一篇（草稿长期有效）'
    boxLinkType = 'app-path'; boxLinkText = '公众号后台→草稿箱口令'
  }
  const advice = (() => {
    if (published) return ''
    // 改期／作废是已定局的，不管到没到档都要说清楚「不用救」（COO 16:0x 验收点名 21:00 这一行）
    if (k === 'rescheduled') return '已改期，今天不用救'
    if (k === 'suspect') return '改期目标不可信，先核单内 date／publish_at；这一档今天还没定论'
    if (k === 'voided') return '这一档作废（没发出去），今天不用救'
    if (!passed) return ''      // 档还没到：这一档没有「救」这回事，给建议只会让人去动不该动的
    if (rescuable === true) return k === 'manual'
      ? '到档期去草稿箱手点发布（这档平台不会自动发）'
      : `可救：去草稿箱手点发布；${windowLeft || '平台没有自动重试'}`
    if (rescuable === false) return k === 'missing'
      ? '箱还没建成：先补单／稿／箱，不然这一档永远发不出去'
      : '箱没建成，今天救不了'
    return '读不到这一档有没有箱，先别按「已救」处理'
  })()
  return {
    rescuable,
    box_link: boxLink, box_link_type: boxLinkType, box_link_text: boxLinkText,
    window_left: windowLeft,
    advisory: advice ? { advice, advisory: true } : null,
  }
}

// T-075b（COO 2026-12-14 13:3x）：「单内 date ≠ 当天 ⇒ 已改期」只解决「真搬走的那张」，解决不了脏日期：
// 把 date 打成 2099-01-11 也照样被判「已改期」，于是这档从台次里消失、谁都不报。判据改成三段：
// ① 目标日必须落在可信窗 [当天−1, 当天+7]；
// ② 目标那天要有痕迹（单内 publish_at 落在那天／那天的排期文件里有这档／那天放行单目录里有这档的单）；
// ③ ①②不成立 ⇒ suspect「存疑」：**仍算当天台次**（它确实占着今天这个位），单列一栏，
//    不判缺、也不当正常（缺稿只留给「排期有、放行单彻底没有、也没有改期痕迹」的档）。
const movedEvidence = (target, slot, pubAt) => {
  const ev = []
  const target8 = String(target || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(target8)) return ev
  if (pubAt && String(pubAt).slice(0, 10) === target8) ev.push(`单内 publish_at=${pubAt}`)
  const hm = String(slot || '').match(/(\d{1,2}):(\d{2})/)
  const hhmm = hm ? `${String(hm[1]).padStart(2, '0')}:${hm[2]}` : ''
  // 那天的排期文件里有这一档
  try {
    const sp = path.join(ROOT, '运营指挥部', `排期-${target8}.md`)
    if (hhmm && fs.existsSync(sp) && fs.readFileSync(sp, 'utf8').includes(hhmm)) ev.push(`排期-${target8}.md 有 ${hhmm} 这一档`)
  } catch (e) { /* 读不到不算证据：异常不许被当成「成立」 */ }
  // 那天的放行单目录里有这一档的单（文件名以 HHMM- 开头）
  try {
    const od = path.join(ROOT, '运营指挥部', '放行', target8)
    const pref = hm ? `${String(hm[1]).padStart(2, '0')}${hm[2]}` : ''
    if (pref && fs.existsSync(od) && fs.readdirSync(od).some(f => /^\d{4}-.*\.json$/.test(f) && f.startsWith(pref))) {
      ev.push(`放行/${target8}/ 有 ${pref} 的单`)
    }
  } catch (e) { /* 同上 */ }
  return ev
}
const judgeMovedDate = (day, target, slot, pubAt) => {
  const raw = String(target || '').trim()
  const t = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(raw + 'T00:00:00Z') : NaN
  const d = Date.parse(String(day) + 'T00:00:00Z')
  if (!Number.isFinite(t)) return { ok: false, why: `改期目标「${raw}」不是合法日期` }
  const diff = Math.round((t - d) / 86400000)
  if (diff < -1 || diff > 7) return { ok: false, why: `改期目标 ${raw} 距当天 ${diff > 0 ? '+' : ''}${diff} 天，超出可信窗 [−1, +7]` }
  const ev = movedEvidence(raw, slot, pubAt)
  if (!ev.length) return { ok: false, why: `改期目标 ${raw} 在可信窗内，但单内 publish_at、那天的排期、那天的放行单都没有这档的痕迹` }
  return { ok: true, why: `改期目标 ${raw} 可信（${ev.join('；')}）` }
}

function buildReleaseList(date) {
  const sch = readSchedule(date)
  const o = readOrders(date)
  const ordersErr = (o.dir_source && o.dir_source.gate_ok === false)
    ? String(o.dir_source.gate_err || '未知错误') : ''
  const g29 = readG29()
  const dw = readDoneWatch(date)
  // COO 2026-12-08 10:5x：过档判据要拿到「现在」——宽限 15 分钟给 autopub */5 与平台定时
  const now = new Date(Date.now() + 8 * 3600 * 1000)
  const nowHM = now.toISOString().slice(11, 16)
  const nowMin = hm2min(nowHM)
  const today = todayBJ()
  const ctx = { date, today, now: nowHM, graceMin: 15, g29: g29.items || {}, doneWatch: dw }
  const xhsHold = xhsHoldActive()

  const bySlot = new Map()
  for (const od of o.orders) {
    const k = normSlot(od.slot)
    if (!bySlot.has(k)) bySlot.set(k, [])
    bySlot.get(k).push(od)
  }
  const schedTimes = new Set()
  const usedOrders = new Set()   // 一张单只能被一行认领：旧代码同档取 cands[0]，排期表重复行会各认一遍同一张单
  const rows = []
  const blockers = []

  const mk = (slot, s, od, extra, movedInfo) => {
    // 档位必须传进去：machine.derive 用 ctx.slot 算「过档未发」，不传就永远算不出过档，
    // 排期有、放行单无的档只会停在琥珀「缺稿」，过多久都不变红（machine.mjs 第 71 行注释里的负样本④）。
    const d = od ? derive(od, ctx) : derive(null, { date, g29: {}, doneWatch: dw, slot })
    const pub = od?.published || {}
    const gid = String(pub.key || od?.gid || od?.box_id || '')
    const gi = gid ? (g29.items || {})[gid] : null
    const platform = String(od?.platform || s?.platform || PLAT(od?.account || s?.account || '')).trim()
    const account = String(od?.account || s?.account || '').trim()
    const held = xhsHold && platformGroup(platform) === '小红书'
    const title = String(od?.title || '').trim() || (od ? '（未写标题）' : '（排期有、放行单无）')
    const manual = String(od?.delivery || '') === 'manual-app' || /老板手机|手贴/.test(String(s?.who || ''))
    const who = String(s?.who || '').replace(/\*\*/g, '') || (manual ? '老板手机点' : (d.state === 'missing' ? '未认领' : ''))

    const links = {}
    // ── COO 2026-12-15 12:4x 反馈「链接打不开」→ 17:5x 定位并修复 ──────────────
    // 原实现：①硬拼快手创作者后台 profile/<workId>（实测跳登录页）
    //          ②改拼 www.kuaishou.com/short-video/<workId>（实测也无效，返回 {"result":2}）
    // ⇒ 两种拼法都是死链。根因：**公开作品 URL 没法从 workId 推出来**，只能平台自己给。
    // 现在的规则：**只给核验通过的链接，一个字都不拼**。
    //   · 有 published.url → 必须 link-check.py 核验 ok=true 才给（published.url_verified 是旁证）
    //   · 没有 published.url → 不给公开链接（草稿/后台链接照旧，那是后台页不是作品页）
    const urlVerified = pub.url_verified || null
    const urlOk = urlVerified && urlVerified.ok === true
    const pubUrl = String(pub.url || pub.content_url || '').trim()
    let urlSource = ''
    if (pubUrl && urlOk) {
      links.public = pubUrl
      urlSource = '台账 published.url（已核验通过：' + String(urlVerified.why || '').slice(0, 60) + '）'
    } else if (pubUrl) {
      urlSource = '台账 published.url 未核验通过（' + String((urlVerified && urlVerified.why) || '未核验') + '）——不提供公开链接'
    } else {
      urlSource = '平台未提供公开链接（不拼装死链）'
    }
    if (/头条/.test(platform) && gid && !pub.key) links.draft = fillLink(PLATFORM_LINKS.toutiao_draft, { id: gid })
    if (/公众号/.test(platform)) links.draft = fillLink(PLATFORM_LINKS.weixin_draft)
    if (/快手/.test(platform) && !pub.key) links.draft = fillLink(PLATFORM_LINKS.kuaishou_draft)
    // 手贴包：凡需本人手动发布的档，必须给可直接点开的链接（COO 2026-12-08 09:4x 令）
    const date8 = String(date).replace(/-/g, '')
    if (/公众号/.test(platform) || manual) {
      links.handoff = `/files/运营指挥部/交付-公众号-${date8}/`
      links.handoff_plain = `运营指挥部/交付-公众号-${date8}/`
    }

    // 排期与放行单的差异（不静默对齐）＋补发取代关系（COO 2026-12-08 09:4x：同一篇稿只能占一个「当前状态」）
    let diff = null
    let superseded = false
    let state = d.state, state_label = d.label, tone = d.tone, tier = d.tier, why = d.why, overdue_min = d.overdue_min ?? null
    if (od?.catchup_of) {
      diff = `补发：承接 ${baseName(od.catchup_of)}`
      // 作废档（voided）不许被「手贴」说法盖住：灰行的 why 必须说「为什么作废、谁作废、何时」，
      // 否则页面把一张已作废的单写成「仍需老板手贴」（COO 2026-12-08 14:1x：10:00 应显示今日作废）。
      if (manual && d.state !== 'voided') why = `需老板手机手贴（补发单，承接 ${baseName(od.catchup_of)}）`
    }
    if (od) {
      // 补发关系与「这行是排期行还是放行单行」无关：06:00 那档在排期里、放行单也在，
      // 旧写法把判断挂在 !extra 上，结果 06:00（排期行）漏判、10:00（补发行）判对，页面就一行待发一行补发。
      const cp = o.orders.find(x => x !== od && baseName(x.catchup_of) === baseName(od.__path))
      if (cp) {
        diff = `已被 ${cp.slot} 补发取代（${baseName(cp.__path)}）`
        superseded = true
        if (!od.box_id && !pub.key && tier !== 'red') {
          // 未过档仍是琥珀（还没到点）；过档由状态机判红「箱未建·已过档」，这里不覆盖
          why = `档期 ${slot} 未建箱（box_id 空），已被 ${cp.slot} 补发单取代`
        } else if (tier === 'red') {
          why += `；另有 ${cp.slot} 补发单接手这一篇`
        }
      }
    }

    const whoRaw = String(s?.who || '')
    const publish_mode = (() => {
      if (/代发/.test(whoRaw)) return '代发'
      if (/autopub/i.test(whoRaw) || /autopub/i.test(String(od?.publisher || ''))) return 'autopub'
      if (/老板手机|手贴/.test(whoRaw) || manual) return '老板手机'
      if (/平台定时/.test(whoRaw)) return '平台定时'
      return ''
    })()
    const genreText = String(od?.genre || od?.kind || s?.genre || '').trim()
    // 活动稿可能在排期体裁里（微头条（活动稿）），也可能只在备注/单里——三处都看
    const is_activity = /活动稿/.test(genreText) || /活动稿/.test(String(s?.genre || '')) ||
      /活动稿/.test(String(s?.note || '')) || /活动稿/.test(String(od?.genre || ''))
    const row = {
      slot, platform, account, genre: genreText, is_activity,
      title, state, state_label, tone, tier, why, overdue_min,
      who, owner: who, publish_mode, manual, window: String(s?.window || ''), note: String(s?.note || ''),
      published_at: pub.at || null, gid, box_id: od?.box_id || null,
      // 备箱时刻：只认门控产物里的建箱回执（单里的 built_at，或 build_state.box.built_at），不从 mtime 猜
      box_built_at: od ? (od.built_at || (od.build_state && od.build_state.box && od.build_state.box.built_at) || null) : null,
      file: od?.__path || null, links, diff, extra: !!extra, superseded, held,
      events: d.events || [],
      g29: gi ? { verdict: gi.verdict, note: gi.note || '', checked_at: gi.checked_at || null } : null,
      sources: [
        od?.__path ? { path: od.__path, read_at: stats().at, mtime: od.__source?.mtime || null } : null,
        s?.raw ? { path: `运营指挥部/排期-${date}.md`, read_at: sch.source?.read_at, mtime: sch.source?.mtime || null } : null,
      ].filter(Boolean),
    }
    // 过档未发（T-067②／T-068④）：箱建成了、档过了、published 还是空——这不是「缺稿」，
    // 也不该给「打开草稿」当没事。展示态单独叫「过档未发」，红、不可点、必须带原因。
    const overdueUnpub = row.state === 'failed' && !!row.box_id && !pub.key
    if (overdueUnpub) {
      row.state_label = '过档未发'
      row.tone = 'danger'; row.tier = 'red'
      row.reason = (() => {
        const bs = od?.build_state || {}
        const cands = [bs.fail_reason, od?.fail_reason, pub.note, od?.note,
          (dw?.states && dw.states[`${row.slot}|${row.channel || row.account || ''}`]) || '']
        const hit = cands.map(x => String(x || '').trim()).find(Boolean)
        return hit || '读不到原因（单、build_state、done-watch 里都没有这一档为什么没发出去）'
      })()
      // 原因取单里的 note 时往往很长：页面只展示前 200 字，全文在 sources 里点开
      // 单 note 里会带 markdown 粗体（如 `**闸拦未发**`），Vue 按纯文本渲染就会把星号露在屏上
      // （视觉验收 2026-12-13 14:1x 实看抓到的）；渲染层只去强调符号，文字本身不动。
      row.reason = row.reason.replace(/\*\*/g, '').replace(/\s+/g, ' ').slice(0, 220)
    }
    // T-075f（COO 2026-12-14 17:4x）：**已过档·箱未建（passed_no_box）**，
    // 与「过档未发」是两回事：过档未发＝箱在、稿在、可救（人要决「救不救」）；
    // 箱未建＝连箱都没有 ⇒ 不可救，只能记事故、进复盘。两态都不进「待发」、不进「缺稿」。
    // 过档·箱未建：状态与状态词由 order-state.py 直接给出（任务 1），这里只落行内展示字段
    const passedNoBox = d.state === 'passed_no_box'
    if (passedNoBox) {
      row.state = 'passed_no_box'
      row.state_label = d.label
      row.tone = d.tone; row.tier = d.tier
      row.action = ''; row.clickable = false
      row.passed_no_box = true
      row.reason = d.why
      if (row.why && !row.why.includes('箱')) row.why = row.reason
    }
    // 作废／已改期：灰、不可点、不给草稿链接（给了就是让人以为这档还要动）
    // T-075：排期行还在今天、单已改到别的日子 ⇒ 判「已改期」（灰、不可点、写清改到哪天）。
    // 没有这一条，12-14 的 21:00 会被算成「缺稿」，page total 15 ≠ 门判 14（12-13 则是 14 vs 13）。
    if (!od && movedInfo) {
      // T-075b（COO 2026-12-14 13:3x）：**判据只有一份实现**——门（slot-publish-gate → moved_state.py）
      // 在 moved 条目里直接给出 kind/why，页面照它渲染，不在 node 里再判一遍。
      // 门还是老版本（没有 kind）时才退回本地判据，只当兜底。
      let mv
      if (movedInfo.kind) {
        mv = { ok: movedInfo.kind === 'rescheduled', why: String(movedInfo.why || '') }
      } else {
        let mvAt = ''
        try { mvAt = String(JSON.parse(fs.readFileSync(path.join(ROOT, movedInfo.path), 'utf8')).publish_at || '') } catch (e) { mvAt = '' }
        mv = judgeMovedDate(date, movedInfo.date, slot, mvAt)
      }
      row.action = ''
      row.links = {}
      row.clickable = false
      row.sources = [{ path: movedInfo.path, read_at: stats().at, mtime: null }]
      if (mv.ok) {
        row.state = 'rescheduled'
        row.state_label = '已改期'          // 日期挪到动作列（徽章列只有 100px，写全就被截成「已改期（2026-1」）
        row.tone = 'info'; row.tier = 'grey'
        row.manual = false
        const mvTitle = String((movedInfo.order && movedInfo.order.title) || '')
        if (mvTitle) row.title = mvTitle     // 标题取被改期那张单的真实标题，不用排期行的旧字
        row.reason = `单内 date=${movedInfo.date}（≠ ${date}）：已改到那天，文件仍在 放行/${movedInfo.dir}/`
        row.why = row.reason
        row.moved_to = movedInfo.date
        row.rescheduled_to = movedInfo.date
      } else {
        row.state = 'suspect'
        row.state_label = '存疑'   // 徽章列只有 110px：日期挪到动作列，写全会被截断
        row.action = `改期目标 ${movedInfo.date} 不可信，先核单（仍计台次）`
        row.tone = 'warning'; row.tier = 'amber'
        row.suspect = true
        row.manual = false                          // 数据问题不是「要老板动手」：不给手贴包/草稿按钮
        const spTitle = String((movedInfo.order && movedInfo.order.title) || '')
        if (spTitle) row.title = spTitle
        row.moved_to = movedInfo.date
        row.reason = `存疑：改期目标不可信＋原文 date=${movedInfo.date}。${mv.why}。这张单仍算在 ${date} 的台次里（它占着这个位），不判缺、也不当正常——先核单内 date／publish_at`
        row.why = row.reason
      }
    }
    if (row.state === 'voided' || row.state === 'rescheduled') {
      row.action = ''
      row.links = {}
      row.clickable = false
    }
    // 动作文案（每个状态只给一个动作，前端不再自己拼）
    row.url_source = urlSource
    row.url_verified = urlVerified || null
    if (row.state === 'published' && links.public) row.action = '打开原文'
    else if (row.state === 'back_to_draft') row.action = '打开草稿'
    else if (row.state === 'missing') row.action = '看排期'
    else if (row.state === 'rescheduled') row.action = ''
    else if (row.state === 'voided') row.action = ''
    else if (overdueUnpub) row.action = ''            // 过档未发：不可点，原因在 reason 里
    else if (links.draft) row.action = '打开草稿'
    else row.action = ''
    row.overdue_unpublished = overdueUnpub
    // T-075（COO 2026-12-14 12:4x P0）：**单内 date 才是这一档的日子**（与 T-070／T-072／T-073 同口径）。
    // 单已改到别的日子、文件还躺在原目录 ⇒ 判「已改期」，从当天台次撤出：
    // 不算缺稿、不算过档、不进各态相加——否则 /plan 上一眼就是假数。
    const odDate = String(od?.date || od?.__moved_to || '').trim()
    if (od && odDate && odDate !== date) {
      // T-075b：改期目标先验可信度——离谱日期（2099-01-11）不许扮成「已改期」把台次悄悄减一档
      const mv = judgeMovedDate(date, odDate, slot, od?.publish_at)
      row.moved_to = odDate
      row.action = ''; row.clickable = false; row.overdue_unpublished = false
      if (mv.ok) {
        row.state = 'rescheduled'
        row.state_label = '已改期'
        row.tier = 'gray'; row.tone = 'info'
        row.manual = false
        row.title = String(od.title || row.title || '')
        row.links = {}
        row.why = `单内 date=${odDate}（≠ ${date}）——已改到 ${odDate}，从当天台次撤出：不算缺稿、不算过档（${mv.why}）`
      } else {
        row.state = 'suspect'
        row.state_label = '存疑'
        row.action = `改期目标 ${odDate} 不可信，先核单（仍计台次）`
        row.tier = 'amber'; row.tone = 'warning'
        row.links = {}
        row.suspect = true
        row.manual = false
        row.title = String(od.title || row.title || '')
        row.reason = `存疑：改期目标不可信＋原文 date=${odDate}。${mv.why}。这张单仍算在 ${date} 的台次里（它占着这个位），不判缺、也不当正常——先核单内 date／publish_at`
        row.why = row.reason
        row.sources = [{ path: od.__path, read_at: stats().at, mtime: od.__source?.mtime || null }]
      }
    }
    // COO 2026-12-14 14:0x：已改期行**不套** rescueInfo——这一档今天不用救，挂「可救/不可救/草稿入口/建议」
    // 就是让人去动不该动的。其余行照旧。
    if (row.state !== 'rescheduled') Object.assign(row, rescueInfo(row, undefined, date))
    // 小红书 HOLD 停排：不计台次、不读平台、不给动作；保留 published_at 等台账事实供人看
    if (held) {
      row.state = 'held'
      row.state_label = 'HOLD 停排'
      row.tone = 'info'; row.tier = 'gray'
      row.why = '小红书 HOLD 停排（INC-2026-12-19-01；见 运营指挥部/state/xhs-HOLD）——不计台次、不读平台、不判一致/未发/读不到'
      row.action = ''; row.clickable = false; row.links = {}
      row.manual = false; row.overdue_unpublished = false; row.held = true
    }
    // 任务 5（COO 2026-12-15 12:1x）：每行带 read_at 与新鲜度；放行单源读不到时写「读不到（卡在哪）」
    if (ordersErr && !od) {
      row.state = 'unreadable'
      row.state_label = '读不到（放行单）'
      row.tone = 'warning'; row.tier = 'amber'
      row.why = `读不到（卡在 slot-publish-gate.py --orders-json：${ordersErr.slice(0, 140)}）`
      row.action = ''; row.clickable = false
      row.read_at = null
      row.freshness = freshInfo(null)
      return row
    }
    {
      const _ats = (row.sources || []).map(x => x && x.read_at).filter(Boolean).sort()
      row.read_at = _ats.length ? _ats[_ats.length - 1] : null
      row.freshness = freshInfo(row.read_at)
    }
    return row
  }

  // T-075：已改到别的日子的档（排期行还在今天、单已改走）——门用 find_moved 给出的那份，
  // 页面据此判「已改期」而不是「缺稿」；**不扫第二遍盘**，判据仍是门那一份。
  const movedByKey = new Map()
  for (const m of (o.moved || [])) {
    movedByKey.set(`${normSlot(m.slot)}|${PLAT(String(m.channel || ''))}`, m)
  }
  const movedOf = (slot, s) => movedByKey.get(`${normSlot(slot)}|${PLAT(String((s && (s.platform || s.account)) || ''))}`) || null

  for (const s of (sch.rows || [])) {
    const key = normSlot(s.time)
    // 不定时行（排期写「不定时」的公众号只发布／群发）：没有档点，能配上一张同平台的单就用单的时刻，
    // 否则留「不定时」——**不判缺**，只留行（不许从页面上消失）。
    if (s.untimed) {
      const want = PLAT(`${s.platform || ''} ${s.account || ''}`)
      const hit = o.orders.find(od => !usedOrders.has(od.__path) && PLAT(String(od.platform || od.account || '')) === want)
      if (hit) { usedOrders.add(hit.__path); rows.push({ ...mk(normSlot(hit.slot), s, hit, false), untimed: true }) }
      else rows.push({ ...mk('不定时', s, null, false), untimed: true })
      continue
    }
    schedTimes.add(key)
    const cands = bySlot.get(key) || []
    const take = cands.find(od => !usedOrders.has(od.__path)) || null
    if (take) usedOrders.add(take.__path)
    rows.push(mk(s.time, s, take, false, take ? null : movedOf(s.time, s)))
  }
  for (const od of o.orders) {
    if (usedOrders.has(od.__path)) continue   // 已被排期行认领
    rows.push(mk(normSlot(od.slot), null, od, true))
  }
  rows.sort((a, b) => String(a.slot).localeCompare(String(b.slot)))

  // 汇总：档数＝排期里的正常档（不含活动稿）＋补发单；活动稿单独一行（COO 2026-12-08 09:4x）
  // 四档（COO 2026-12-08 10:5x）：绿=已发｜灰=作废/过期｜琥珀=还没到点或还在推进｜红=已经出事
  const tierAmber = list => list.filter(r => r.tier === 'amber').length
  const tierRed = list => list.filter(r => r.tier === 'red').length
  const base = rows.filter(r => !r.is_activity)
  const activityRows = rows.filter(r => r.is_activity)
  const cnt = (list, st) => list.filter(r => r.state === st).length
  // T-075（COO 2026-12-14 12:3x）：**已改期档不进台次**——与完成门同一口径（12-13 台次 13 ＝ 门判 13）。
  // 行仍留在明细里（灰、写清改到哪天），只是不计数：删了行会变成「表里 13 行、分项说 13」，对不上更糟。
  const rescheduledRows = base.filter(r => !r.untimed && r.state === 'rescheduled')
  // COO 2026-12-15 12:3x：被补发单取代的旧单（0610/0640/0710/0600）单列、不计台次——
  // 与 slot-publish-gate「被取代 4」与门判台次 13 同一口径（否则 total 17 ≠ 门判 13）。
  const supersededRows = base.filter(r => !r.untimed && r.superseded)
  // 小红书 HOLD 停排档（INC-2026-12-19-01）：与门（slot-publish-gate.py）同口径，不进台次、单列
  const heldRows = base.filter(r => !r.untimed && r.held)
  const timed = base.filter(r => !r.untimed && r.state !== 'rescheduled' && !r.superseded && !r.held)   // 不定时档/已改期/被取代/HOLD停排档不进台次
  const byPlatform = groupPlatformCounts(timed)
  const untimedN = base.filter(r => r.untimed).length   // 只数真不定时档；被取代/已改期不是不定时
  const suspectN = cnt(timed, 'suspect')     // 存疑档（T-075b）：仍算台次，单列一栏
  const passedNoBoxN = cnt(timed, 'passed_no_box')   // 已过档·箱未建（T-075f）：不可救，单列一栏
  const summary = {
    total: timed.length,
    untimed: untimedN,
    by_platform: byPlatform,
    published: cnt(timed, 'published'),
    // 待发＝真·还没到点的档。从琥珀里数会把「过档未发」再算一遍——老板亲手加过的那个差就是它。
    pending: timed.filter(r => ['prepared', 'pending', 'scheduled', 'waiting'].includes(r.state)
      && !r.overdue_unpublished).length,
    back_to_draft: cnt(timed, 'back_to_draft'),
    missing: cnt(timed, 'missing'),
    // 存疑（T-075b）：改期目标不可信的档仍算当天台次，单列一栏——它既不是缺稿，也不许当正常
    suspect: suspectN,
    // T-075f：已过档·箱未建（不可救）——与 overdue（可救）分开，二者都计入「今日漏发」
    passed_no_box: passedNoBoxN,
    unreadable: cnt(timed, 'unreadable'),
    today_missed: timed.filter(r => r.overdue_unpublished).length + cnt(timed, 'passed_no_box'),
    // 过档未发＝箱在、档过了、published 空（T-068：必须单独一栏，不许并进 failed 让人只看到「失败 1」）
    overdue: timed.filter(r => r.overdue_unpublished).length,
    failed: timed.filter(r => r.tier === 'red' && !r.overdue_unpublished
      && r.state !== 'suspect' && r.state !== 'passed_no_box').length,
    cancelled: cnt(timed, 'voided'),
    rescheduled: rescheduledRows.length,          // 不进台次，只报「另有已改期 N 档」
    superseded: supersededRows.length,            // 被补发单取代的旧单：不进台次，单列（与门「被取代」同口径）
    held: heldRows.length,                        // 小红书 HOLD 停排档：不进台次，单列（与门同口径）
    // extras 页面上的文案是「含补发单 N」：只数**真有 catchup_of 的补发单**。
    // flex 这类「排期里没写、按放行单补出」的档不是补发单，混进去页面就成了假话（今天正是这样：
    // 12:10 flex 被算成「含补发单 1」）。排期外档单独给 off_schedule，页面不显示它也不吞掉它。
    extras: timed.filter(r => r.extra && /补发/.test(String(r.diff || ''))).length,
    off_schedule: timed.filter(r => r.extra).length,
    activity: activityRows.length,
    activity_rows: activityRows.map(r => ({ slot: r.slot, platform: r.platform, state: r.state_label })),
    line: `今日共 ${timed.length} 档／` + Object.entries(byPlatform).map(([k, v]) => `${k} ${v}`).join('·')
      + (untimedN ? `｜另有不定时 ${untimedN} 档（公众号，不计台次）` : '')
      + (passedNoBoxN ? `｜过档·箱未建 ${passedNoBoxN} 档（不可救，记事故）` : '')
      + (suspectN ? `｜其中存疑 ${suspectN} 档（改期目标不可信，仍算台次）` : '')
      + (rescheduledRows.length ? `｜另有已改期 ${rescheduledRows.length} 档（不计台次，改到哪天见明细）` : '')
      + (supersededRows.length ? `｜另有被补发取代 ${supersededRows.length} 档（不计台次，见明细）` : '')
      + (heldRows.length ? `｜小红书 HOLD 停排 ${heldRows.length} 档（不计台次，见 运营指挥部/state/xhs-HOLD）` : ''),
  }
  // 硬断言（COO 2026-12-14 12:4x 缺陷 2）：**各状态相加必须等于台次**，接口自己算，不等就不回 200。
  // 已改期不在台次里（行已撤出），所以求和字段不含 rescheduled——它单独报数并给 rescheduled_rows。
  {
    const fields = ['published', 'pending', 'overdue', 'cancelled', 'back_to_draft', 'missing', 'failed',
      'passed_no_box', 'suspect', 'unreadable']
    const sum = fields.reduce((n, k) => n + (summary[k] || 0), 0)
    summary.state_sum = {
      sum, total: summary.total, fields, ok: sum === summary.total,
      rescheduled_out_of_total: summary.rescheduled,
      superseded_out_of_total: summary.superseded,
      note: '已改期与被补发取代不在台次里（行已撤出/单列），求和字段不含 rescheduled／superseded；suspect（存疑）仍在台次里，计入求和',
    }
    if (!summary.state_sum.ok) summary.sum_error = `各状态相加 ${sum} ≠ 台次 ${summary.total}（差 ${sum - summary.total}）`
  }
  // 台次对账（COO 2026-12-12 16:5x 第 2 条）：**页面台次必须等于 DONE-GATE 的台次**。
  // 不等就把差额写成一条卡点：页面顶部那条红字直接念它，不许让人自己去两个地方比。
  {
    const gt = gateTotal(date)
    // T-075b：存疑档（suspect）页面仍算台次，门按单内 date 把它当「已改期」撤出——差额必须正好等于存疑档数，
    // 这样两个数在屏上仍能对上，而不是被一条「台次 15 ≠ 门判 14」的红字盖住真正的不平。
    const susN = summary.suspect || 0
    const same = gt.ok && (gt.total === summary.total || (susN > 0 && gt.total === summary.total - susN))
    const split = susN > 0 && gt.ok && gt.total === summary.total - susN
    summary.gate_total = gt.total
    const heldNote = summary.held ? `（另小红书 HOLD 停排 ${summary.held} 档，不计台次）` : ''
    summary.reconcile = {
      ok: same,
      total: summary.total,
      gate_total: gt.total,
      suspect_offset: split ? susN : 0,
      msg: same
        ? (split
          ? `台次 ${summary.total} ＝ 门判 ${gt.total} ＋ 存疑 ${susN}（门按单内 date 把存疑那档当已改期撤出，页面按可信窗判存疑仍算台次；差额＝存疑档数）`
          : `台次 ${summary.total} ＝ 门判 ${gt.total}`) + heldNote
        : `台次 ${summary.total} ≠ 门判 ${gt.total == null ? '读不到' : gt.total}` + (gt.err ? `（${gt.err}）` : ''),
    }
    if (!same) {
      blockers.unshift({
        slot: '对账', platform: 'DONE-GATE',
        label: summary.reconcile.msg, why: summary.reconcile.msg,
        due: '', detail: `页面按排期＋放行单数出 ${summary.total} 档，DONE-GATE（slot-publish-gate.py）判 ${gt.total == null ? '读不到' : gt.total} 档。` +
          `两个数必须相等；不等先查「有单没进台次」或「排期表解析出多行」，别拿这一个当完成（${gt.err || '门正常'}）`,
        overdue_min: null, row_slot: null, row_state: 'reconcile',
      })
    }
  }
  // 平台小计：按「平台·账号」拆，账号名归一（排期写 hankal、放行单写全名，不能算两个号）
  const acctKey = (platform, account) => {
    const a = String(account || '')
    if (/hankal|老叶写日子/.test(a) && /头条/.test(platform)) return '头条 hankal'
    if (/hankle/.test(a) && /头条/.test(platform)) return '头条 hankle'
    if (/快手/.test(platform)) return '快手'
    if (/公众号/.test(platform)) return '公众号'
    return `${platform} ${a}`.trim()
  }
  const groups = new Map()
  for (const r of base) {
    const k = acctKey(r.platform, r.account)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(r)
  }
  const platforms = []
  for (const [key, rs] of groups) {
    platforms.push({
      key, total: rs.length,
      published: rs.filter(r => r.state === 'published').length,
      back_to_draft: rs.filter(r => r.state === 'back_to_draft').length,
      missing: rs.filter(r => r.state === 'missing').length,
      pending: rs.filter(r => r.tier === 'amber').length,
      overdue: rs.filter(r => r.overdue_unpublished).length,
      failed: rs.filter(r => r.tier === 'red' && !r.overdue_unpublished).length,
      cancelled: rs.filter(r => r.state === 'voided').length,
      rescheduled: rs.filter(r => r.state === 'rescheduled').length,
      superseded: rs.filter(r => r.superseded).length,
    })
    // T-068④：每个账号的分项之和必须等于它的台次数；不等就在行尾直说「另有 N 档 X」，
    // 不许让 5 档的账号出现 4+0+0+0 这种「第 5 档哪一栏都没接住」。
    const g = platforms[platforms.length - 1]
    g.sum = g.published + g.pending + g.overdue + g.failed + g.cancelled + g.rescheduled + g.superseded
    g.balanced = g.sum === g.total
    g.balance_text = g.balanced ? '' :
      `分项之和 ${g.sum} ≠ 台次 ${g.total}：另有 ${g.total - g.sum} 档没被任何一栏接住（页面不静默）`
  }

  // 排期源读不到（任务 5）：写「读不到（卡在哪）」，不把排期读失败装成「今天没档」
  if (!sch.ok) {
    blockers.push({
      slot: '读不到', platform: '排期', label: '读不到（排期）', why: '读不到（排期）',
      due: '', detail: `读不到（卡在 排期-${date}.md：${sch.error || '未知错误'}）`,
      overdue_min: null, row_slot: null, row_state: 'unreadable_schedule',
    })
  }
  // 卡点＝红档行本身（横幅与状态标签同源，一条能点到那一行）
  for (const r of rows) {
    if (r.tier !== 'red') continue
    blockers.push({
      slot: r.slot, platform: r.platform, label: r.state_label, why: r.state_label,
      due: r.slot, detail: r.why, overdue_min: r.overdue_min,
      row_slot: r.slot, row_state: r.state,
    })
  }
  // 灰的是「状态」，红的是「事故」（COO 2026-12-08 16:3x 令）：作废单本身转灰没问题，
  // 但「今天这个平台一篇都没发出去」是事实，必须红着留到当天结束——否则把状态修灰就等于把事故擦掉。
  // 判据：该平台今天 0 条 published，且至少有 1 档是作废/失败收场（voided／failed）。
  {
    const byPlat = new Map()
    for (const r of rows) {
      const k = r.platform
      if (!byPlat.has(k)) byPlat.set(k, [])
      byPlat.get(k).push(r)
    }
    for (const [plat, rs] of byPlat) {
      const mine = rs.filter(r => /公众号/.test(plat))
      if (!mine.length) continue
      const published = mine.filter(r => r.state === 'published').length
      const dead = mine.filter(r => r.state === 'voided' || r.state === 'failed')
      if (published > 0 || !dead.length) continue
      const bad = dead[0]
      blockers.push({
        slot: bad.slot, platform: bad.platform,
        label: '今日公众号未发', why: '今日公众号未发',
        due: bad.slot,
        detail: `今日公众号一篇都没发出去（${dead.map(r => r.slot + ' ' + r.state_label).join('；')}）——箱没建成，已作废，但事故留到当天结束`,
        overdue_min: null, row_slot: bad.slot, row_state: 'platform_zero_publish',
      })
    }
  }

  return {
    date, now: nowHM, summary, platforms, rows, blockers,
    sources: [o.dir_source, sch.source, g29.source, dw.source].filter(Boolean),
    red: blockers.length > 0,
  }
}

// 档位归一：放行单里 快手 slot 写 `0610`、排期写 `06:10`，旧代码按原串比 ⇒ 同一档算两次
// （一遍 published、一遍「排期有、放行单无」）。`0610`／`06:10`／`6:10` 一律归一成 `06:10`。
// COO 2026-12-12 16:5x 报「首页 total 16 ≠ 门判 9」，这是两个根因之一（另一个在 sources.readSchedule）。
const normSlot = v => {
  const m = /^\s*(\d{1,2})\s*[:：]?\s*(\d{2})\s*$/.exec(String(v == null ? '' : v))
  return m ? `${String(Number(m[1])).padStart(2, '0')}:${m[2]}` : String(v == null ? '' : v).trim()
}

// 台次只有一个判据源：DONE-GATE（slot-publish-gate.py）自己的「台次 N」。
// 页面自己数一遍、门再数一遍，两边不等就是这次这种错——所以这里直接问门，不重写一套。
const GATE_PY = path.join(ROOT, '运营指挥部', 'tools', 'slot-publish-gate.py')
const gateCache = new Map()
function gateTotal(date) {
  const hit = gateCache.get(date)
  if (hit && Date.now() - hit.at < 30000) return hit
  // 门的退出码不能当「跑不动」：**rc=2 是「未完成」、rc=3 是「读不到」，两种都会照常打出「台次 N」**。
  // 用 execFileSync 会把 rc≠0 抛成异常，于是 12-10（缺 3 条、rc=2）被误读成「门读不到」——就自己造了一个错。
  // 所以用 spawnSync 拿 stdout，只认它打出来的那个数。
  const r = spawnSync('python3', [GATE_PY, '--date', String(date)], { encoding: 'utf8', timeout: 20000 })
  const out = String((r && r.stdout) || '')
  const m = /^台次 (\d+)/m.exec(out)
  let rec
  if (m) {
    rec = { at: Date.now(), total: Number(m[1]), ok: true, rc: r.status }
  } else {
    const why = /读不到：(.+)/.exec(out)
    rec = {
      at: Date.now(), total: null, ok: false, rc: r && r.status,
      err: why ? `门读不到：${why[1].trim().slice(0, 120)}` : `门没有打出「台次 N」（rc=${r && r.status}）`,
    }
  }
  gateCache.set(date, rec)
  return rec
}

// ── 首页第一屏：老板今天/明天要动手的事（T-060／COO 2026-12-12 18:32）──────────
// 只放三类：①未发且发布方式是手动／助手代点（要他动手）②缺稿（灰、不可点、写明缺哪一样）
// ③已发不进第一屏（有明细页）。数据**只来自门控产物**（release 行＝放行单＋排期＋build_state
// ＋published），每行带 sources；一个字段都不许手填、不许模型生成。
const PLAT_SYM = { '头条': '头', '快手': '快', '公众号': '公', '小红书': '红', '抖音': '抖' }
const ACTION_SYM = { manual: '▶', missing: '■' }   // 状态符必须是行首那个字符

function buildTodayActions(date) {
  const rel = buildReleaseList(date)
  const now = new Date(Date.now() + 8 * 3600 * 1000)
  const todayStr = now.toISOString().slice(0, 10)
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes()
  // 明天的档不能用今天的钟减（12-13 06:00 会被算成「已过 753 分钟」）：按日差折算绝对分钟
  const dayDiff = Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(todayStr + 'T00:00:00Z')) / 86400000)
  const absSlot = sl => { const m = /(\d{1,2}):(\d{2})/.exec(String(sl || '')); return m ? dayDiff * 1440 + Number(m[1]) * 60 + Number(m[2]) : null }
  const hm2 = s => { const m = /(\d{1,2}):(\d{2})/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null }
  const rows = []
  // T-067（COO 2026-12-13 12:4x）：第一屏只放三类行——①要动手（手动／老板手机）②过档未发（红、不可点、带原因）
  // ③真缺稿（没有单／单没签／箱没建成）。**作废、已改期一律不上屏**，只进计数；
  // 「缺稿」两个字只留给真的没有可发的东西的档——今天 06:10 是作废、06:35 是过档未发，都不是缺稿。
  const counts = { total: 0, actions: 0, auto: 0, prepared: 0, published: 0, missing: 0, manual: 0,
    overdue: 0, voided: 0, rescheduled: 0, failed: 0, suspect: 0, held: 0 }
  const MISSING_STATES = ['missing', 'drafting', 'stuck', 'box_revoked']
  const MISSING_WHAT = {
    missing: '缺放行单（排期有这一档，放行单目录里没有对应单）',
    drafting: '单已建但还没签（status=pending_sign／draft）',
    stuck: '箱没建成（建箱前置步骤失败，见证据目录 claim-fail）',
    box_revoked: '箱被撤（box_id 非空，但平台草稿列表查不到）',
  }
  const kindOf = r => {
    if (r.overdue_unpublished) return 'overdue'
    if (MISSING_STATES.includes(r.state)) return 'missing'
    const manKind = `${r.genre || ''} ${r.note || ''} ${r.who || ''}`
    // 「不群发」「只发布（助手自动发表）」里也带「群发」两字：先排除这两种，再认群发／老板手机／手贴
    const isManual = !!r.manual
      || (/群发/.test(manKind) && !/不群发|只发布/.test(manKind))
      || /老板手机|手贴/.test(manKind)
    if (isManual) return 'manual'
    if (r.tier === 'red') return 'failed'
    return 'auto'
  }
  for (const r of (rel.rows || [])) {
    if (r.untimed) continue
    // 小红书 HOLD 停排：不计台次、不进第一屏（不是老板今天要动手的事）
    if (r.state === 'held') { counts.held++; continue }
    counts.total++
    if (r.state === 'published') { counts.published++; continue }
    // 作废／已改期：灰、不进第一屏、只进计数（T-067①③）
    if (r.state === 'voided') { counts.voided++; continue }
    if (r.state === 'rescheduled') { counts.rescheduled++; continue }
    // 存疑（T-075b）：不判缺、也不当正常——它要的是「核单」，不是老板今天去动手，所以不进第一屏、只进计数
    if (r.state === 'suspect') { counts.suspect++; continue }
    const kind = kindOf(r)
    if (kind === 'auto') {
      counts.auto++
      if (r.box_id) counts.prepared++
      continue
    }
    const sym = kind === 'manual' ? '▶' : (kind === 'missing' ? '■' : '✕')
    const pSym = PLAT_SYM[r.platform] || '?'
    const builtAt = r.box_built_at || null
    const pubAt = r.published_at || ''
    let waitText = '', waitMin = null
    const aSlot = absSlot(r.slot)
    const relMin = aSlot === null ? null : aSlot - nowMin        // >0 还没到档；<0 已过
    if (kind === 'overdue' || kind === 'failed') {
      waitText = relMin === null ? '' : (relMin < 0 ? `已过档 ${-relMin} 分钟` : `距档期 ${relMin} 分钟`)
    } else if (kind === 'missing') {
      waitText = relMin === null ? '' : (relMin < 0 ? `已过 ${-relMin} 分钟` : `还有 ${relMin} 分钟到档`)
    } else if (builtAt) {
      const bm = hm2(String(builtAt).slice(11, 16))
      if (bm !== null && nowMin > bm) { waitMin = nowMin - bm; waitText = `箱建成后已等 ${waitMin} 分钟` }
      else waitText = '等建箱完成'
    } else {
      waitText = relMin === null ? '' : (relMin < 0 ? `已过档 ${-relMin} 分钟` : `距档期 ${relMin} 分钟`)
    }
    // 链接：只给后台实读得到的深链；拿不到就写手动路径，绝不给死链。过档未发／缺稿不给按钮。
    let link = null, linkType = 'manual-path', linkText = ''
    if (kind === 'manual') {
      if (/头条/.test(r.platform) && r.box_id) {
        link = fillLink(PLATFORM_LINKS.toutiao_draft, { id: r.box_id })
        linkType = 'draft-deep'; linkText = '去头条草稿箱（深链）'
      } else if (/快手/.test(r.platform) && r.box_id) {
        link = fillLink(PLATFORM_LINKS.kuaishou_draft)
        linkType = 'draft-list'; linkText = '去快手草稿箱'
      } else if (/公众号/.test(r.platform) && r.box_id) {
        link = fillLink(PLATFORM_LINKS.weixin_draft)
        linkType = 'draft-list'; linkText = '去公众号草稿箱（手点群发）'
      } else {
        linkText = `${r.platform}后台草稿箱（尚未建箱，箱建成后自动换成深链；不许手填链接）`
      }
    } else if (kind === 'overdue') {
      linkText = `这档有过箱（${r.box_id}）但没发出去；原因见下方，处置由运营官定（页面不给按钮，避免误发）`
    } else if (kind === 'missing') {
      linkText = `先补稿：${MISSING_WHAT[r.state] || r.why || '缺稿'}（补完建单→签单→建箱，这一行自动消失）`
    } else {
      linkText = `这档出事（${r.state_label || r.state}）：${r.why || '读不到原因'}`
    }
    const action = kind === 'manual' ? (/群发/.test(String(r.genre || '')) ? '去发布（群发）' : '去发布')
      : (kind === 'overdue' ? '过档未发' : (kind === 'missing' ? '缺稿' : '出事了'))
    const statusText = kind === 'manual' ? '需老板动手'
      : (kind === 'overdue' ? '过档未发（不可点）' : (kind === 'missing' ? '缺稿（不可点）' : '事故（不可点）'))
    const shortAccount = (() => {
      const a = String(r.account || '').replace(/^(头条|快手|公众号|抖音|小红书)·/, '').trim()
      return (a && a !== r.platform) ? a.slice(0, 16) : ''
    })()
    rows.push({
      sym, kind, clickable: kind === 'manual', gray: kind === 'missing', red: kind === 'overdue' || kind === 'failed',
      has_link: !!link,
      slot: r.slot, platform: r.platform, account: r.account, short_account: shortAccount,
      platform_sym: pSym, action, status_text: statusText,
      ...rescueInfo(r, kind, date),                        // rescuable／box_link／window_left／advisory（同上，只做建议）
      link, link_type: linkType, link_text: linkText,
      box_built_at: builtAt, box_id: r.box_id || null, published_at: pubAt,
      wait_min: waitMin, wait_text: waitText,
      why: r.why || '', reason: kind === 'overdue' || kind === 'failed'
        ? (r.reason || r.why || '读不到原因') : '',
      missing_what: kind === 'missing' ? (MISSING_WHAT[r.state] || '') : '',
      sources: (r.sources || []).map(s => s.path).filter(Boolean),
      line: `${sym} ${r.slot} ${pSym} ${r.platform}${shortAccount ? '·' + shortAccount : ''}｜${action}｜${statusText}`,
    })
    if (kind === 'manual') counts.manual++
    else if (kind === 'overdue') counts.overdue++
    else if (kind === 'missing') counts.missing++
    else counts.failed++
  }
  // 排序固定（T-067④）：要动手 → 过档未发 → 事故 → 缺稿
  const rank = { manual: 0, overdue: 1, failed: 2, missing: 3 }
  rows.sort((a, b) => (rank[a.kind] - rank[b.kind]) || String(a.slot).localeCompare(String(b.slot)))
  counts.actions = rows.filter(r => r.kind === 'manual').length
  const rest = []
  if (counts.overdue) rest.push(`过档未发 ${counts.overdue}`)
  if (counts.voided) rest.push(`作废 ${counts.voided}`)
  if (counts.rescheduled) rest.push(`已改期 ${counts.rescheduled}`)
  if (counts.missing) rest.push(`缺稿 ${counts.missing}`)
  if (counts.failed) rest.push(`事故 ${counts.failed}`)
  const title = date > todayStr ? `${date} 明天要你动手的事` : `${date} 今天要你动手的事`
  const summaryLine = `${counts.actions} 件要动手｜自动 ${counts.auto} 档（其中已备箱 ${counts.prepared}）｜已发 ${counts.published} 档`
    + (rest.length ? `｜${rest.join('／')}` : '')
  return {
    date, now: `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`,
    title, summary_line: summaryLine, rows, counts,
    foot: '只列「要动手」「过档未发」「真缺稿」三类；作废与已改期只进计数、不上屏；已发在明细页。'
      + '每行字段全部来自门控产物（release／orders／build_state／published），行尾 sources 可点开看源文件。',
    sources: rel.sources || [],
    gate_reconcile: rel.summary?.reconcile || null,
  }
}

// ── 评论互动（T-061，BOSS 2026-12-12 18:4x 令）──────────────────────────────
// 数据只来自盘上的抓取件 `运营指挥部/state/comments-<date>.json`；**没有文件就写「读不到＋卡在哪」**，
// 一律不落 0（0 条评论和读不到是两件事，页面把读不到写成 0 就等于替平台撒谎）。
const OUR_ACCOUNTS = ['hankal', 'hankle', 'kuaishou-main', 'ks', 'gzh', '公众号', '老叶写日子']
const maskName = n => {
  const s = String(n == null ? '' : n).trim()
  if (!s) return '（无署名）'
  if (s.length <= 2) return s[0] + '*'
  if (s.length <= 4) return s[0] + '*'.repeat(s.length - 2) + s.slice(-1)
  return s.slice(0, 2) + '*'.repeat(Math.min(3, s.length - 4)) + s.slice(-2)
}
function commentStats(it, date, isOurs, isAlt) {
  const th = Array.isArray(it && it.thread) ? it.thread : []
  const norm = th.map(t => {
    const replyCount = typeof t.reply_count === 'number' ? t.reply_count : null
    const repliedUnknown = t.replied_unknown === true || (t.replied === null && (replyCount === null || replyCount > 0))
    const replied = repliedUnknown ? null : !!t.replied
    const replyBy = String(t.reply_by || '')
    const replyIsAlt = isAlt(replyBy)
    const replyIsOurs = isOurs(replyBy)
    return {
      author: String(t.author || ''), author_masked: maskName(t.author),
      at: t.at || null, text: String(t.text || '').slice(0, 300),
      replied, replied_unknown: repliedUnknown, reply_count: replyCount,
      reply_at: t.reply_at || null, reply_by: replyBy || null,
      reply_is_ours: replyIsOurs, reply_is_alt: replyIsAlt,
      // 只认「我方主号回过」为已回：小号回话不算（COO 要求：我方小号不计入回复率）
      replied_by_us: replied === true && replyIsOurs && !replyIsAlt,
      followup: !!t.followup,
    }
  })
  const eligible = norm.length
  const repliedUs = norm.filter(t => t.replied_by_us).length
  const replyUnknown = norm.filter(t => t.replied_unknown).length
  const newOnes = norm.filter(t => String(t.at || '').slice(0, 10) === String(date))
  return {
    comments_total: typeof it?.comments_total === 'number' ? it.comments_total : (eligible || null),
    // 抓取件显式给了 comments_new 就用它：快手评论原文无法定位到作品，条数仍来自平台 commentCount
    comments_new: (it && typeof it.comments_new === 'number') ? it.comments_new : newOnes.length,
    thread: norm,
    // 接口只给 reply_count、不给回复人：有回复但身份读不到时，不许当「未回」，也不许算成 0% 回复率
    replied: replyUnknown ? null : repliedUs,
    reply_rate: replyUnknown ? null : (eligible ? Number((repliedUs / eligible).toFixed(3)) : null),
    reply_unknown: replyUnknown,
    followup: norm.filter(t => t.followup).length,
    _eligible: eligible,
    _repliedUs: repliedUs,
  }
}
function zeroReplyDays(hist, gid, date, isOurs, isAlt) {
  // 连续零回复天数：从 date 往回，逐日看这个作品「有评论但主号一次没回」的天数。
  // 没有历史抓取件时返回 null（不可判定），不返回 0。
  if (!hist.length) return { days: null, why: '没有历史评论抓取件（state/comments-*.json），连续零回复天数不可判定' }
  let n = 0, seen = false
  for (const h of hist) {
    const it = (h.items || {})[gid]
    if (!it) break
    const st = commentStats(it, h.date, isOurs, isAlt)
    if (st._eligible === 0) break                 // 那天没评论：不算「零回复」
    if (st.reply_unknown > 0) return { days: null, why: '历史评论有回复但回复人身份读不到，连续零回复不可判定' }
    seen = true
    if (st._repliedUs === 0) n += 1
    else break
  }
  return seen ? { days: n, why: '' } : { days: 0, why: '历史件里这个作品没有评论记录' }
}

function buildComments(date) {
  const orders = readOrders(date)
  const cf = readComments(date)
  const ks = readKsStats(date)
  const alt = readAltAccounts()
  const hist = readCommentsHistory(date)
  const altList = alt.list.map(x => String(x).toLowerCase())
  const isAlt = name => { const s = String(name || '').toLowerCase(); return !!s && (altList.includes(s)) }
  const isOurs = name => {
    const s = String(name || '').toLowerCase()
    if (!s) return false
    if (altList.includes(s)) return false          // 小号先排除，再判是不是我方
    return OUR_ACCOUNTS.some(a => s === a.toLowerCase()) || /hankal|hankle|老叶写日子|kuaishou-main/.test(s)
  }
  const works = []
  for (const od of (orders.orders || [])) {
    const pub = od.published || {}
    const gid = String(pub.key || pub.gid || pub.msgid || od.gid || '')
    if (!gid) continue
    works.push({
      platform: String(od.platform || ''), account: String(od.account_key || od.account || ''),
      gid, title: String(od.title || ''), slot: String(od.slot || ''),
      published_at: pub.at || null, order: od.__path,
    })
  }
  const items = (cf.ok && cf.data && cf.data.items) || {}
  const rows = works.map(w => {
    const it = items[w.gid] || null
    // 每行 sources：既给「聚合件」（comments-<date>.json），也给它的上游抓取件（本轮真读完的那一份）
    const sources = cf.ok ? [{ path: cf.source.path, read_at: cf.source.read_at, mtime: cf.source.mtime }] : []
    if (cf.ok && it && it.source && !sources.some(x => x.path === it.source)) {
      sources.push({ path: String(it.source), read_at: it.read_at || cf.source.read_at, upstream: true })
    }
    const base = {
      platform: w.platform, account: w.account, gid: w.gid,
      work: { title: w.title, gid: w.gid, slot: w.slot, published_at: w.published_at, order: w.order },
      sources,
    }
    const ksRaw = (!it && /快手/.test(w.platform) && ks.ok) ? (ks.items || {})[w.gid] : null
    if (!it && ksRaw) {
      const nRaw = ksRaw.comments
      const count = (typeof nRaw === 'number' && isFinite(nRaw)) ? nRaw : null
      const ksReadAt = ksRaw.read_at || ks.at || null
      const sameDay = !w.published_at || String(w.published_at).slice(0, 10) === String(date)
      const withKsSource = sources.some(x => x.path === ks.source.path)
        ? sources
        : [...sources, { path: ks.source.path, read_at: ks.source.read_at, mtime: ks.source.mtime, upstream: true }]
      return {
        ...base,
        sources: withKsSource,
        status: count === null ? 'unreadable' : 'ok',
        sym: count === null ? '?' : '·',
        basis_type: count === null ? 'none' : 'count_only',
        basis: count === null ? '' : `快手指标（ks-stats-${date}.json）只读到评论数 ${count} 条；评论原文与回复情况未抓取`,
        count_only: count !== null,
        comments_total: count,
        comments_new: count === null ? null : (sameDay ? count : null),
        thread: [],
        replied: null, reply_rate: null, followup: null, reply_unknown: null,
        zero_reply_days: null,
        zero_reply_note: '快手未抓到评论原文/回复情况，连续零回复不可判定',
        why: count === null ? '快手指标里读不到这个作品的评论数' : '',
        read_at: ksReadAt,
        scrape_source: ks.source.path,
      }
    }
    if (!it) {
      const cfAt = cf.ok ? (cf.data.at || cf.source.mtime || null) : null
      const ksAt = (/快手/.test(w.platform) && ks.ok) ? (ks.at || null) : null
      const scrapeAt = [cfAt, ksAt].filter(Boolean).sort().slice(-1)[0] || null
      const pubAt = w.published_at ? String(w.published_at) : ''
      if (cf.ok && pubAt && scrapeAt && pubAt > scrapeAt) {
        return {
          ...base, status: 'pending', sym: '…',
          basis_type: 'none', basis: '', count_only: false,
          comments_total: null, comments_new: null, thread: [],
          replied: null, reply_rate: null, reply_unknown: null, followup: null,
          zero_reply_days: null, zero_reply_note: '',
          why: `该作品发布于 ${pubAt}，晚于最近一次评论抓取（${scrapeAt}），待下一轮抓取后更新`,
        }
      }
      const missWhy = !cf.ok
        ? `还没有评论抓取件（${cf.error}）；C 段 20:30 后抓一次落盘到 运营指挥部/state/comments-${date}.json`
        : (/抖音|小红书/.test(w.platform)
          ? `${w.platform}评论抓取尚未接入，暂无该作品的评论抓取件——不按 0 计`
          : (/快手/.test(w.platform)
            ? `快手评论抓取件与快手指标里都没有这个作品（${cf.source.path} / 运营指挥部/state/ks-stats-${date}.json）——不按 0 计`
            : `${cf.source.path} 里没有这个 gid 的条目（抓取时漏了这一条，或该作品没有评论入口）——不按 0 计`))
      return {
        ...base, status: 'unreadable', sym: '?',
        basis_type: 'none', basis: '', count_only: false,
        comments_total: null, comments_new: null, thread: [],
        replied: null, reply_rate: null, reply_unknown: null, followup: null,
        zero_reply_days: null, zero_reply_note: '',
        why: missWhy,
      }
    }
    const st = commentStats(it, date, isOurs, isAlt)
    const zr = zeroReplyDays(hist, w.gid, date, isOurs, isAlt)
    const unreadable = String(it.status || 'ok') !== 'ok'
    const hasUnknownReplies = st.reply_unknown > 0
    const needsReply = (st.thread || []).some(t => !t.replied_by_us && !t.replied_unknown)
    // 状态符（行首第一个字符，由后端给、前端只显示）：? 读不到｜▶ 还有评论要回（或对方再接话）｜… 回复身份读不到｜✓ 都回完了
    const sym = unreadable ? '?'
      : (needsReply || (st.followup || 0) > 0 ? '▶' : (hasUnknownReplies ? '…' : '✓'))
    return {
      ...base,
      status: unreadable ? 'unreadable' : 'ok',
      sym,
      basis_type: String(it.basis_type || (unreadable ? 'none' : 'read')),
      basis: String(it.basis || ''),
      count_only: !!it.count_only,
      comments_total: st.comments_total,
      // 读不到的行不许落 0（COO 2026-12-12 21:2x ①③）：条数与明细都没读全时，新增评论与零回复天数一律 null
      comments_new: unreadable ? null : st.comments_new,
      thread: st.thread,
      replied: unreadable ? null : st.replied,
      reply_rate: unreadable ? null : st.reply_rate,
      reply_unknown: unreadable ? null : st.reply_unknown,
      followup: unreadable ? null : st.followup,
      zero_reply_days: unreadable ? null : (hasUnknownReplies ? null : zr.days),
      zero_reply_note: unreadable ? '' : (hasUnknownReplies ? '有评论的回复人身份读不到，连续零回复不可判定' : zr.why),
      why: unreadable ? String(it.why || '抓取件标了非 ok，但没写卡在哪') : '',
      read_at: it.read_at || (cf.ok ? cf.source.read_at : null),
      scrape_source: it.source || (cf.ok ? cf.source.path : null),
    }
  })
  const okRows = rows.filter(r => r.status === 'ok')
  const pendingRows = rows.filter(r => r.status === 'pending')
  const eligible = okRows.reduce((a, r) => a + (r.thread || []).length, 0)
  const repliedUs = okRows.reduce((a, r) => a + (typeof r.replied === 'number' ? r.replied : 0), 0)
  const replyUnknown = okRows.reduce((a, r) => a + (typeof r.reply_unknown === 'number' ? r.reply_unknown : 0)
    + (r.count_only && (r.comments_total || 0) > 0 ? 1 : 0), 0)
  const replyUnavailable = !cf.ok || replyUnknown > 0
  return {
    date,
    ok: cf.ok && rows.some(r => r.status === 'ok'),
    at: cf.ok ? (cf.data.at || cf.source.read_at || null) : null,
    scrape_file: cf.ok ? cf.source.path : null,
    // 抓取运行不完整（rc≠0／账号没跑成／没有运行记录）时，这一份就是 partial，页面与回执都得念它
    partial: !!(cf.ok && cf.data && cf.data.partial === true),
    why: (cf.ok && cf.data && cf.data.why) || '',
    rows,
    summary: {
      works: rows.length,
      with_comments: okRows.filter(r => (r.comments_total || 0) > 0).length,
      comments_new: cf.ok ? rows.reduce((a, r) => a + (typeof r.comments_new === 'number' ? r.comments_new : 0), 0) : null,
      threads: cf.ok ? eligible : null,
      replied: replyUnavailable ? null : repliedUs,
      reply_rate: replyUnavailable ? null : (eligible ? Number((repliedUs / eligible).toFixed(3)) : null),
      reply_unknown: cf.ok ? replyUnknown : null,
      followup: cf.ok ? rows.reduce((a, r) => a + (typeof r.followup === 'number' ? r.followup : 0), 0) : null,
      unreadable: rows.filter(r => r.status === 'unreadable').length,
      pending: pendingRows.length,
    },
    // 未配置 ≠ 拿不准（COO 2026-12-12 18:42 ②）：现在没有小号，就按「未配置＝视为无小号」算，
    // 回复率照常按主号统计。字段留着（list 空就空），但**不许写成 null，也不许留「偏高」这种话缝**——
    // 将来真启用小号，补 运营指挥部/state/comment-alt-accounts.json 即可。
    // 「配置了没有」看的是**名单里有没有人**，不是文件在不在（18:35 有人先落了一个空名单文件，
    // 里面的 note 还写着「回复率会偏高」——那正是 COO 18:42 ② 要去掉的给自己留话缝的说法）。
    unattributed: (cf.ok && Array.isArray(cf.data.unattributed)) ? cf.data.unattributed : [],
    alt_accounts: {
      configured: alt.ok && alt.list.length > 0,
      list: alt.list,
      effective: alt.list.map(x => String(x)),
      file_ok: alt.ok,
      file_note: alt.ok ? (alt.note || '') : '',
      note: alt.list.length
        ? (alt.note || '')
        : '未配置小号名单（视为无小号），回复率照常按我方主号统计；将来启用小号需补 运营指挥部/state/comment-alt-accounts.json，accounts 里逐行写评论区显示名',
    },
    notes: [
      ...((cf.ok && Array.isArray(cf.data && cf.data.notes)) ? cf.data.notes : []),
      '数据只来自盘上抓取件，页面不直连平台；没有抓取件＝「读不到」，不写 0',
      '回复率＝我方主号已回的条数／读者评论条数；我方小号（comment-alt-accounts.json）回话不计入',
      '连续零回复天数按历史抓取件往回数；没有历史件时写「不可判定」，不写 0',
    ],
    sources: cf.ok ? [cf.source] : [cf.source],
  }
}

// ── 互动待发箱 v1（T-140，COO 2026-12-21）只读：盘上 comment-outbox/<date>.jsonl ──
// 页面不发 POST、不放发送按钮、不直连平台；人工到平台手发后用脚本 --mark-sent 回填（append-only）。
function buildCommentOutbox(date) {
  const r = readCommentOutbox(date)
  const rows = (r.rows || []).map(x => ({
    id: String(x.id || ''),
    platform: String(x.platform || '头条'), account: String(x.account || ''),
    gid: String(x.gid || ''), title: String(x.title || ''),
    target: x.target || {}, class: String(x.class || 'unknown'),
    candidate_reply: x.candidate_reply || null,
    status: String(x.status || 'manual_review'),
    reason: String(x.reason || ''), created_at: x.created_at || null,
    amend_log: Array.isArray(x.amend_log) ? x.amend_log : [],
    evidence: x.evidence || {},
  }))
  const counts = { total: rows.length, queued: 0, manual_review: 0, sent: 0, voided: 0 }
  for (const x of rows) if (counts[x.status] !== undefined) counts[x.status]++
  return {
    date, ok: !!r.ok, error: r.error || '', bad_lines: r.bad_lines || 0,
    source: r.source || null, rows, counts,
    foot: '只读：数据只来自盘上 运营指挥部/state/comment-outbox/'
      + '<date>.jsonl；v1 不做任何评论/点赞/私信/关注/@ 自动外发，页面无发送按钮、不直连平台。'
      + '人工到平台手发后用脚本 --mark-sent 回填。',
    notes: [
      '候选回复来自话术库 8d9f2af60211164e 对应场景；第19条（反问个人信息）与28–30（转人工）不进候选',
      'manual_review = 需人工判断/手发；unknown = 字段缺失读不到（不落 0、不猜）',
    ],
  }
}

function json(res, code, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(body)
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${HOST}:${PORT}`)
  const date = u.searchParams.get('date') || todayBJ()
  try {
    if (u.pathname === '/api/update' && (req.method === 'GET' || req.method === 'HEAD')) {
      return await handleUpdate(req, res, u)
    }
    if (u.pathname === '/api/update/apk' && (req.method === 'GET' || req.method === 'HEAD')) {
      return await handleUpdateApk(req, res)
    }
    if (u.pathname === '/favicon.ico') { res.writeHead(204); return res.end() }
    if (req.method === 'POST' && u.pathname === '/api/templates') {
      let raw = ''
      req.on('data', c => { raw += c; if (raw.length > 200000) req.destroy() })
      req.on('end', () => {
        try {
          const body = JSON.parse(raw || '{}')
          if (!body.templates || typeof body.templates !== 'object') return json(res, 400, { error: 'templates 必须是对象' })
          const r = writeTemplates(body.templates, body.by || '页面编辑')
          return json(res, 200, r)
        } catch (e) { return json(res, 400, { error: String(e.message || e).slice(0, 200) }) }
      })
      return
    }
    if (req.method === 'POST' && ((u.pathname === '/api/admin' && u.searchParams.get('mod') === 'account-quota')
        || u.pathname === '/api/admin/account-quota')) {
      let raw = ''
      req.on('data', c => { raw += c; if (raw.length > 200000) req.destroy() })
      req.on('end', () => {
        try {
          const body = JSON.parse(raw || '{}')
          const r = writeAccountQuota(body, date)
          const { status, ...payload } = r
          return json(res, status || 200, payload)
        } catch (e) {
          return json(res, 400, { ok: false, error: '请求体不是合法 JSON：' + String(e.message || e).slice(0, 160) })
        }
      })
      return
    }
    if (u.pathname === '/api/health') {
      return json(res, 200, { ok: true, at: stats().at, root: ROOT, reads: stats().reads })
    }
    if (u.pathname === '/api/dates') return json(res, 200, { dates: availableDates(), today: todayBJ() })
    // /api/schedule：16:3x COO 探这个接口拿到 408 B 的 SPA 首页——因为**没有这个接口**，
    // 未知 /api/* 一路掉到静态兜底、把 index.html 当接口吐。现在补上（台次表原文＋来源），
    // 并且下面把「未知 /api/* 一律 404 JSON」钉死，不许再拿首页冒充接口。
    if (u.pathname === '/api/schedule') {
      const sch = readSchedule(date)
      return json(res, sch.ok ? 200 : 404, {
        date, ok: sch.ok, rows: sch.rows || [], error: sch.error || null, source: sch.source || null,
      })
    }
    if (u.pathname === '/api/dashboard') return json(res, 200, buildDashboard(date))
    if (u.pathname === '/api/history-insights') {
      const d = u.searchParams.get('date') || todayBJ()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        return json(res, 400, { ok: false, error: 'date 格式须 YYYY-MM-DD' })
      }
      return json(res, 200, readHistoryInsights(d))
    }
    if (u.pathname === '/api/traffic-analysis') {
      const d = u.searchParams.get('date') || todayBJ()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        return json(res, 400, { ok: false, error: 'date 格式须 YYYY-MM-DD' })
      }
      return json(res, 200, readTrafficAnalysis(d))
    }
    if (u.pathname === '/api/orders') return json(res, 200, buildOrders(date))
    if (u.pathname === '/api/release') {
      const rel = buildReleaseList(date)
      // T-075：相加不平就不许回 200（页面二次对账只是兜底，判据在接口这里）
      if (rel.summary && rel.summary.sum_error) {
        return json(res, 500, { error: rel.summary.sum_error, summary: rel.summary, rows: rel.rows })
      }
      return json(res, 200, rel)
    }
    if (u.pathname === '/api/comments') return json(res, 200, buildComments(date))
    if (u.pathname === '/api/comment-outbox') {
      const d = u.searchParams.get('date') || todayBJ()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return json(res, 400, { ok: false, error: 'date 格式须 YYYY-MM-DD' })
      return json(res, 200, buildCommentOutbox(d))
    }
    if (u.pathname === '/api/today-actions') return json(res, 200, buildTodayActions(date))
    if (u.pathname === '/api/machine') {
      // 状态机页要能回答「凭什么判成这个状态」：把当日逐档推导结果＋证据链一并吐出，
      // 页面不另写一套推导（唯一引擎在这里）。
      const o = buildOrders(date)
      const counts = {}
      for (const r of o.rows) counts[r.state] = (counts[r.state] || 0) + 1
      return json(res, 200, {
        date, states: STATES, counts,
        rows: o.rows.map(r => ({
          slot: r.slot, platform: r.platform, account: r.account, title: r.title,
          state: r.state, state_label: r.state_label, tone: r.tone, why: r.why,
          events: r.events || [], file: r.file,
        })),
        sources: o.sources,
      })
    }
    if (u.pathname === '/api/crons') return json(res, 200, readCrons(date))
    if (u.pathname === '/api/topics') return json(res, 200, readTopics(date))
    if (u.pathname === '/api/admin') {
      const mod = u.searchParams.get('mod') || 'drafts'
      if (!MODULES.find(m => m.id === mod)) return json(res, 400, { error: 'unknown module' })
      return json(res, 200, buildAdmin(mod, date))
    }
    if (u.pathname === '/api/admin/modules') return json(res, 200, { modules: MODULES })
    if (u.pathname === '/api/admin/account-quota') return json(res, 200, buildAdmin('account-quota', date))
    if (u.pathname === '/api/buildfails') return json(res, 200, readBuildFails(date))
    if (u.pathname === '/api/templates') return json(res, 200, readTemplates())
    if (u.pathname === '/api/order') {
      const slot = u.searchParams.get('slot')
      const all = buildOrders(date)
      const row = all.rows.find(r => String(r.slot) === String(slot))
      if (!row) return json(res, 404, { error: '没有这一档' })
      return json(res, 200, { ...row, sources: all.sources })
    }
    if (u.pathname === '/api/sources') {
      const r = readResources()
      return json(res, 200, { resources: r, dates: availableDates() })
    }
  } catch (e) {
    return json(res, 500, { error: String(e && e.stack || e).slice(0, 800) })
  }

  // 手贴包等交付目录：只读浏览（/files/运营指挥部/交付-公众号-YYYYMMDD/）
  if (u.pathname.startsWith('/files/')) {
    const rel = decodeURIComponent(u.pathname.slice('/files/'.length))
    const base = path.join(ROOT, '运营指挥部')
    const abs = path.normalize(path.join(ROOT, rel))
    if (!abs.startsWith(base)) { res.writeHead(403); return res.end('forbidden') }
    try {
      const st = fs.statSync(abs)
      if (st.isDirectory()) {
        const items = fs.readdirSync(abs).filter(f => !f.startsWith('.'))
        const html = '<html><head><meta charset="utf-8"><title>' + rel + '</title></head><body style="font:14px/1.6 system-ui;padding:18px">' +
          '<h3>' + rel + '</h3><ul>' +
          items.map(f => '<li><a href="/files/' + String(path.join(rel, f)).split('/').map(encodeURIComponent).join('/') + '">' + f + '</a></li>').join('') +
          '</ul></body></html>'
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(html)
      }
      const buf = fs.readFileSync(abs)
      const type = { '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png' }[path.extname(abs)] || 'application/octet-stream'
      res.writeHead(200, { 'Content-Type': type })
      return res.end(buf)
    } catch (e) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end('not found: ' + rel)
    }
  }

  // 未知 /api/* 一律 404 JSON：**不许回 SPA 首页**。拿 200 + HTML 冒充接口会让探的人以为有这个接口
  // （16:3x COO 就是这么拿到 408 B「/api/schedule」的）。
  if (u.pathname.startsWith('/api/')) {
    return json(res, 404, { error: '没有这个接口：' + u.pathname, date })
  }

  // 静态文件（Vite 构建产物）
  let p = decodeURIComponent(u.pathname)
  if (p === '/' || !path.extname(p)) p = '/index.html'
  const fp = path.join(DIST, p)
  if (!fp.startsWith(DIST)) { res.writeHead(403); return res.end('forbidden') }
  fs.readFile(fp, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('not found（先 npm run build）') }
    const ext = path.extname(fp)
    const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' }[ext] || 'application/octet-stream'
    res.writeHead(200, { 'Content-Type': type })
    res.end(buf)
  })
})

// --selftest：平台分组自检（不启监听）。正例含头条/快手/公众号/小红书/抖音与别名字段；
// 负例：小红书、抖音不得并进头条；未知平台必须保留原名。
if (process.argv.includes('--selftest')) {
  const fails = []
  const cases = [
    ['头条', '头条'], ['快手', '快手'], ['公众号', '公众号'], ['小红书', '小红书'], ['抖音', '抖音'],
    ['xhs', '小红书'], ['dy', '抖音'], ['', '其他'],
  ]
  for (const [raw, want] of cases) {
    const got = platformGroup(raw)
    if (got !== want) fails.push(`platformGroup(${JSON.stringify(raw)}) 应为 ${want}，实得 ${got}`)
  }
  if (platformGroup('B站') !== 'B站') fails.push('未知平台没有保留原名：' + platformGroup('B站'))
  const c = groupPlatformCounts([
    { platform: '头条' }, { platform: '快手' }, { platform: '公众号' },
    { platform: '小红书' }, { platform: '小红书' }, { platform: '抖音' }, { platform: 'B站' },
  ])
  const want = { '头条': 1, '快手': 1, '公众号': 1, '小红书': 2, '抖音': 1, 'B站': 1 }
  if (JSON.stringify(c) !== JSON.stringify(want)) fails.push('分组合计不对：' + JSON.stringify(c))
  if (c['头条'] === 3) fails.push('负例：小红书/抖音被并进头条')
  if ((c['小红书'] || 0) !== 2 || (c['抖音'] || 0) !== 1) fails.push('小红书/抖音没单独成组：' + JSON.stringify(c))
  // 今日动作行头符号（PLAT_SYM）：抖音必须有符号，不能落到 '?'（COO 2026-12-18 05:1x）
  for (const p of ['头条', '快手', '公众号', '小红书', '抖音']) {
    const sym = PLAT_SYM[p] || '?'
    if (sym === '?') fails.push(`PLAT_SYM 缺「${p}」，会显示 ?`)
  }
  if (PLAT_SYM['抖音'] !== '抖') fails.push('PLAT_SYM 抖音符号应为「抖」，实得 ' + PLAT_SYM['抖音'])
  if (fails.length) { console.error('SELFTEST FAIL: ' + fails.join('；')); process.exit(1) }
  console.log('SELFTEST PASS：by_platform 含小红书 2·抖音 1，未知平台保留原名，不再兜底头条；PLAT_SYM 含抖音「抖」')
  process.exit(0)
}

server.listen(PORT, HOST, () => {
  console.log(`[self-media-platform] http://${HOST}:${PORT}  root=${ROOT}`)
})
