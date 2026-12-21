export class ApiError extends Error {
  status: number
  body: unknown
  constructor(message: string, status = 0, body: unknown = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

function bodyMessage(body: unknown): string | null {
  if (body && typeof body === 'object') {
    const rec = body as Record<string, unknown>
    const v = rec.error ?? rec.message
    if (typeof v === 'string' && v.trim()) return v
  }
  return null
}

export async function api<T = unknown>(path: string, opts: RequestInit = {}): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 30000)
  const headers: Record<string, string> = { Accept: 'application/json', ...(opts.headers as Record<string, string> | undefined) }
  if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json'
  try {
    const r = await fetch(path, { cache: 'no-store', ...opts, headers, signal: ctrl.signal })
    const text = await r.text()
    let parsed: unknown = null
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      parsed = text
    }
    if (!r.ok) {
      throw new ApiError(bodyMessage(parsed) || `请求失败（HTTP ${r.status}）`, r.status, parsed)
    }
    if (parsed === null) throw new ApiError('接口返回为空', r.status)
    // API boundary: T is declared in types.ts from the live upstream server.
    return parsed as T
  } catch (e: unknown) {
    if (e instanceof ApiError) throw e
    if (e instanceof Error && e.name === 'AbortError') throw new ApiError('请求超时，请稍后重试', 0)
    throw new ApiError('连接不上数据服务，请确认服务正在运行', 0)
  } finally {
    clearTimeout(timer)
  }
}

export function errText(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'string') return e
  return '未知错误'
}

export function todayBJ(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

export function shiftDate(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
function parseYmd(date: string): Date {
  return new Date(`${date}T00:00:00Z`)
}

export function weekdayCN(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return ''
  return WEEK[parseYmd(date).getUTCDay()] || ''
}

export function prettyDate(date: string, withYear = false): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date || '—'
  const d = parseYmd(date)
  const base = `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${weekdayCN(date)}`
  return withYear ? `${d.getUTCFullYear()}年${base}` : base
}

export function shortDate(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date || '—'
  return `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`
}

export function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '待接'
  return Number(n).toLocaleString('zh-CN')
}

export function valueText(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  return String(v)
}

export function hhmm(s: unknown): string {
  const t = String(s || '')
  const m = /(\d{1,2}):(\d{2})/.exec(t)
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '—'
}

export function shortDateTime(s: unknown, sameDate?: string): string {
  const t = String(s || '')
  if (!t) return '—'
  if (sameDate && t.startsWith(sameDate)) return t.slice(11, 16)
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(5, 16)
  return t
}

export function shortAcct(account: unknown): string {
  const a = String(account || '')
  return a.replace(/^(头条|快手|公众号|抖音|小红书)·/, '')
}

export function platformKey(platform: unknown): string {
  const p = String(platform || '')
  if (/抖音/.test(p)) return 'dy'
  if (/小红书/.test(p)) return 'xhs'
  if (/头条/.test(p)) return 'tt'
  if (/快手/.test(p)) return 'ks'
  if (/公众号/.test(p)) return 'gzh'
  return 'other'
}

export function tierClass(tier: unknown): string {
  const t = String(tier || '')
  if (t === 'green' || t === 'amber' || t === 'red' || t === 'gray') return t
  return 'gray'
}

export function cleanMd(v: unknown): string {
  return valueText(v).replace(/\*\*/g, '').replace(/`/g, '')
}

export function parseTokens(value: unknown): string[] {
  return String(value ?? '')
    .split(/[｜|]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function isPendingText(v: unknown): boolean {
  return /待接|读不到/.test(String(v ?? ''))
}

export function fmtAgeMinutes(min: number | null | undefined): string {
  if (min === null || min === undefined || Number.isNaN(Number(min))) return ''
  const m = Math.max(0, Math.round(Number(min)))
  if (m < 60) return `${m} 分钟`
  if (m < 1440) return `${Math.floor(m / 60)} 小时`
  return `${Math.floor(m / 1440)} 天`
}
