// 只读数据源：所有数据只从盘上文件读，本文件不含任何平台请求。
// 每个读数都带「文件路径 + 读取时刻」，供前端落来源；读不到就返回 {ok:false}，由上层显示「待接」。
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execSync } from 'node:child_process'
import crypto from 'node:crypto'

export const ROOT = '/srv/media'
const OPS = path.join(ROOT, '运营指挥部')
const TECH = path.join(ROOT, '技术部门')

let readCount = 0

function bj(d = new Date()) {
  return new Date(d.getTime() + 8 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19)
}
function stamp() {
  return bj()
}

export function src(rel, extra = {}) {
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel)
  let mtime = null
  try { mtime = bj(fs.statSync(abs).mtime) } catch { }
  return { path: path.relative(ROOT, abs), mtime, read_at: stamp(), ...extra }
}

export function readJson(rel) {
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel)
  try {
    readCount++
    const t = fs.readFileSync(abs, 'utf8')
    return { ok: true, data: JSON.parse(t), source: src(abs) }
  } catch (e) {
    return { ok: false, error: `${e.code || e.name}: ${e.message}`.slice(0, 160), source: src(abs) }
  }
}

// 数据分析·历史洞察（COO 2026-12-20 08:55）：只读数据分析部门产出的
// `运营指挥部/数据/文章表现-<date>.json`。文件缺失 ⇒ exists:false（页面显示「今日分析未生成」）；
// 坏 JSON ⇒ ok:false/读不到；不调模型、不现算任何数字，文件内容原样交给前端。
const ANALYSIS_DIR = process.env.SMP_HISTORY_DIR || path.join(ROOT, '运营指挥部', '数据')

export function readHistoryInsights(date) {
  const fn = `文章表现-${date}.json`
  const abs = path.join(ANALYSIS_DIR, fn)
  const r = readJson(abs)
  if (!r.ok) {
    const exists = fs.existsSync(abs)
    if (!exists) {
      return { ok: true, exists: false, date, message: '今日分析未生成', source: src(abs) }
    }
    return { ok: false, exists: true, date, message: '读不到', error: r.error, source: r.source }
  }
  const d = r.data && typeof r.data === 'object' ? r.data : {}
  return {
    ok: true, exists: true, date,
    data_date: d.date || d.data_date || date,
    generated_at: d.generated_at || null,
    read_at: stamp(),
    source: r.source,
    data: d,
  }
}

// 流量分析（老板 2026-12-20 15:10；需求 技术部门/需求-流量分析-20261220.md）：
// 只读数据分析部门产出的 `运营指挥部/数据/流量分析-<date>.json`。缺文件 ⇒ exists:false
// （页面显示「今日流量分析未生成」）；坏 JSON ⇒ ok:false/读不到；不调模型、不现算、不直连平台。
const TRAFFIC_DIR = process.env.SMP_TRAFFIC_DIR || ANALYSIS_DIR

// 流量目标（COO 2026-12-21 定稿；规范-流量目标设计-2026-12-21.md）：
// 单一事实源 `运营指挥部/数据/流量目标.json`，只读；校验门是 运营指挥部/tools/goal-gate.py。
// 这里只做展示层派生（日目标/周目标/本周累计/达成率/待基线清单），读不到一律 null，不落 0。
const GOALS_FILE = process.env.SMP_GOALS_FILE || path.join(ROOT, '运营指挥部', '数据', '流量目标.json')

function _numOrNull(v) {
  if (typeof v === 'boolean' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
function _isNumStrict(v) { return typeof v === 'number' && Number.isFinite(v) }
function _weekRange(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''))
  if (!m) return null
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3])
  const dow = new Date(t).getUTCDay()
  const off = (dow + 6) % 7   // 周一=0
  const fmt = ms => new Date(ms).toISOString().slice(0, 10)
  return { from: fmt(t - off * 86400000), to: fmt(t + (6 - off) * 86400000) }
}
function _weekActualFromTrend(trend, account, metric, wr) {
  if (!wr || !Array.isArray(trend)) return null
  const usePlays = /播放/.test(String(metric || ''))
  const key = usePlays ? 'plays' : 'reads'
  let any = false, sum = 0
  for (const t of trend) {
    if (!t || typeof t !== 'object') continue
    if (String(t.account || '') !== String(account || '')) continue
    const d = String(t.date || '')
    if (d < wr.from || d > wr.to) continue
    const v = _numOrNull(t[key])
    if (v === null) continue
    any = true
    sum += v
  }
  return any ? sum : null
}

export function readTrafficGoals(trafficData = null) {
  const abs = GOALS_FILE
  if (!fs.existsSync(abs)) {
    return { ok: false, exists: false, error: '流量目标文件不存在：运营指挥部/数据/流量目标.json',
             source: src(abs), rows: [], todos: [], coverage: null, sums: null, read_at: stamp() }
  }
  let raw, data
  try {
    raw = fs.readFileSync(abs, 'utf8')
    data = JSON.parse(raw)
  } catch (e) {
    return { ok: false, exists: true, error: ('读不到：' + (e.code || e.name || 'JSON') + ': ' + e.message).slice(0, 200),
             source: src(abs), rows: [], todos: [], coverage: null, sums: null, read_at: stamp() }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.rows)) {
    return { ok: false, exists: true, error: '流量目标文件结构不对（缺 rows 数组）',
             source: src(abs), rows: [], todos: [], coverage: null, sums: null, read_at: stamp() }
  }
  let sha16 = null
  try { sha16 = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16) } catch { }
  const wr = _weekRange(data.date)
  const rawRows = data.rows.filter(r => r && typeof r === 'object')
  const trend = trafficData && Array.isArray(trafficData.trend) ? trafficData.trend : []
  const rows = rawRows.map(r => {
    const b = (r.baseline && typeof r.baseline === 'object') ? r.baseline : {}
    const target = _isNumStrict(r.target) ? r.target : null
    const pending = String(r.status || '') === '待基线' || target === null
    const lv = String(r.level || '')
    let dailyTarget = null
    if (!pending && target !== null && (lv === 'L0-T' || lv === 'L1' || lv === 'L2')) dailyTarget = Math.round(target / 30)
    const weeklyTarget = (!pending && target !== null && (lv === 'L0-T' || lv === 'L1' || lv === 'L2')) ? Math.round(target / 30 * 7) : null
    return {
      ...r,
      is_pending: pending,
      daily_target: dailyTarget,
      weekly_target: weeklyTarget,
      week_actual: null,
      achieve_pct: null,
      data_date: (String(b.read_at || '').slice(0, 10)) || String(data.date || '') || null,
    }
  })
  // 本周累计（仅 L0-T/L1/L2；来自 流量分析.trend 当周周一至周日；没数据保持 null=读不到，不落 0）
  for (const r of rows) {
    if (r.level === 'L2' && !r.is_pending) {
      r.week_actual = _weekActualFromTrend(trend, r.account, r.metric, wr)
    }
  }
  for (const r of rows) {
    if (r.level !== 'L1' || r.is_pending) continue
    const accs = rows.filter(x => x.level === 'L2' && String(x.platform) === String(r.platform))
    const vals = accs.map(x => x.week_actual)
    r.week_actual = (vals.length && vals.every(v => v !== null)) ? vals.reduce((a, b) => a + b, 0) : null
  }
  const l0t = rows.find(r => r.level === 'L0-T')
  for (const r of rows) {
    if (r.level === 'L0-T' && !r.is_pending) {
      const plats = rows.filter(x => x.level === 'L1' && !x.is_pending)
      const vals = plats.map(x => x.week_actual)
      r.week_actual = (vals.length && vals.every(v => v !== null)) ? vals.reduce((a, b) => a + b, 0) : null
    }
    if (r.week_actual !== null && r.weekly_target) {
      r.achieve_pct = Math.round((r.week_actual / r.weekly_target) * 1000) / 10
    }
  }
  const l2 = rows.filter(r => r.level === 'L2')
  const l1 = rows.filter(r => r.level === 'L1')
  const accounts = l2.reduce((s, r) => s + (_isNumStrict(r.target) ? r.target : 0), 0)
  const platforms = l1.reduce((s, r) => s + (_isNumStrict(r.target) ? r.target : 0), 0)
  const total = l0t && _isNumStrict(l0t.target) ? l0t.target : null
  const sums = {
    accounts, platforms, total,
    equal: total !== null && accounts === platforms && platforms === total,
    pending_accounts: l2.filter(r => r.is_pending).length,
    pending_platforms: l1.filter(r => r.is_pending).length,
  }
  const readableAccounts = l2.filter(r => !r.is_pending).length
  const coverage = { readable: readableAccounts, total: l2.length,
                     text: `${readableAccounts}/${l2.length}` }
  const todos = rows.filter(r => r.is_pending && (r.level === 'L1' || r.level === 'L2')).map(r => ({
    level: r.level, platform: r.platform, account: r.account, metric: r.metric,
    owner: r.owner, reason: r.note || ((r.baseline || {}).source || '') || r.formula || '待基线',
    formula: r.formula || '',
  }))
  const ok = sums.equal
  return {
    ok, exists: true, error: ok ? null : `合计不相等：Σ账号=${accounts} Σ平台=${platforms} L0-T=${total}`,
    date: data.date || null,
    version: data.version || null,
    window: data.window || null,
    baseline_window: data.baseline_window || null,
    week_range: wr,
    note: data.note || '',
    totals: data.totals || {},
    rows, todos, coverage, sums,
    source: { ...src(abs), sha16 },
    read_at: stamp(),
  }
}

export function readTrafficAnalysis(date) {
  const fn = `流量分析-${date}.json`
  const abs = path.join(TRAFFIC_DIR, fn)
  const r = readJson(abs)
  if (!r.ok) {
    const exists = fs.existsSync(abs)
    const goals = readTrafficGoals(null)
    if (!exists) {
      return { ok: true, exists: false, date, message: '今日流量分析未生成', source: src(abs), goals }
    }
    return { ok: false, exists: true, date, message: '读不到', error: r.error, source: r.source, goals }
  }
  const d = (r.data && typeof r.data === 'object' && !Array.isArray(r.data)) ? r.data : {}
  return {
    ok: true, exists: true, date,
    data_date: d.date || date,
    generated_at: d.generated_at || null,
    read_at: stamp(),
    source: r.source,
    data: d,
    goals: readTrafficGoals(d),
  }
}

export function readText(rel) {
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel)
  try {
    readCount++
    return { ok: true, data: fs.readFileSync(abs, 'utf8'), source: src(abs) }
  } catch (e) {
    return { ok: false, error: `${e.code || e.name}: ${e.message}`.slice(0, 160), source: src(abs) }
  }
}

export function listDir(rel, suffix = '.json') {
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel)
  try {
    return fs.readdirSync(abs).filter(f => f.endsWith(suffix) && !f.includes('.bak')).sort()
  } catch {
    return []
  }
}

// T-075（COO 2026-12-14 12:3x）：**收单口径只有一份实现**——放行/ 下所有日期目录里
// 「单内 date 是这一天」的单（目录名是这天、date 是别天的也收，交给上层判已改期）。
// 旧代码只扫 放行/<date>/ ⇒ 12-14 的 21:00 公众号（单躺在 12-13 目录）扫不到，页面判「缺 1」，
// 而完成门已按单内 date 收进（T-073）⇒ 12-13 台次 14 ≠ 门判 13、12-14 缺 1，两处都是这一处病灶。
// 现在判据直接调 slot-publish-gate.py --orders-json（单一实现），node 侧不再自己写一遍。
const GATE_PY = path.join(OPS, 'tools', 'slot-publish-gate.py')
const ordersCache = new Map()      // date -> {at, data}

function readOrdersViaGate(date) {
  const hit = ordersCache.get(date)
  if (hit && Date.now() - hit.at < 15000) return hit.data      // 15 秒内复用：一页要读好几次
  let data = null
  try {
    const out = execSync(`python3 ${JSON.stringify(GATE_PY)} --orders-json --date ${JSON.stringify(String(date))}`,
      { encoding: 'utf8', timeout: 20000, maxBuffer: 8 << 20 })
    const j = JSON.parse(out)
    data = { ok: true, list: Array.isArray(j.orders) ? j.orders : [],
             moved: Array.isArray(j.moved) ? j.moved : [] }
  } catch (e) {
    data = { ok: false, err: String((e && e.message) || e).slice(0, 160), list: [], moved: [] }
  }
  ordersCache.set(date, { at: Date.now(), data })
  return data
}

export function readOrders(date) {
  const g = readOrdersViaGate(date)
  const out = []
  // T-075 补（12:5x）：完成门已经把「单内 date 是别的日子」的档放进 moved 里。
  // 这里必须把它们也带上（带 __moved_to 标记），否则上层看不见这张单，
  // 21:00 那档就会退回「缺稿」——正是老板要看到的那个假数。
  for (const it of g.list) {
    const rel = it.path
    const o = it.order
    o.__path = rel
    o.__source = src(rel)
    o.__dir = it.dir
    out.push(o)
  }
  out.sort((a, b) => String(a.slot).localeCompare(String(b.slot)))
  return {
    date, orders: out,
    // 已改到别的日子的档（排期行还在今天）：页面据此判「已改期」，不当缺稿
    moved: g.moved || [],
    dir_source: src(path.join('运营指挥部', '放行', String(date)), {
      via: 'slot-publish-gate.py --orders-json（收单口径单一实现，T-075）',
      gate_ok: g.ok, gate_err: g.ok ? null : g.err,
    }),
  }
}

export function readReadings(date) {
  const rel = `数据/读数-${date}.json`
  const r = readJson(rel)
  if (!r.ok) return { ok: false, date, source: r.source, error: r.error, rows: [] }
  const rows = Array.isArray(r.data) ? r.data : (r.data.items || [])
  return { ok: true, date, rows, source: r.source }
}

export function readSchedule(date) {
  // 台次表**按表头认列**（COO 2026-12-12 16:5x 报「首页台次 16 ≠ 门判 9」时一并修掉的根因之一）：
  // 旧实现写死 cells[1]＝时刻、cells[2]＝平台·账号，而排期里还有「时刻｜标题｜字数｜正文 sha」
  // 那种表（12-12 第二节），于是**四篇标题被当成四档台次**算第二遍，页面上头条 06:05/06:35/07:05/07:35
  // 各出现两行。现在：表里必须同时有「时刻/窗口」列与「平台/账号」列才当台次表，否则整张跳过。
  // 12-13 起表头又改成 `| # | 时刻／窗口 | 账号 | …`（多一列 #、时刻列带窗口），也一并支持：
  // 窗口写法 `12:10–13:10` 取起点为台次时刻、窗尾存 win_end；「不定时」行留 untimed 标记（不计台次）。
  const rel = `运营指挥部/排期-${date}.md`
  const r = readText(rel)
  if (!r.ok) return { ok: false, date, source: r.source, error: r.error, rows: [] }
  const RE_TIME = /时刻|窗口/
  const RE_PLAT = /平台|账号/
  const RE_WIN = /建箱窗/
  const RE_WHO = /谁发|谁点|发布方式/
  const RE_GENRE = /体裁/
  const RE_NOTE = /备注/
  const rows = []
  let cols = null
  const pad = n => String(n).padStart(2, '0')
  for (const line of r.data.split('\n')) {
    if (!line.trim().startsWith('|')) { cols = null; continue }   // 空行／非表行 ⇒ 换表，重新认表头
    const inner = line.split('|').slice(1, -1).map(s => s.trim())
    if (!cols) {
      const ti = inner.findIndex(c => RE_TIME.test(c))
      const piPlat = inner.findIndex(c => /平台/.test(c))
      const piAcct = inner.findIndex(c => /账号/.test(c))
      const piBoth = inner.findIndex(c => /平台.*账号|账号.*平台/.test(c))
      // 三种写法都要认（排期改过两次）：
      //   A 「平台·账号」一列（12-12 及以前）⇒ 取该列、按 · 拆
      //   B 「平台」＋「账号」两列              ⇒ 分别取
      //   C 只有「账号」一列（12-13）           ⇒ 平台留空，由账号名推（hankal→头条，PLAT() 已认）
      let mode = null, pi = -1, ai = -1
      if (piBoth >= 0) { mode = 'split'; pi = piBoth }
      else if (piPlat >= 0 && piAcct >= 0 && piAcct !== piPlat) { mode = 'two'; pi = piPlat; ai = piAcct }
      else if (piPlat >= 0) { mode = 'plat'; pi = piPlat }
      else if (piAcct >= 0) { mode = 'acct'; ai = piAcct }
      if (ti >= 0 && mode) {
        cols = {
          ti, pi, ai, mode,
          wi: inner.findIndex(c => RE_WIN.test(c)),
          hi: inner.findIndex(c => RE_WHO.test(c)),
          gi: inner.findIndex(c => RE_GENRE.test(c)),
          ni: inner.findIndex(c => RE_NOTE.test(c)),
          n: inner.length,
        }
      }
      continue
    }
    if (inner.length !== cols.n) continue
    const pick = i => (i >= 0 ? String(inner[i] || '').trim() : '')
    let t = pick(cols.ti).replace(/[*`~]/g, '').trim()
    let winEnd = ''
    const wm = /^(\d{1,2})[:：](\d{2})\s*[-–—~～]\s*(\d{1,2})[:：](\d{2})$/.exec(t)
    if (wm) { winEnd = `${pad(wm[3])}:${wm[4]}`; t = `${pad(wm[1])}:${wm[2]}` }
    const untimed = /不定时|随时|不定期|^[—-]$/.test(t)
    if (!untimed && !/^\d{1,2}[:：]\d{2}$/.test(t)) continue
    const platCell = pick(cols.pi)
    let platform = '', account = ''
    if (cols.mode === 'split') {
      const parts = platCell.split('·')
      platform = /头条|快手|公众号|小红书|抖音/.test(parts[0]) ? parts[0].trim() : ''
      account = (parts.length > 1 ? parts.slice(1).join('·') : parts[0]).trim()
    } else if (cols.mode === 'two' || cols.mode === 'acct') {
      platform = cols.mode === 'two' ? platCell.trim() : ''
      account = pick(cols.ai).trim()
    } else {                     // 'plat'
      platform = platCell.trim()
    }
    rows.push({
      time: untimed ? '不定时' : t.replace('：', ':'),
      win_end: winEnd,
      untimed,
      platform, account,
      genre: pick(cols.gi),
      who: pick(cols.hi),
      window: pick(cols.wi),
      note: pick(cols.ni),
      raw: line.trim(),
    })
  }
  return { ok: true, date, rows, source: r.source }
}

export function readG29() {
  const r = readJson('技术部门/state/g29-liveness.json')
  if (!r.ok) return { ok: false, source: r.source, error: r.error, items: {} }
  return { ok: true, source: r.source, date: r.data.date, items: r.data.items || {} }
}

export function readComments(date) {
  // 评论抓取件（T-061）：运营指挥部/state/comments-<date>.json。只读盘上文件，本文件不请求平台。
  // 没有这个文件 ≠ 「今天没有评论」——上层必须显示「还没抓 / 读不到」，不许落 0。
  const r = readJson(`运营指挥部/state/comments-${date}.json`)
  if (!r.ok) return { ok: false, source: r.source, error: r.error, data: null }
  return { ok: true, source: r.source, data: r.data }
}

export function readCommentsHistory(beforeDate, days = 14) {
  // 往回扫 state/comments-*.json，给「连续零回复天数」用。返回 [{date, items}]，日期倒序。
  const out = []
  const dir = path.join(OPS, 'state')
  let names = []
  try { names = fs.readdirSync(dir).filter(f => /^comments-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse() } catch { return out }
  for (const f of names) {
    const d = f.slice('comments-'.length, -'.json'.length)
    if (d > String(beforeDate)) continue
    const r = readJson(`运营指挥部/state/${f}`)
    if (!r.ok) continue
    out.push({ date: d, at: r.data.at || null, items: r.data.items || {}, source: r.source })
    if (out.length >= days) break
  }
  return out
}

export function readCommentOutbox(date) {
  // 互动待发箱（T-140）：运营指挥部/state/comment-outbox/<date>.jsonl（append-only，同 id 多行取最后一条）。
  // 只读盘上文件，不直连平台、不发 POST。缺文件 => ok:false「读不到」；空文件 => ok:true rows:[]（已读过、确无入箱）。
  const base = process.env.SMP_COMMENT_OUTBOX_DIR || path.join(OPS, 'state', 'comment-outbox')
  const abs = path.join(base, `${date}.jsonl`)
  let txt = ''
  try {
    txt = fs.readFileSync(abs, 'utf8')
  } catch (e) {
    return { ok: false, error: `${e.code || e.name}: ${e.message}`.slice(0, 160), source: src(abs), rows: [], bad_lines: 0 }
  }
  const byId = new Map()
  const order = []
  let bad = 0
  for (const ln of txt.split('\n')) {
    const t = ln.trim()
    if (!t) continue
    let r
    try { r = JSON.parse(t) } catch { bad++; continue }
    if (!r || typeof r !== 'object') { bad++; continue }
    const id = String(r.id || '')
    if (!id) { bad++; continue }
    if (!byId.has(id)) order.push(id)
    byId.set(id, r)
  }
  const rows = order.map(id => byId.get(id))
  return { ok: true, error: '', source: src(abs), rows, bad_lines: bad }
}

export function readAltAccounts() {
  // 我方小号名单（不计入回复率）：state/comment-alt-accounts.json {accounts:[名…], note:"…"}。
  // 没有这个文件时**明确返回「未配置」**，由上层写出来，不默默按「没有小号」处理。
  const r = readJson('运营指挥部/state/comment-alt-accounts.json')
  if (!r.ok) return { ok: false, source: r.source, list: [], error: r.error }
  const list = Array.isArray(r.data.accounts) ? r.data.accounts.map(x => String(x)) : []
  return { ok: true, source: r.source, list, note: r.data.note || '' }
}

export function readTodayList() {
  // 当日「作品管理列表」现读（T-058／COO 2026-12-12 18:1x）：比 数据/读数-<date>.json 新，
  // 结构 {at, accounts:{main:{name,works:[{gid,show,read,like,comment,status,published_at}]}, hankle:{…}}}。
  // 只在 at 属于请求日时才算「当日现读」，否则不当当日用（不拿昨天的现读充今天）。
  const r = readJson('运营指挥部/state/today-list-read.json')
  if (!r.ok) return { ok: false, source: r.source, error: r.error, at: null, accounts: {} }
  return { ok: true, source: r.source, at: r.data.at || null, accounts: r.data.accounts || {} }
}

export function readKsStats(date) {
  const r = readJson(`运营指挥部/state/ks-stats-${date}.json`)
  if (!r.ok) return { ok: false, source: r.source, error: r.error, items: {}, at: null }
  return { ok: true, source: r.source, at: r.data.at || null, items: r.data.items || {} }
}

export function readAccountFacts() {
  const r = readJson('运营指挥部/state/account-facts.json')
  if (!r.ok) return { ok: false, source: r.source, error: r.error, fans: {}, at: null, pending: {} }
  return {
    ok: true, source: r.source, at: r.data.at || null,
    fans: r.data.fans || {}, note: r.data.note || '',
    fans_by: r.data.fans_by || '', pending: r.data.pending || {},
  }
}

export function readMoneySnapshot() {
  const r = readJson('运营指挥部/state/money-snapshot.json')
  if (!r.ok) return { ok: false, source: r.source, error: r.error, last: null }
  const items = Array.isArray(r.data.items) ? r.data.items : []
  return { ok: true, source: r.source, last: items.length ? items[items.length - 1] : null, items }
}

export function readDoneWatch(date) {
  const r = readJson(`运营指挥部/state/done-watch-${date}.json`)
  if (!r.ok) return { ok: false, source: r.source, error: r.error, states: {} }
  return { ok: true, source: r.source, checked_at: r.data.checked_at, states: r.data.states || {} }
}

export function readTruth(plat) {
  const rel = `运营指挥部/state/platform-truth-${plat}.json`
  const r = readJson(rel)
  if (!r.ok) return { ok: false, platform: plat, source: r.source, error: r.error, items: [] }
  return { ok: true, platform: plat, source: r.source, data: r.data, items: r.data.items || [] }
}

export function readDailyCsv() {
  const rel = '数据分析/data/daily.csv'
  const r = readText(rel)
  if (!r.ok) return { ok: false, source: r.source, error: r.error, rows: [] }
  const lines = r.data.split('\n').filter(Boolean)
  const head = lines[0].split(',').map(s => s.replace(/^"|"$/g, ''))
  const rows = []
  for (const line of lines.slice(1)) {
    const cells = []
    let cur = '', q = false
    for (const ch of line) {
      if (ch === '"') { q = !q; continue }
      if (ch === ',' && !q) { cells.push(cur); cur = ''; continue }
      cur += ch
    }
    cells.push(cur)
    const o = {}
    head.forEach((h, i) => o[h] = (cells[i] ?? '').trim())
    rows.push(o)
  }
  return { ok: true, source: r.source, rows }
}

export function readMoney() {
  const r = readJson('运营指挥部/state/钱-目标.json')
  if (!r.ok) return { ok: false, source: r.source, error: r.error }
  return { ok: true, source: r.source, data: r.data }
}

export function readResources() {
  const out = { read_at: stamp(), cpu: null, mem: null, disk: null, chrome: null, source: { path: '/proc/*, df -k, /proc/*/exe', read_at: stamp() } }
  try {
    const load = fs.readFileSync('/proc/loadavg', 'utf8').trim().split(/\s+/)
    out.cpu = { load1: Number(load[0]), cores: os.cpus().length }
  } catch (e) { out.cpu = null }
  try {
    const mi = fs.readFileSync('/proc/meminfo', 'utf8')
    const g = k => Number((mi.match(new RegExp('^' + k + ':\\s+(\\d+) kB', 'm')) || [])[1])
    out.mem = { total_mb: Math.round(g('MemTotal') / 1024), avail_mb: Math.round(g('MemAvailable') / 1024) }
  } catch { out.mem = null }
  try {
    const df = execSync('df -k /srv/media', { timeout: 3000 }).toString().trim().split('\n').pop().split(/\s+/)
    out.disk = { total_mb: Math.round(Number(df[1]) / 1024), used_mb: Math.round(Number(df[2]) / 1024), used_pct: df[4] }
  } catch { out.disk = null }
  try {
    const pids = fs.readdirSync('/proc').filter(p => /^\d+$/.test(p))
    let n = 0
    for (const pid of pids) {
      try {
        const exe = fs.readlinkSync(`/proc/${pid}/exe`)
        if (exe.includes('ms-playwright') && exe.endsWith('/chrome')) n++
      } catch { }
    }
    out.chrome = n
  } catch { out.chrome = null }
  return out
}

export function availableDates() {
  try {
    return fs.readdirSync(path.join(OPS, '放行')).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()
  } catch {
    return []
  }
}

export function stats() {
  return { reads: readCount, at: stamp() }
}

// ---------------- 定时发布管理（COO 2026-12-08 10:0x） ----------------
// 抓 crontab 里与发布相关的 8 条，并带「今日结果」。结果只从日志/状态文件读，不猜。
const CRON_WATCH = [
  { id: 'tt-autopub', pattern: 'tt-autopub.py', label: '头条 autopub（微头条建箱＋发布）', log: '运营指挥部/state/tt-autopub.cron.log' },
  { id: 'publish-sync', pattern: 'publish-sync.py --auto', label: '发布态回写（publish-sync --auto）', log: '运营指挥部/state/publish-sync.log' },
  { id: 'blind-auto', pattern: 'blind-publish-watch.py --auto', label: '盲发判定（--auto --both）', log: '运营指挥部/state/blind-publish-watch.log' },
  { id: 'blind-scan', pattern: 'blind-publish-watch.py --scan', label: '盲发扫描（每小时）', log: '运营指挥部/state/blind-publish-scan.log' },
  { id: 'slot-ready', pattern: 'slot-ready-gate.py', label: '档前就绪门（slot-ready-gate）', log: '运营指挥部/state/slot-ready-gate.log' },
  { id: 'gzh-truth', pattern: 'gzh-truth.py', label: '公众号平台真值（gzh-truth）', log: '运营指挥部/state/gzh-truth.cron.log' },
  { id: 'g29', pattern: 'post-publish-liveness.py', label: 'G29 发后存活复查', log: '技术部门/state/g29-liveness.cron.log' },
  { id: 'receipt', pattern: 'receipt-watch.sh', label: '预览回执哨兵（22:35）', log: '运营指挥部/state/receipt-watch.log' },
]

export function readCrons(date) {
  let lines = []
  try { lines = execSync('crontab -l', { timeout: 3000 }).toString().split('\n') } catch { lines = [] }
  const today = date || bj().slice(0, 10)
  const out = CRON_WATCH.map(w => {
    const line = lines.find(l => l.includes(w.pattern) && !l.trim().startsWith('#')) || ''
    const t = readText(w.log)
    let lastLine = '', lastAt = null, lastAtOverride = null
    if (t.ok) {
      const ls = t.data.split('\n')
      // ① 最后一条带时间戳的日志行
      let best = { at: '', text: '' }
      for (let i = ls.length - 1; i >= 0; i--) {
        const m = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\s+(.*)$/.exec(ls[i])
        if (m) { best = { at: m[1], text: ls[i].trim() }; break }
      }
      // ② 文件末尾若是 JSON 块，取它的 read_at/http_ok（比「早先一条 FAIL」更接近现状）
      let j = -1
      for (let i = ls.length - 1; i >= 0; i--) { if (ls[i].trim() === '}') { j = i; break } }
      if (j > 0) {
        let k = j
        while (k >= 0 && ls[k].trim() !== '{') k--
        if (k >= 0) {
          try {
            const obj = JSON.parse(ls.slice(k, j + 1).join('\n'))
            const at = obj.read_at || obj.checked_at || ''
            if (at && at >= best.at) {
              const okk = obj.http_ok ?? obj.ok
              best = { at, text: `${at} ${okk === undefined ? '' : (okk ? 'http_ok=true' : 'http_ok=false')} ${obj.error ? '｜' + obj.error : ''}`.trim() }
            }
          } catch { }
        }
      }
      lastLine = (best.text || (ls.filter(Boolean).pop() || '').trim()).slice(0, 220)
      if (best.at) lastAtOverride = best.at
      lastAt = lastAtOverride || t.source.mtime
    }
    return {
      id: w.id, label: w.label, cron: line.replace(/^[^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ /, '').slice(0, 90) || '（crontab 里没找到）',
      present: !!line, log: w.log, last_at: lastAt, today_result: lastLine || '今日无记录',
      result_tone: !t.ok ? 'na' : /FAIL|Traceback|ERROR|读不到|告警/.test(lastLine) ? 'bad' : /PASS|成功|OK|rc=0/.test(lastLine) ? 'ok' : 'wait',
      source: t.source,
    }
  })
  return { date: today, crons: out, read_at: stamp(), source: { path: 'crontab -l', read_at: stamp() } }
}

// ---------------- 通知模板（晨报／复盘／就绪清单） ----------------
const TPL_PATH = path.join(TECH, 'self-media-platform', 'data', 'templates.json')
const TPL_DEFAULTS = {
  morning_gate: {
    title: '晨报 05:55（门控版）', cron_at: '05:55', to: 'COO',
    body: '【晨报门控】{{date}} 05:55\n- 就绪清单：{{ready}}\n- 缺稿：{{missing}}\n- 箱未建：{{not_boxed}}\n- 登录态：{{login}}\n- 磁盘：{{disk}}\n判定：{{verdict}}（不通过不发正式晨报）',
  },
  morning_boss: {
    title: '晨报 09:05（老板版）', cron_at: '09:05', to: '老板',
    body: '【今日安排】{{date}}\n{{slots}}\n\n要点：{{notes}}',
  },
  review: {
    title: '复盘 20:55', cron_at: '20:55', to: '飞书群',
    body: '【复盘】{{date}} 20:55\n- 实发：{{published}}\n- 退回／下架：{{back}}\n- 题-钱归因：{{topic_money}}\n- 今日教训：{{lessons}}',
  },
  readiness: {
    title: '次日就绪清单 22:30', cron_at: '22:30', to: '飞书群',
    body: '【明日就绪】{{date}}\n{{slots}}\n门控自检：{{gates}}\n预览回执：{{receipt}}',
  },
}
const PLACEHOLDERS = ['date', 'ready', 'missing', 'not_boxed', 'login', 'disk', 'verdict', 'slots', 'notes', 'published', 'back', 'topic_money', 'lessons', 'gates', 'receipt']

export function readTemplates() {
  const r = readJson(TPL_PATH)
  const data = r.ok ? r.data : { templates: TPL_DEFAULTS, updated_at: null, updated_by: null }
  if (!data.templates) data.templates = TPL_DEFAULTS
  return { ok: true, templates: data.templates, updated_at: data.updated_at || null, updated_by: data.updated_by || null, placeholders: PLACEHOLDERS, source: src(TPL_PATH), exists: r.ok }
}

export function writeTemplates(templates, who) {
  const dir = path.dirname(TPL_PATH)
  fs.mkdirSync(dir, { recursive: true })
  const payload = { templates, updated_at: bj(), updated_by: who || '页面编辑' }
  const tmp = TPL_PATH + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 1), 'utf8')
  fs.renameSync(tmp, TPL_PATH)
  return { ok: true, ...payload, source: src(TPL_PATH) }
}

// ---------------- 选题池（落盘后的池子才给页面用） ----------------
// 旧「上头条聊热点」活动节点读法：state/hot-topics-<date>.json 仍按原样保留给别的用途，
// /api/topics 不再读它（2026-12-15 COO 令：页面读的是各平台爆款池）。
export function readHotTopics(date) {
  const rel = `运营指挥部/state/hot-topics-${date}.json`
  const r = readJson(rel)
  if (!r.ok) return { ok: false, date, missing: true, nodes: [], error: r.error, source: r.source }
  const nodes = Array.isArray(r.data.nodes) ? r.data.nodes : []
  return { ok: true, date, nodes, read_at: r.data.read_at || null, count: r.data.count ?? nodes.length, source: r.source }
}

const TOPIC_PLATFORMS = [
  { platform: 'tt', label: '头条' },
  { platform: 'ks', label: '快手' },
  { platform: 'gzh', label: '公众号' },
  { platform: 'dy', label: '抖音' },
  { platform: 'xhs', label: '小红书' },
]

function readXhsTopicFallback(date) {
  const dir = path.join(OPS, '选题池')
  let names = []
  try {
    names = fs.readdirSync(dir)
      .filter(f => /^xhs-.+\.json$/.test(f) && !f.includes('.bak') && f.endsWith(`-${date}.json`))
      .sort()
  } catch { return null }
  if (!names.length) return null
  const parts = names.map(fn => ({ fn, r: readJson(`运营指挥部/选题池/${fn}`) })).filter(x => x.r.ok)
  if (!parts.length) return null
  const items = []
  const fetched = []
  for (const { fn, r } of parts) {
    const data = r.data || {}
    const fileLane = fn.replace(/^xhs-/, '').replace(new RegExp(`-${date}\\.json$`), '')
    const groupName = fileLane || data.lane || data.account_display_name || data.account || '小红书'
    for (const it of (Array.isArray(data.items) ? data.items : [])) {
      if (!it || typeof it !== 'object') continue
      items.push({
        ...it,
        group: it.group || groupName,
        account: it.account || groupName,
        platform: 'xhs',
      })
    }
    if (data.updated_at) fetched.push(String(data.updated_at))
  }
  const sourceList = parts.map(x => x.r.source)
  const latestSource = sourceList.slice().sort((a, b) => String(b.mtime || '').localeCompare(String(a.mtime || '')))[0] || sourceList[0]
  return {
    source: {
      ...latestSource,
      path: sourceList.map(s => s.path).join('｜'),
      read_at: latestSource.read_at,
    },
    data: {
      date,
      fetched_at: fetched.sort().slice(-1)[0] || null,
      items,
      groups: [],
      note: '小红书候选池（按赛道合并，来自 xhs-*-<date>.json）',
    },
  }
}

function topicDateMs(s) {
  if (!s) return null
  const t = String(s).trim().replace(' ', 'T')
  const d = new Date(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(t) ? t : `${t}+08:00`)
  return Number.isNaN(d.getTime()) ? null : d.getTime()
}

function topicStale(data, source) {
  const fetched = data && data.fetched_at ? String(data.fetched_at) : null
  const ms = topicDateMs(fetched) ?? topicDateMs(source && source.mtime)
  if (ms == null) return { hours: null, expired: false, limit_hours: 24, base: null }
  const hours = Math.max(0, (Date.now() - ms) / 3600000)
  const rounded = Number(hours.toFixed(2))
  return { hours: rounded, expired: hours > 24, limit_hours: 24, base: fetched ? 'fetched_at' : 'mtime' }
}

function topicGroups(data) {
  const items = Array.isArray(data.items) ? data.items : []
  const order = []
  const byName = new Map()
  const add = (name) => {
    const key = name || '未分组'
    if (!byName.has(key)) { byName.set(key, []); order.push(key) }
    return byName.get(key)
  }
  for (const g of (Array.isArray(data.groups) ? data.groups : [])) add(g && (g.name || g.group))
  for (const it of items) add(it && it.group).push(it)
  const row = (it) => ({
    ...it,
    rank: it.rank ?? null,
    account: it.account ?? '',
    account_type: it.account_type ?? '',
    reads: it.reads ?? null,
    likes: it.likes ?? null,
    comments: it.comments ?? null,
    published_at: it.published_at ?? '',
    score: it.score ?? null,
    url: it.url ?? '',
  })
  return order.map(name => {
    const arr = byName.get(name) || []
    return { name, count: arr.length, items: arr.map(row) }
  })
}

function topicValidationOnly(data) {
  const raw = data && data.validation_only
  const items = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) ? raw.items : [])
  return {
    count: items.length,
    note: (raw && raw.note) || '',
    items,
  }
}

function topicMissingPool(p, date, anyLoaded) {
  const where = `运营指挥部/选题池/${date}-${p.platform}.json`
  return {
    platform: p.platform,
    label: p.label,
    ok: false,
    missing: true,
    where,
    count: null,
    items: [],
    groups: [],
    validation_only: { count: 0, note: '', items: [] },
    error: anyLoaded
      ? `未接入：${p.label}爆款池没有落盘（爆款源还没接这个平台）`
      : `missing：${date} 这一天没有${p.label}选题池文件（${where} 不存在）`,
  }
}

export function readTopics(date) {
  const probe = TOPIC_PLATFORMS.map((p) => {
    const rel = `运营指挥部/选题池/${date}-${p.platform}.json`
    let r = readJson(rel)
    if (!r.ok && p.platform === 'xhs') {
      const fb = readXhsTopicFallback(date)
      if (fb) r = { ok: true, data: fb.data, source: fb.source }
    }
    return { p, rel, r }
  })
  const anyLoaded = probe.some(x => x.r.ok)
  const pools = probe.map(({ p, rel, r }) => {
    if (!r.ok) return { ...topicMissingPool(p, date, anyLoaded), source: r.source, error_detail: r.error }
    const data = r.data || {}
    const items = Array.isArray(data.items) ? data.items : []
    return {
      platform: p.platform,
      label: p.label,
      ok: true,
      date: data.date || date,
      count: items.length,
      fetched_at: data.fetched_at || null,
      stale: topicStale(data, r.source),
      source: r.source,
      groups: topicGroups(data),
      validation_only: topicValidationOnly(data),
      items,
    }
  })
  if (!anyLoaded) {
    return {
      ok: false,
      date,
      missing: true,
      count: null,
      error: `missing：${date} 这一天没有任何选题池文件（运营指挥部/选题池/${date}-{tt,ks,gzh,dy,xhs}.json 都不存在）`,
      pools,
    }
  }
  const okPools = pools.filter(p => p.ok)
  const total = okPools.reduce((a, p) => a + (p.count || 0), 0)
  const fetchedAt = okPools.map(p => p.fetched_at).filter(Boolean).sort().slice(-1)[0] || null
  return { ok: true, date, count: total, fetched_at: fetchedAt, pools }
}

// ---------------- 建箱失败（如公众号「创作来源声明」步） ----------------
export function readBuildFails(date) {
  // 建箱失败证据落在「跑建箱那天」的 证据 目录，但目标档位可能是次日；
  // 所以扫 date-1..date+1 三天，再按目录名里的目标日期归档。
  const base = date || bj().slice(0, 10)
  const days = [-1, 0, 1].map(n => {
    const d = new Date(base + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  })
  const out = []
  const dirs = []
  for (const day of days) {
    const dir = path.join(OPS, '证据', day)
    dirs.push(dir)
    let names = []
    try { names = fs.readdirSync(dir).filter(n => n.startsWith('build-')) } catch { continue }
    collectBuildFails(dir, names, out)
  }
  return { ok: true, items: out, scanned: dirs.map(d => path.relative(ROOT, d)), source: { path: dirs.map(d => path.relative(ROOT, d)).join('｜'), read_at: stamp() } }
}

function collectBuildFails(dir, names, out) {
  for (const n of names) {
    const sub = path.join(dir, n)
    let fs2 = []
    try { fs2 = fs.readdirSync(sub) } catch { continue }
    for (const f of fs2.filter(x => /^claim-fail/.test(x) && x.endsWith('.json'))) {
      const r = readJson(path.join(sub, f))
      if (!r.ok) continue
      // 目录名带目标日期：build-公众号-20261209-0600-医保目录 → target_date=2026-12-09、slot=06:00
      const dm = /(20\d{2})(\d{2})(\d{2})[-(]/.exec(n)
      const sm = /-(\d{2})(\d{2})-/.exec(n.replace(/20\d{6}/, 'YYYYMMDD').replace('YYYYMMDD', '20260101'))
      const tm = /-2026\d{4}-(\d{2})(\d{2})-/.exec(n)
      out.push({
        dir: n, file: f, ...r.data, source: r.source,
        target_date: dm ? `${dm[1]}-${dm[2]}-${dm[3]}` : null,
        slot: tm ? `${tm[1]}:${tm[2]}` : (sm ? `${sm[1]}:${sm[2]}` : null),
      })
    }
  }
}

// 头条自动发布日志（只读文本）。用于「已备稿未发」这一格判失败类别与重试次数。
// 读不到就返回 ok:false，由上层显示「待查」，不许拿空日志当「没有失败」。
export function readTtAutopubLog() {
  const rel = '运营指挥部/state/tt-autopub.log'
  const r = readText(rel)
  if (!r.ok) return { ok: false, source: r.source, error: r.error, text: '' }
  return { ok: true, source: r.source, text: r.data }
}
