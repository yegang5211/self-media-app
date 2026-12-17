// 账号发文配额唯一数据源读取/校验 + web 保存（只读盘上文件，零平台直连）。
// 数据源：运营指挥部/账号发文配额.json；写入口仅本文件的 writeAccountQuota()（index.mjs POST）。
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, src, readJson, readSchedule, readOrders } from './sources.mjs'

export const QUOTA_REL = process.env.SMP_ACCOUNT_QUOTA_FILE || '运营指挥部/账号发文配额.json'
const QUOTA_PATH = path.isAbsolute(QUOTA_REL) ? QUOTA_REL : path.join(ROOT, QUOTA_REL)
export const QUOTA_AUDIT_REL = process.env.SMP_ACCOUNT_QUOTA_AUDIT || '运营指挥部/state/账号发文配额-变更日志.jsonl'
const QUOTA_AUDIT_PATH = path.isAbsolute(QUOTA_AUDIT_REL) ? QUOTA_AUDIT_REL : path.join(ROOT, QUOTA_AUDIT_REL)
const SCHEMA_VERSION = 1
const UNITS = ['day', 'week']

function bjNow() {
  const iso = new Date(Date.now() + 8 * 3600 * 1000).toISOString()
  return {
    iso,
    date: iso.slice(0, 10),
    stamp: iso.slice(0, 19).replace('T', ' '),
    ts: iso.slice(0, 23).replace(/[-:T]/g, '').replace('.', ''),
  }
}

function validDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'))
}

function str(v, d = '') {
  return v === null || v === undefined ? d : String(v)
}

function strList(v) {
  if (Array.isArray(v)) {
    return v.map(x => (x === null || x === undefined ? '' : String(x))).filter(x => x !== '')
  }
  if (typeof v === 'string' && v.trim()) return [v]
  return []
}

function validateQuota(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) {
    return { ok: false, error: '账号发文配额.json 顶层不是对象' }
  }
  const errs = []
  if (d.schema_version !== SCHEMA_VERSION) errs.push(`schema_version 必须为 ${SCHEMA_VERSION}`)
  if (!validDate(d.effective_from)) errs.push('effective_from 缺失或不是 YYYY-MM-DD')
  if (d.default_quota !== undefined && d.default_quota !== null) {
    if (typeof d.default_quota !== 'number' || !Number.isInteger(d.default_quota) || d.default_quota < 0 || d.default_quota > 50) {
      errs.push(`default_quota 不是 0–50 整数：${JSON.stringify(d.default_quota)}`)
    }
  }
  if (!Array.isArray(d.accounts) || !d.accounts.length) {
    errs.push('accounts 缺失或不是非空数组')
  } else {
    const seen = new Set()
    d.accounts.forEach((a, i) => {
      if (!a || typeof a !== 'object' || Array.isArray(a)) { errs.push(`accounts[${i}] 不是对象`); return }
      const key = typeof a.key === 'string' ? a.key.trim() : ''
      if (!key) { errs.push(`accounts[${i}] 缺 key`); return }
      if (seen.has(key)) { errs.push(`key 重复：${key}`); return }
      seen.add(key)
      if (typeof a.quota !== 'number' || !Number.isInteger(a.quota) || a.quota < 0 || a.quota > 50) {
        errs.push(`${key} 配额不是 0–50 整数：${JSON.stringify(a.quota)}`)
      }
      if (!UNITS.includes(a.unit)) errs.push(`${key} unit 非法：${JSON.stringify(a.unit)}`)
      if (typeof a.status !== 'string' || !a.status.trim()) errs.push(`${key} status 缺失`)
    })
  }
  if (errs.length) return { ok: false, error: '配额文件非法：' + errs.slice(0, 6).join('；') }
  return { ok: true, error: '' }
}

function normAccounts(d) {
  return d.accounts.map(a => ({
    key: a.key,
    platform: str(a.platform),
    account: str(a.account),
    name: str(a.name),
    quota: a.quota,
    unit: a.unit,
    status: str(a.status),
    note: str(a.note),
    prep_time: str(a.prep_time),
    box_time: strList(a.box_time),
    publish_time: strList(a.publish_time),
  }))
}

function quotaKeyForRow(row, entries) {
  let plat = str(row && row.platform).replace(/\*\*/g, '').trim()
  const acct = str(row && row.account).replace(/\*\*/g, '').trim()
  if (!plat) {
    if (/hankle/i.test(acct) || /hankal/i.test(acct)) plat = '头条'
    else if (/公众号/.test(acct)) plat = '公众号'
    else if (/快手/.test(acct)) plat = '快手'
    else if (/小红书/.test(acct)) plat = '小红书'
    else if (/抖音/.test(acct)) plat = '抖音'
  }
  if (!plat) return null
  const cands = entries.filter(e => e.platform === plat)
  if (!cands.length) return null
  if (cands.length === 1) return cands[0].key
  const al = acct.toLowerCase()
  let hit = cands.find(e => e.account && al.includes(String(e.account).toLowerCase()))
  if (hit) return hit.key
  hit = cands.find(e => e.name && (acct.includes(e.name) || e.name.includes(acct)))
  if (hit) return hit.key
  return null
}

function countScheduled(date, entries) {
  const sch = readSchedule(date)
  let rows = null
  let source = ''
  let mode = ''
  if (sch && sch.ok && Array.isArray(sch.rows) && sch.rows.length) {
    rows = sch.rows.filter(r => !r.untimed && !/~~/.test(str(r.raw)))
    source = `运营指挥部/排期-${date}.md`
    mode = '排期'
  } else {
    const o = readOrders(date)
    if (o && Array.isArray(o.orders) && o.orders.length) {
      rows = o.orders
      source = `运营指挥部/放行/${date}/`
      mode = '放行单'
    } else if (sch && sch.ok && Array.isArray(sch.rows)) {
      rows = []
      source = `运营指挥部/排期-${date}.md`
      mode = '排期'
    } else {
      return {
        ok: false, date, mode: '', source: (sch && sch.source && sch.source.path) || null,
        error: (sch && sch.error) || '排期与放行单都读不到', counts: {},
      }
    }
  }
  const counts = {}
  for (const r of rows) {
    const k = quotaKeyForRow(r, entries)
    if (!k) continue
    counts[k] = (counts[k] || 0) + 1
  }
  return { ok: true, date, mode, source, counts }
}

export function buildAccountQuota(date) {
  const r = readJson(QUOTA_REL)
  const srcInfo = r.source || src(QUOTA_REL)
  const readAt = (srcInfo && srcInfo.read_at) || bjNow().stamp
  const base = {
    ok: false,
    error: '',
    title: '每平台账号发文配额',
    source: QUOTA_REL,
    source_info: srcInfo,
    read_at: readAt,
    schema_version: null,
    updated_at: null,
    updated_by: null,
    effective_from: null,
    default_quota: null,
    default_quota_note: '',
    rows: [],
    today: { date, ok: false, mode: null, source: null, error: null },
    foot_note: '',
  }
  if (!r.ok) {
    base.error = `读不到 ${QUOTA_REL}：${r.error || '文件读不到'}`
    return base
  }
  const v = validateQuota(r.data)
  if (!v.ok) {
    base.error = v.error
    return base
  }
  const d = r.data
  const entries = normAccounts(d)
  const today = countScheduled(date, entries)
  const rows = entries.map(e => ({
    ...e,
    unit_label: e.unit === 'week' ? '每周' : '每日',
    today_count: today.ok ? (today.counts[e.key] || 0) : null,
    today_text: today.ok ? String(today.counts[e.key] || 0) : '待接',
  }))
  return {
    ...base,
    ok: true,
    updated_at: d.updated_at || null,
    updated_by: d.updated_by || null,
    effective_from: d.effective_from,
    schema_version: d.schema_version,
    default_quota: d.default_quota === undefined ? null : d.default_quota,
    default_quota_note: d.default_quota === undefined || d.default_quota === null
      ? '默认配额未配置（未单独设置的账号按此值）'
      : `默认配额 ${d.default_quota} 篇/天（未单独设置的账号按此值）`,
    rows,
    today: {
      date, ok: today.ok, mode: today.mode || null, source: today.source || null,
      error: today.error || null,
    },
    foot_note: `生效 ${d.effective_from} 起；当日已签排期不会自动改`,
  }
}

function parseUpdates(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: '请求体必须是 JSON 对象' }
  }
  let map = null
  if (body.quotas && typeof body.quotas === 'object' && !Array.isArray(body.quotas)) {
    map = body.quotas
  } else if (Array.isArray(body.accounts) || Array.isArray(body.updates)) {
    const arr = Array.isArray(body.accounts) ? body.accounts : body.updates
    map = {}
    for (const it of arr) {
      if (!it || typeof it !== 'object' || typeof it.key !== 'string' || !it.key) {
        return { ok: false, error: 'accounts/updates 数组元素必须带 key' }
      }
      map[it.key] = it.quota !== undefined ? it.quota : it.value
    }
  } else if (!('accounts' in body) && !('schema_version' in body) && !('effective_from' in body)) {
    map = body
  } else {
    return { ok: false, error: '缺 quotas 对象（POST 只收配额更新）' }
  }
  const keys = Object.keys(map || {})
  if (!keys.length) return { ok: false, error: '没有要保存的配额' }
  return { ok: true, map, keys }
}

export function writeAccountQuota(body, date) {
  const r = readJson(QUOTA_REL)
  if (!r.ok) {
    return { ok: false, status: 200, error: `读不到 ${QUOTA_REL}：${r.error || '文件读不到'}（未写入）` }
  }
  const v = validateQuota(r.data)
  if (!v.ok) return { ok: false, status: 200, error: `${v.error}（未写入）` }
  const data = r.data
  const pu = parseUpdates(body)
  if (!pu.ok) return { ok: false, status: 400, error: pu.error }
  const byKey = new Map(data.accounts.map(a => [a.key, a]))
  const changes = []
  for (const k of pu.keys) {
    if (!byKey.has(k)) {
      return { ok: false, status: 400, error: `未知账号 key：${k}（只收已存在的 key，未写入）` }
    }
    const val = pu.map[k]
    if (typeof val !== 'number' || !Number.isInteger(val) || val < 0 || val > 50) {
      return { ok: false, status: 400, error: `配额非法：${k}=${JSON.stringify(val)}（必须整数 0–50，未写入）` }
    }
    const old = byKey.get(k).quota
    if (old !== val) changes.push({ key: k, old, new: val })
  }
  if (!changes.length) {
    const quota = buildAccountQuota(date)
    return {
      ok: true, status: 200, changed_count: 0, changes: [],
      message: '配额未变化，未写盘', effective_from: data.effective_from,
      updated_at: data.updated_at || null, updated_by: data.updated_by || null, quota,
    }
  }
  const now = bjNow()
  let backup = QUOTA_PATH + '.bak-' + now.ts
  let n = 1
  while (fs.existsSync(backup)) backup = QUOTA_PATH + '.bak-' + now.ts + '-' + (++n)
  try {
    fs.copyFileSync(QUOTA_PATH, backup)
  } catch (e) {
    return { ok: false, status: 500, error: `备份失败，未写入：${String(e.message || e).slice(0, 160)}` }
  }
  // 只改配额：顶层与账号对象都保留原字段（default_quota/prep_time/box_time/publish_time 及未知字段）
  const newData = {
    ...data,
    updated_at: now.date,
    updated_by: 'web-admin',
    effective_from: data.effective_from,
    accounts: data.accounts.map(a => {
      const ch = changes.find(c => c.key === a.key)
      return ch ? { ...a, quota: ch.new } : a
    }),
  }
  const tmp = QUOTA_PATH + '.tmp-' + process.pid + '-' + Date.now()
  try {
    const st = fs.statSync(QUOTA_PATH)
    const mode = st.mode & 0o777
    fs.writeFileSync(tmp, JSON.stringify(newData, null, 2) + '\n', { encoding: 'utf8', mode })
    fs.chmodSync(tmp, mode)
    fs.renameSync(tmp, QUOTA_PATH)
  } catch (e) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp) } catch { }
    try { fs.copyFileSync(backup, QUOTA_PATH) } catch { }
    return { ok: false, status: 500, error: `写盘失败，已从备份恢复：${String(e.message || e).slice(0, 160)}` }
  }
  try {
    fs.mkdirSync(path.dirname(QUOTA_AUDIT_PATH), { recursive: true })
    const lines = changes.map(c => JSON.stringify({
      at: now.stamp, key: c.key, old: c.old, new: c.new, by: 'web-admin',
    }))
    fs.appendFileSync(QUOTA_AUDIT_PATH, lines.join('\n') + '\n', 'utf8')
  } catch (e) {
    // 审计写不进：回滚到备份，避免「改了但没账」
    try { fs.copyFileSync(backup, QUOTA_PATH) } catch { }
    return { ok: false, status: 500, error: `变更日志写不进，已从备份恢复：${String(e.message || e).slice(0, 160)}` }
  }
  const quota = buildAccountQuota(date)
  return {
    ok: true,
    status: 200,
    changed_count: changes.length,
    changes,
    backup: path.relative(ROOT, backup),
    audit_log: QUOTA_AUDIT_REL,
    effective_from: newData.effective_from,
    updated_at: newData.updated_at,
    updated_by: newData.updated_by,
    quota,
  }
}

// 只读：给「心法＋宪法 解读」账号卡提供发布节奏时间轴（读同一份账号发文配额.json，不写盘）。
export function quotaTimesByAccount() {
  const r = readJson(QUOTA_REL)
  const readAt = (r.source && r.source.read_at) || bjNow().stamp
  const base = {
    ok: false, error: '', source: QUOTA_REL, read_at: readAt,
    effective_from: null, updated_at: null, by_platform_account: {},
  }
  if (!r.ok) {
    base.error = `读不到 ${QUOTA_REL}：${r.error || '文件读不到'}`
    return base
  }
  const v = validateQuota(r.data)
  if (!v.ok) {
    base.error = v.error
    return base
  }
  const d = r.data
  const map = {}
  for (const a of d.accounts || []) {
    if (!a || typeof a !== 'object') continue
    const p = str(a.platform).trim()
    const acct = str(a.account).trim()
    if (!p || !acct) continue
    map[`${p}|${acct}`] = {
      key: str(a.key),
      status: str(a.status),
      unit: str(a.unit),
      quota: typeof a.quota === 'number' ? a.quota : null,
      prep_time: str(a.prep_time),
      box_time: strList(a.box_time),
      publish_time: strList(a.publish_time),
    }
  }
  return {
    ...base,
    ok: true,
    effective_from: d.effective_from || null,
    updated_at: d.updated_at || null,
    by_platform_account: map,
  }
}
