// 「已备稿未发」诊断与重试计划 —— 纯只读（COO 2026-12-13 10:3x 令）。
//
// 这一格要回答四件事：为什么没发（1/2/3 哪类）、箱号、准备几点重试、还剩几次机会。
// 口径（COO 2026-12-13 10:3x 拍板）：
//   · 间隔**按账号各算各的**（hankal 与 hankle 互不挤）
//   · 补发窗口＝slot + 45 分钟（过了这个点本档不再自动补，转人工/改期）
//
// 铁律：**本页不发布、不改单**。这里只做「算」，真发由头条线脚本按本计划执行。
// 失败分类只从日志原文反推，**读不到就写「待查」，不许猜**。
import fs from "node:fs"
import path from "node:path"

export const RETRY_WINDOW_MIN = 45     // slot + 45 分钟
export const MIN_GAP_MIN = 30          // 同账号两档最小间隔
export const MAX_ATTEMPTS = 6          // 单档最多重试次数
export const STEP_MIN = 5              // 重试步长（分钟）

// 失败分类：1＝资源类（会自己好，可重试）／2＝依赖类（登录态，要人扫码）／3＝规则类（改稿/改期）
export const FAIL_CLASS = {
  T1: { id: "T1", label: "资源类", desc: "机器忙（内存闸／浏览器名额排队超时），会自己好，可自动重试", retryable: true },
  T2: { id: "T2", label: "依赖类", desc: "登录态失效／需扫码，重试无用，要人处理", retryable: false },
  T3: { id: "T3", label: "规则类", desc: "内容或版本问题（sha 不符／未 bless／平台拒发），要改稿或改期", retryable: false },
  UNKNOWN: { id: "?", label: "待查", desc: "日志里认不出失败类别——不许猜，标「待查」", retryable: false },
}

const hm2min = s => { const m = /(\d{1,2}):(\d{2})/.exec(String(s || "")); return m ? Number(m[1]) * 60 + Number(m[2]) : null }
const min2hm = m => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`

// 从日志原文判类别。**只认明确词**，认不出就是「待查」。
export function classify(reason) {
  const s = String(reason || "")
  if (!s.trim()) return { ...FAIL_CLASS.UNKNOWN, why: "日志里没有失败原因" }
  // T1 资源类
  if (/内存闸未过|可用内存|低于\s*\d+MB|名额被占|排队超时|chrome|浏览器不可用|browser_unavailable/.test(s)) {
    const mm = s.match(/可用\s*(\d+)\s*MB/) || s.match(/低于\s*(\d+)MB/) || s.match(/(\d+)\/(\d+)\/(\d+)/)
    return { ...FAIL_CLASS.T1, why: s.slice(0, 200), sample: mm ? mm[0] : null }
  }
  // T2 依赖类
  if (/登录态|扫码|cookie|未登录|登录过期|会话失效|二维码|掉线/.test(s)) {
    return { ...FAIL_CLASS.T2, why: s.slice(0, 200) }
  }
  // T3 规则类
  if (/sha|版本未登记|bless|拒发|发不出去|声明|口径不一致|read_fail|AI 声明|正文.*不符|校验/.test(s)) {
    return { ...FAIL_CLASS.T3, why: s.slice(0, 200) }
  }
  return { ...FAIL_CLASS.UNKNOWN, why: s.slice(0, 200) }
}

// 从 autopub 日志里取这一档的失败原文（最近一条 SKIP/FAIL）
export function lastFailure(logText, orderFile) {
  const lines = String(logText || "").split("\n")
  let hit = null
  for (const line of lines) {
    if (!/^\d{4}-\d{2}-\d{2} /.test(line)) continue
    if (!line.includes(orderFile)) continue
    if (!/ SKIP | FAIL /.test(line)) continue
    hit = line
  }
  return hit
}

// 重试次数：**一轮**失败算一次尝试，不是一行。
// SKIP 行会连着出好几行（SKIP/RETRY/SKIP/FAIL），一行算一次会把次数虚高一倍——
// 06:35 那天实际只试了 2 轮（06:35、06:40），按行数会数成 6 次。
// 口径：数「FAIL 自动发布失败（连试 N 次）」这一行，它一行代表一整轮。
export function attemptCount(logText, orderFile) {
  const lines = String(logText || "").split("\n")
  let n = 0
  for (const line of lines) {
    if (!/^\d{4}-\d{2}-\d{2} /.test(line)) continue
    if (!line.includes(orderFile)) continue
    if (/ FAIL .*自动发布失败/.test(line)) n++
  }
  return n
}

// ── 重试时刻：同账号让位 ───────────────────────────────────────────────────
// 规则（COO 2026-12-13 10:3x 拍板）：
//   ① 间隔**按账号各算各的** —— hankal 与 hankle 各自排，不互相挤。
//   ② 候选时刻 = 上一个同账号已发档 + 30 分；且不得晚于同账号下一个已发档 − 30 分。
//   ③ 补发窗口＝slot + 45 分钟；超窗就不再自动补（转人工/改期）。
//   ④ 算不出空档 ⇒ 降级为「人工手发」，不许硬插。
export function planRetry({ slotMin, account, publishedSameAcct, scheduleSameAcct, nowMin }) {
  const deadline = slotMin + RETRY_WINDOW_MIN
  // 上一档：同账号**已发**的、slot 之前的最后一档 → 本档必须离它 30 分钟以上
  const prev = publishedSameAcct.filter(x => x.min <= slotMin).sort((a, b) => b.min - a.min)[0] || null

  // 下一档：**只取还没发的**（排期表里 slot 之后、且尚无 published 的档）。
  // 已发过的档（07:05／07:35）位置早就占死了，拿它卡本档是错的：
  // 若拿 07:05 减 30 分当"最晚"，latest 会变成 06:35（= 本档自己），永远算不出空档。
  // 已发的档只当"上一档"用（把 earliest 往后推），不卡上界。
  // 按**档位**去重，不按分钟：published.at 是实际发布时刻（07:05 档发于 07:07），
  // 排期表是档位时刻（07:05），两个分钟数对不上，按分钟去重会漏判成"未发"。
  const publishedSlots = new Set(
    publishedSameAcct.map(x => String(x.label || "").trim().split(/\s+/)[0]).filter(Boolean)
  )
  const next = scheduleSameAcct
    .filter(x => x.min > slotMin && !publishedSlots.has(String(x.label || "").trim().split(/\s+/)[0]))
    .sort((a, b) => a.min - b.min)[0] || null

  // 最早可发：now 与「上一已发档 + 30 分」取大
  let earliest = nowMin
  if (prev && prev.min + MIN_GAP_MIN > earliest) earliest = prev.min + MIN_GAP_MIN
  // 最晚可发：补发窗口 与「下一未发档 − 30 分」取小
  let latest = deadline
  if (next) latest = Math.min(latest, next.min - MIN_GAP_MIN)

  if (earliest > latest) {
    // 本该几点发：窗口就是 [slot+1, deadline]（补发窗口本身），
    // earliest/latest 是**间隔让位后的可用区间**——现在 earliest > latest 时，
    // 说明"从现在起已经没有可用时刻"，显示成区间会倒着（10:49–07:20），只报本该几点。
    const wouldAt = Math.min(latest, Math.max(slotMin + 1, nowMin))
    return {
      ok: false, reason: "no_slot",
      would_at: min2hm(wouldAt),
      would_at_note: `本该 ${min2hm(wouldAt)} 前发（补发窗口到 ${min2hm(deadline)}），`
        + `但间隔让位后从现在起已无空档`
        + (prev ? `（同账号 ${prev.label} 在 ${min2hm(prev.min)}，须留 ${MIN_GAP_MIN} 分钟间隔）` : ""),
      why: next
        ? `算不出空档：同账号下一档 ${next.label} 在 ${min2hm(next.min)}，留 30 分间隔后本档最晚 ${min2hm(latest)}`
          + (prev ? `，而上一已发档 ${prev.label} 在 ${min2hm(prev.min)} 使最早只能 ${min2hm(earliest)}` : "")
        : `已过补发窗口（slot+${RETRY_WINDOW_MIN} 分钟＝${min2hm(deadline)}）`,
      earliest: min2hm(earliest), latest: min2hm(latest), deadline: min2hm(deadline),
      prev: prev ? { label: prev.label, min: min2hm(prev.min) } : null,
      next: next ? { label: next.label, min: min2hm(next.min) } : null,
    }
  }
  return {
    ok: true, at: min2hm(earliest), atMin: earliest,
    why: prev
      ? `同账号上一已发档 ${prev.label} 在 ${min2hm(prev.min)}，留 30 分钟间隔 ⇒ 最早 ${min2hm(earliest)}`
      : `同账号无更早已发档 ⇒ 最早 ${min2hm(earliest)}`,
    deadline: min2hm(deadline),
    latest: min2hm(latest),
    prev: prev ? { label: prev.label, min: min2hm(prev.min) } : null,
    next: next ? { label: next.label, min: min2hm(next.min) } : null,
    downgrade: latest < nowMin ? "manual" : null,
  }
}

// 主计算：找出当日「已备稿未发」的档，并给出四问答案
export function buildRetryBoard({ date, orders, scheduleRows, logText, nowHM, today }) {
  const nowMin = hm2min(nowHM)
  const log = String(logText || "")
  const out = []

  // 同账号已发时刻（从放行单 published.at 取）
  const acct = k => String(k || "").trim() || "未知"
  const publishedByAcct = {}
  for (const o of orders) {
    if (!o.published || !o.published.at) continue
    const key = acct(o.account_key || o.account)
    const d = String(o.published.at).slice(0, 10)
    if (d !== date) continue
    const m = /(\d{2}):(\d{2})/.exec(String(o.published.at))
    if (!m) continue
    const min = Number(m[1]) * 60 + Number(m[2])
    ;(publishedByAcct[key] = publishedByAcct[key] || []).push({ min, label: `${o.slot} ${o.title || ""}`.trim() })
  }
  // 同账号后续档（从排期表取）
  const schedByAcct = {}
  for (const r of scheduleRows || []) {
    const key = acct(r.account)
    const m = hm2min(r.time)
    if (m === null) continue
    ;(schedByAcct[key] = schedByAcct[key] || []).push({ min: m, label: `${r.time} ${r.platform || ""}`.trim() })
  }

  for (const o of orders) {
    // 「已备稿未发」：箱已建（box_id 有）＋ 没 published ＋ 已过档
    if (o.published && o.published.key) continue
    if (!o.box_id) continue
    const slotMin = hm2min(o.slot)
    if (slotMin === null) continue
    const overdue = nowMin - (slotMin + 15)   // 宽限 15 分钟（machine.mjs GRACE_MIN）
    if (date === today && overdue <= 0) continue
    if (date !== today && overdue <= 0) { /* 历史档：仍列出，但不算「还剩机会」 */ }

    const key = acct(o.account_key || o.account)
    const orderFile = path.basename(o.__path || "")
    const failLine = lastFailure(log, orderFile)
    const cls = classify(failLine || "")
    const attempts = attemptCount(log, orderFile)
    const left = Math.max(0, MAX_ATTEMPTS - attempts)
    const plan = planRetry({
      slotMin, account: key,
      publishedSameAcct: publishedByAcct[key] || [],
      scheduleSameAcct: (schedByAcct[key] || []).map(x => ({ ...x, min: x.min })),
      nowMin,
    })
    const inWindow = date === today && nowMin <= slotMin + RETRY_WINDOW_MIN
    // 计划照算（哪怕已过窗口）——这样页面上仍能显示「本该几点重试」，
    // 让人看出是「算得出来但错过了」还是「本来就挤不下」。
    const planAt = plan.ok ? plan.at : null
    const planWhy = plan.ok ? plan.why : plan.why
    out.push({
      slot: o.slot, title: o.title, platform: o.platform, account: o.account, account_key: key,
      box_id: o.box_id, file: o.__path,
      overdue_min: overdue > 0 ? overdue : null,
      fail_class: cls.id, fail_label: cls.label, fail_why: cls.why, fail_retryable: cls.retryable,
      fail_desc: cls.desc, fail_source: failLine ? "运营指挥部/state/tt-autopub.log" : null,
      fail_line: failLine,
      attempts, max_attempts: MAX_ATTEMPTS, attempts_left: left,
      in_window: inWindow,
      window_end: min2hm(slotMin + RETRY_WINDOW_MIN),
      retry_at: planAt,
      retry_would_at: plan.would_at || null,
      retry_would_note: plan.would_at_note || null,
      retry_why: planWhy,
      retry_ok: plan.ok && inWindow,
      retry_missed: plan.ok && !inWindow,
      retry_prev: plan.prev, retry_next: plan.next,
      downgrade: plan.ok ? plan.downgrade : (inWindow ? "manual" : null),
      note: plan.ok
        ? (plan.downgrade === "manual"
            ? "窗口内但已挤不下 ⇒ 降级人工手发"
            : (inWindow ? `窗口内，下一次重试 ${plan.at}` : `本该 ${plan.at} 重试，但已过补发窗口（${min2hm(slotMin + RETRY_WINDOW_MIN)}）⇒ 不再自动补，转人工/改期`))
        : (inWindow ? "窗口内但算不出空档 ⇒ 降级人工手发" : `已过补发窗口（${min2hm(slotMin + RETRY_WINDOW_MIN)}）⇒ 不再自动补，转人工/改期`),
    })
  }
  out.sort((a, b) => String(a.slot).localeCompare(String(b.slot)))
  return out
}
