// 后台管理页数据：只读盘上文件，不请求任何平台。
// 9 个模块：备稿 / 发布节奏 / 平台 / 账号 / 巡检 / 体检 / 保活 / 钱 / 数据分析
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ROOT, src, readJson, readText, listDir, readOrders, readReadings,
  readSchedule, readMoney, readDoneWatch, readG29, stats,
} from './sources.mjs'
// 状态口径只有一处：machine.derive()。节奏页不再自己判一遍（COO 2026-12-08 16:4x T-001）
import { buildAccountQuota, quotaTimesByAccount } from './account_quota.mjs'
import { derive } from './machine.mjs'

export const MODULES = [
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

const shift = (date, n) => {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const numOr = v => (typeof v === 'number' && isFinite(v) ? v : null)
const show = v => (v === null || v === undefined || v === '' ? '—' : String(v))

function parseScheduleRows(date) {
  const s = readSchedule(date)
  if (!s || s.ok === false) {
    // readSchedule 直接返回数组或对象，兜底读原文
  }
  const txt = readText(`运营指挥部/排期-${date}.md`)
  if (!txt.ok) return { ok: false, rows: [], source: txt.source, error: txt.error }
  const rows = []
  for (const line of txt.data.split('\n')) {
    const m = line.match(/^\|\s*(?:~~)?(\d{2}:\d{2})(?:~~)?\s*\|(.+)$/)
    if (!m) continue
    const cells = line.split('|').map(x => x.trim()).filter((x, i, a) => i > 0 && i < a.length - 1)
    if (cells.length < 3) continue
    rows.push({ time: m[1], cancelled: /~~/.test(line), platform: cells[1] || '', kind: cells[2] || '', who: cells[3] || '', note: cells[5] || '' })
  }
  return { ok: true, rows, source: txt.source }
}

function ordersMap(date) {
  const o = readOrders(date)
  const m = new Map()
  for (const x of o.orders) m.set(String(x.slot), x)
  return { map: m, source: o.dir_source, orders: o.orders }
}

function buildDrafts(date) {
  const today = ordersMap(date)
  let useDate = date, list = today.orders
  if (!list.length) {
    const next = ordersMap(shift(date, 1))
    if (next.orders.length) { useDate = shift(date, 1); list = next.orders }
  }
  const rows = []
  let unsigned = 0
  for (const o of list) {
    const st = String(o.status || '')
    if (st && st !== 'published') unsigned++
    rows.push([
      show(o.slot), show(o.platform), show(o.title).slice(0, 30),
      show(o.chars || o.body_chars), show(o.topic_class),
      st === 'signed' ? '已签·未进箱' : (st === 'pending_sign' ? '待签' : show(st)),
    ])
  }
  const mdFiles = listDir(path.join(ROOT, '运营指挥部', '放行', useDate), '.md')
  return {
    title: '备稿管理',
    subtitle: useDate === date ? `${date} 放行单 ${list.length} 份` : `${date} 无单，显示 ${useDate} 的 ${list.length} 份`,
    kpis: [
      { label: '放行单', value: String(list.length) },
      { label: '稿文件(.md)', value: String(mdFiles.length) },
      { label: '未签/未发', value: String(unsigned) },
    ],
    cols: ['档位', '平台', '标题', '字数', 'topic_class', '状态'],
    rows,
    note: `源：运营指挥部/放行/${useDate}/*.json（读于 ${timestamp()}）。稿在 .md、单未签的只能算「备稿中」，签完才变「已备稿」。`,
  }
}

function buildRhythm(date) {
  const sch = parseScheduleRows(date)
  const om = ordersMap(date)
  const g29 = readG29()
  const gmap = (g29 && g29.ok && g29.items) ? g29.items : {}
  const dw = doneWatch(date)
  const rows = []
  const tiers = []
  for (const r of sch.rows) {
    const o = om.map.get(r.time)
    const pub = o && o.published && o.published.at
    // 状态只从 machine.derive() 来（T-001）：节奏页与主盘同一套判据，不再各判一遍。
    // 排期里 `~~06:00~~` 这类划掉，**只在没有放行单时**算「今日作废」；
    // 有单就以 derive 为准——有单、被划掉、状态还是 signed，必须红（负样本）。
    const d = derive(o || null, {
      date, g29: gmap, doneWatch: dw.states || {},
      ...(o ? {} : { slot: r.time }),
    })
    let st = d.label
    if (!o && r.cancelled) st = '今日作废'
    else if (o && r.cancelled) st = `${d.label}（排期已取消）`
    rows.push([r.time, r.platform, pub || '—', st, r.who])
    tiers.push(d.tier)
  }
  const done = doneWatch(date)
  return {
    title: '发布节奏',
    subtitle: `排期 ${sch.rows.length} 档｜台账状态：${done.summary}`,
    kpis: [
      { label: '档位', value: String(sch.rows.length) },
      { label: '已发', value: String(rows.filter(r => r[3] === '已发').length) },
      { label: '未发', value: String(rows.filter(r => r[3] !== '已发').length) },
    ],
    cols: ['时刻', '平台·账号', '实际发布', '状态', '谁发'],
    rows,
    row_tiers: tiers,
    note: `源：运营指挥部/排期-${date}.md ＋ 放行单（读于 ${timestamp()}）。状态由 machine.derive() 统一推导（与主盘同一判据）。`,
  }
}

function parseAccounts() {
  const t = readText('运营指挥部/accounts.md')
  if (!t.ok) return { ok: false, rows: [], source: t.source }
  const rows = []
  for (const line of t.data.split('\n')) {
    if (!/^\|\s*\d+\s*\|/.test(line)) continue
    const cells = line.split('|').map(x => x.trim()).filter((x, i, a) => i > 0 && i < a.length - 1)
    if (cells.length < 6) continue
    // 表一（已启用，9 列）：…最后验证｜手机号；表二（待接入，7 列）：…状态｜手机号
    const phone = cells.length >= 7 ? (cells[cells.length - 1] || '') : ''
    const verify = cells.length >= 9 ? (cells[7] || cells[6] || '') : (cells[5] || cells[6] || '')
    rows.push({ n: cells[0], platform: cells[1], name: cells[2], use: cells[3], login: cells[4], verify, phone })
  }
  return { ok: true, rows, source: t.source }
}

function buildPlatforms(date) {
  const a = parseAccounts()
  const byPlat = new Map()
  for (const r of a.rows) {
    if (!byPlat.has(r.platform)) byPlat.set(r.platform, [])
    byPlat.get(r.platform).push(r)
  }
  const rows = []
  for (const [p, list] of byPlat) {
    rows.push([p, String(list.length), list.map(x => x.name).join('、').slice(0, 40), list[0].login, list[0].verify || '—'])
  }
  return {
    title: '平台管理',
    subtitle: '账号台账里的平台与账号归属',
    kpis: [{ label: '平台', value: String(byPlat.size) }, { label: '账号', value: String(a.rows.length) }],
    cols: ['平台', '账号数', '账号', '登录方式', '最后验证'],
    rows,
    note: `源：运营指挥部/accounts.md（读于 ${timestamp()}）。一号一线：一个账号只由一个平台助手操作。`,
  }
}

const ACCOUNT_LANE_FILE = process.env.SMP_ACCOUNT_LANE_FILE || '运营指挥部/账号赛道.json'

const laneStr = (v, d = '—') => (v === null || v === undefined || v === '' ? d : String(v))
const lanePlat = v => String(v || '').replace(/\*\*/g, '').trim()

function laneLayerFrom(raw, id, fallbackName) {
  const l = raw && typeof raw === 'object' ? raw : null
  const rawItems = l && Array.isArray(l.items) ? l.items : null
  const items = (rawItems || []).filter(x => x && typeof x === 'object').map(x => ({
    title: laneStr(x.title),
    text: laneStr(x.text),
    ref: laneStr(x.ref),
    ...(id === 'platform' ? { platform: laneStr(x.platform, '未分组') } : {}),
  }))
  return {
    id,
    name: laneStr(l && l.name, fallbackName),
    scope: laneStr(l && l.scope, ''),
    summary: laneStr(l && l.summary, ''),
    items,
    count: items.length,
    missing: !l || !rawItems,
  }
}

// 心法＋宪法解读：唯一数据源 运营指挥部/账号赛道.json（只读，不请求任何平台）。
export function buildAccountLane() {
  const r = readJson(ACCOUNT_LANE_FILE)
  const srcInfo = r.source || src(ACCOUNT_LANE_FILE)
  const readAt = (srcInfo && srcInfo.read_at) || timestamp()
  const out = {
    ok: false,
    error: '',
    title: '心法＋宪法 解读',
    source: ACCOUNT_LANE_FILE,
    source_info: srcInfo,
    read_at: readAt,
    updated_at: null,
    schema_version: null,
    meta: {
      mindset_version: '待接', constitution_version: '待接', effective: '待接',
      constitution_effective: '待接', owner: '待接', note: '',
    },
    layers: {
      base: laneLayerFrom(null, 'base', '底层·通用'),
      platform: { ...laneLayerFrom(null, 'platform', '平台层·分治'), groups: [] },
      accounts: {
        id: 'accounts', name: '账号层·定制',
        scope: '每个账号的定位、栏目、重点与节奏',
        summary: '', items: [], count: 0, missing: true,
      },
    },
    accounts: [],
    counts: { base: 0, platform: 0, accounts: 0 },
    quota_times: { ok: false, error: '', source: '运营指挥部/账号发文配额.json', read_at: null, effective_from: null, updated_at: null },
    file_mtime: (srcInfo && srcInfo.mtime) || null,
  }
  const qtimes = quotaTimesByAccount()
  out.quota_times = {
    ok: qtimes.ok, error: qtimes.error, source: qtimes.source, read_at: qtimes.read_at,
    effective_from: qtimes.effective_from, updated_at: qtimes.updated_at,
  }
  if (!r.ok) {
    out.error = `读不到 ${ACCOUNT_LANE_FILE}：${r.error || '文件读不到'}`
    return out
  }
  const d = r.data
  if (!d || typeof d !== 'object' || Array.isArray(d)) {
    out.error = `${ACCOUNT_LANE_FILE} 不是 JSON 对象`
    return out
  }
  const issues = []
  out.updated_at = d.updated_at || null
  out.schema_version = d.schema_version ?? null
  const ms = d.mindset && typeof d.mindset === 'object' ? d.mindset : {}
  const cs = d.constitution && typeof d.constitution === 'object' ? d.constitution : {}
  out.meta = {
    mindset_version: laneStr(ms.version, '待接'),
    constitution_version: laneStr(cs.version, '待接'),
    effective: laneStr(ms.effective || cs.effective, '待接'),
    constitution_effective: laneStr(cs.effective, '待接'),
    owner: laneStr(d.owner, '待接'),
    note: laneStr(d.note, ''),
  }
  if (!Array.isArray(d.layers)) {
    issues.push('缺 layers')
  } else {
    const baseRaw = d.layers.find(x => x && x.id === 'base')
    const platRaw = d.layers.find(x => x && x.id === 'platform')
    out.layers.base = laneLayerFrom(baseRaw, 'base', '底层·通用')
    const platLayer = laneLayerFrom(platRaw, 'platform', '平台层·分治')
    const groups = []
    const gmap = new Map()
    for (const it of platLayer.items) {
      const p = it.platform || '未分组'
      if (!gmap.has(p)) { const g = { platform: p, items: [] }; gmap.set(p, g); groups.push(g) }
      gmap.get(p).items.push(it)
    }
    out.layers.platform = { ...platLayer, groups }
    if (!baseRaw) issues.push('layers 缺 base 层')
    if (!platRaw) issues.push('layers 缺 platform 层')
  }
  if (!Array.isArray(d.accounts)) {
    issues.push('缺 accounts')
  } else {
    const accounts = d.accounts.filter(x => x && typeof x === 'object').map(a => {
      const row = {
        platform: laneStr(a.platform), name: laneStr(a.name), account: laneStr(a.account),
        status: laneStr(a.status), lane_tag: laneStr(a.lane_tag), bio: laneStr(a.bio),
        positioning: laneStr(a.positioning), columns: laneStr(a.columns), focus: laneStr(a.focus),
        rhythm: laneStr(a.rhythm), status_note: laneStr(a.status_note), ref: laneStr(a.ref),
      }
      const key = `${lanePlat(row.platform)}|${lanePlat(row.account)}`
      const hit = qtimes.ok ? qtimes.by_platform_account[key] : null
      row.publish_time = hit && Array.isArray(hit.publish_time) ? hit.publish_time : []
      row.prep_time = hit ? hit.prep_time : ''
      row.box_time = hit && Array.isArray(hit.box_time) ? hit.box_time : []
      row.quota_key = hit ? hit.key : ''
      row.quota_status = hit ? hit.status : ''
      return row
    })
    out.accounts = accounts
    out.layers.accounts = {
      id: 'accounts', name: '账号层·定制',
      scope: '每个账号的定位、栏目、重点与节奏',
      summary: '', items: accounts, count: accounts.length,
      missing: rawAccountsEmpty(d.accounts),
    }
    if (!accounts.length) issues.push('accounts 为空')
  }
  out.counts = {
    base: out.layers.base.count || 0,
    platform: out.layers.platform.count || 0,
    accounts: out.accounts.length,
  }
  out.ok = issues.length === 0
  out.error = issues.join('；')
  return out
}

function rawAccountsEmpty(a) {
  return !Array.isArray(a) || a.length === 0
}

function matchLaneAccount(row, accounts) {
  if (!Array.isArray(accounts) || !accounts.length) return null
  const plat = lanePlat(row.platform)
  const name = String(row.name || '').replace(/\*\*/g, '')
  const cands = accounts.filter(a => lanePlat(a.platform) === plat)
  if (!cands.length) return null
  let hit = cands.find(a => a.account && a.account !== '—' && name.includes(a.account))
  if (hit) return hit
  hit = cands.find(a => {
    const an = String(a.name || '').replace(/\*\*/g, '')
    if (!an || an === '—') return false
    const short = an.replace(/（.*?）/g, '').replace(/\(.*?\)/g, '').trim()
    return short && (name === an || name.includes(short) || an.includes(name))
  })
  return hit || null
}

// 登录态（只读盘上状态，不开浏览器、不请求平台）：头条／公众号／快手取 平台登录/status.json；
// 抖音／小红书取 运营指挥部/state/platform-truth-{dy,xhs}.json（platform-truth.py 每 10 分钟实读刷新）。
// fail-closed：只有 http_ok=true 且 accounts 非空且全 ok 才算「在线」；有账号 fail 算「掉线」；
// http_ok=false／缺 accounts／缺 http_ok 一律「读不到」，不把读不到写成在线。
const TRUTH_LOGIN_CODES = [[/抖音/, 'dy'], [/小红书/, 'xhs']]
const truthStateDir = () => process.env.SMP_TRUTH_STATE_DIR || '运营指挥部/state'

function classifyTruthLogin(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null
  const ts = String(d.checked_at || '')
  const suffix = ts ? `（${ts}）` : ''
  const accs = d.accounts && typeof d.accounts === 'object' && !Array.isArray(d.accounts) ? Object.values(d.accounts) : []
  if (d.http_ok === true && accs.length && accs.every(v => v === 'ok')) return { state: '在线', ts, text: `在线${suffix}` }
  if (d.http_ok === true && accs.length) return { state: '掉线', ts, text: `掉线${suffix}` }
  return { state: '读不到', ts, text: `读不到${suffix}` }
}

function truthLoginState(platform) {
  const hit = TRUTH_LOGIN_CODES.find(([re]) => re.test(String(platform || '')))
  if (!hit) return null
  const r = readJson(`${truthStateDir()}/platform-truth-${hit[1]}.json`)
  if (!r.ok) return null
  return classifyTruthLogin(r.data)
}

function buildAccounts(date) {
  const a = parseAccounts()
  const st = readJson('运营指挥部/平台登录/status.json')
  const login = st.ok ? (st.data.platforms || {}) : {}
  const lane = buildAccountLane()
  const laneOk = lane.ok === true
  const rows = a.rows.map(r => {
    let ls = '—'
    const key = /头条/.test(r.platform) ? 'toutiao' : (/公众号/.test(r.platform) ? 'gzh' : (/快手/.test(r.platform) ? 'kuaishou' : ''))
    if (key && login[key]) ls = login[key].loggedIn ? `在线（${login[key].ts || ''}）` : '掉线'
    else {
      const t = truthLoginState(r.platform)
      if (t) ls = t.text
    }
    const acc = laneOk ? matchLaneAccount(r, lane.accounts) : null
    const bio = acc && acc.bio && acc.bio !== '—' ? acc.bio : '待接'
    return [r.platform, r.name, bio, r.use.slice(0, 18), r.login, r.verify || '—', r.phone || '—', ls]
  })
  return {
    title: '账号管理',
    subtitle: `${a.rows.length} 个号｜登录态：头条／公众号／快手取 status.json，抖音／小红书取 platform-truth 实读｜赛道文件读于 ${lane.read_at}`,
    kpis: [{ label: '账号', value: String(a.rows.length) }],
    cols: ['平台', '账号', '赛道／简介', '用途', '登录方式', '最后验证', '手机号', '登录态'],
    rows,
    note: `源：accounts.md ＋ 运营指挥部/平台登录/status.json（头条/公众号/快手）＋ 运营指挥部/state/platform-truth-{dy,xhs}.json（抖音/小红书，只读盘上实读，不开浏览器；读失败写「读不到」不算在线）＋ 运营指挥部/账号赛道.json（读于 ${lane.read_at}）。赛道／简介按「平台＋account」匹配，匹配不到写「待接」。手机号取 accounts.md 末列（老板 12-17 15:15 指定）。`,
    lane,
  }
}

function buildPatrol(date) {
  const g = readJson(`运营指挥部/state/gate-run-${date}.json`)
  const rows = []
  let pass = 0, fail = 0, skip = 0
  if (g.ok && Array.isArray(g.data.gates)) {
    for (const x of g.data.gates) {
      const s = String(x.status || '')
      if (s === 'PASS') pass++; else if (s === 'SKIP') skip++; else if (s) fail++
      rows.push([x.id, x.name, x.owner, s || '—', (x.lines && x.lines[0] ? x.lines[0] : '').slice(0, 60)])
    }
  }
  return {
    title: '巡检',
    subtitle: `门控运行结果（${date}）`,
    kpis: [{ label: '通过', value: String(pass) }, { label: '未通过', value: String(fail), tone: fail ? 'bad' : '' }, { label: '跳过', value: String(skip) }],
    cols: ['门', '名称', '负责', '状态', '首行证据'],
    rows,
    note: `源：运营指挥部/state/gate-run-${date}.json（读于 ${timestamp()}）。读不到就是空表，不填 0。`,
  }
}

function buildCheckup(date) {
  const a = parseAccounts()
  const st = readJson('运营指挥部/平台登录/status.json')
  const rows = a.rows.map(r => {
    const key = /头条/.test(r.platform) ? 'toutiao' : (/公众号/.test(r.platform) ? 'gzh' : (/快手/.test(r.platform) ? 'kuaishou' : ''))
    const p = st.ok ? (st.data.platforms || {})[key] : null
    let ok = p && p.loggedIn ? '在线' : (p ? '掉线' : '待接')
    if (!p) {
      const t = truthLoginState(r.platform)
      if (t) ok = t.state
    }
    return [r.name, ok, r.use.slice(0, 16), '待接（权益需平台读）', '待接（无粉丝通路）']
  })
  return {
    title: '账号体检',
    subtitle: '登录态可读，权益与粉丝读数仍需平台实测',
    kpis: [{ label: '账号', value: String(a.rows.length) }],
    cols: ['账号', '登录态', '用途', '发布权益', '粉丝读数'],
    rows,
    note: `源：accounts.md ＋ status.json（读于 ${timestamp()}）。读不到的写「待接」，不写 0。`,
  }
}

function buildKeepalive() {
  const led = readJson('运营指挥部/平台登录/gzh-outage-ledger.json')
  const st = readJson('运营指挥部/平台登录/status.json')
  const rows = []
  if (st.ok) {
    for (const [k, v] of Object.entries(st.data.platforms || {})) {
      rows.push([v.label || k, v.loggedIn ? '在线' : '掉线', v.ts || '—', (v.note || '').slice(0, 46)])
    }
  }
  const cur = led.ok ? (led.data.current || {}) : {}
  return {
    title: '保活',
    subtitle: '登录态巡检与掉线台账',
    kpis: [
      { label: '在线', value: String(rows.filter(r => r[1] === '在线').length) },
      { label: '掉线', value: String(rows.filter(r => r[1] === '掉线').length), tone: 'bad' },
      { label: '最后掉线', value: cur.last_out ? String(cur.last_out).slice(5, 16) : '—' },
    ],
    cols: ['平台', '状态', '读数时刻', '备注'],
    rows,
    note: `源：平台登录/status.json ＋ gzh-outage-ledger.json（读于 ${timestamp()}）。掉线要主动告警，不等老板发现。`,
  }
}

function buildMoney(date) {
  const tgt = readJson('运营指挥部/state/钱-目标.json')
  const snap = readJson('运营指挥部/state/money-snapshot.json')
  const items = snap.ok && snap.data && Array.isArray(snap.data.items) ? snap.data.items
    : (snap.ok && Array.isArray(snap.data) ? snap.data : [])
  const last = items.length ? items[items.length - 1] : null
  const target = tgt.ok ? numOr(tgt.data.target_yuan) : null
  const cash = last && typeof last.withdrawable === 'number' ? last.withdrawable : null
  const gap = (target !== null && cash !== null) ? target - cash : null
  const dl = tgt.ok ? String(tgt.data.deadline || '') : ''
  const rows = [
    ['目标', target === null ? '读不到' : `${target} 元`],
    ['可提现', cash === null ? '待接' : `${cash.toFixed(2)} 元`],
    ['缺口', gap === null ? '算不出' : `${gap.toFixed(2)} 元`],
    ['截止', dl || '—'],
    ['读数时刻', last && last.at ? last.at : '待接'],
    ['口径', tgt.ok ? String(tgt.data.counted_account || '') : '—'],
  ]
  return {
    title: '指令·钱',
    subtitle: '目标／可提现／缺口（实读）',
    kpis: [
      { label: '可提现', value: cash === null ? '待接' : cash.toFixed(2) },
      { label: '缺口', value: gap === null ? '—' : gap.toFixed(2), tone: 'bad' },
    ],
    cols: ['项', '值'],
    rows,
    note: `源：state/钱-目标.json ＋ state/money-snapshot.json 最后一行（读于 ${timestamp()}）。提现口径，不用 daily.csv 的 revenue 列。`,
  }
}

function buildData(date) {
  const r = readReadings(date)
  const rows = (r.rows || []).map(x => [
    show(x.publish_bj ? String(x.publish_bj).slice(11, 16) : x.read_at),
    show(x.account), show(x.impressions), show(x.reads), show(x.likes), show(x.comments), show(x.plays),
  ])
  return {
    title: '数据分析',
    subtitle: `${date} 读数 ${rows.length} 条${r.ok ? '' : '（读不到）'}`,
    kpis: [{ label: '条目', value: String(rows.length) }],
    cols: ['时刻', '账号', '展现', '阅读', '赞', '评', '播放'],
    rows,
    note: `源：数据/读数-${date}.json（读于 ${timestamp()}）。快手无展现口径，标「—」不是 0。`,
  }
}

function doneWatch(date) {
  const d = readDoneWatch ? readDoneWatch(date) : null
  let summary = '读不到'
  if (d && d.ok !== false) {
    const s = d.states || (d.data && d.data.states) || {}
    const vals = Object.values(s)
    summary = `已发 ${vals.filter(v => String(v).startsWith('已发')).length}／其他 ${vals.filter(v => !String(v).startsWith('已发')).length}`
  }
  return { summary }
}

function timestamp() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19)
}

export function buildAdmin(mod, date) {
  switch (mod) {
    case 'drafts': return buildDrafts(date)
    case 'rhythm': return buildRhythm(date)
    case 'platforms': return buildPlatforms(date)
    case 'accounts': return buildAccounts(date)
    case 'account-lane': return buildAccountLane()
    case 'account-quota': return buildAccountQuota(date)
    case 'patrol': return buildPatrol(date)
    case 'checkup': return buildCheckup(date)
    case 'keepalive': return buildKeepalive()
    case 'money': return buildMoney(date)
    case 'data': return buildData(date)
    default: return { title: '后台管理', subtitle: '未知模块', kpis: [], cols: [], rows: [], note: '' }
  }
}

// --selftest：登录态列自检（只读盘上状态；用临时目录喂正负样本，不碰生产 state、不启监听、不请求平台）。
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv.includes('--selftest')) {
  const fails = []
  const eq = (name, got, want) => { if (got !== want) fails.push(`${name}：应为 ${want}，实得 ${got}`) }
  const c1 = classifyTruthLogin({ http_ok: true, checked_at: '2026-12-18 08:10:10', accounts: { hankal: 'ok' } })
  eq('正例 http_ok=true+accounts ok → 在线（时刻）', c1 && c1.text, '在线（2026-12-18 08:10:10）')
  const c2 = classifyTruthLogin({ http_ok: false, checked_at: '2026-12-18 08:10:10', accounts: { hankal: 'fail' } })
  eq('负例 http_ok=false → 读不到', c2 && c2.text, '读不到（2026-12-18 08:10:10）')
  const c3 = classifyTruthLogin({ http_ok: true, checked_at: '2026-12-18 08:10:10', accounts: { hankal: 'fail' } })
  eq('负例 accounts=fail → 掉线', c3 && c3.text, '掉线（2026-12-18 08:10:10）')
  const c4 = classifyTruthLogin({ http_ok: true, checked_at: '2026-12-18 08:10:10' })
  eq('负例 缺 accounts → 读不到', c4 && c4.text, '读不到（2026-12-18 08:10:10）')
  const c5 = classifyTruthLogin({ accounts: { hankal: 'ok' } })
  eq('负例 缺 http_ok → 读不到', c5 && c5.text, '读不到')
  eq('负例 空对象 → 读不到', classifyTruthLogin({}) && classifyTruthLogin({}).state, '读不到')

  const tmp = fs.mkdtempSync('/tmp/admin-selftest-')
  const oldDir = process.env.SMP_TRUTH_STATE_DIR
  try {
    const okState = (ts, acc) => JSON.stringify({ checked_at: ts, http_ok: true, accounts: { [acc]: 'ok' } })
    fs.writeFileSync(path.join(tmp, 'platform-truth-dy.json'), okState('2026-12-18 08:10:10', 'hankal'))
    fs.writeFileSync(path.join(tmp, 'platform-truth-xhs.json'), okState('2026-12-18 08:10:09', 'xiaohongshu'))
    process.env.SMP_TRUTH_STATE_DIR = tmp
    const acc = buildAdmin('accounts', '2026-12-18')
    const rowOf = p => acc.rows.find(r => r[0] === p)
    eq('账号管理 抖音 登录态', rowOf('抖音') && rowOf('抖音')[7], '在线（2026-12-18 08:10:10）')
    eq('账号管理 小红书 登录态', rowOf('小红书') && rowOf('小红书')[7], '在线（2026-12-18 08:10:09）')
    for (const p of ['头条', '公众号', '快手']) {
      const v = rowOf(p) && rowOf(p)[7]
      if (!/^在线（.+）$/.test(String(v))) fails.push(`账号管理「${p}」登录态回归：${v}`)
    }
    const ck = buildAdmin('checkup', '2026-12-18')
    const ckRow = kw => ck.rows.find(r => String(r[0]).includes(kw))
    eq('账号体检 抖音 登录态', ckRow('抖音号') && ckRow('抖音号')[1], '在线')
    eq('账号体检 小红书 登录态', ckRow('婚恋账本') && ckRow('婚恋账本')[1], '在线')

    // 负例：抖音读失败（http_ok=false）时不能显示在线；小红书状态文件缺 → —（不冒充在线）
    fs.writeFileSync(path.join(tmp, 'platform-truth-dy.json'), JSON.stringify({ checked_at: '2026-12-18 08:20:00', http_ok: false, accounts: { hankal: 'fail' } }))
    fs.rmSync(path.join(tmp, 'platform-truth-xhs.json'))
    const acc2 = buildAdmin('accounts', '2026-12-18')
    const rowOf2 = p => acc2.rows.find(r => r[0] === p)
    eq('负例 抖音读失败 → 读不到（时刻）', rowOf2('抖音') && rowOf2('抖音')[7], '读不到（2026-12-18 08:20:00）')
    eq('负例 小红书状态文件缺 → —', rowOf2('小红书') && rowOf2('小红书')[7], '—')
    const ck2 = buildAdmin('checkup', '2026-12-18')
    const ckRow2 = kw => ck2.rows.find(r => String(r[0]).includes(kw))
    eq('负例 账号体检 抖音读失败 → 读不到', ckRow2('抖音号') && ckRow2('抖音号')[1], '读不到')
  } finally {
    if (oldDir === undefined) delete process.env.SMP_TRUTH_STATE_DIR
    else process.env.SMP_TRUTH_STATE_DIR = oldDir
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  if (fails.length) { console.error('SELFTEST FAIL：' + fails.join('；')); process.exit(1) }
  console.log('SELFTEST PASS：账号管理/体检 抖音·小红书登录态走 platform-truth 实读（在线（时刻））；正例 2＋负例 7（http_ok=false/accounts fail/缺 accounts/缺 http_ok/空对象/读失败/文件缺）全过')
  process.exit(0)
}
