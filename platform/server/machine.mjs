// 3081 状态机适配层：唯一判据改为 `运营指挥部/tools/order-state.py`（任务 1，COO 2026-12-15）。
// 这里不再保留任何状态 if/else 重判；STATES / derive 都从 Python 唯一状态机取。
// 状态词：缺稿/备稿/已签/已进箱·已定时/已发/作废/过档·箱未建/过档未发/读不到（+ 既有终态）。
import { execFileSync } from 'node:child_process'

const PY = process.env.ORDER_STATE_PY || '/root/tech-venv/bin/python'
const ORDER_STATE = process.env.ORDER_STATE_PY_SCRIPT || '/srv/media/运营指挥部/tools/order-state.py'

function py(args, input) {
  return execFileSync(PY, [ORDER_STATE, ...args], {
    input, encoding: 'utf8', timeout: 15000, maxBuffer: 8 * 1024 * 1024,
  })
}

let _states = null
try {
  _states = JSON.parse(py(['--states']))
} catch (e) {
  _states = [
    { id: 'missing', label: '缺稿', tone: 'warning', tier: 'amber' },
    { id: 'published', label: '已发', tone: 'success', tier: 'green' },
    { id: 'unreadable', label: '读不到', tone: 'danger', tier: 'red' },
  ]
}
export const STATES = _states
export const STATE_IDS = STATES.map(s => s.id)
export const GRACE_MIN = 15

const CACHE = new Map()
const CACHE_TTL_MS = 3000

/** derive(order, ctx) -> {state,label,tone,tier,events,why,overdue_min,...}，全部由 order-state.py 判 */
export function derive(order, ctx) {
  const c = ctx || {}
  const input = { order: order || null, ctx: c }
  const key = JSON.stringify(input)
  const hit = CACHE.get(key)
  if (hit && Date.now() - hit.t < CACHE_TTL_MS) return hit.v
  let res
  try {
    res = JSON.parse(py(['--json'], JSON.stringify(input)))
  } catch (e) {
    res = {
      state: 'unreadable', label: '读不到', tone: 'danger', tier: 'red',
      events: [], why: `order-state.py 读不到：${typeName(e)}: ${String(e.message || e).slice(0, 160)}`,
      overdue_min: null,
    }
  }
  CACHE.set(key, { t: Date.now(), v: res })
  if (CACHE.size > 400) CACHE.clear()
  return res
}

function typeName(e) { return (e && e.name) ? e.name : 'Error' }
