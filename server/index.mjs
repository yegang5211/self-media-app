// 手机版静态站 + 只读 API / 文件代理。
// 浏览器只访问本服务；/api 与 /files 转发给现有 Web 版只读后端（默认 127.0.0.1:3081）。
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.resolve(__dirname, '..', 'dist')
const PORT = Number(process.env.PORT || 3082)
const HOST = process.env.HOST || '0.0.0.0'
const UPSTREAM = new URL(process.env.UPSTREAM || 'http://127.0.0.1:3081')
const ACCESS_TOKEN = process.env.ACCESS_TOKEN || ''
const COOKIE_NAME = 'sm_access'
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30
const UPSTREAM_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS || 90000)
const UPDATE_REPO = process.env.UPDATE_REPO || 'yegang5211/self-media-app'
const UPDATE_CHECK_TTL_MS = Number(process.env.UPDATE_CHECK_TTL_MS || 5 * 60 * 1000)
const UPDATE_APK_TTL_MS = Number(process.env.UPDATE_APK_TTL_MS || 10 * 60 * 1000)
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || ''
const RELEASES_DIR = path.resolve(__dirname, '..', 'releases')

let updateCache = { at: 0, release: null }
let apkCache = { key: '', at: 0, buf: null, name: '' }

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
  }
}

function githubHeaders(accept) {
  const headers = { 'User-Agent': 'self-media-app-update-check', Accept: accept }
  if (GITHUB_TOKEN) headers.Authorization = `Bearer ${GITHUB_TOKEN}`
  return headers
}

async function loadLatestRelease(force = false) {
  const now = Date.now()
  if (!force && updateCache.at && now - updateCache.at < UPDATE_CHECK_TTL_MS) {
    return { ok: true, release: updateCache.release }
  }
  try {
    const r = await fetchWithTimeout(
      `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`,
      { headers: githubHeaders('application/vnd.github+json') },
      8000,
    )
    if (r.status === 404) {
      updateCache = { at: now, release: null }
      return { ok: true, release: null }
    }
    if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`)
    const release = await r.json()
    updateCache = { at: now, release }
    return { ok: true, release }
  } catch (e) {
    if (updateCache.release) return { ok: true, release: updateCache.release, stale: true }
    const msg = e && e.name === 'AbortError' ? '请求 GitHub 超时' : String((e && e.message) || e)
    return { ok: false, error: msg }
  }
}

function normalizeRelease(rel) {
  if (!rel) return null
  const assets = Array.isArray(rel.assets) ? rel.assets : []
  const apk = assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk'))
  return {
    version: String(rel.tag_name || rel.name || '').replace(/^v/i, ''),
    tag: rel.tag_name || '',
    name: rel.name || '',
    notes: rel.body || '',
    published_at: rel.published_at || '',
    html_url: rel.html_url || `https://github.com/${UPDATE_REPO}/releases/latest`,
    apk: apk
      ? {
          name: apk.name,
          size: Number(apk.size || 0),
          url: '/api/update/apk',
          download_url: apk.browser_download_url || '',
        }
      : null,
  }
}

async function handleUpdate(req, res, u) {
  const force = u.searchParams.get('refresh') === '1'
  const result = await loadLatestRelease(force)
  const body = {
    ok: result.ok,
    repo: UPDATE_REPO,
    latest: result.ok ? normalizeRelease(result.release) : null,
    ...(result.ok ? {} : { error: result.error || '检查更新失败' }),
    checked_at: new Date().toISOString(),
  }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body))
}

async function handleUpdateApk(req, res) {
  const result = await loadLatestRelease(false)
  if (!result.ok) {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: false, error: result.error }))
    return
  }
  const release = result.release
  const assets = release && Array.isArray(release.assets) ? release.assets : []
  const apk = assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk'))
  if (!apk || !apk.browser_download_url) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: false, error: '最新版本没有 APK 安装包' }))
    return
  }
  const key = `${release.id || release.tag_name || ''}:${apk.id || apk.name}`
  let localBuf = null
  let localName = apk.name
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(RELEASES_DIR, 'latest.json'), 'utf-8'))
    const metaTag = String(meta.tag || meta.version || '').replace(/^v/i, '')
    const releaseTag = String(release.tag_name || '').replace(/^v/i, '')
    if (metaTag && releaseTag && metaTag === releaseTag) {
      const file = path.join(RELEASES_DIR, path.basename(String(meta.file || 'latest.apk')))
      const st = fs.statSync(file)
      if (st.isFile() && st.size > 1024) {
        localBuf = fs.readFileSync(file)
        localName = String(meta.name || path.basename(file))
      }
    }
  } catch {
    localBuf = null
  }

  if (localBuf) {
    apkCache = { key, at: Date.now(), buf: localBuf, name: localName }
  } else if (apkCache.key !== key || !apkCache.buf || Date.now() - apkCache.at > UPDATE_APK_TTL_MS) {
    try {
      const r = await fetchWithTimeout(
        apk.browser_download_url,
        { headers: githubHeaders('application/octet-stream'), redirect: 'follow' },
        60000,
      )
      if (!r.ok) throw new Error(`GitHub 下载失败（HTTP ${r.status}）`)
      const buf = Buffer.from(await r.arrayBuffer())
      apkCache = { key, at: Date.now(), buf, name: apk.name }
    } catch (e) {
      const msg = e && e.name === 'AbortError' ? '下载 APK 超时' : String((e && e.message) || e)
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: false, error: msg }))
      return
    }
  }
  const cd = `attachment; filename="update.apk"; filename*=UTF-8''${encodeURIComponent(apkCache.name || apk.name || 'update.apk')}`
  res.writeHead(200, {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Length': apkCache.buf.length,
    'Content-Disposition': cd,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(req.method === 'HEAD' ? undefined : apkCache.buf)
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''))
  const y = Buffer.from(String(b || ''))
  if (x.length !== y.length) return false
  return crypto.timingSafeEqual(x, y)
}

function parseCookies(req) {
  const out = {}
  const raw = req.headers.cookie || ''
  for (const part of raw.split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const k = part.slice(0, i).trim()
    const v = part.slice(i + 1).trim()
    try {
      out[k] = decodeURIComponent(v)
    } catch {
      out[k] = v
    }
  }
  return out
}

function cookieHeader() {
  return `${COOKIE_NAME}=${encodeURIComponent(ACCESS_TOKEN)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`
}

function authGate(req, res, u) {
  if (!ACCESS_TOKEN) return true
  const authorized = safeEqual(parseCookies(req)[COOKIE_NAME], ACCESS_TOKEN)
  const supplied = u.searchParams.get('k') || ''
  if (!authorized && !safeEqual(supplied, ACCESS_TOKEN)) {
    if (u.pathname.startsWith('/api/') || u.pathname.startsWith('/files/')) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ error: '需要访问口令' }))
    } else {
      const html =
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>需要访问口令 · 自媒体运营</title><body style="margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f2f5fa;color:#0f1c33;display:grid;place-items:center;min-height:100vh">' +
        '<div style="padding:28px;text-align:center"><h2 style="margin:0 0 10px;font-size:20px">需要访问口令</h2>' +
        '<p style="margin:0;color:#667085;font-size:14px;line-height:1.7">请从飞书置顶卡片或手机桌面点开入口，不要直接分享这个地址。</p></div></body></html>'
      res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
      res.end(req.method === 'HEAD' ? undefined : html)
    }
    return false
  }
  if (!authorized && supplied) {
    res.setHeader('Set-Cookie', cookieHeader())
    const isData = u.pathname.startsWith('/api/') || u.pathname.startsWith('/files/')
    if (!isData && (req.method === 'GET' || req.method === 'HEAD')) {
      u.searchParams.delete('k')
      const loc = u.pathname + (u.search || '')
      res.writeHead(302, {
        Location: loc || '/',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      })
      res.end()
      return false
    }
  }
  return true
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']

function proxyToUpstream(req, res) {
  const headers = { ...req.headers, host: UPSTREAM.host }
  for (const h of HOP_BY_HOP) delete headers[h]
  headers['accept-encoding'] = 'identity'
  const upReq = http.request(
    {
      protocol: UPSTREAM.protocol,
      hostname: UPSTREAM.hostname,
      port: UPSTREAM.port || (UPSTREAM.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: req.url,
      headers,
    },
    (upRes) => {
      const outHeaders = { ...upRes.headers }
      for (const h of HOP_BY_HOP) delete outHeaders[h]
      outHeaders['cache-control'] = 'no-store'
      res.writeHead(upRes.statusCode || 502, outHeaders)
      upRes.pipe(res)
    },
  )
  upReq.setTimeout(UPSTREAM_TIMEOUT_MS, () => upReq.destroy(new Error('上游响应超时')))
  upReq.on('error', (err) => {
    if (res.headersSent) {
      res.destroy()
      return
    }
    const body = JSON.stringify({ error: `上游数据服务暂时连不上（${err.message}）`, upstream: UPSTREAM.origin })
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(req.method === 'HEAD' ? undefined : body)
  })
  req.on('aborted', () => upReq.destroy())
  req.pipe(upReq)
}

function sendFile(res, file, method) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('not found')
      return
    }
    const ext = path.extname(file)
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'X-Content-Type-Options': 'nosniff',
    }
    if (path.basename(file) === 'sw.js' || path.basename(file) === 'index.html' || ext === '.webmanifest') {
      headers['Cache-Control'] = 'no-cache'
    } else if (file.startsWith(path.join(DIST, 'assets') + path.sep)) {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable'
    } else {
      headers['Cache-Control'] = 'public, max-age=3600'
    }
    res.writeHead(200, headers)
    if (method === 'HEAD') {
      res.end()
      return
    }
    fs.createReadStream(file).pipe(res)
  })
}

const server = http.createServer(async (req, res) => {
  let u
  try {
    u = new URL(req.url || '/', 'http://mobile.local')
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('bad request')
    return
  }

  const started = Date.now()
  res.on('finish', () => {
    // 只记 pathname，绝不记录 ?k= 口令
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '-').split(',')[0].trim()
    console.log(`[req] ${new Date().toISOString()} ${ip} ${req.method} ${u.pathname} ${res.statusCode} ${Date.now() - started}ms`)
  })

  if (!authGate(req, res, u)) return

  if (u.pathname === '/api/update' && (req.method === 'GET' || req.method === 'HEAD')) {
    await handleUpdate(req, res, u)
    return
  }
  if (u.pathname === '/api/update/apk' && (req.method === 'GET' || req.method === 'HEAD')) {
    await handleUpdateApk(req, res)
    return
  }

  if (u.pathname.startsWith('/api/') || u.pathname.startsWith('/files/')) {
    proxyToUpstream(req, res)
    return
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' })
    res.end('method not allowed')
    return
  }

  let rel
  try {
    rel = decodeURIComponent(u.pathname)
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('bad request')
    return
  }

  const isAsset = path.extname(rel) !== ''
  const target = isAsset ? path.resolve(DIST, '.' + rel) : path.join(DIST, 'index.html')
  const inside = target === DIST || target.startsWith(DIST + path.sep)
  if (!inside) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('forbidden')
    return
  }

  if (!isAsset) {
    // SPA 路由回退到 index.html
    sendFile(res, path.join(DIST, 'index.html'), req.method)
    return
  }
  fs.stat(target, (err, st) => {
    if (err || !st.isFile()) {
      // 带扩展名但不存在：404，不拿 index.html 冒充资源
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('not found')
      return
    }
    sendFile(res, target, req.method)
  })
})

function isPrivateV4(ip) {
  if (/^10\./.test(ip) || /^192\.168\./.test(ip)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true
  // Tailscale / CGNAT 100.64.0.0/10，手机装了 Tailscale 也能访问
  return /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)
}

function lanAddresses() {
  const out = []
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === 'IPv4' && !item.internal && isPrivateV4(item.address)) out.push(item.address)
    }
  }
  return [...new Set(out)]
}

server.listen(PORT, HOST, () => {
  console.log(`[self-media-mobile] 本机   http://127.0.0.1:${PORT}/`)
  for (const ip of lanAddresses()) console.log(`[self-media-mobile] 手机   http://${ip}:${PORT}/`)
  console.log(`[self-media-mobile] 上游   ${UPSTREAM.origin}  dist=${DIST}`)
})

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => server.close(() => process.exit(0)))
}
